import type { MapPoint } from './map.models';
import { distanceMeters, mixPoints } from './map-geometry';

const SAMPLE_METERS = 100;

export type MapTile = { x: number; y: number; z: number };

/** Map tiles around a road, to have them in the browser before the camera arrives. */
export function tilesAlong(path: readonly MapPoint[], zoom: number): MapTile[] {
  const tiles = new Map<string, MapTile>();
  const size = 2 ** zoom;
  const add = (point: MapPoint): void => {
    const latitude = (point.lat * Math.PI) / 180;
    const x = Math.floor(((point.lng + 180) / 360) * size);
    const y = Math.floor(((1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2) * size);
    for (let dx = -1; dx <= 1; dx += 1)
      for (let dy = -1; dy <= 1; dy += 1)
        tiles.set(`${x + dx}/${y + dy}`, { x: x + dx, y: y + dy, z: zoom });
  };
  path.forEach((point, index) => {
    const previous = path[index - 1];
    if (previous) {
      const length = distanceMeters(previous, point);
      for (let step = SAMPLE_METERS; step < length; step += SAMPLE_METERS)
        add(mixPoints(previous, point, step / length));
    }
    add(point);
  });
  return [...tiles.values()];
}
