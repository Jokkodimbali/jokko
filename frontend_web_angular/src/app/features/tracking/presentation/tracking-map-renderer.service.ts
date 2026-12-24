import { Injectable, inject, signal, type OnDestroy } from '@angular/core';
import { MapAdaptersService } from '../../../shared/maps/map-adapters.service';
import { turnBy } from '../../../shared/maps/map-geometry';
import type { MapPoint } from '../../../shared/maps/map.models';
import type { MapAnchor, MapMarker, MapSurface } from '../../../shared/maps/map-surface';
import { addZoomButtons, type MapZoomButtons } from '../../../shared/maps/map-zoom-buttons';
import { RouteLayer, samePath } from './route-layer';
import { RoutePath, type RoutePlace } from './route-path';
import { TrackingCamera, turnTowards } from './tracking-camera';
import type { TrackingMapRenderState } from './tracking-map.models';
import { drawDestination, drawTraveler, type TravelerDrawing } from './tracking-marker-content';
import { VehicleHeading } from './vehicle-heading';
import {
  MAX_ROAD_DISTANCE_METERS,
  STANDING_SPEED_KMH,
  VehicleMotion,
  type VehicleFrame,
} from './vehicle-motion';

const DAKAR: MapPoint = { lat: 14.7167, lng: -17.4677 };
const FIRST_ZOOM = 15;
/** Height of the instructions shown over the map of a driver. */
const BANNER_PIXELS = 80;
/** Road loaded before the vehicle gets there. */
const PREPARED = { meters: 700, fromKmh: 15 };
/** A GPS error usually stays within this share of its announced accuracy. */
const ROAD_TOLERANCE = { min: 12, share: 0.9, unknownAccuracy: 20 };
/** Vaguer than this, a position away from the road is not believed at once. */
const VAGUE_METERS = 45;
const MAX_VAGUE_FIXES = 3;

/** A marker whose content is drawn again only when what it shows changes. */
class DrawnMarker<Drawing extends { content: HTMLElement; anchor: MapAnchor }> {
  drawing: Drawing | null = null;
  private marker: MapMarker | null = null;
  private key = '';

  constructor(
    private readonly surface: MapSurface,
    private readonly zIndex: number,
  ) {}

  /** Returns true when the content is new. */
  show(position: MapPoint, key: string, draw: () => Drawing): boolean {
    if (this.marker && key === this.key) {
      this.marker.setPosition(position);
      return false;
    }
    this.key = key;
    const { content, anchor } = (this.drawing = draw());
    if (this.marker) {
      this.marker.setContent(content, anchor);
      this.marker.setPosition(position);
    } else {
      this.marker = this.surface.addMarker({ position, content, anchor, zIndex: this.zIndex });
    }
    return true;
  }

  move(position: MapPoint): void {
    this.marker?.setPosition(position);
  }

  remove(): void {
    this.marker?.remove();
    this.marker = null;
    this.drawing = null;
  }
}

type OpenMap = {
  surface: MapSurface;
  route: RouteLayer;
  buttons: MapZoomButtons;
  destination: DrawnMarker<ReturnType<typeof drawDestination>>;
  vehicle: DrawnMarker<TravelerDrawing>;
};

/**
 * Draws a trip on a map: the vehicle on its road, what is left to drive, the
 * destination and the view. It only knows `MapSurface`, so a trip looks and moves
 * the same with every map provider.
 */
@Injectable()
export class TrackingMapRendererService implements OnDestroy {
  private readonly adapters = inject(MapAdaptersService);
  private readonly motion = new VehicleMotion();
  private readonly heading = new VehicleHeading();
  private readonly camera = new TrackingCamera();
  /** FREE while someone looks elsewhere: `recenterNavigationCamera` ends it. */
  readonly cameraMode = this.camera.mode.asReadonly();
  /** The map could not open, or its provider stopped serving it (key refused…). */
  readonly unavailable = signal(false);

  private host: HTMLElement | null = null;
  private opening: Promise<void> | null = null;
  private map: OpenMap | null = null;
  private satellite = false;

