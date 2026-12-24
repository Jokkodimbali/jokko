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
import { interpolateTrackingPosition } from './tracking-route-interpolation';
import { TrackingMapRotor } from './tracking-map-rotor';
import { tilesAhead } from './route-tiles-ahead';

/** Below this the direction of travel is unknown: the compass says where one looks. */
const STANDING_SPEED_KMH = 3;
/** A moving traveller silent this long has lost the signal: tunnel, dead zone. */
const SILENCE_MS = 1_500;
/** Never guess a position further than this. */
const MAX_COASTING_MS = 30_000;
const TILES_AHEAD_METERS = 700;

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
  private lastCameraFrameAt = 0;
  private travelerMotionGeneration = 0;
  private travelerPredicted = false;
  private rotor: TrackingMapRotor | null = null;
  private compassHeading: number | null = null;
  private coastingTimer: ReturnType<typeof setTimeout> | null = null;
  private travelerSampleAt: number | null = null;
  private tileUrl = '';
  private readonly prefetchedTiles = new Set<string>();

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
    this.rotor.attach(this.map);
    this.mode = this.topView ? 'OVERVIEW' : 'FOLLOWING';
    this.lastOverviewKey = '';
    this.lastMapSize = '';
    this.map.on('dragstart zoomstart', () => {
      if (this.cameraUpdateInProgress) return;
      this.mode = 'FREE';
      this.rotor?.faceNorth();
    });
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
      const position: Leaflet.LatLngExpression = [state.provider.lat, state.provider.lng];
      const marker = state.travelerMarker;
      const markerKey = `${marker.kind}|${marker.imageUrl}|${marker.initials}|${marker.name}|${marker.roleLabel}|${marker.badgeAccent}|${state.routeCalculating === true}`;
      if (this.traveler) {
        this.moveTraveler(state);
        if (markerKey !== this.travelerRenderKey) {
          this.traveler.setIcon(this.travelerIcon(leaflet, state));
          this.rotationDegrees = null;
        }
      } else
        this.traveler = leaflet
          .marker(position, { icon: this.travelerIcon(leaflet, state), zIndexOffset: 1000 })
          .addTo(map);
      if (Number.isFinite(state.positionTimestampMs))
        this.lastTravelerSourceAt = state.positionTimestampMs!;
      this.travelerRenderKey = markerKey;
      const heading = this.travelerHeading(state);
      if (heading !== null) this.setHeading(heading);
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
    const root = this.traveler?.getElement();
    const arrow = root?.querySelector<HTMLElement>('.jokko-tracking-navigation-arrow');
    if (arrow) arrow.style.transform = `rotate(${this.rotationDegrees}deg)`;
    // A vehicle drawn from above turns itself; a face gets a wedge around it.
    const vehicle = root?.querySelector<HTMLElement>('.jokko-tracking-vehicle');
    if (vehicle) vehicle.style.transform = `rotate(${this.rotationDegrees}deg)`;
    const pointer = root?.querySelector<HTMLElement>('.jokko-tracking-heading');
    if (pointer) {
      pointer.style.display = 'block';
      pointer.style.transform = `rotate(${this.rotationDegrees}deg)`;
    }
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
    const gap = Math.abs(((((road - moved) % 360) + 540) % 360) - 180);
    // The road smooths small GPS noise; a clearly different direction (turn,
    // U-turn, leaving the road) must show at once. A compass alone is trusted
    // less: a phone held sideways must not turn the arrow.
    return gap <= (this.movementHeading === null ? 100 : 50) ? road : moved;
  }

  private roadHeading(state: TrackingMapRenderState): number | null {
    const route = state.routes.find((candidate) => candidate.selected);
    const position = state.provider;
    if (!route || !position || route.coordinates.length < 2) return null;
    let closestDistance = Number.POSITIVE_INFINITY;
    let heading: number | null = null;
    const longitudeScale = Math.cos((position.lat * Math.PI) / 180);
    for (let index = 1; index < route.coordinates.length; index += 1) {
      const start = route.coordinates[index - 1];
      const end = route.coordinates[index];
      const east = (end.lng - start.lng) * longitudeScale;
      const north = end.lat - start.lat;
      const segmentLengthSquared = east * east + north * north;
      if (segmentLengthSquared === 0) continue;
      const toPositionEast = (position.lng - start.lng) * longitudeScale;
      const toPositionNorth = position.lat - start.lat;
      const progress = Math.max(
        0,
        Math.min(1, (toPositionEast * east + toPositionNorth * north) / segmentLengthSquared),
      );
      const distance = Math.hypot(
        toPositionEast - progress * east,
        toPositionNorth - progress * north,
      );
      if (distance < closestDistance) {
        closestDistance = distance;
        heading = ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
      }
    }
    // About 35 m: farther than that, the traveller is not on this road.
    return closestDistance < 0.00032 ? heading : null;
  }
  recenterNavigationCamera(): void {
    const state = this.lastState;
    this.mode = 'FOLLOWING';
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
  }
  resetRoute(): void {
    for (const route of this.routes) route.remove();
    this.routes = [];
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
    const target = state.provider;
    const map = this.map;
    if (!marker || !target || !map) return;
    if (state.arrived) {
      this.cancelTravelerMotion();
      marker.setLatLng([target.lat, target.lng]);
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
      sourceInterval < 150 ||
      sourceInterval > 4_000 ||
      typeof requestAnimationFrame === 'undefined'
    ) {
      marker.setLatLng([target.lat, target.lng]);
      return;
    }

    this.travelerTarget = target;
    this.travelerPredicted = predicting;
    this.travelerSampleAt = state.positionTimestampMs ?? null;
    // The fix is already one interval old when the glide ends: aim where a fast
    // vehicle will be by then, at most 60 m ahead.
    const heading = this.travelerHeading(state);
    const lead =
      predicting && heading !== null
        ? Math.min(60, speedMs * Math.min(2, sourceInterval / 1000))
        : 0;
    const radians = ((heading ?? 0) * Math.PI) / 180;
    const aim =
      lead === 0
        ? target
        : {
            lat: target.lat + (Math.cos(radians) * lead) / 111_320,
            lng:
              target.lng +
              (Math.sin(radians) * lead) /
                (111_320 * Math.max(0.1, Math.cos((target.lat * Math.PI) / 180))),
          };
    const generation = this.travelerMotionGeneration;
    const startedAt = performance.now();
    // Glide for the whole gap between two samples: stopping early makes the
    // marker stutter.
    const durationMs = Math.min(4_000, Math.max(250, sourceInterval));
    const selectedRoute =
      state.routeMatchMode === 'REROUTING' || state.routeMatchMode === 'JOINING_ROUTE'
        ? null
        : (state.routes.find((route) => route.selected)?.coordinates ?? null);
    const frame = (now: number): void => {
      if (generation !== this.travelerMotionGeneration || !this.map || !this.traveler) return;
      const fraction = Math.max(0, Math.min(1, (now - startedAt) / durationMs));
      const position = interpolateTrackingPosition(from, aim, fraction, selectedRoute);
      marker.setLatLng([position.lat, position.lng]);
      if (selectedRoute) this.turnWithRoad(state, position);
      if (
        !this.topView &&
        this.mode === 'FOLLOWING' &&
        (fraction === 1 || now - this.lastCameraFrameAt >= 120)
      ) {
        this.lastCameraFrameAt = now;
        this.followTraveler(this.lastState ?? state, false, position, false);
      }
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
    const road = this.roadHeading({ ...state, provider: position });
    if (road === null) return;
    const moved = this.movementHeading ?? state.headingDegrees;
    // Driving the other way or turning off: the positions know better than the road.
    if (moved !== null && Math.abs(((((road - moved) % 360) + 540) % 360) - 180) > 100) return;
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
      position = this.advanceAlong(route, position, step);
      this.traveler.setLatLng([position.lat, position.lng]);
      this.turnWithRoad(state, position);
      if (!this.topView && this.mode === 'FOLLOWING' && now - this.lastCameraFrameAt >= 120) {
        this.lastCameraFrameAt = now;
        this.followTraveler(this.lastState ?? state, false, position, false);
      }
      this.travelerFrame = now - startedAt < MAX_COASTING_MS ? requestAnimationFrame(frame) : null;
    };
    this.travelerFrame = requestAnimationFrame(frame);
  }

  private advanceAlong(route: readonly MapPoint[], from: MapPoint, meters: number): MapPoint {
    const map = this.map!;
    const scale = Math.max(0.1, Math.cos((from.lat * Math.PI) / 180));
    // The segment the vehicle is on, then forward from there.
    let index = 1;
    let closest = Number.POSITIVE_INFINITY;
    let onRoad = from;
    for (let i = 1; i < route.length; i += 1) {
      const start = route[i - 1];
      const east = (route[i].lng - start.lng) * scale;
      const north = route[i].lat - start.lat;
      const squared = east * east + north * north;
      if (!squared) continue;
      const progress = Math.max(
        0,
        Math.min(
          1,
          ((from.lng - start.lng) * scale * east + (from.lat - start.lat) * north) / squared,
        ),
      );
      const point = {
        lat: start.lat + north * progress,
        lng: start.lng + (route[i].lng - start.lng) * progress,
      };
      const distance = map.distance(from, point);
      if (distance < closest) {
        closest = distance;
        index = i;
        onRoad = point;
      }
    }
    let position = onRoad;
    let left = meters;
    for (; index < route.length; index += 1) {
      const length = map.distance(position, route[index]);
      if (length >= left && length > 0) {
        return {
          lat: position.lat + ((route[index].lat - position.lat) * left) / length,
          lng: position.lng + ((route[index].lng - position.lng) * left) / length,
        };
      }
      left -= length;
      position = route[index];
    }
    return position;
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
    animate = true,
  ): void {
    const position = visiblePosition ?? state.provider;
    const map = this.map;
    if (!position || !map || this.mode === 'FREE') return;
    this.applyBearing(state);
    const hasHeading =
      state.headingDegrees !== null ||
      state.routes.some((route) => route.selected && route.coordinates.length > 1);
    const heading = (this.navigationHeading(state) * Math.PI) / 180;
    // Ahead of the traveller by a share of the screen: a fixed distance pushes
    // the arrow under the bottom buttons of a small phone.
    const height = this.mapElement?.clientHeight ?? 0;
    const metersPerPixel =
      (156_543 * Math.cos((position.lat * Math.PI) / 180)) /
      2 ** ((state.speedKmh ?? 0) >= 45 ? 16 : 17);
    const lookAheadMeters = !hasHeading
      ? 0
      : height
        ? Math.min(75, height * 0.07 * metersPerPixel)
        : 75;
    const latitude = position.lat + (Math.cos(heading) * lookAheadMeters) / 111_320;
    const longitude =
      position.lng +
      (Math.sin(heading) * lookAheadMeters) /
        (111_320 * Math.max(0.1, Math.cos((position.lat * Math.PI) / 180)));
    const focus: Leaflet.LatLngExpression = [latitude, longitude];
    const zoom = (state.speedKmh ?? 0) >= 45 ? 16 : 17;
    if (!force && map.distance(map.getCenter(), focus) < 8 && map.getZoom() === zoom) return;
    this.cameraUpdateInProgress = true;
    try {
      // An animated zoom fires `zoomstart` a frame later, after the flag below is
      // cleared: it would pass for a user gesture and stop the camera for good.
      map.setView(focus, zoom, {
        animate: !force && animate && zoom === map.getZoom(),
        duration: 0.4,
      });
    } finally {
      this.cameraUpdateInProgress = false;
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
      iconAnchor: navigation ? [27, 27] : [60, 26],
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
      ? 'display:flex;align-items:center;justify-content:center;width:90px;height:64px;'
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
