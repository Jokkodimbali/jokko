import type { MapPoint } from '../../../shared/maps/map.models';

const EARTH_METERS_PER_DEGREE = 111_320;
export const MAX_ROUTE_SNAP_METERS = 35;

export function distanceMeters(a: MapPoint, b: MapPoint): number {
  const latitudeScale = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(
    (a.lat - b.lat) * EARTH_METERS_PER_DEGREE,
    (a.lng - b.lng) * EARTH_METERS_PER_DEGREE * latitudeScale,
  );
}

function mix(a: MapPoint, b: MapPoint, fraction: number): MapPoint {
  return { lat: a.lat + (b.lat - a.lat) * fraction, lng: a.lng + (b.lng - a.lng) * fraction };
}

/**
 * Closest place of the route. `near` is the last known progress: where a route
 * passes twice at the same spot (loop, way back), it keeps the current passage.
 */
export function projectOnRoute(
  point: MapPoint,
  route: readonly MapPoint[],
  near: number | null = null,
): { progress: number; distance: number } | null {
  if (route.length < 2) return null;
  let best: { progress: number; distance: number } | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let covered = 0;
  for (let index = 1; index < route.length; index += 1) {
    const start = route[index - 1];
    const end = route[index];
    const segmentLength = distanceMeters(start, end);
    if (segmentLength < 0.01) continue;
    const latitudeScale = Math.cos((point.lat * Math.PI) / 180);
    const east = (end.lng - start.lng) * latitudeScale;
    const north = end.lat - start.lat;
    const fraction = Math.max(
      0,
      Math.min(
        1,
        ((point.lng - start.lng) * latitudeScale * east + (point.lat - start.lat) * north) /
          (east * east + north * north),
      ),
    );
    const candidate = mix(start, end, fraction);
    const distance = distanceMeters(point, candidate);
    const progress = covered + segmentLength * fraction;
    const score = distance + (near === null ? 0 : Math.min(20, Math.abs(progress - near) * 0.05));
    if (score < bestScore) {
      bestScore = score;
      best = { progress, distance };
    }
    covered += segmentLength;
  }
  return best;
}

export function pointAlongRoute(route: readonly MapPoint[], meters: number): MapPoint {
  const progress = Math.max(0, meters);
  let covered = 0;
  for (let index = 1; index < route.length; index += 1) {
    const length = distanceMeters(route[index - 1], route[index]);
    if (covered + length >= progress && length > 0) {
      return mix(route[index - 1], route[index], (progress - covered) / length);
    }
    covered += length;
  }
  return route.at(-1)!;
}

/** Interpolates only between confirmed GPS samples; never predicts beyond the latest sample. */
export function interpolateTrackingPosition(
  from: MapPoint,
  to: MapPoint,
  fraction: number,
  selectedRoute: readonly MapPoint[] | null,
): MapPoint {
  const clamped = Math.max(0, Math.min(1, fraction));
  if (clamped === 0) return from;
  if (clamped === 1) return to;
  if (selectedRoute && selectedRoute.length > 1) {
    const start = projectOnRoute(from, selectedRoute);
    const end = projectOnRoute(to, selectedRoute, start?.progress);
    const directDistance = distanceMeters(from, to);
    if (
      start &&
      end &&
      start.distance <= MAX_ROUTE_SNAP_METERS &&
      end.distance <= MAX_ROUTE_SNAP_METERS &&
      end.progress > start.progress &&
      end.progress - start.progress <= directDistance * 1.8 + 40
    ) {
      const roadPoint = pointAlongRoute(
        selectedRoute,
        start.progress + (end.progress - start.progress) * clamped,
      );
      // Both ends are on the road: a straight blend would only cut the bend.
      if (start.distance < 1 && end.distance < 1) return roadPoint;
      // Join the actual GPS endpoints smoothly without shifting the confirmed samples.
      const edgeBlend = Math.min(1, clamped * 5, (1 - clamped) * 5);
      return mix(mix(from, to, clamped), roadPoint, edgeBlend);
    }
  }
  return mix(from, to, clamped);
}
