import type { MapPoint } from '../../../shared/maps/map.models';

const SAMPLE_METERS = 100;

/**
 * Map tiles around the road a vehicle is about to drive, so they are already in
 * the browser cache when the camera gets there.
 */
export function tilesAhead(
  route: readonly MapPoint[],
  position: MapPoint,
  zoom: number,
  meters: number,
): Array<{ x: number; y: number; z: number }> {
  if (route.length < 2) return [];
  const scale = Math.max(0.1, Math.cos((position.lat * Math.PI) / 180));
  const distance = (a: MapPoint, b: MapPoint) =>
    Math.hypot((b.lat - a.lat) * 111_320, (b.lng - a.lng) * 111_320 * scale);
  let closest = 0;
  for (let index = 1; index < route.length; index += 1) {
    if (distance(position, route[index]) < distance(position, route[closest])) closest = index;
  }

  const tiles = new Map<string, { x: number; y: number; z: number }>();
  const add = (point: MapPoint) => {
    const size = 2 ** zoom;
    const latitude = (point.lat * Math.PI) / 180;
    const x = Math.floor(((point.lng + 180) / 360) * size);
    const y = Math.floor(((1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2) * size);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        tiles.set(`${x + dx}/${y + dy}`, { x: x + dx, y: y + dy, z: zoom });
      }
    }
  };

  let travelled = 0;
  let previous = route[closest];
  add(previous);
  for (let index = closest + 1; index < route.length && travelled < meters; index += 1) {
    const next = route[index];
    const length = distance(previous, next);
    for (let step = SAMPLE_METERS; step < length && travelled + step <= meters; step += SAMPLE_METERS) {
      const fraction = step / length;
      add({
        lat: previous.lat + (next.lat - previous.lat) * fraction,
        lng: previous.lng + (next.lng - previous.lng) * fraction,
      });
    }
    travelled += length;
    if (travelled <= meters) add(next);
    previous = next;
  }
  return [...tiles.values()];
}
