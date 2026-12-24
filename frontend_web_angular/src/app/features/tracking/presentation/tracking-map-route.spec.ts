import { distanceMeters, metersPerPixel, offsetPoint } from '../../../shared/maps/map-geometry';
import type { TrackingMapNavigationStep } from './tracking-map.models';
import { RoutePath } from './route-path';
import {
  CLIENT,
  CORNER,
  END,
  FACE,
  LINK_COLOR,
  OTHER_COLOR,
  ROAD,
  ROUTE_COLOR,
  START,
  TrackingMapHarness,
  pathLength,
  route,
} from './testing/tracking-map-harness';

const FORK = offsetPoint(START, 0, 400);
/** Leaves the road after 400 m and joins its end another way. */
const OTHER = route({
  id: 'other',
  selected: false,
  coordinates: [START, FORK, offsetPoint(FORK, 90, 500), END],
});

const step = (progress: number, instruction: string): TrackingMapNavigationStep => ({
  id: instruction,
  instruction,
  maneuver: null,
  distanceMeters: null,
  start: ROAD.pointAt(progress),
  end: null,
});

describe('the itinerary on the map', () => {
  let trip: TrackingMapHarness;

  beforeEach(async () => {
    vi.useFakeTimers();
    trip = new TrackingMapHarness((milliseconds) => vi.advanceTimersByTime(milliseconds));
    await trip.start();
  });
  afterEach(() => {
    trip.engine.destroyRouteMap();
    vi.useRealTimers();
  });

  const pixel = (): number => metersPerPixel(START.lat, trip.map.view.zoom);

  describe.each([
    ['the driver', {}, false],
    ['the driver from above', {}, true],
    ['the client', { ...CLIENT, travelerMarker: FACE }, true],
  ])('seen by %s', (_name, viewer, topView) => {
    it('erases the road already driven, right behind the vehicle', () => {
      trip.engine.setTopView(topView);
      let seen = 0;
      for (let meters = 0; meters <= 1_400; meters += 20) {
        trip.engine.render(
          trip.state({
            ...viewer,
            provider: ROAD.pointAt(meters),
            positionTimestampMs: 1_000 + meters * 50,
            speedKmh: 72,
          }),
        );
        for (let part = 0; part < 5; part += 1) {
          vi.advanceTimersByTime(200);
          const { position } = trip.vehicle;
          const driven = ROAD.project(position)!.progress;
          const [first] = trip.rest.path;
          expect(distanceMeters(first, position)).toBeLessThan(3.5 * pixel());
          expect(Math.abs(pathLength(trip.rest.path) - (ROAD.length - driven))).toBeLessThan(
            3.5 * pixel(),
          );
          seen = Math.max(seen, driven);
        }
      }
      expect(seen).toBeGreaterThan(1_380);
      expect(trip.linesOf(ROUTE_COLOR)).toHaveLength(1);
    });
  });

  it('gives the road back to a vehicle that returns along it', () => {
    trip.drive(0, 500);
    expect(pathLength(trip.rest.path)).toBeLessThan(1_010);
    trip.drive(490, 200, { step: 10 });
    const driven = ROAD.project(trip.vehicle.position)!.progress;
    expect(Math.abs(driven - 195)).toBeLessThan(10);
    expect(pathLength(trip.rest.path)).toBeCloseTo(ROAD.length - driven, -1);
  });

  it('keeps what is left to drive while the vehicle is beside the road', () => {
    trip.drive(0, 300);
    const before = pathLength(trip.rest.path);
    for (let away = 30; away <= 90; away += 10)
      trip.fix(offsetPoint(ROAD.pointAt(300), 270, away), {
        speedKmh: 36,
        routeMatchMode: 'SUSPECTED_OFF_ROUTE',
      });
    expect(distanceMeters(trip.vehicle.position, ROAD.pointAt(300))).toBeGreaterThan(80);
    expect(Math.abs(pathLength(trip.rest.path) - before)).toBeLessThan(40);
  });

  it('replaces the itinerary at once when a new one comes', () => {
    trip.drive(0, 300);
    const detour = [ROAD.pointAt(300), offsetPoint(ROAD.pointAt(300), 90, 500), END];
    trip.fix(ROAD.pointAt(300), { routes: [route({ id: 'detour', coordinates: detour })] });
    expect(trip.linesOf(ROUTE_COLOR)).toHaveLength(1);
    expect(trip.rest.path.at(1)).toEqual(detour[1]);
    trip.engine.resetRoute();
    expect(trip.map.lines).toHaveLength(0);
    expect(trip.dots).toHaveLength(0);
  });

  it('removes the itinerary at the arrival', () => {
    trip.drive(1_400, 1_500);
    trip.fix(END, { arrived: true, routes: [] });
    expect(trip.map.lines).toHaveLength(0);
  });

  it('does not draw again what did not change', () => {
    trip.fix(START);
    const line = trip.rest;
    trip.fix(START, { routes: [route({ coordinates: [START, CORNER, END] })] });
    expect(trip.rest).toBe(line);
  });

  it('draws the itinerary wider from close', () => {
    trip.engine.setTopView(true);
    trip.fix(START);
    const far = trip.rest.weight;
    trip.map.moveByHand({ zoom: 19 });
    expect(trip.rest.weight).toBeGreaterThan(far);
  });

  describe('with another way', () => {
    const both = { routes: [route(), OTHER] };

    it('draws it under the chosen one, and lets the driver take it', () => {
      trip.fix(START, both);
      expect(trip.map.lines.map((line) => line.color)).toEqual([OTHER_COLOR, ROUTE_COLOR]);
      trip.linesOf(OTHER_COLOR)[0].onClick!();
      expect(trip.chosen).toEqual(['other']);
      expect(trip.rest.onClick).toBeUndefined();
    });

    it('erases the part already driven of it too', () => {
      trip.drive(0, 300, both);
      const [other] = trip.linesOf(OTHER_COLOR);
      expect(distanceMeters(other.path[0], trip.vehicle.position)).toBeLessThan(15);
    });

    it('removes it once the fork is behind', () => {
      trip.drive(0, 380, both);
      expect(trip.linesOf(OTHER_COLOR)).toHaveLength(1);
      trip.drive(390, 460, both);
      expect(trip.linesOf(OTHER_COLOR)).toHaveLength(0);
      // Not even when the vehicle turns around for a moment.
      trip.drive(450, 420, both);
      expect(trip.linesOf(OTHER_COLOR)).toHaveLength(0);
    });

    it('does not show it to the client', () => {
      trip.engine.setTopView(true);
      trip.fix(START, { ...both, ...CLIENT });
      expect(trip.map.lines.map((line) => line.color)).toEqual([ROUTE_COLOR]);
    });

    it('swaps both when the driver chooses the other one', () => {
      trip.fix(START, both);
      trip.fix(START, { routes: [route({ selected: false }), { ...OTHER, selected: true }] });
      expect(trip.map.lines.map((line) => line.color)).toEqual([OTHER_COLOR, ROUTE_COLOR]);
      expect(pathLength(trip.rest.path)).toBeCloseTo(new RoutePath(OTHER.coordinates).length, 0);
    });
  });

  describe('where the road does not reach', () => {
    it('links the vehicle to the start of the itinerary until it gets there', () => {
      const yard = offsetPoint(START, 270, 60);
      trip.fix(yard);
      const [link] = trip.linesOf(LINK_COLOR);
      expect(link.path[0]).toEqual(yard);
      expect(link.path[1]).toEqual(START);
      trip.fix(offsetPoint(START, 270, 30), { speedKmh: 10 });
      expect(
        distanceMeters(trip.linesOf(LINK_COLOR)[0].path[0], trip.vehicle.position),
      ).toBeLessThan(3);
      trip.drive(0, 60);
      expect(trip.linesOf(LINK_COLOR)).toHaveLength(0);
      // Leaving the road later is not a departure.
      trip.fix(offsetPoint(ROAD.pointAt(60), 270, 40), { speedKmh: 10 });
      expect(trip.linesOf(LINK_COLOR)).toHaveLength(0);
    });

    it('links the end of the itinerary to a destination away from the road', () => {
      const house = offsetPoint(END, 0, 45);
      trip.fix(START, { destination: house });
      expect(trip.linesOf(LINK_COLOR).map((line) => line.path)).toEqual([[END, house]]);
    });

    it('draws no link while another itinerary is on its way', () => {
      trip.fix(offsetPoint(START, 270, 60), { routeMatchMode: 'REROUTING' });
      expect(trip.linesOf(LINK_COLOR)).toHaveLength(0);
    });
  });

  describe('manoeuvres', () => {
    const steps = Array.from({ length: 20 }, (_, index) => step(index * 70, `étape ${index}`));
    const guided = { routes: [route({ navigationSteps: steps })] };

    it('shows the next ones, never those behind', () => {
      trip.fix(START, guided);
      expect(trip.dots.map((dot) => dot.title)).toEqual(
        steps.slice(1, 13).map(({ instruction }) => instruction),
      );
      trip.drive(0, 300, guided);
      const titles = trip.dots.map((dot) => dot.title);
      expect(titles[0]).toBe('étape 5');
      expect(titles).toHaveLength(12);
    });

    it('leaves them to the driver, under the vehicle', () => {
      trip.fix(START, guided);
      expect(trip.dots.every((dot) => dot.zIndex! < trip.destination!.zIndex!)).toBe(true);
      expect(trip.destination!.zIndex!).toBeLessThan(trip.vehicle.zIndex!);
      trip.fix(START, { ...guided, ...CLIENT });
      expect(trip.dots).toHaveLength(0);
    });
  });
});
