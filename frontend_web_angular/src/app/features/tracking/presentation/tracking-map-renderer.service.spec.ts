import { distanceMeters, offsetPoint } from '../../../shared/maps/map-geometry';
import { FakeMapSurface, IMAGE_MAP } from '../../../shared/maps/testing/fake-map-surface';
import {
  END,
  FACE,
  ROAD,
  START,
  TrackingMapHarness,
  VEHICLE,
  route,
} from './testing/tracking-map-harness';

describe('TrackingMapRendererService', () => {
  let trip: TrackingMapHarness;

  beforeEach(() => {
    vi.useFakeTimers();
    trip = new TrackingMapHarness((milliseconds) => vi.advanceTimersByTime(milliseconds));
  });
  afterEach(() => {
    trip.engine.destroyRouteMap();
    vi.useRealTimers();
  });

  const away = (): number => ROAD.project(trip.vehicle.position)!.distance;
  const driven = (): number => ROAD.project(trip.vehicle.position)!.progress;

  describe('opening the map', () => {
    it('opens one map per place, even asked twice at once', async () => {
      await Promise.all([trip.start(), trip.start()]);
      await trip.start();
      expect(trip.surfaces).toHaveLength(1);
      expect(trip.map.view.focus).toEqual(START);
      const other = document.createElement('div');
      await trip.start(other);
      expect(trip.surfaces).toHaveLength(2);
      expect(trip.surfaces[0].closed).toBe(true);
    });

    it('says when the map cannot open, then opens it at the next try', async () => {
      const { openMap } = trip;
      trip.openMap = () => Promise.reject(new Error('Clé refusée.'));
      await trip.start();
      expect(trip.engine.unavailable()).toBe(true);
      trip.openMap = openMap;
      await trip.start();
      expect(trip.engine.unavailable()).toBe(false);
      expect(trip.surfaces).toHaveLength(1);
    });

    it('says when the provider stops serving the map, then forgets it with the next one', async () => {
      await trip.start();
      expect(trip.engine.unavailable()).toBe(false);
      trip.map.options.events!.failure!();
      expect(trip.engine.unavailable()).toBe(true);
      trip.engine.destroyRouteMap();
      await trip.start();
      expect(trip.engine.unavailable()).toBe(false);
    });

    it('closes a map that opens after the page was left', async () => {
      let ready!: () => void;
      const { openMap } = trip;
      trip.openMap = async (host, options) => {
        await new Promise<void>((resolve) => (ready = resolve));
        return openMap(host, options);
      };
      const opening = trip.start();
      await Promise.resolve();
      await Promise.resolve();
      trip.engine.destroyRouteMap();
      ready();
      await opening;
      expect(trip.map.closed).toBe(true);
      trip.engine.render(trip.state());
      expect(trip.map.markers).toHaveLength(0);
    });

    it('draws what was asked before the map was ready', async () => {
      trip.engine.render(trip.state());
      await trip.start();
      expect(trip.vehicle.position).toEqual(START);
      expect(trip.destination!.position).toEqual(END);
      expect(trip.rest.path.length).toBeGreaterThan(1);
    });

    it('shows the same trip on a map opened again', async () => {
      await trip.start();
      trip.drive(0, 200);
      const { position } = trip.vehicle;
      trip.engine.destroyRouteMap();
      expect(trip.map.closed).toBe(true);
      await trip.start(document.createElement('div'));
      expect(trip.surfaces).toHaveLength(2);
      expect(distanceMeters(trip.vehicle.position, position)).toBeLessThan(15);
      expect(distanceMeters(trip.rest.path[0], trip.vehicle.position)).toBeLessThan(1);
    });

    it('offers satellite images only where they exist', async () => {
      expect(trip.engine.supportsSatellite()).toBe(false);
      trip.engine.setSatellite(true);
      await trip.start();
      expect(trip.engine.supportsSatellite()).toBe(true);
      trip.engine.setSatellite(true);
      expect(trip.map.satellite).toBe(true);
      trip.abilities = IMAGE_MAP;
      await trip.start(document.createElement('div'));
      expect(trip.engine.supportsSatellite()).toBe(false);
    });

    it('works on a map without anything to load in advance', async () => {
      const { openMap } = trip;
      trip.openMap = async (host, options) => {
        const surface = (await openMap(host, options)) as FakeMapSurface;
        return Object.assign(surface, { prepare: undefined });
      };
      await trip.start();
      expect(() => trip.drive(0, 60)).not.toThrow();
    });
  });

  describe('the vehicle', () => {
    beforeEach(() => trip.start());

    it('stays on the road despite a few metres of GPS error', () => {
      for (let meters = 0; meters <= 300; meters += 10) {
        trip.fix(offsetPoint(ROAD.pointAt(meters), meters % 20 ? 90 : 270, 9), { speedKmh: 36 });
        expect(away()).toBeLessThan(0.5);
      }
      expect(driven()).toBeGreaterThan(290);
    });

    it('shows where it really is when it leaves the road', () => {
      trip.drive(0, 200);
      const yard = offsetPoint(ROAD.pointAt(200), 270, 60);
      for (let index = 0; index < 3; index += 1) trip.fix(yard, { speedKmh: 0 });
      expect(distanceMeters(trip.vehicle.position, yard)).toBeLessThan(0.5);
    });

    it('is not pulled onto a road it only crosses', () => {
      for (let east = -60; east <= 60; east += 5) {
        const place = offsetPoint(ROAD.pointAt(300), 90, east);
        trip.fix(place, { speedKmh: 10 });
        if (Math.abs(east) > 6 && east > -50) expect(away()).toBeGreaterThan(5);
      }
    });

    it('does not believe a few vague positions away from the road', () => {
      trip.drive(0, 200);
      const vague = {
        speedKmh: 36,
        accuracyMeters: 90,
      };
      for (let index = 0; index < 3; index += 1) {
        trip.fix(offsetPoint(ROAD.pointAt(210 + index * 10), 270, 70), vague);
        expect(away()).toBeLessThan(0.5);
      }
      // It goes on along the road meanwhile.
      expect(driven()).toBeGreaterThan(215);
      // When they go on, they are true.
      for (const meters of [240, 250]) trip.fix(offsetPoint(ROAD.pointAt(meters), 270, 70), vague);
      expect(away()).toBeGreaterThan(60);
    });

    it('counts a vague position once, however often the page draws it', () => {
      trip.drive(0, 200);
      const vague = trip.state({
        provider: offsetPoint(ROAD.pointAt(210), 270, 70),
        positionTimestampMs: 900_000,
        speedKmh: 36,
        accuracyMeters: 90,
      });
      for (let index = 0; index < 6; index += 1) trip.engine.render(vague);
      vi.advanceTimersByTime(1_000);
      expect(away()).toBeLessThan(0.5);
    });

    it('drives on in a tunnel, then joins the real position', () => {
      trip.drive(0, 200, { step: 20 });
      vi.advanceTimersByTime(6_000);
      expect(driven()).toBeGreaterThan(300);
      expect(away()).toBeLessThan(0.5);
      expect(distanceMeters(trip.rest.path[0], trip.vehicle.position)).toBeLessThan(2);
      trip.engine.render(
        trip.state({
          provider: ROAD.pointAt(260),
          positionTimestampMs: 1_000_000,
          speedKmh: 0,
        }),
      );
      vi.advanceTimersByTime(1_000);
      expect(Math.abs(driven() - 260)).toBeLessThan(1);
    });

    it('faces the road it follows, through the bend too', () => {
      trip.engine.setTopView(true);
      trip.drive(0, 900);
      expect(trip.vehicleAngle).toBeCloseTo(0, 0);
      let steepest = 0;
      let before = trip.vehicleAngle;
      for (let meters = 910; meters <= 1_100; meters += 10) {
        trip.engine.render(
          trip.state({
            provider: ROAD.pointAt(meters),
            positionTimestampMs: 2_000_000 + meters * 100,
            speedKmh: 36,
          }),
        );
        for (let part = 0; part < 60; part += 1) {
          vi.advanceTimersByTime(16.7);
          steepest = Math.max(steepest, Math.abs(trip.vehicleAngle - before));
          before = trip.vehicleAngle;
        }
      }
      expect(trip.vehicleAngle).toBeCloseTo(90, 0);
      // It turns, it does not jump.
      expect(steepest).toBeLessThan(12);
    });

    it('faces the way to go before leaving', () => {
      const east = offsetPoint(START, 90, 500);
      trip.engine.setTopView(true);
      trip.fix(START, { routes: [route({ coordinates: [START, east] })], destination: east });
      expect(trip.vehicleAngle).toBeCloseTo(90, 0);
      // Even from a yard beside the road.
      trip.fix(offsetPoint(START, 180, 25), {
        routes: [route({ coordinates: [START, east] })],
        destination: east,
      });
      expect(trip.vehicleAngle).toBeCloseTo(90, 0);
    });

    it('turns with the phone before leaving, never at a red light', () => {
      trip.engine.setTopView(true);
      trip.fix(START);
      trip.engine.setCompassHeading(200);
      vi.advanceTimersByTime(1_500);
      expect(trip.vehicleAngle).toBeCloseTo(-160, 0);
      trip.drive(0, 100);
      expect(trip.vehicleAngle).toBeCloseTo(0, 0);
      trip.fix(ROAD.pointAt(100), { speedKmh: 0 });
      trip.engine.setCompassHeading(120);
      vi.advanceTimersByTime(1_500);
      expect(trip.vehicleAngle).toBeCloseTo(0, 0);
    });

    it('faces where it goes when it drives the wrong way', () => {
      trip.engine.setTopView(true);
      trip.drive(500, 400);
      expect(Math.abs(trip.vehicleAngle)).toBeCloseTo(180, 0);
    });

    it('does not spin while it waits, whatever the GPS says', () => {
      trip.engine.setTopView(true);
      trip.drive(0, 200);
      for (let index = 0; index < 8; index += 1) {
        trip.fix(offsetPoint(ROAD.pointAt(200), index * 135, 9), { speedKmh: 0 });
        expect(trip.vehicleAngle).toBeCloseTo(0, 0);
      }
    });

    it('starts a new trip from its new place, without flying there', () => {
      trip.drive(0, 200);
      trip.engine.resetTravelerMarker();
      trip.engine.render(trip.state({ provider: ROAD.pointAt(50), positionTimestampMs: 900_000 }));
      expect(driven()).toBeCloseTo(50, 0);
    });

    it('disappears with its position', () => {
      trip.fix(START);
      const before = trip.map.markers.length;
      trip.engine.render(trip.state({ provider: null }));
      expect(trip.map.markers).toHaveLength(before - 1);
      expect(trip.destination).toBeDefined();
    });

    it('stands exactly on the destination at the arrival', () => {
      trip.drive(1_400, 1_480);
      trip.engine.render(trip.state({ provider: END, arrived: true, routes: [] }));
      expect(trip.vehicle.position).toEqual(END);
    });

    it('is smaller from above, so that it never hides the road', () => {
      const scale = (): number =>
        Number(
          /scale\(([\d.]+)\)/.exec(
            trip.vehicle.content.querySelector<HTMLElement>('.jokko-tracking-vehicle')!
              .parentElement!.style.transform,
          )![1],
        );
      trip.fix(START);
      trip.map.moveByHand({ zoom: 17 });
      expect(scale()).toBeCloseTo(1, 2);
      trip.map.moveByHand({ zoom: 12 });
      expect(scale()).toBeCloseTo(0.55, 2);
      trip.map.moveByHand({ zoom: 21 });
      expect(scale()).toBeCloseTo(1.15, 2);
    });

    it('keeps its picture while nothing changes in it', () => {
      trip.fix(START);
      const { content } = trip.vehicle;
      const card = trip.destination!.content;
      trip.drive(0, 50);
      expect(trip.vehicle.content).toBe(content);
      expect(trip.destination!.content).toBe(card);
      trip.fix(ROAD.pointAt(60), {
        travelerMarker: FACE,
        destinationMarker: { ...trip.state().destinationMarker, etaLabel: '3 min' },
      });
      expect(trip.vehicle.content.querySelector('.jokko-tracking-heading')).not.toBeNull();
      expect(trip.destination!.content.textContent).toContain('3 min');
      expect(trip.map.markers).toHaveLength(2);
    });

    it('shows a dot instead of an arrow while the itinerary is computed', () => {
      const arrow = { ...VEHICLE, kind: 'navigation' as const, imageUrl: null };
      trip.fix(START, { travelerMarker: arrow, routes: [], routeCalculating: true });
      expect(trip.vehicle.content.querySelector('.jokko-tracking-navigation-dot')).not.toBeNull();
      trip.fix(START, { travelerMarker: arrow });
      expect(trip.vehicle.content.querySelector('.jokko-tracking-navigation-arrow')).not.toBeNull();
    });

    it('rests when nothing moves', () => {
      trip.drive(0, 100);
      trip.fix(ROAD.pointAt(100), { speedKmh: 0 });
      vi.advanceTimersByTime(5_000);
      expect(vi.getTimerCount()).toBe(0);
      const moves = trip.map.moves.length;
      vi.advanceTimersByTime(5_000);
      expect(trip.map.moves).toHaveLength(moves);
    });

    it('stops with the map', () => {
      trip.drive(0, 100, { step: 20 });
      trip.engine.destroyRouteMap();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