  private state: TrackingMapRenderState | null = null;
  private itinerary: readonly MapPoint[] = [];
  private path: RoutePath | null = null;
  /** Last place of the vehicle on the itinerary, null before it is reached. */
  private progress: number | null = null;
  private onRoad = false;
  private vague: { fixes: number; at: number | null } = { fixes: 0, at: null };

  /** Direction of the vehicle as drawn, null while unknown. */
  private angle: number | null = null;
  private frame: number | null = null;
  private drawnAt: number | null = null;

  /** Tells through `unavailable` that the map cannot open; the next call tries again. */
  initializeRouteMap(
    host: HTMLElement,
    satellite: boolean,
    onRouteSelected: (id: string) => void,
    initialCenter: MapPoint = DAKAR,
  ): Promise<void> {
    if (this.opening && this.host === host) return this.opening;
    this.destroyRouteMap();
    this.host = host;
    this.satellite = satellite;
    return (this.opening = this.open(host, onRouteSelected, initialCenter));
  }

  render(state: TrackingMapRenderState): void {
    this.state = state;
    const now = performance.now();
    this.followItinerary(state);
    this.followVehicle(state, now);
    this.showState();
    this.draw(now);
  }

  supportsSatellite(): boolean {
    return this.map?.surface.abilities.satellite ?? false;
  }

  setSatellite(enabled: boolean): void {
    this.satellite = enabled;
    this.map?.surface.setSatellite(enabled);
  }

  /** The whole trip from above, or the view of the driver. */
  setTopView(enabled: boolean): void {
    this.camera.setTopView(enabled);
    this.wake();
  }

  setCompassHeading(degrees: number): void {
    if (!Number.isFinite(degrees)) return;
    this.heading.compass = degrees;
    this.wake();
  }

  recenterNavigationCamera(): void {
    this.camera.recenter();
    this.wake();
  }

  /** Another trip starts: the vehicle does not come from the last one. */
  resetTravelerMarker(): void {
    this.forgetVehicle();
    this.camera.recenter();
  }

  resetRoute(): void {
    this.map?.route.clear();
    this.itinerary = [];
    this.path = null;
    this.progress = null;
    this.onRoad = false;
  }

  /** Closes the map; the trip goes on, and shows again on the next map. */
  destroyRouteMap(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.drawnAt = null;
    this.map?.buttons.remove();
    this.map?.surface.close();
    this.map = null;
    this.host = null;
    this.opening = null;
    this.camera.reset();
  }

  ngOnDestroy(): void {
    this.destroyRouteMap();
  }

  private async open(
    host: HTMLElement,
    onRouteSelected: (id: string) => void,
    focus: MapPoint,
  ): Promise<void> {
    // The page may leave, or ask for another map, before this one is ready.
    const isWanted = (): boolean => this.host === host && this.opening === opening;
    await Promise.resolve();
    const { opening } = this;
    let surface: MapSurface;
    try {
      const adapter = await this.adapters.current();
      surface = await adapter.open(host, {
        camera: { focus, zoom: FIRST_ZOOM },
        satellite: this.satellite,
        events: {
          gesture: () => this.camera.release(),
          zoom: (zoom) => this.fitDrawingsTo(zoom),
          change: () => {
            this.camera.refresh();
            this.wake();
          },
          failure: () => this.unavailable.set(true),
        },
      });
    } catch {
      if (!isWanted()) return;
      this.host = null;
      this.opening = null;
      this.unavailable.set(true);
      return;
    }
    if (!isWanted()) {
      surface.close();
      return;
    }
    this.unavailable.set(false);
    this.map = {
      surface,
      route: new RouteLayer(surface, onRouteSelected),
      buttons: addZoomButtons(host, (step) => {
        this.camera.zoomBy(surface, step);
        this.wake();
      }),
      destination: new DrawnMarker(surface, 2),
      vehicle: new DrawnMarker(surface, 3),
    };
    this.fitDrawingsTo(surface.camera().zoom);
    if (!this.state) return;
    this.showState();
    this.draw(performance.now());
  }

