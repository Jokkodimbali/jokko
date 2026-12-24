import { signal } from '@angular/core';
import type { MapPoint } from '../../../shared/maps/map.models';
import {
  angleGap,
  cameraForPoints,
  distanceMeters,
  mixPoints,
  normalizeDegrees,
  offsetPoint,
  screenPoint,
  turnBy,
  type MapPadding,
  type MapSize,
} from '../../../shared/maps/map-geometry';
import type { MapCamera, MapSurface } from '../../../shared/maps/map-surface';
import { driverCamera, type DriverCamera } from './driver-camera';
import type { NavigationCameraMode } from './tracking-map.models';

const VIEW_CHANGE_MS = 600;
/** Zoom and tilt follow the speed without haste. */
const EASE_MS = 600;
/** Time to close most of a turn: short enough for a crossroads, too long for a tremor. */
const TURN_MS = 130;
/** Below this gap the map does not turn: a whole map that shivers is unreadable. */
const TURN_FROM_DEGREES = 3;
/** On images, more road is shown above the first speed, until below the second. */
const WIDE_VIEW_KMH = { above: 45, below: 35 };
const CHOSEN_MIN_ZOOM = 12;
const FRAME_MAX_ZOOM = 17;
const FRAME_MARGIN = 24;
/** At the arrival: the street of the destination, and the vehicle when it waits near it. */
const STREET = { meters: 55, vehicleWithin: 250 };

export type CameraScene = {
  /** The viewer is the one driving, and has not arrived. */
  driver: boolean;
  arrived: boolean;
  destination: MapPoint | null;
  /** Position and heading as they are drawn. */
  vehicle: MapPoint | null;
  heading: number | null;
  speedKmh: number;
  accuracyMeters: number | null;
  maneuverMeters: number | null;
  /** What is left to drive. */
  rest: () => readonly MapPoint[];
};

/** Moves an angle towards another by the shortest way; exactly there when close. */
export function turnTowards(from: number, to: number, elapsed: number): number {
  const gap = turnBy(from, to);
  if (Math.abs(gap) < 0.3) return to;
  return normalizeDegrees(from + gap * (1 - Math.exp(-elapsed / TURN_MS)));
}

/**
 * Where the map looks: over the shoulder of the driver, at what is left of the
 * trip, or wherever a hand left it. It adapts to what the map can do and never
 * knows who draws it.
 */
export class TrackingCamera {
  readonly mode = signal<NavigationCameraMode>('FOLLOWING');
  /** Direction at the top of the screen, as shown. */
  bearing = 0;
  private topView = false;
  private free = false;
  private placed = false;
  /** Zoom chosen with the buttons while following the vehicle. */
  private chosenZoom: number | null = null;
  private wide = false;
  /** The driver's view, eased from one speed to the next. */
  private view: DriverCamera | null = null;
  private course = 0;
  private turning = false;
  /** The part of the ground framed from above, and the size it was framed for. */
  private frame: { camera: MapCamera; size: MapSize } | null = null;
  private reviewing = true;
  private change: { from: MapCamera; startedAt: number } | null = null;
  private shown: MapCamera | null = null;

  setTopView(enabled: boolean): void {
    if (this.topView === enabled) return;
    this.topView = enabled;
    this.recenter();
  }

  /** Goes back to the vehicle, or to the whole trip from above. */
  recenter(): void {
    this.free = false;
    this.chosenZoom = null;
    this.frame = null;
  }

  /** Someone holds the map: it is theirs until they give it back. */
  release(): void {
    if (!this.placed) return;
    this.free = true;
    this.change = null;
    this.mode.set('FREE');
  }

  zoomBy(surface: MapSurface, step: number): void {
    if (this.mode() === 'FOLLOWING' && this.view) {
      const zoom = (this.chosenZoom ?? this.view.zoom) + step;
      this.chosenZoom = Math.max(CHOSEN_MIN_ZOOM, Math.min(surface.abilities.maxZoom, zoom));
      return;
    }
    this.release();
    surface.zoomBy(step);
  }

  /** The trip changed: what is framed may no longer suit it. */
  review(): void {
    this.reviewing = true;
  }

  /** The map changed under the camera: everything has to be placed again. */
  refresh(): void {
    this.reviewing = true;
    this.shown = null;
  }

