import type { MapAbilities } from '../../../shared/maps/map-surface';
import { metersPerPixel, type MapSize } from '../../../shared/maps/map-geometry';

/** From standing still to full speed, and what a manoeuvre adds. */
const ZOOM = { standing: 19.7, fast: 17.6, fastKmh: 130, maneuver: 0.2 };
const TILT = { standing: 67, fast: 64, fastKmh: 100, maneuver: -3 };
const AHEAD_METERS = { standing: 14, fast: 145, fastKmh: 130 };
const MANEUVER_METERS = { near: 35, far: 180 };
/** A map made of images is only sharp at whole levels: one for town, one for the road. */
const IMAGE_ZOOM = { town: 17, road: 16 };
const IMAGE_AHEAD = 0.07;
/** The vehicle never goes lower than this below the middle of the screen. */
const LOWEST_PLACE = 0.3;

export type DriverCameraInput = {
  speedKmh: number;
  accuracyMeters: number | null;
  /** Metres to the next manoeuvre, null without one. */
  maneuverMeters: number | null;
  latitude: number;
  size: MapSize;
  abilities: MapAbilities;
  /** Zoom chosen with the buttons, null when nobody did. */
  chosenZoom: number | null;
  /** Driving on a road rather than in town. */
  wide: boolean;
};

export type DriverCamera = {
  zoom: number;
  tilt: number;
  /** Metres of road shown ahead of the vehicle. */
  ahead: number;
};

/** What the person driving sees, whatever draws the map. */
export function driverCamera(input: DriverCameraInput): DriverCamera {
  const { abilities, size, speedKmh, latitude } = input;
  if (!abilities.smoothZoom) {
    const zoom = input.chosenZoom ?? (input.wide ? IMAGE_ZOOM.road : IMAGE_ZOOM.town);
    return { zoom, tilt: 0, ahead: size.height * IMAGE_AHEAD * metersPerPixel(latitude, zoom) };
  }
  const maneuver = closeness(input.maneuverMeters);
  const zoom = input.chosenZoom ?? atSpeed(ZOOM, speedKmh) + maneuver * ZOOM.maneuver;
  const tilt = abilities.tilt ? atSpeed(TILT, speedKmh) + maneuver * TILT.maneuver : 0;
  const lowest =
    (size.height * LOWEST_PLACE * metersPerPixel(latitude, zoom)) /
    Math.cos((tilt * Math.PI) / 180);
  const wanted =
    atSpeed(AHEAD_METERS, speedKmh) * trust(input.accuracyMeters) * roomAhead(input.size);
  return { zoom, tilt, ahead: Math.min(wanted, lowest) };
}

function atSpeed(
  { standing, fast, fastKmh }: { standing: number; fast: number; fastKmh: number },
  speedKmh: number,
): number {
  return standing + (fast - standing) * smoothstep(speedKmh / fastKmh);
}

/** 1 at a manoeuvre, 0 far from it. */
function closeness(meters: number | null): number {
  const { near, far } = MANEUVER_METERS;
  return meters === null ? 0 : 1 - smoothstep((meters - near) / (far - near));
}

/** A vague position moves: looking far ahead would shake the view. */
function trust(accuracyMeters: number | null): number {
  const accuracy = accuracyMeters ?? 50;
  return accuracy <= 25 ? 1 : accuracy <= 50 ? 0.78 : accuracy <= 100 ? 0.55 : 0.3;
}

function roomAhead({ width, height }: MapSize): number {
  if (height < 560) return 0.82;
  return height / width >= 1.65 ? 1.08 : 1;
}

function smoothstep(value: number): number {
  const inside = Math.max(0, Math.min(1, value));
  return inside * inside * (3 - 2 * inside);
}
