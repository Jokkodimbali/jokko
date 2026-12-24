import type { MapPoint } from '../../../shared/maps/map.models';
import {
  bearingDegrees,
  distanceMeters,
  normalizeDegrees,
} from '../../../shared/maps/map-geometry';
import { isWrongWay } from './route-path';
import { STANDING_SPEED_KMH } from './vehicle-motion';

/** Below this distance, the direction between two positions is only GPS noise. */
const MOVEMENT_METERS = 5;
/** Share of the past kept at each step: errors cancel out, a turn still shows at once. */
const MEMORY = 0.3;

/** Which way a vehicle faces, from everything that may know. */
export class VehicleHeading {
  /** Where the phone points, null until it tells. */
  compass: number | null = null;
  /** Direction of the last real movements. */
  movement: number | null = null;
  private from: MapPoint | null = null;
  private trail = { north: 0, east: 0 };

  /** `speedKmh` is null when the phone does not measure it. */
  observe(position: MapPoint, speedKmh: number | null): void {
    // Positions wander around a vehicle that waits.
    if (speedKmh !== null && speedKmh < STANDING_SPEED_KMH && this.from) return;
    if (this.from) {
      const meters = distanceMeters(this.from, position);
      const bearing = bearingDegrees(this.from, position);
      if (meters < MOVEMENT_METERS || bearing === null) return;
      const way = (bearing * Math.PI) / 180;
      const north = this.trail.north * MEMORY + meters * Math.cos(way);
      const east = this.trail.east * MEMORY + meters * Math.sin(way);
      this.trail = { north, east };
      this.movement = normalizeDegrees((Math.atan2(east, north) * 180) / Math.PI);
    }
    this.from = position;
  }

  /** `road` is the direction of the road the vehicle follows, null away from it. */
  aim(known: { speedKmh: number | null; gps: number | null; road: number | null }): number | null {
    const { speedKmh, gps, road } = known;
    const standing = speedKmh !== null && speedKmh < STANDING_SPEED_KMH;
    // At a red light the road is sure, and metal around the phone fools the compass.
    const settled = road !== null && this.movement !== null;
    if (standing && this.compass !== null && !settled) return this.compass;
    const moved = this.movement ?? gps;
    if (road === null) return moved;
    return moved !== null && isWrongWay(road, moved) ? moved : road;
  }

  reset(): void {
    this.movement = null;
    this.from = null;
    this.trail = { north: 0, east: 0 };
  }
}
