import { TestBed } from '@angular/core/testing';
import type { MapPoint } from '../../../../shared/maps/map.models';
import { offsetPoint } from '../../../../shared/maps/map-geometry';
import { MapAdaptersService } from '../../../../shared/maps/map-adapters.service';
import type {
  MapAbilities,
  MapMarkerOptions,
  MapSurface,
  MapSurfaceOptions,
} from '../../../../shared/maps/map-surface';
import {
  FakeMapSurface,
  SMOOTH_MAP,
  type DrawnLine,
} from '../../../../shared/maps/testing/fake-map-surface';
import { RoutePath } from '../route-path';
import { TrackingMapRendererService } from '../tracking-map-renderer.service';
import type {
  TrackingMapRenderState,
  TrackingMapRoute,
  TrackingTravelerMarker,
} from '../tracking-map.models';

/** One kilometre to the north, then 500 m to the east. */
export const START: MapPoint = { lat: 14.7, lng: -17.45 };
export const CORNER = offsetPoint(START, 0, 1_000);
export const END = offsetPoint(CORNER, 90, 500);
export const ROAD = new RoutePath([START, CORNER, END]);

export const VEHICLE: TrackingTravelerMarker = {
  kind: 'vehicle',
  imageUrl: '/vehicles/moto.png',
  initials: 'MO',
  name: 'Moto',
  roleLabel: 'Moto',
};
export const FACE: TrackingTravelerMarker = {
  ...VEHICLE,
  kind: 'avatar',
  imageUrl: null,
  roleLabel: 'Livreur',
};
/** What the person waiting for the vehicle sees. */
export const CLIENT = {
  driverView: false,
  showAlternativeRoutes: false,
  showManeuverMarkers: false,
} as const;

export const ROUTE_COLOR = '#8b572c';
export const OTHER_COLOR = '#86a3bf';
export const LINK_COLOR = '#64748b';

export function route(overrides: Partial<TrackingMapRoute> = {}): TrackingMapRoute {
  return { id: 'main', selected: true, coordinates: [START, CORNER, END], ...overrides };
}

/** The engine on a map that only remembers what it was told. */
export class TrackingMapHarness {
  readonly engine: TrackingMapRendererService;
  readonly surfaces: FakeMapSurface[] = [];
  readonly chosen: string[] = [];
  host = document.createElement('div');
  abilities: MapAbilities = SMOOTH_MAP;
  /** Time of the last GPS fix. */
  private clock = 1_000;

  constructor(private readonly wait: (milliseconds: number) => void) {
    TestBed.configureTestingModule({
      providers: [
        TrackingMapRendererService,
        {
          provide: MapAdaptersService,
          useValue: {
            current: async () => ({
              open: (host: HTMLElement, options: MapSurfaceOptions) => this.openMap(host, options),
            }),
          },
        },
      ],
    });
    this.engine = TestBed.inject(TrackingMapRendererService);
  }

  openMap: (host: HTMLElement, options: MapSurfaceOptions) => Promise<MapSurface> = async (
    _host,
    options,
  ) => {
    const surface = new FakeMapSurface(options, this.abilities);
    this.surfaces.push(surface);
    return surface;
  };

  start(host = this.host): Promise<void> {
    return this.engine.initializeRouteMap(host, false, (id) => this.chosen.push(id), START);
  }

  state(overrides: Partial<TrackingMapRenderState> = {}): TrackingMapRenderState {
    return {
      provider: START,
      positionTimestampMs: this.clock,
      accuracyMeters: 8,
      speedKmh: 0,
      headingDegrees: null,
      destination: END,
      routes: [route()],
      showAlternativeRoutes: true,
      showManeuverMarkers: true,
      routeMatchMode: 'MATCHED',
      destinationMarker: {
        title: 'Destination',
        subtitle: '1,5 km',
        etaLabel: '4 min',
        accent: 'blue',
      },
      remainingLabel: '1,5 km',
      statusLabel: 'En route',
      arrived: false,
      travelerMarker: VEHICLE,
      driverView: true,
      ...overrides,
    };
  }

  /** A GPS fix, one second after the last, then the second that follows it. */
  fix(provider: MapPoint, overrides: Partial<TrackingMapRenderState> = {}): void {
    this.clock += 1_000;
    this.engine.render(this.state({ provider, ...overrides }));
    this.wait(1_000);
  }

  /** Drives along the road, one fix a second. */
  drive(
    from: number,
    to: number,
    { step = 10, ...overrides }: Partial<TrackingMapRenderState> & { step?: number } = {},
    eachSecond: (meters: number) => void = () => undefined,
  ): void {
    const way = Math.sign(to - from) || 1;
    for (let meters = from; way * meters <= way * to; meters += way * step) {
      this.fix(ROAD.pointAt(meters), { speedKmh: step * 3.6, ...overrides });
      eachSecond(meters);
    }
  }

  get map(): FakeMapSurface {
    return this.surfaces.at(-1)!;
  }
  get vehicle(): MapMarkerOptions {
    return this.marker('.jokko-tracking-vehicle, .jokko-tracking-heading, [aria-label]')!;
  }
  /** Angle at which the vehicle is seen on the screen. */
  get vehicleAngle(): number {
    const turned = this.vehicle.content.querySelector<HTMLElement>(
      '.jokko-tracking-vehicle, .jokko-tracking-heading, .jokko-tracking-navigation-arrow',
    )!;
    return Number(/rotate\((-?[\d.e-]+)deg\)/.exec(turned.style.transform)![1]);
  }
  get destination(): MapMarkerOptions | undefined {
    return this.map.markers.find(({ content }) => content.textContent?.includes('Destination'));
  }
  get dots(): MapMarkerOptions[] {
    return this.map.markers.filter(({ content }) =>
      content.classList.contains('jokko-tracking-maneuver'),
    );
  }
  linesOf(color: string): DrawnLine[] {
    return this.map.lines.filter((line) => line.color === color);
  }
  /** What is drawn of the chosen itinerary. */
  get rest(): DrawnLine {
    return this.linesOf(ROUTE_COLOR)[0];
  }

  private marker(selector: string): MapMarkerOptions | undefined {
    return this.map.markers.find(
      ({ content }) => content.matches(selector) || content.querySelector(selector),
    );
  }
}

export function pathLength(path: readonly MapPoint[]): number {
  return new RoutePath(path).length;
}
