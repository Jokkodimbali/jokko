import { geoapifyTileUrl } from '../../../shared/maps/geoapify-tiles';
import { Injectable, inject } from '@angular/core';
import type * as Leaflet from 'leaflet';
import { loadLeaflet } from '../../../shared/maps/leaflet-loader';
import { MapProviderService } from '../../../shared/maps/map-provider.service';
import type { MapPoint } from '../../../shared/maps/map.models';
import type { NavigationCameraMode, TrackingMapRenderState } from './tracking-map.models';
import type { TrackingMapRendererPort } from './tracking-map-renderer.port';
import { MERCHANT_MAP_IMAGES } from '../../../shared/maps/merchant-map-assets';
import { createNavigationArrowIcon } from './navigation-arrow-icon';
import {
  MAX_ROUTE_SNAP_METERS,
  distanceMeters,
  interpolateTrackingPosition,
  pointAlongRoute,
  projectOnRoute,
} from './tracking-route-interpolation';
import { TrackingMapRotor } from './tracking-map-rotor';
import { tilesAhead } from './route-tiles-ahead';

/** Below this the direction of travel is unknown: the compass says where one looks. */
const STANDING_SPEED_KMH = 3;
/** A moving traveller silent this long has lost the signal: tunnel, dead zone. */
const SILENCE_MS = 1_500;
/** Never guess a position further than this. */
const MAX_COASTING_MS = 30_000;
const TILES_AHEAD_METERS = 700;
/** Half of the stretch of road that gives the direction: bends turn smoothly. */
const BEND_METERS = 6;
/** Close view in town, wider at speed; the gap keeps the zoom from hesitating. */
const WIDE_VIEW_ABOVE_KMH = 45;
const CLOSE_VIEW_BELOW_KMH = 35;

