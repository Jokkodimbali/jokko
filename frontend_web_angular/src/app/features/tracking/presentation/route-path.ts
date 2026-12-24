import type { MapPoint } from '../../../shared/maps/map.models';
import {
  angleGap,
  bearingDegrees,
  distanceMeters,
  mixPoints,
} from '../../../shared/maps/map-geometry';

/** Half of the stretch of road that gives the direction: bends turn smoothly. */
const BEND_METERS = 6;
/** Beyond this gap with the road, a vehicle drives it the other way. */
const WRONG_WAY_DEGREES = 100;

export type RoutePlace = {
  /** Metres driven since the start of the route. */
  progress: number;
  /** Metres between the position and the road. */
  distance: number;
};

export function isWrongWay(road: number, heading: number): boolean {
  return angleGap(road, heading) > WRONG_WAY_DEGREES;
}

/** An itinerary measured once, so every frame can ask for places along it. */
export class RoutePath {
  readonly points: readonly MapPoint[];
  readonly length: number;
  /** Distance from the start to each point. */
  private readonly meters: number[] = [];

  constructor(points: readonly MapPoint[]) {
    const kept: MapPoint[] = [];
    let total = 0;
    for (const point of points) {
      const previous = kept.at(-1);
      const step = previous ? distanceMeters(previous, point) : 0;
      if (previous && step < 0.01) continue;
      total += step;
      kept.push(point);
      this.meters.push(total);
    }
    this.points = kept;
    this.length = total;
  }

  /**
   * Closest place of the route. `near` is the last known progress: where a route
   * passes twice at the same spot (loop, way back), it keeps the current passage.
   */
  project(point: MapPoint, near: number | null = null): RoutePlace | null {
    let best: RoutePlace | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    const longitudeScale = Math.cos((point.lat * Math.PI) / 180);
    for (let index = 1; index < this.points.length; index += 1) {
      const start = this.points[index - 1];
      const end = this.points[index];
      const east = (end.lng - start.lng) * longitudeScale;
      const north = end.lat - start.lat;
      const along =
        ((point.lng - start.lng) * longitudeScale * east + (point.lat - start.lat) * north) /
        (east * east + north * north);
      const fraction = Math.max(0, Math.min(1, along));
      const distance = distanceMeters(point, mixPoints(start, end, fraction));
      const progress =
        this.meters[index - 1] + (this.meters[index] - this.meters[index - 1]) * fraction;
      const score = distance + (near === null ? 0 : Math.min(20, Math.abs(progress - near) * 0.05));
      if (score < bestScore) {
        bestScore = score;
        best = { progress, distance };
      }
    }
    return best;
  }

  pointAt(progress: number): MapPoint {
    if (progress <= 0) return this.points[0];
    if (progress >= this.length) return this.points.at(-1)!;
    const next = this.nextIndex(progress);
    const from = this.meters[next - 1];
    return mixPoints(
      this.points[next - 1],
      this.points[next],
      (progress - from) / (this.meters[next] - from),
    );
  }

  /** Direction of the road, turning gradually through a bend. */
  headingAt(progress: number): number | null {
    const behind = this.pointAt(progress - BEND_METERS);
    const ahead = this.pointAt(progress + BEND_METERS);
    if (distanceMeters(behind, ahead) >= 2) return bearingDegrees(behind, ahead);
    // A hairpin brings both ends together: look right ahead instead.
    return bearingDegrees(this.pointAt(progress), this.pointAt(progress + 2));
  }

  /** What is left to drive, or only its next `meters`. */
  after(progress: number, meters = Number.POSITIVE_INFINITY): MapPoint[] {
    const end = Math.min(this.length, progress + meters);
    if (this.points.length < 2 || progress >= end) return [];
    const path = progress <= 0 ? [this.points[0]] : [this.pointAt(progress)];
    for (let index = this.nextIndex(progress); index < this.points.length; index += 1) {
      if (this.meters[index] >= end) break;
      path.push(this.points[index]);
    }
    path.push(this.pointAt(end));
    return path;
  }

  /** First point beyond a distance. */
  private nextIndex(progress: number): number {
    let low = 1;
    let high = this.points.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.meters[middle] > progress) high = middle;
      else low = middle + 1;
    }
    return low;
  }
}
