import type { MapPoint } from './map.models';

const METERS_PER_DEGREE = 111_320;
const EQUATOR_METERS = 40_075_016.7;
/** Pixels of the whole world at zoom 0, the common scale of web maps. */
const WORLD_PIXELS = 256;
const RADIANS = Math.PI / 180;
/** A country fits: nothing useful is shown from farther away. */
export const MIN_ZOOM = 3;

export type MapSize = { width: number; height: number };
export type MapPadding = { top: number; right: number; bottom: number; left: number };

export function distanceMeters(a: MapPoint, b: MapPoint): number {
  const longitudeScale = Math.cos(((a.lat + b.lat) / 2) * RADIANS);
  return Math.hypot(
    (a.lat - b.lat) * METERS_PER_DEGREE,
    (a.lng - b.lng) * METERS_PER_DEGREE * longitudeScale,
  );
}

/** Direction from one point to another, clockwise from north; null when they are the same. */
export function bearingDegrees(from: MapPoint, to: MapPoint): number | null {
  const east = (to.lng - from.lng) * Math.cos(((from.lat + to.lat) / 2) * RADIANS);
  const north = to.lat - from.lat;
  if (east === 0 && north === 0) return null;
  return normalizeDegrees(Math.atan2(east, north) / RADIANS);
}

export function offsetPoint(point: MapPoint, bearing: number, meters: number): MapPoint {
  const east = Math.sin(bearing * RADIANS) * meters;
  const north = Math.cos(bearing * RADIANS) * meters;
  const lat = point.lat + north / METERS_PER_DEGREE;
  const longitudeScale = Math.max(0.01, Math.cos(((point.lat + lat) / 2) * RADIANS));
  return { lat, lng: point.lng + east / (METERS_PER_DEGREE * longitudeScale) };
}

export function mixPoints(a: MapPoint, b: MapPoint, fraction: number): MapPoint {
  return { lat: a.lat + (b.lat - a.lat) * fraction, lng: a.lng + (b.lng - a.lng) * fraction };
}

export function normalizeDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** Shortest turn between two directions, positive clockwise. */
export function turnBy(from: number, to: number): number {
  return normalizeDegrees(to - from + 180) - 180;
}

export function angleGap(a: number, b: number): number {
  return Math.abs(turnBy(a, b));
}

export function metersPerPixel(lat: number, zoom: number): number {
  return (EQUATOR_METERS * Math.cos(lat * RADIANS)) / (WORLD_PIXELS * 2 ** zoom);
}

function toWorld(point: MapPoint): { x: number; y: number } {
  return {
    x: ((point.lng + 180) / 360) * WORLD_PIXELS,
    y: ((1 - Math.asinh(Math.tan(point.lat * RADIANS)) / Math.PI) / 2) * WORLD_PIXELS,
  };
}

function fromWorld(x: number, y: number): MapPoint {
  return {
    lat: Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD_PIXELS))) / RADIANS,
    lng: (x / WORLD_PIXELS) * 360 - 180,
  };
}

/** Place of a point on the screen of a north-up map. */
export function screenPoint(
  point: MapPoint,
  camera: { focus: MapPoint; zoom: number },
  size: MapSize,
): { x: number; y: number } {
  const scale = 2 ** camera.zoom;
  const center = toWorld(camera.focus);
  const { x, y } = toWorld(point);
  return {
    x: size.width / 2 + (x - center.x) * scale,
    y: size.height / 2 + (y - center.y) * scale,
  };
}

/** The closest north-up view showing every point inside the margins, for any provider. */
export function cameraForPoints(
  points: readonly MapPoint[],
  size: MapSize,
  padding: MapPadding,
  limits: { maxZoom: number; wholeZoom?: boolean },
): { focus: MapPoint; zoom: number } {
  const world = points.map(toWorld);
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const { x, y } of world) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const width = Math.max(1, size.width - padding.left - padding.right);
  const height = Math.max(1, size.height - padding.top - padding.bottom);
  const exact = Math.log2(
    Math.min(width / Math.max(1e-9, right - left), height / Math.max(1e-9, bottom - top)),
  );
  const whole = limits.wholeZoom ? Math.floor(exact) : exact;
  const zoom = Math.max(MIN_ZOOM, Math.min(limits.maxZoom, whole));
  const scale = 2 ** zoom;
  // Uneven margins move the middle of the free area away from the screen's.
  return {
    focus: fromWorld(
      (left + right) / 2 + (padding.right - padding.left) / 2 / scale,
      (top + bottom) / 2 + (padding.bottom - padding.top) / 2 / scale,
    ),
    zoom,
  };
}