  private followItinerary(state: TrackingMapRenderState): void {
    const points = state.routes.find(({ selected }) => selected)?.coordinates ?? [];
    if (samePath(points, this.itinerary)) return;
    this.itinerary = points;
    this.path = points.length > 1 ? new RoutePath(points) : null;
    this.progress = null;
    this.onRoad = false;
  }

  private followVehicle(state: TrackingMapRenderState, now: number): void {
    const { provider: position } = state;
    if (!position) {
      this.forgetVehicle();
      return;
    }
    this.heading.observe(position, state.speedKmh ?? null);
    if (state.arrived) {
      this.onRoad = false;
      this.motion.place(position, null);
      return;
    }
    const place = this.placeOnRoad(state, position);
    if (!place && this.isTooVague(state)) return;
    this.onRoad = !!place;
    if (place) {
      this.progress = place.progress;
      this.vague.fixes = 0;
    }
    this.motion.accept(
      {
        at: state.positionTimestampMs ?? null,
        position: place ? this.path!.pointAt(place.progress) : position,
        progress: place?.progress ?? null,
        speedKmh: state.speedKmh ?? 0,
        heading: this.heading.movement ?? state.headingDegrees,
        predict: state.routeMatchMode !== 'REROUTING',
      },
      this.path,
      now,
    );
  }

  /**
   * A GPS is a few metres off: on the itinerary, the vehicle is drawn on the road.
   * Farther than the error allows, or when it crosses it, where it really is.
   */
  private placeOnRoad(state: TrackingMapRenderState, position: MapPoint): RoutePlace | null {
    if (!this.path || !isMatched(state)) return null;
    const place = this.path.project(position, this.progress);
    const { min, share, unknownAccuracy } = ROAD_TOLERANCE;
    const tolerance = Math.max(
      min,
      Math.min(MAX_ROAD_DISTANCE_METERS, (state.accuracyMeters ?? unknownAccuracy) * share),
    );
    if (!place || place.distance > tolerance) return null;
    const road = this.path.headingAt(place.progress);
    const way = this.heading.movement;
    const isMoving = (state.speedKmh ?? 0) >= STANDING_SPEED_KMH;
    if (isMoving && place.distance > 6 && road !== null && way !== null) {
      // Doubled angles compare directions without their sense: 65° apart is a crossing.
      if (Math.abs(turnBy(road * 2, way * 2)) > 130) return null;
    }
    return place;
  }

  /** A few vague positions beside the road do not take the vehicle off it. */
  private isTooVague(state: TrackingMapRenderState): boolean {
    if (!this.onRoad || !isMatched(state) || (state.accuracyMeters ?? 0) <= VAGUE_METERS)
      return false;
    const at = state.positionTimestampMs ?? null;
    if (!this.vague.fixes || at === null || at !== this.vague.at) {
      this.vague = { fixes: this.vague.fixes + 1, at };
    }
    return this.vague.fixes <= MAX_VAGUE_FIXES;
  }

  private forgetVehicle(): void {
    this.motion.reset();
    this.heading.reset();
    this.progress = null;
    this.onRoad = false;
    this.angle = null;
  }

  /** Puts on the map everything that does not move between two states. */
  private showState(): void {
    const { map, state } = this;
    if (!map || !state) return;
    map.route.show({
      routes: state.routes,
      path: this.path,
      destination: state.destination,
      alternatives: state.showAlternativeRoutes !== false,
      maneuvers: state.showManeuverMarkers === true,
    });
    if (state.destination) {
      const { destinationMarker } = state;
      map.destination.show(state.destination, JSON.stringify(destinationMarker), () =>
        drawDestination(destinationMarker),
      );
    } else map.destination.remove();

    const vehicle = this.motion.at(performance.now());
    if (vehicle) {
      const { travelerMarker } = state;
      const isCalculating = travelerMarker.kind === 'navigation' && state.routeCalculating === true;
      const isNew = map.vehicle.show(
        vehicle.position,
        JSON.stringify([travelerMarker, isCalculating]),
        () => drawTraveler(travelerMarker, isCalculating),
      );
      if (isNew) this.fitDrawingsTo(map.surface.camera().zoom);
    } else map.vehicle.remove();

    const isDriver = isDriving(state);
    map.buttons.lower(isDriver ? BANNER_PIXELS : 0);
    if (
      isDriver &&
      this.path &&
      this.progress !== null &&
      (state.speedKmh ?? 0) >= PREPARED.fromKmh
    )
      map.surface.prepare?.(
        this.path.after(this.progress, PREPARED.meters),
        map.surface.camera().zoom,
      );
    this.camera.review();
  }