  reset(): void {
    this.recenter();
    this.placed = false;
    this.change = null;
    this.shown = null;
    this.view = null;
    this.bearing = 0;
  }

  /** Returns true while the view is still moving. */
  draw(surface: MapSurface, scene: CameraScene, now: number, elapsed: number): boolean {
    const size = surface.size();
    if (!size.width || !size.height) return false;
    const mode = this.modeFor(scene);
    if (mode !== this.mode() || !this.placed) {
      this.mode.set(mode);
      this.view = null;
      this.frame = null;
      this.startChange(surface, now);
    }
    if (mode === 'FREE') return false;

    let easing = false;
    let target: MapCamera;
    if (mode === 'FOLLOWING') {
      easing = this.follow(surface, scene, size, elapsed);
      target = this.followingCamera(surface, scene.vehicle!);
    } else {
      if (this.isFrameStale(scene, size, mode)) {
        const points = pointsOf(scene, mode);
        if (!points.length) return false;
        const camera = fit(points, size, !surface.abilities.smoothZoom);
        if (this.frame) this.startChange(surface, now);
        this.frame = { camera, size };
      }
      target = this.frame!.camera;
    }
    this.placed = true;
    this.show(surface, this.onTheWay(surface, target, now));
    return easing || this.change !== null;
  }

  private modeFor(scene: CameraScene): NavigationCameraMode {
    if (this.free) return 'FREE';
    if (scene.arrived && scene.destination) return 'ARRIVAL';
    return scene.driver && scene.vehicle && !this.topView ? 'FOLLOWING' : 'OVERVIEW';
  }

  private startChange(surface: MapSurface, now: number): void {
    if (!this.placed) return;
    const from = surface.camera();
    this.change = { from, startedAt: now };
    this.shown = from;
  }

  /** Between the last view and the new one, for a short while. */
  private onTheWay(surface: MapSurface, to: MapCamera, now: number): MapCamera {
    if (!this.change) return to;
    const { from, startedAt } = this.change;
    const done = Math.max(0, Math.min(1, (now - startedAt) / VIEW_CHANGE_MS));
    if (done === 1) {
      this.change = null;
      return to;
    }
    const part = done * done * (3 - 2 * done);
    const mix = (a = 0, b = 0): number => a + (b - a) * part;
    const turned = from.bearing !== undefined || to.bearing !== undefined;
    const bearing = turned && {
      bearing: normalizeDegrees(
        (from.bearing ?? 0) + turnBy(from.bearing ?? 0, to.bearing ?? 0) * part,
      ),
    };
    // A map of images animates its own zoom, and the way there with it.
    if (!surface.abilities.smoothZoom && from.zoom !== to.zoom) return { ...to, ...bearing };
    return {
      focus: mixPoints(from.focus, to.focus, part),
      zoom: mix(from.zoom, to.zoom),
      ahead: mix(from.ahead, to.ahead),
      tilt: mix(from.tilt, to.tilt),
      ...bearing,
    };
  }

  private show(surface: MapSurface, camera: MapCamera): void {
    this.bearing = camera.bearing ?? 0;
    const before = this.shown;
    if (before && sameCamera(before, camera)) return;
    this.shown = camera;
    const ownZoom = !surface.abilities.smoothZoom && !!before && before.zoom !== camera.zoom;
    surface.setCamera(camera, ownZoom);
  }

  /** Returns true while zoom, tilt or direction are still changing. */
  private follow(surface: MapSurface, scene: CameraScene, size: MapSize, elapsed: number): boolean {
    const { above, below } = WIDE_VIEW_KMH;
    this.wide = scene.speedKmh >= (this.wide ? below : above);
    const wanted = driverCamera({
      speedKmh: scene.speedKmh,
      accuracyMeters: scene.accuracyMeters,
      maneuverMeters: scene.maneuverMeters,
      latitude: scene.vehicle!.lat,
      size,
      abilities: surface.abilities,
      chosenZoom: this.chosenZoom,
      wide: this.wide,
    });
    if (!this.view) {
      this.view = wanted;
      this.course = scene.heading ?? 0;
      this.turning = false;
      return false;
    }
    this.view = surface.abilities.smoothZoom ? ease(this.view, wanted, elapsed) : wanted;
    return this.turn(scene.heading, elapsed) || this.view !== wanted;
  }

