import { TestBed } from '@angular/core/testing';
import { loadLeaflet } from '../../../shared/maps/leaflet-loader';
import { distanceMeters, metersPerPixel } from '../../../shared/maps/map-geometry';
import type { MapPoint } from '../../../shared/maps/map.models';
import {
  HEIGHT,
  MAP_PROBES,
  WIDTH,
  sizeElements,
  type MapProbe,
} from '../../../shared/maps/testing/map-probes';
import { CORNER, END, ROAD, START, TrackingMapHarness } from './testing/tracking-map-harness';

/** One trip, seen on the real surface of each provider. */
class Trip extends TrackingMapHarness {
  constructor(private readonly probe: MapProbe) {
    super((milliseconds) => vi.advanceTimersByTime(milliseconds));
    this.openMap = (host, options) => probe.open(host, options);
  }
  get place(): MapPoint {
    return this.probe
      .markers()
      .find(({ content }) => content.querySelector('.jokko-tracking-vehicle'))!.position;
  }
  /** What is drawn of the itinerary. */
  get line(): MapPoint[] {
    return this.probe.lines()[0].path;
  }
}

describe('the same trip on every provider', () => {
  let restoreSizes: () => void;
  let trips: Trip[];

  beforeAll(() => loadLeaflet());
  beforeEach(() => {
    vi.useFakeTimers();
    restoreSizes = sizeElements();
    trips = [];
  });
  afterEach(() => {
    for (const { engine } of trips) engine.destroyRouteMap();
    restoreSizes();
    vi.useRealTimers();
  });

  const start = async (probe: MapProbe): Promise<Trip> => {
    const trip = new Trip(probe);
    trips.push(trip);
    await trip.start();
    return trip;
  };

  it.each(MAP_PROBES)(
    'keeps the vehicle still on the screen and erases the road behind it: %s',
    async (_name, createProbe) => {
      const probe = createProbe();
      const trip = await start(probe);
      let place: { x: number; y: number } | null = null;
      trip.drive(0, 1_300, { step: 12 }, (meters) => {
        const pixel = metersPerPixel(START.lat, probe.zoom());
        expect(ROAD.project(trip.place)!.distance).toBeLessThan(0.5);
        expect(distanceMeters(trip.line[0], trip.place)).toBeLessThan(4 * pixel);
        expect(distanceMeters(trip.line.at(-1)!, END)).toBeLessThan(0.5);

        const seen = probe.screen(trip.place);
        expect(Math.abs(seen.x - WIDTH / 2)).toBeLessThan(1.5);
        expect(seen.y).toBeGreaterThan(HEIGHT / 2);
        // Settled at a steady speed, away from the bend that brings the map closer.
        if (meters > 300 && meters < 700) {
          expect(Math.abs(seen.y - (place ?? seen).y)).toBeLessThan(1.5);
          place = seen;
        }
      });
    },
  );

  it.each(MAP_PROBES)('shows what is left from above: %s', async (_name, createProbe) => {
    const probe = createProbe();
    const trip = await start(probe);
    trip.drive(0, 300);
    trip.engine.setTopView(true);
    vi.advanceTimersByTime(1_500);
    for (const point of [trip.place, CORNER, END]) {
      const { x, y } = probe.screen(point);
      expect(x).toBeGreaterThan(20);
      expect(x).toBeLessThan(WIDTH - 20);
      expect(y).toBeGreaterThan(20);
      expect(y).toBeLessThan(HEIGHT - 20);
    }
    // North is at the top again: the corner is right above the vehicle.
    expect(probe.screen(CORNER).x).toBeCloseTo(probe.screen(trip.place).x, 0);
    expect(distanceMeters(trip.line[0], trip.place)).toBeLessThan(
      4 * metersPerPixel(START.lat, probe.zoom()),
    );
  });

  it('puts the vehicle at the same places whoever draws the map', async () => {
    const seen: MapPoint[][] = [];
    for (const [, createProbe] of MAP_PROBES) {
      TestBed.resetTestingModule();
      const trip = await start(createProbe());
      const places: MapPoint[] = [];
      trip.drive(0, 1_300, { step: 13 }, () => places.push(trip.place));
      seen.push(places);
    }
    const [first, ...others] = seen;
    for (const places of others)
      places.forEach((place, index) =>
        expect(distanceMeters(place, first[index])).toBeLessThan(0.5),
      );
  });
});