function angleGap(a: number, b: number): number {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

@Injectable()
export class TrackingGeoapifyMapRendererService implements TrackingMapRendererPort {
  readonly supportsSatellite = false;
  private readonly provider = inject(MapProviderService);
  private leaflet: typeof Leaflet | null = null;
  private map: Leaflet.Map | null = null;
  private mapElement: HTMLElement | null = null;
  private initialization: Promise<void> | null = null;
  private generation = 0;
  private routes: Leaflet.Polyline[] = [];
  private maneuverMarkers: Leaflet.CircleMarker[] = [];
  private routeRenderKey = '';
  private traveler: Leaflet.Marker | null = null;
  private travelerRenderKey = '';
  private destination: Leaflet.Marker | null = null;
  private destinationRenderKey = '';
  private mode: NavigationCameraMode = 'FOLLOWING';
  private topView = false;
  private lastState: TrackingMapRenderState | null = null;
  private onRouteSelected: ((id: string) => void) | null = null;
  private headingDegrees = 0;
  /** Cumulative CSS angle, so a turn from 350° to 10° moves 20°, not 340°. */
  private rotationDegrees: number | null = null;
  private lastTravelerPoint: MapPoint | null = null;
  private movementHeading: number | null = null;
  private cameraUpdateInProgress = false;
  private lastOverviewKey = '';
  private lastMapSize = '';
  private travelerFrame: number | null = null;
  private travelerTarget: MapPoint | null = null;
  private lastTravelerSourceAt: number | null = null;
  private travelerMotionGeneration = 0;
  private travelerPredicted = false;
  private rotor: TrackingMapRotor | null = null;
  private compassHeading: number | null = null;
  private coastingTimer: ReturnType<typeof setTimeout> | null = null;
  private travelerSampleAt: number | null = null;
  private tileUrl = '';
  private readonly prefetchedTiles = new Set<string>();
  private routeProgress: number | null = null;
  /** Stretch already driven, dimmed over the itinerary. */
  private driven: Leaflet.Polyline | null = null;
  private drivenMeters = 0;
  private zoomAnimating = false;
  private heldPosition: MapPoint | null = null;
  private markerScale = 1;
  private wideView = false;
  /** Zoom chosen with the buttons while the camera keeps following. */
  private chosenZoom: number | null = null;

  async initializeRouteMap(
    element: HTMLElement,
    _satellite: boolean,
    onRouteSelected: (id: string) => void,
    initialCenter?: MapPoint,
  ): Promise<void> {
    if (this.map && this.mapElement === element) return;
    if (this.initialization && this.mapElement === element) return this.initialization;
    this.destroyRouteMap();
    this.mapElement = element;
    const generation = this.generation;
    const initialization = this.createRouteMap(element, onRouteSelected, initialCenter, generation);
    this.initialization = initialization;
    try {
      await initialization;
    } finally {
      if (this.initialization === initialization) this.initialization = null;
    }
  }

  private async createRouteMap(
    element: HTMLElement,
    onRouteSelected: (id: string) => void,
    initialCenter: MapPoint | undefined,
    generation: number,
  ): Promise<void> {
    const [config, leaflet] = await Promise.all([this.provider.config(), loadLeaflet()]);
    if (generation !== this.generation) return;
    if (!config.geoapifyBrowserApiKey) throw new Error('Clé navigateur Geoapify manquante.');
    this.leaflet = leaflet;
    this.onRouteSelected = onRouteSelected;
    const center = initialCenter ?? { lat: 14.7167, lng: -17.4677 };
    this.rotor = new TrackingMapRotor(element);
    this.map = this.leaflet
      .map(this.rotor.element, { zoomControl: false, attributionControl: false })
      .setView([center.lat, center.lng], 15);
    this.tileUrl = geoapifyTileUrl(config.geoapifyBrowserApiKey);
    this.leaflet
      .tileLayer(this.tileUrl, {
        maxZoom: 19,
        // Phones otherwise load tiles only once the map stops, which a driver's
        // never does; the margin also fills the corners while it turns.
        updateWhenIdle: false,
        keepBuffer: 4,
      })
      .addTo(this.map);
    this.rotor.attach(this.map, (step) => this.zoomBy(step));
    this.mode = this.topView ? 'OVERVIEW' : 'FOLLOWING';
    this.lastOverviewKey = '';
    this.lastMapSize = '';
    this.map.on('dragstart zoomstart', () => {
      if (this.cameraUpdateInProgress) return;
      this.mode = 'FREE';
      this.rotor?.faceNorth();
    });
    // While Leaflet animates a zoom, a marker moved with the old scale would fly
    // away from the road: hold it, and let Leaflet carry it.
    this.map.on('zoomanim', (event) => {
      this.zoomAnimating = true;
      this.scaleMarker(event.zoom);
    });
    this.map.on('zoomend', () => {
      this.zoomAnimating = false;
      this.scaleMarker(this.map?.getZoom() ?? 17);
      const held = this.heldPosition;
      if (!held) return;
      this.placeTraveler(held);
      // The view stood still during the zoom: catch up in the same frame.
      if (this.lastState && this.mode === 'FOLLOWING' && !this.topView)
        this.followTraveler(this.lastState, false, held);
    });
    this.scaleMarker(this.map.getZoom());
    setTimeout(() => this.map?.invalidateSize(), 0);
  }

  render(state: TrackingMapRenderState): void {
    this.lastState = state;
    const map = this.map;
    const leaflet = this.leaflet;
    if (!map || !leaflet) return;
    this.rotor?.refit();
    const mapSize = map.getSize();
    const sizeKey = `${mapSize.x}x${mapSize.y}`;
    if (sizeKey !== this.lastMapSize) {
      this.lastMapSize = sizeKey;
      map.invalidateSize({ pan: false });
      this.lastOverviewKey = '';
    }
    const routeKey = `${state.showManeuverMarkers === true}|${state.routes.map((route) => `${route.id}:${route.selected}:${route.coordinates.map((point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`).join(';')}:${route.navigationSteps?.map((step) => `${step.start?.lat},${step.start?.lng}:${step.instruction}`).join(';') ?? ''}`).join('|')}`;
    if (routeKey !== this.routeRenderKey) {
      this.resetRoute();
      this.routeRenderKey = routeKey;
      this.routes = state.routes.map((route) => {
        const line = leaflet
          .polyline(
            route.coordinates.map((point) => [point.lat, point.lng]),
            {
              color: route.selected ? '#8b572c' : '#86a3bf',
              weight: route.selected ? 7 : 4,
              opacity: route.selected ? 0.95 : 0.7,
            },
          )
          .addTo(map);
        line.on('click', () => this.onRouteSelected?.(route.id));
        return line;
      });
      this.driven = leaflet
        .polyline([], { color: '#cbbfb3', weight: 7, opacity: 1, interactive: false })
        .addTo(map);
      if (state.showManeuverMarkers) {
        const selected = state.routes.find((route) => route.selected);
        this.maneuverMarkers = (selected?.navigationSteps ?? [])
          .filter((step) => !!step.start)
          .slice(0, 12)
          .map((step) =>
            leaflet
              .circleMarker([step.start!.lat, step.start!.lng], {
                radius: 5,
                color: '#fff',
                weight: 2,
                fillColor: '#8b572c',
                fillOpacity: 1,
              })
              .bindTooltip(step.instruction)
              .addTo(map),
          );
      }
    }
    if (state.provider) {
      this.trackMovement(state.provider);
      const shown = this.shownPosition(state, state.provider);
      const marker = state.travelerMarker;
      const markerKey = `${marker.kind}|${marker.imageUrl}|${marker.initials}|${marker.name}|${marker.roleLabel}|${marker.badgeAccent}|${marker.kind === 'navigation' && state.routeCalculating === true}`;
      if (this.traveler) {
        this.moveTraveler(state);
        if (markerKey !== this.travelerRenderKey) {
          this.traveler.setIcon(this.travelerIcon(leaflet, state));
          this.rotationDegrees = null;
        }
      } else
        this.traveler = leaflet
          .marker([shown.lat, shown.lng], {
            icon: this.travelerIcon(leaflet, state),
            zIndexOffset: 1000,
          })
          .addTo(map);
      if (Number.isFinite(state.positionTimestampMs))
        this.lastTravelerSourceAt = state.positionTimestampMs!;
      this.travelerRenderKey = markerKey;
      const heading = this.travelerHeading(state);
      if (heading !== null) this.setHeading(heading);
      else this.drawHeading();
    } else this.resetTravelerMarker();
    if (state.destination) {
      const position: Leaflet.LatLngExpression = [state.destination.lat, state.destination.lng];
      const marker = state.destinationMarker;
      const person = marker.person;
      const markerKey = `${marker.title}|${marker.subtitle}|${marker.etaLabel}|${marker.accent}|${person?.imageUrl}|${person?.initials}|${person?.label}|${person?.icon}`;
      if (this.destination) {
        this.destination.setLatLng(position);
        if (markerKey !== this.destinationRenderKey)
          this.destination.setIcon(this.destinationIcon(leaflet, state));
      } else
        this.destination = leaflet
          .marker(position, { icon: this.destinationIcon(leaflet, state), zIndexOffset: 500 })
          .addTo(map);
      this.destinationRenderKey = markerKey;
    } else {
      this.destination?.remove();
      this.destination = null;
      this.destinationRenderKey = '';
    }
    this.updateCamera(state);
    if ((state.driverView ?? state.travelerMarker.kind === 'navigation') && !state.arrived) {
      this.prefetchTiles(state);
    }
  }

  setSatellite(_enabled: boolean): void {
    /* Geoapify raster styles do not provide Google's satellite layer. */
  }
  setTopView(enabled: boolean): void {
    if (this.topView === enabled) return;
    this.topView = enabled;
    this.mode = enabled ? 'OVERVIEW' : 'RECENTERING';
    this.lastOverviewKey = '';
    if (enabled) {
      if (this.lastState) this.fitToRoute(this.lastState);
    } else {
      this.recenterNavigationCamera();
    }
  }
  setHeading(degrees: number): void {
    if (!Number.isFinite(degrees)) return;
    this.headingDegrees = ((degrees % 360) + 360) % 360;
    const previous = this.rotationDegrees;
    this.rotationDegrees =
      previous === null
        ? this.headingDegrees
        : previous + ((((this.headingDegrees - previous) % 360) + 540) % 360) - 180;
    this.drawHeading();
  }

  private drawHeading(): void {
    const root = this.traveler?.getElement();
    // A vehicle drawn from above turns itself; a face gets a wedge around it.
    const turning = root?.querySelector<HTMLElement>(
      '.jokko-tracking-navigation-arrow, .jokko-tracking-vehicle',
    );
    if (turning)
      turning.style.transform = `rotate(${this.rotationDegrees ?? 0}deg) scale(${this.markerScale})`;
    const pointer = root?.querySelector<HTMLElement>('.jokko-tracking-heading');
    if (pointer && this.rotationDegrees !== null) {
      pointer.style.display = 'block';
      pointer.style.transform = `rotate(${this.rotationDegrees}deg)`;
    }
  }

  /** Full size in the street, smaller from above so it never hides the route. */
  private scaleMarker(zoom: number): void {
    const scale = Math.max(0.55, Math.min(1.15, 1 + (zoom - 17) * 0.12));
    if (Math.abs(scale - this.markerScale) < 0.01) return;
    this.markerScale = scale;
    this.drawHeading();
  }

  private placeTraveler(position: MapPoint): void {
    this.heldPosition = this.zoomAnimating ? position : null;
    if (this.zoomAnimating) return;
    this.traveler?.setLatLng([position.lat, position.lng]);
    this.dimDrivenRoute(position);
  }

  private dimDrivenRoute(position: MapPoint): void {
    const route = this.lastState && this.selectedRoute(this.lastState);
    if (!route || !this.driven) return;
    const place = projectOnRoute(position, route, this.routeProgress);
    if (!place || place.distance > 2 || Math.abs(place.progress - this.drivenMeters) < 3) return;
    this.drivenMeters = place.progress;
    const points: Leaflet.LatLngTuple[] = [];
    let covered = 0;
    for (let index = 0; index < route.length; index += 1) {
      if (index) covered += distanceMeters(route[index - 1], route[index]);
      if (covered >= place.progress) break;
      points.push([route[index].lat, route[index].lng]);
    }
    points.push([position.lat, position.lng]);
    this.driven.setLatLngs(points);
  }

  /** The buttons change the scale without letting go of the vehicle. */
  private zoomBy(step: number): void {
    const map = this.map;
    if (!map) return;
    if (this.mode !== 'FOLLOWING' || !this.lastState?.provider) {
      map.setZoom(map.getZoom() + step);
      return;
    }
    this.chosenZoom = Math.max(12, Math.min(19, (this.chosenZoom ?? map.getZoom()) + step));
    const shown = this.traveler?.getLatLng();
    this.followTraveler(this.lastState, false, shown && { lat: shown.lat, lng: shown.lng });
  }

  private selectedRoute(state: TrackingMapRenderState): readonly MapPoint[] | null {
    const route = state.routes.find((candidate) => candidate.selected)?.coordinates;
    return route && route.length > 1 ? route : null;
  }

  /**
   * A GPS is a few metres off: on the itinerary, the vehicle is drawn on the
   * road. Further than the error allows, or when it turns off, it shows where it
   * really is.
   */
  private shownPosition(state: TrackingMapRenderState, position: MapPoint): MapPoint {
    const route = this.selectedRoute(state);
    if (!route || state.arrived || (state.routeMatchMode ?? 'MATCHED') !== 'MATCHED')
      return position;
    const place = projectOnRoute(position, route, this.routeProgress);
    const tolerance = Math.max(
      12,
      Math.min(MAX_ROUTE_SNAP_METERS, (state.accuracyMeters ?? 20) * 0.9),
    );
    if (!place || place.distance > tolerance) return position;
    const road = this.roadHeading(state, position);
    if (
      road !== null &&
      this.movementHeading !== null &&
      (state.speedKmh ?? 0) >= STANDING_SPEED_KMH &&
      place.distance > 6 &&
      angleGap(road * 2, this.movementHeading * 2) > 120
    )
      return position;
    this.routeProgress = place.progress;
    return pointAlongRoute(route, place.progress);
  }

  /** Turns the marker and the driver's map while standing still. */
  setCompassHeading(degrees: number): void {
    if (!Number.isFinite(degrees)) return;
    this.compassHeading = degrees;
    const state = this.lastState;
    if (!state?.provider || state.arrived || (state.speedKmh ?? 0) >= STANDING_SPEED_KMH) return;
    this.setHeading(degrees);
    this.applyBearing(state);
  }

  private trackMovement(position: MapPoint): void {
    const from = this.lastTravelerPoint;
    if (!from) {
      this.lastTravelerPoint = position;
      return;
    }
    const east = (position.lng - from.lng) * Math.cos((position.lat * Math.PI) / 180) * 111_320;
    const north = (position.lat - from.lat) * 111_320;
    // Below a few metres the direction is only GPS noise.
    if (Math.hypot(east, north) < 5) return;
    this.movementHeading = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
    this.lastTravelerPoint = position;
  }

  private navigationHeading(state: TrackingMapRenderState): number {
    return this.travelerHeading(state) ?? this.headingDegrees;
  }

  /**
   * The road's direction when the traveller follows it, otherwise the way they
   * actually move. Null while neither is known.
   */
  private travelerHeading(state: TrackingMapRenderState): number | null {
    if (
      this.compassHeading !== null &&
      state.speedKmh !== null &&
      state.speedKmh !== undefined &&
      state.speedKmh < STANDING_SPEED_KMH
    )
      return this.compassHeading;
    // The way positions really move beats a compass, which follows the phone.
    const moved = this.movementHeading ?? state.headingDegrees;
    const road = this.roadHeading(state);
    if (road === null) return moved;
    if (moved === null) return road;
    const gap = angleGap(road, moved);
    // The road smooths small GPS noise; a clearly different direction (turn,
    // U-turn, leaving the road) must show at once. A compass alone is trusted
    // less: a phone held sideways must not turn the arrow.
    return gap <= (this.movementHeading === null ? 100 : 50) ? road : moved;
  }

  private roadHeading(
    state: TrackingMapRenderState,
    position: MapPoint | null = state.provider,
  ): number | null {
    const route = this.selectedRoute(state);
    if (!route || !position) return null;
    const place = projectOnRoute(position, route, this.routeProgress);
    // Farther than that, the traveller is not on this road.
    if (!place || place.distance > MAX_ROUTE_SNAP_METERS) return null;
    const behind = pointAlongRoute(route, place.progress - BEND_METERS);
    let ahead = pointAlongRoute(route, place.progress + BEND_METERS);
    // A hairpin brings both ends together: look right ahead instead.
    const from =
      distanceMeters(behind, ahead) < 2 ? pointAlongRoute(route, place.progress) : behind;
    if (from !== behind) ahead = pointAlongRoute(route, place.progress + 2);
    const east = (ahead.lng - from.lng) * Math.cos((position.lat * Math.PI) / 180);
    const north = ahead.lat - from.lat;
    if (east === 0 && north === 0) return null;
    return ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
  }

  recenterNavigationCamera(): void {
    const state = this.lastState;
    this.mode = 'FOLLOWING';
    this.chosenZoom = null;
    if (state) this.followTraveler(state, true);
  }
  getCameraMode(): NavigationCameraMode {
    return this.mode;
  }
  resetTravelerMarker(): void {
    this.cancelTravelerMotion();
    this.traveler?.remove();
    this.traveler = null;
    this.travelerRenderKey = '';
    this.lastTravelerSourceAt = null;
    this.rotationDegrees = null;
    this.lastTravelerPoint = null;
    this.movementHeading = null;
    this.heldPosition = null;
    this.routeProgress = null;
  }
  resetRoute(): void {
    for (const route of this.routes) route.remove();
    this.routes = [];
    this.driven?.remove();
    this.driven = null;
    this.drivenMeters = 0;
    this.routeProgress = null;
    for (const marker of this.maneuverMarkers) marker.remove();
    this.maneuverMarkers = [];
    this.routeRenderKey = '';
  }
  destroyRouteMap(): void {
    this.generation += 1;
    this.resetRoute();
    this.resetTravelerMarker();
    this.destination?.remove();
    this.destination = null;
    this.map?.remove();
    this.map = null;
    this.rotor?.destroy();
    this.rotor = null;
    this.mapElement = null;
    this.initialization = null;
    this.zoomAnimating = false;
    this.cameraUpdateInProgress = false;
    this.chosenZoom = null;
    this.wideView = false;
    this.markerScale = 1;
    this.lastOverviewKey = '';
    this.lastMapSize = '';
  }
  destroy(): void {
    this.destroyRouteMap();
  }

  /** Heading-up, like a driver's GPS: only for the person travelling. */
  private applyBearing(state: TrackingMapRenderState): void {
    const driver =
      (state.driverView ?? state.travelerMarker.kind === 'navigation') && !state.arrived;
    this.rotor?.lowerZoomControls(driver ? 80 : 0);
    this.rotor?.turnTo(
      driver && !this.topView && this.mode !== 'FREE' ? this.rotationDegrees : null,
    );
  }

  private updateCamera(state: TrackingMapRenderState): void {
    this.applyBearing(state);
    if (this.mode === 'FREE') return;
    if (state.arrived && state.destination) {
      this.mode = 'ARRIVAL';
      this.fitToRoute(state);
      return;
    }
    if (this.topView) {
      this.mode = 'OVERVIEW';
      this.fitToRoute(state);
      return;
    }
    const rendered = this.traveler?.getLatLng();
    this.followTraveler(
      state,
      false,
      rendered ? { lat: rendered.lat, lng: rendered.lng } : undefined,
    );
  }

  private moveTraveler(state: TrackingMapRenderState): void {
    const marker = this.traveler;
    const map = this.map;
    if (!marker || !state.provider || !map) return;
    const target = this.shownPosition(state, state.provider);
    if (state.arrived) {
      this.cancelTravelerMotion();
      this.placeTraveler(target);
      return;
    }
    const speedMs = (state.speedKmh ?? 0) / 3.6;
    const predicting = (state.speedKmh ?? 0) >= 15 && state.routeMatchMode !== 'REROUTING';
    if (
      this.travelerTarget &&
      predicting === this.travelerPredicted &&
      map.distance(this.travelerTarget, target) < 0.5 &&
      (state.positionTimestampMs ?? null) === this.travelerSampleAt
    )
      return;
    const currentLatLng = marker.getLatLng();
    const from = { lat: currentLatLng.lat, lng: currentLatLng.lng };
    const distance = map.distance(from, target);
    const sourceAt = state.positionTimestampMs;
    const sourceInterval =
      sourceAt != null && this.lastTravelerSourceAt != null
        ? sourceAt - this.lastTravelerSourceAt
        : null;
    this.cancelTravelerMotion();
    if (
      distance < 1 ||
      distance > 250 ||
      sourceInterval === null ||
      typeof requestAnimationFrame === 'undefined'
    ) {
      this.placeTraveler(target);
      return;
    }

    this.travelerTarget = target;
    this.travelerPredicted = predicting;
    this.travelerSampleAt = state.positionTimestampMs ?? null;
    // The fix is already one interval old when the glide ends: aim where a fast
    // vehicle will be by then, at most 60 m ahead.
    const heading = this.travelerHeading(state);
    // After a long silence, join the real position at once.
    const silent = sourceInterval > 4_000;
    const lead =
      predicting && heading !== null && !silent
        ? Math.min(60, speedMs * Math.max(0, Math.min(2, sourceInterval / 1000)))
        : 0;
    const radians = ((heading ?? 0) * Math.PI) / 180;
    const selectedRoute =
      state.routeMatchMode === 'REROUTING' || state.routeMatchMode === 'JOINING_ROUTE'
        ? null
        : this.selectedRoute(state);
    const targetPlace = selectedRoute && projectOnRoute(target, selectedRoute, this.routeProgress);
    const onRoad = !!targetPlace && targetPlace.distance < 1;
    let aim =
      lead === 0
        ? target
        : onRoad
          ? pointAlongRoute(selectedRoute!, targetPlace.progress + lead)
          : {
              lat: target.lat + (Math.cos(radians) * lead) / 111_320,
              lng:
                target.lng +
                (Math.sin(radians) * lead) /
                  (111_320 * Math.max(0.1, Math.cos((target.lat * Math.PI) / 180))),
            };
    if (onRoad && !silent && (state.speedKmh ?? 0) >= STANDING_SPEED_KMH) {
      const shownPlace = projectOnRoute(from, selectedRoute!, this.routeProgress);
      const aimPlace = projectOnRoute(aim, selectedRoute!, this.routeProgress);
      // Braking or GPS noise: wait for the vehicle rather than drive backwards.
      if (shownPlace && aimPlace && shownPlace.distance < 1) {
        const back = shownPlace.progress - aimPlace.progress;
        if (back > 0 && back < 20) aim = from;
      }
    }
    const generation = this.travelerMotionGeneration;
    const startedAt = performance.now();
    // Glide for the whole gap between two samples: stopping early makes the
    // marker stutter.
    const durationMs = silent ? 600 : Math.max(300, sourceInterval);
    const frame = (now: number): void => {
      if (generation !== this.travelerMotionGeneration || !this.map || !this.traveler) return;
      const fraction = Math.max(0, Math.min(1, (now - startedAt) / durationMs));
      const position = interpolateTrackingPosition(from, aim, fraction, selectedRoute);
      this.placeTraveler(position);
      if (selectedRoute) this.turnWithRoad(state, position);
      if (!this.topView && this.mode === 'FOLLOWING')
        this.followTraveler(this.lastState ?? state, false, position);
      if (fraction < 1) this.travelerFrame = requestAnimationFrame(frame);
      else {
        this.travelerFrame = null;
        if (predicting && selectedRoute) {
          this.coastingTimer = setTimeout(
            () => this.coast(state, position, speedMs, selectedRoute),
            SILENCE_MS,
          );
        }
      }
    };
    this.travelerFrame = requestAnimationFrame(frame);
  }

  /** Turns the map through a bend as the marker drives it, not one fix later. */
  private turnWithRoad(state: TrackingMapRenderState, position: MapPoint): void {
    const road = this.roadHeading(state, position);
    if (road === null) return;
    const moved = this.movementHeading ?? state.headingDegrees;
    // Driving the other way or turning off: the positions know better than the road.
    if (moved !== null && angleGap(road, moved) > 100) return;
    this.setHeading(road);
    this.applyBearing(state);
  }

  /**
   * No news from a moving vehicle: keep it driving along the road at its last
   * speed, as navigation apps do in a tunnel. The next real position replaces it.
   */
  private coast(
    state: TrackingMapRenderState,
    from: MapPoint,
    speedMs: number,
    route: readonly MapPoint[],
  ): void {
    const startedAt = performance.now();
    const generation = this.travelerMotionGeneration;
    let previousAt = startedAt;
    let position = from;
    const frame = (now: number): void => {
      if (generation !== this.travelerMotionGeneration || !this.map || !this.traveler) return;
      const step = speedMs * Math.max(0, Math.min(1, (now - previousAt) / 1000));
      previousAt = now;
      const place = projectOnRoute(position, route, this.routeProgress);
      if (place) {
        this.routeProgress = place.progress + step;
        position = pointAlongRoute(route, this.routeProgress);
      }
      this.placeTraveler(position);
      this.turnWithRoad(state, position);
      if (!this.topView && this.mode === 'FOLLOWING')
        this.followTraveler(this.lastState ?? state, false, position);
      this.travelerFrame = now - startedAt < MAX_COASTING_MS ? requestAnimationFrame(frame) : null;
    };
    this.travelerFrame = requestAnimationFrame(frame);
  }

  private prefetchTiles(state: TrackingMapRenderState): void {
    if ((state.speedKmh ?? 0) < 15 || !state.provider || !this.map || typeof Image === 'undefined')
      return;
    const route = state.routes.find((candidate) => candidate.selected)?.coordinates ?? [];
    for (const tile of tilesAhead(route, state.provider, this.map.getZoom(), TILES_AHEAD_METERS)) {
      const url = this.tileUrl
        .replace('{z}', `${tile.z}`)
        .replace('{x}', `${tile.x}`)
        .replace('{y}', `${tile.y}`);
      if (this.prefetchedTiles.has(url)) continue;
      this.prefetchedTiles.add(url);
      new Image().src = url;
    }
    // Tiles are billed: remember what was asked, without growing forever.
    if (this.prefetchedTiles.size > 2_000) this.prefetchedTiles.clear();
  }

  private cancelTravelerMotion(): void {
    this.travelerMotionGeneration += 1;
    if (this.travelerFrame !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.travelerFrame);
    }
    this.travelerFrame = null;
    this.travelerTarget = null;
    if (this.coastingTimer !== null) clearTimeout(this.coastingTimer);
    this.coastingTimer = null;
  }

  private followTraveler(
    state: TrackingMapRenderState,
    force = false,
    visiblePosition?: MapPoint,
  ): void {
    const shown = this.traveler?.getLatLng();
    const position =
      visiblePosition ?? (shown ? { lat: shown.lat, lng: shown.lng } : state.provider);
    const map = this.map;
    // Leaflet carries the view during its own zoom: moving it would cut it short.
    if (!position || !map || this.mode === 'FREE' || this.zoomAnimating) return;
    this.applyBearing(state);
    const speed = state.speedKmh ?? 0;
    this.wideView = speed >= (this.wideView ? CLOSE_VIEW_BELOW_KMH : WIDE_VIEW_ABOVE_KMH);
    const zoom = this.chosenZoom ?? (this.wideView ? 16 : 17);
    const metersPerPixel = (156_543 * Math.cos((position.lat * Math.PI) / 180)) / 2 ** zoom;
    // The vehicle is the pivot; the rotor shows more road ahead of it.
    const focus: Leaflet.LatLngExpression = [position.lat, position.lng];
    const zooming = zoom !== map.getZoom();
    // Under a pixel, nothing would move on the screen.
    if (!force && !zooming && map.distance(map.getCenter(), focus) < metersPerPixel) return;
    this.cameraUpdateInProgress = true;
    // An animated zoom fires `zoomstart` a frame later: until it ends, the flag
    // tells it from a gesture, which would stop the camera for good.
    const release = (): void => {
      this.cameraUpdateInProgress = false;
    };
    try {
      map.setView(focus, zoom, { animate: !force && zooming, duration: 0.4 });
    } finally {
      if (zooming && map.getZoom() !== zoom) {
        this.zoomAnimating = true;
        map.once('zoomend', release);
      } else release();
    }
    this.mode = 'FOLLOWING';
  }

  private fitToRoute(state: TrackingMapRenderState): void {
    const selected = state.routes.find((route) => route.selected);
    if (!this.map || !this.leaflet) return;
    const points =
      selected?.coordinates.length && selected.coordinates.length >= 2
        ? [...selected.coordinates]
        : [];
    if (state.provider) points.push(state.provider);
    if (state.destination) points.push(state.destination);
    const hasDistinctPoints =
      points.length > 1 &&
      points.some(
        (point) => this.map!.distance([point.lat, point.lng], [points[0].lat, points[0].lng]) > 1,
      );
    if (!hasDistinctPoints) {
      if (state.arrived && state.destination) {
        const center: Leaflet.LatLngExpression = [state.destination.lat, state.destination.lng];
        if (this.map.distance(this.map.getCenter(), center) > 8) {
          this.cameraUpdateInProgress = true;
          try {
            this.map.setView(center, Math.max(this.map.getZoom(), 16), { animate: false });
          } finally {
            this.cameraUpdateInProgress = false;
          }
        }
      }
      return;
    }
    const bounds = this.leaflet.latLngBounds(points.map((point) => [point.lat, point.lng]));
    const size = this.map.getSize();
    const routePoints = selected?.coordinates ?? [];
    const routeMiddle = routePoints[Math.floor(routePoints.length / 2)];
    const routeEnd = routePoints.at(-1);
    const key = [
      state.arrived ? 'arrival' : 'route',
      selected?.id ?? 'points',
      routePoints.length,
      routePoints[0]?.lat.toFixed(5),
      routePoints[0]?.lng.toFixed(5),
      routeMiddle?.lat.toFixed(5),
      routeMiddle?.lng.toFixed(5),
      routeEnd?.lat.toFixed(5),
      routeEnd?.lng.toFixed(5),
      state.destination?.lat.toFixed(5),
      state.destination?.lng.toFixed(5),
      `${size.x}x${size.y}`,
    ].join('|');
    if (
      key === this.lastOverviewKey &&
      (size.x === 0 || size.y === 0 || this.map.getBounds().contains(bounds))
    )
      return;
    this.lastOverviewKey = key;
    this.cameraUpdateInProgress = true;
    try {
      this.map.fitBounds(bounds, {
        // Wider on the left: the destination bubble must clear the zoom buttons.
        paddingTopLeft: [
          Math.min(150, Math.round(size.x * 0.4)),
          Math.min(120, Math.round(size.y * 0.24)),
        ],
        paddingBottomRight: [
          Math.min(100, Math.round(size.x * 0.22)),
          Math.min(120, Math.round(size.y * 0.24)),
        ],
        animate: false,
      });
    } finally {
      this.cameraUpdateInProgress = false;
    }
  }

  private travelerIcon(leaflet: typeof Leaflet, state: TrackingMapRenderState): Leaflet.DivIcon {
    const navigation = state.travelerMarker.kind === 'navigation';
    return leaflet.divIcon({
      className: 'jokko-tracking-leaflet-marker',
      html: this.travelerContent(state),
      iconSize: navigation ? [54, 54] : [120, 90],
      // The middle of the picture is the position: it turns around that point.
      iconAnchor: navigation
        ? [27, 27]
        : state.travelerMarker.kind === 'vehicle'
          ? [60, 36]
          : [60, 24],
    });
  }

  private destinationIcon(leaflet: typeof Leaflet, state: TrackingMapRenderState): Leaflet.DivIcon {
    return leaflet.divIcon({
      className: 'jokko-tracking-leaflet-marker',
      html: this.destinationContent(state),
      iconSize: [188, 120],
      iconAnchor: [94, 112],
    });
  }

  private travelerContent(state: TrackingMapRenderState): HTMLElement {
    const marker = state.travelerMarker;
    const root = document.createElement('div');
    root.style.cssText =
      marker.kind === 'navigation'
        ? 'display:flex;align-items:center;justify-content:center;width:54px;height:54px;pointer-events:none;'
        : 'display:flex;flex-direction:column;align-items:center;width:120px;pointer-events:none;';
    if (marker.kind === 'navigation') {
      const shell = document.createElement('span');
      shell.className = state.routeCalculating
        ? 'jokko-tracking-navigation-dot'
        : 'jokko-tracking-navigation-arrow';
      shell.setAttribute('aria-label', marker.name || 'Navigation');
      shell.style.cssText = state.routeCalculating
        ? 'display:flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:50%;background:rgba(134,82,33,.22);'
        : 'display:flex;align-items:center;justify-content:center;width:42px;height:42px;border:1px solid rgba(15,23,42,.1);border-radius:50%;background:#fff;box-shadow:0 9px 18px rgba(15,23,42,.22);box-sizing:border-box;transition:transform 250ms linear;';
      if (state.routeCalculating) {
        const dot = document.createElement('span');
        dot.style.cssText =
          'display:block;width:28px;height:28px;border:3px solid #fff;border-radius:50%;background:#865221;box-shadow:0 2px 5px rgba(15,23,42,.35);box-sizing:border-box;';
        shell.appendChild(dot);
      } else {
        shell.appendChild(createNavigationArrowIcon(29));
      }
      root.appendChild(shell);
      return root;
    }
    const circle = document.createElement('span');
    const vehicle = marker.kind === 'vehicle';
    circle.style.cssText = vehicle
      ? 'display:flex;align-items:center;justify-content:center;width:72px;height:72px;'
      : 'display:flex;align-items:center;justify-content:center;width:48px;height:48px;border:3px solid #2f80ff;border-radius:50%;background:#eff6ff;overflow:hidden;box-shadow:0 8px 18px #0f172a44;';
    if (marker.imageUrl) {
      const image = document.createElement('img');
      image.src = marker.imageUrl;
      image.alt = marker.name;
      image.referrerPolicy = 'no-referrer';
      if (vehicle) image.className = 'jokko-tracking-vehicle';
      image.style.cssText = vehicle
        ? 'width:100%;height:100%;object-fit:contain;transition:transform 250ms linear;'
        : 'width:100%;height:100%;object-fit:cover;';
      image.onerror = () => {
        image.replaceWith(this.initials(marker.initials));
      };
      circle.appendChild(image);
    } else circle.appendChild(this.initials(marker.initials));
    const anchor = document.createElement('span');
    anchor.style.cssText = 'position:relative;display:flex;';
    // A wedge orbiting the marker shows where the traveller is heading.
    const pointer = document.createElement('span');
    pointer.className = 'jokko-tracking-heading';
    pointer.style.cssText =
      'display:none;position:absolute;inset:-13px;transition:transform 250ms linear;';
    const wedge = document.createElement('span');
    wedge.style.cssText =
      'position:absolute;top:0;left:50%;margin-left:-7px;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:11px solid #2f80ff;filter:drop-shadow(0 1px 2px #0f172a66);';
    pointer.appendChild(wedge);
    anchor.append(...(vehicle ? [circle] : [pointer, circle]));
    root.appendChild(anchor);
    if (marker.kind === 'avatar' && marker.roleLabel) {
      const badge = document.createElement('span');
      badge.textContent = marker.roleLabel;
      badge.style.cssText = `background:${marker.badgeAccent === 'red' ? '#ff3b30' : '#2f80ff'};color:white;border:2px solid white;border-radius:9px;padding:5px 8px;font:800 12px/1 sans-serif;max-width:116px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;`;
      root.appendChild(badge);
    }
    return root;
  }

  private destinationContent(state: TrackingMapRenderState): HTMLElement {
    const marker = state.destinationMarker;
    const color = marker.accent === 'red' ? '#ff3b30' : '#2f80ff';
    const root = document.createElement('div');
    root.style.cssText =
      'display:flex;flex-direction:column;align-items:center;width:188px;pointer-events:none;transform:rotate(var(--jokko-map-bearing, 0deg));transform-origin:94px 112px;';
    const card = document.createElement('div');
    card.style.cssText =
      'display:flex;align-items:center;gap:7px;width:100%;box-sizing:border-box;background:white;border:1px solid #e2e8f0;border-radius:14px;padding:7px;box-shadow:0 8px 20px #0f172a33;';
    const eta = document.createElement('strong');
    eta.textContent = marker.etaLabel;
    eta.style.cssText = `background:${color};color:white;border-radius:9px;padding:7px;font:800 12px/1.1 sans-serif;white-space:nowrap;`;
    const body = document.createElement('span');
    body.style.cssText = 'display:flex;flex-direction:column;min-width:0;';
    const title = document.createElement('strong');
    title.textContent = marker.title;
    title.style.cssText = 'font:800 12px/1.2 sans-serif;color:#111827;overflow-wrap:anywhere;';
    const subtitle = document.createElement('small');
    subtitle.textContent = marker.subtitle;
    subtitle.style.cssText = 'font:700 10px/1.2 sans-serif;color:#64748b;';
    body.append(title, subtitle);
    card.append(eta, body);
    root.appendChild(card);
    if (marker.person) {
      const person = marker.person;
      const avatar = document.createElement('span');
      const personColor =
        person.icon === 'pharmacy'
          ? '#20a05a'
          : person.icon === 'hardware'
            ? '#995d20'
            : person.badgeAccent === 'red'
              ? '#ff3b30'
              : '#2f80ff';
      avatar.style.cssText = `display:flex;align-items:center;justify-content:center;width:46px;height:46px;margin-top:-2px;border:3px solid ${personColor};border-radius:50%;background:#eff6ff;overflow:hidden;box-shadow:0 5px 12px #0f172a33;`;
      const imageUrl =
        person.icon === 'pharmacy'
          ? MERCHANT_MAP_IMAGES.PHARMACY
          : person.icon === 'hardware'
            ? MERCHANT_MAP_IMAGES.MATERIAL
            : person.imageUrl;
      if (imageUrl) {
        const image = document.createElement('img');
        image.src = imageUrl;
        image.alt = person.name;
        image.referrerPolicy = 'no-referrer';
        image.style.cssText = 'width:100%;height:100%;object-fit:cover;';
        image.onerror = () => {
          image.replaceWith(this.initials(person.initials));
        };
        avatar.appendChild(image);
      } else avatar.appendChild(this.initials(person.initials));
      const label = document.createElement('span');
      label.textContent = person.label;
      label.style.cssText = `background:${personColor};color:white;border:2px solid white;border-radius:8px;padding:4px 7px;font:800 11px/1 sans-serif;`;
      root.append(avatar, label);
    }
    return root;
  }

  private initials(value: string): HTMLElement {
    const span = document.createElement('span');
    span.textContent = value || 'JK';
    span.style.cssText = 'font:900 14px/1 sans-serif;color:#0f172a;';
    return span;
  }
}
