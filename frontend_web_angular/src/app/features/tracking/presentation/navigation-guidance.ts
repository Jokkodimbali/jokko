import type { MapPoint } from '../../../shared/maps/map.models';

/** A step's instruction is the manoeuvre made where the step starts. */
export type GuidanceStep = { start?: MapPoint | null };

export type NavigationGuidance<T> = {
  step: T;
  nextStep: T | null;
  /** Along the road, from the traveller to the manoeuvre. */
  distanceMeters: number;
  remainingMeters: number;
};

/** A manoeuvre this close is being made: announce the following one. */
const PASSED_TOLERANCE_METERS = 8;

type Projection = { distanceMeters: number; progressMeters: number };

export function findNavigationGuidance<T extends GuidanceStep>(
  route: ReadonlyArray<readonly [number, number]>,
  steps: readonly T[],
  position: MapPoint,
): NavigationGuidance<T> | null {
  if (route.length < 2 || steps.length === 0) return null;
  const longitudeScale = Math.cos((position.lat * Math.PI) / 180) * 111_320;
  const metres = ([lat, lng]: readonly [number, number]) => ({
    x: (lng - position.lng) * longitudeScale,
    y: (lat - position.lat) * 111_320,
  });
  const points = route.map(metres);
  const lengthsBefore = [0];
  for (let index = 1; index < points.length; index += 1) {
    lengthsBefore.push(
      lengthsBefore[index - 1] +
        Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y),
    );
  }

  const project = (target: { x: number; y: number }, fromMeters: number): Projection => {
    let best: Projection = { distanceMeters: Number.POSITIVE_INFINITY, progressMeters: fromMeters };
    for (let index = 1; index < points.length; index += 1) {
      if (lengthsBefore[index] < fromMeters) continue;
      const start = points[index - 1];
      const x = points[index].x - start.x;
      const y = points[index].y - start.y;
      const squared = x * x + y * y;
      const fraction = squared
        ? Math.max(0, Math.min(1, ((target.x - start.x) * x + (target.y - start.y) * y) / squared))
        : 0;
      const distanceMeters = Math.hypot(
        target.x - start.x - fraction * x,
        target.y - start.y - fraction * y,
      );
      if (distanceMeters < best.distanceMeters) {
        best = {
          distanceMeters,
          progressMeters:
            lengthsBefore[index - 1] + fraction * (lengthsBefore[index] - lengthsBefore[index - 1]),
        };
      }
    }
    return best;
  };

  const travelled = project({ x: 0, y: 0 }, 0).progressMeters;
  // Steps follow each other: searching forward only keeps a road taken twice apart.
  let previous = 0;
  const starts = steps.map((step) => {
    if (step.start) {
      previous = project(metres([step.start.lat, step.start.lng]), previous).progressMeters;
    }
    return previous;
  });
  const ahead = starts.findIndex((start) => start > travelled + PASSED_TOLERANCE_METERS);
  const index = ahead === -1 ? steps.length - 1 : ahead;
  return {
    step: steps[index],
    nextStep: steps[index + 1] ?? null,
    distanceMeters: Math.max(0, starts[index] - travelled),
    remainingMeters: Math.max(0, lengthsBefore[lengthsBefore.length - 1] - travelled),
  };
}