  private turn(heading: number | null, elapsed: number): boolean {
    if (heading === null) return false;
    this.turning ||= angleGap(this.course, heading) >= TURN_FROM_DEGREES;
    if (!this.turning) return false;
    this.course = turnTowards(this.course, heading, elapsed);
    this.turning = this.course !== heading;
    return this.turning;
  }

  private followingCamera(surface: MapSurface, focus: MapPoint): MapCamera {
    const { zoom, tilt, ahead } = this.view!;
    // With the north always at the top, no side of the screen is ahead.
    if (!surface.abilities.rotation) return { focus, zoom };
    return { focus, zoom, tilt, ahead, bearing: this.course };
  }

  /** The frame moves as rarely as possible: it is easier to follow a vehicle on a still map. */
  private isFrameStale(scene: CameraScene, size: MapSize, mode: NavigationCameraMode): boolean {
    const frame = this.frame;
    if (!frame || frame.size.width !== size.width || frame.size.height !== size.height) return true;
    const isOutside = (point: MapPoint): boolean => {
      const { x, y } = screenPoint(point, frame.camera, size);
      const margin = Math.min(FRAME_MARGIN, size.width / 10, size.height / 10);
      return x < margin || y < margin || x > size.width - margin || y > size.height - margin;
    };
    const vehicle = vehicleToFrame(scene, mode);
    if (vehicle && isOutside(vehicle)) return true;
    if (!this.reviewing) return false;
    this.reviewing = false;
    const points = pointsOf(scene, mode);
    return (
      points.some(isOutside) || (!!points.length && fit(points, size).zoom >= frame.camera.zoom + 1)
    );
  }
}

function fit(points: readonly MapPoint[], size: MapSize, wholeZoom = false): MapCamera {
  return cameraForPoints(points, size, paddingFor(size), { maxZoom: FRAME_MAX_ZOOM, wholeZoom });
}

function pointsOf(scene: CameraScene, mode: NavigationCameraMode): MapPoint[] {
  const { destination } = scene;
  const others =
    mode === 'ARRIVAL' && destination
      ? [0, 90, 180, 270].map((side) => offsetPoint(destination, side, STREET.meters))
      : [destination, ...scene.rest()];
  return [vehicleToFrame(scene, mode), ...others].filter((point) => point !== null);
}

/** An arrival may be declared from far away: the destination matters more then. */
function vehicleToFrame(
  { vehicle, destination }: CameraScene,
  mode: NavigationCameraMode,
): MapPoint | null {
  const isFar =
    mode === 'ARRIVAL' &&
    vehicle &&
    destination &&
    distanceMeters(vehicle, destination) > STREET.vehicleWithin;
  return isFar ? null : vehicle;
}

/** Room for the buttons on the left, and for the bubbles above the markers. */
function paddingFor({ width, height }: MapSize): MapPadding {
  const vertical = Math.min(120, height * 0.24);
  return {
    left: Math.min(150, width * 0.4),
    right: Math.min(100, width * 0.22),
    top: vertical,
    bottom: vertical,
  };
}

/** Returns `to` itself once it is reached. */
function ease(from: DriverCamera, to: DriverCamera, elapsed: number): DriverCamera {
  const left = Math.exp(-elapsed / EASE_MS);
  const eased = {
    zoom: to.zoom + (from.zoom - to.zoom) * left,
    tilt: to.tilt + (from.tilt - to.tilt) * left,
    ahead: to.ahead + (from.ahead - to.ahead) * left,
  };
  const there =
    Math.abs(eased.zoom - to.zoom) < 0.003 &&
    Math.abs(eased.tilt - to.tilt) < 0.05 &&
    Math.abs(eased.ahead - to.ahead) < 0.05;
  return there ? to : eased;
}

function sameCamera(a: MapCamera, b: MapCamera): boolean {
  return (
    a.zoom === b.zoom &&
    a.bearing === b.bearing &&
    (a.ahead ?? 0) === (b.ahead ?? 0) &&
    (a.tilt ?? 0) === (b.tilt ?? 0) &&
    a.focus.lat === b.focus.lat &&
    a.focus.lng === b.focus.lng
  );
}