  /** Sizes that depend on the zoom: the vehicle never hides the road. */
  private fitDrawingsTo(zoom: number): void {
    if (!this.map) return;
    this.map.vehicle.drawing?.scale(Math.max(0.55, Math.min(1.15, 1 + (zoom - 17) * 0.12)));
    this.map.route.setZoom(zoom);
    this.wake();
  }

  private wake(): void {
    if (this.frame !== null || !this.map || !this.state) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = null;
      this.draw(now);
    });
  }

  /** One image of the trip; asks for the next one while something moves. */
  private draw(now: number): void {
    const { map, state } = this;
    if (!map || !state) return;
    const elapsed = this.drawnAt === null ? 0 : Math.max(0, Math.min(100, now - this.drawnAt));
    const vehicle = this.motion.at(now);
    const isTurning = vehicle ? this.turnVehicle(state, vehicle, elapsed) : false;
    if (vehicle) {
      map.vehicle.move(vehicle.position);
      map.route.advance(
        vehicle.position,
        vehicle.progress ?? this.progress,
        isMatched(state) && !state.arrived,
      );
    }
    const isViewMoving = this.camera.draw(
      map.surface,
      {
        driver: isDriving(state),
        arrived: state.arrived,
        destination: state.destination,
        vehicle: vehicle?.position ?? null,
        heading: this.angle,
        speedKmh: state.speedKmh ?? 0,
        accuracyMeters: state.accuracyMeters ?? null,
        maneuverMeters: map.route.nextManeuver(vehicle?.progress ?? 0),
        rest: () => this.path?.after(vehicle?.progress ?? this.progress ?? 0) ?? [],
      },
      now,
      elapsed,
    );
    map.vehicle.drawing?.turn(
      this.angle === null ? null : turnBy(0, this.angle - this.camera.bearing),
    );
    const isMoving = !!vehicle?.moving || isTurning || isViewMoving;
    this.drawnAt = isMoving ? now : null;
    if (isMoving) this.wake();
  }

  /** Returns true while the vehicle is still turning. */
  private turnVehicle(
    state: TrackingMapRenderState,
    { position, progress }: VehicleFrame,
    elapsed: number,
  ): boolean {
    const { path } = this;
    const road = path && this.onRoad && progress !== null ? path.headingAt(progress) : null;
    const known = { speedKmh: state.speedKmh ?? null, gps: state.headingDegrees, road };
    // Before leaving, the vehicle faces the road that waits for it.
    const aim = this.heading.aim(known) ?? this.nearestRoadHeading(position);
    if (aim === null) return false;
    this.angle = this.angle === null ? aim : turnTowards(this.angle, aim, elapsed);
    return this.angle !== aim;
  }

  private nearestRoadHeading(position: MapPoint): number | null {
    const place = this.path?.project(position);
    if (!place || place.distance > MAX_ROAD_DISTANCE_METERS) return null;
    return this.path!.headingAt(place.progress);
  }
}

function isMatched(state: TrackingMapRenderState): boolean {
  return (state.routeMatchMode ?? 'MATCHED') === 'MATCHED';
}

function isDriving(state: TrackingMapRenderState): boolean {
  return (state.driverView ?? state.travelerMarker.kind === 'navigation') && !state.arrived;
}
