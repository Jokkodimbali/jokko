import type { MapPoint } from '../../../shared/maps/map.models';
import {
  distanceMeters,
  metersPerPixel,
  offsetPoint,
  screenPoint,
} from '../../../shared/maps/map-geometry';
import { IMAGE_MAP } from '../../../shared/maps/testing/fake-map-surface';
import {
  CLIENT,
  END,
  ROAD,
  START,
  TrackingMapHarness,
  route,
} from './testing/tracking-map-harness';

describe('the views of the map', () => {
  let trip: TrackingMapHarness;

  beforeEach(() => {
    vi.useFakeTimers();
    trip = new TrackingMapHarness((milliseconds) => vi.advanceTimersByTime(milliseconds));
  });
  afterEach(() => {
    trip.engine.destroyRouteMap();
    vi.useRealTimers();
  });

  /** Pixels between the vehicle and the place around which the map turns. */
  const drift = (): number =>
    distanceMeters(trip.map.view.focus, trip.vehicle.position) /
    metersPerPixel(START.lat, trip.map.view.zoom);
  const inFrame = (point: MapPoint, margin = 0): boolean => {
    const size = trip.map.size();
    const { x, y } = screenPoint(point, trip.map.view, size);
    return x >= margin && y >= margin && x <= size.width - margin && y <= size.height - margin;
  };
  const button = (label: string): HTMLButtonElement =>
    trip.host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

  describe.each([
    ['a vector map', undefined],
    ['a map made of images', IMAGE_MAP],
  ])('driving on %s', (_name, abilities) => {
    beforeEach(async () => {
      if (abilities) trip.abilities = abilities;
      await trip.start();
    });

    it('stays on the vehicle, with the road ahead at the top', () => {
      trip.drive(0, 1_300, {}, (meters) => {
        if (meters < 20) return;
        expect(drift()).toBeLessThan(0.01);
        expect(trip.map.view.ahead).toBeGreaterThan(5);
        // The vehicle points to the top: the map turns with it.
        if (Math.abs(meters - 1_000) > 40) expect(Math.abs(trip.vehicleAngle)).toBeLessThan(3.1);
      });
      expect(trip.map.view.bearing).toBeCloseTo(90, 0);
      expect(trip.engine.cameraMode()).toBe('FOLLOWING');
    });

    it('leaves the map to the hand that moves it, until the driver comes back', () => {
      trip.drive(0, 100);
      const elsewhere = offsetPoint(START, 90, 800);
      trip.map.moveByHand({ focus: elsewhere });
      expect(trip.engine.cameraMode()).toBe('FREE');
      trip.drive(110, 200);
      expect(trip.map.view.focus).toEqual(elsewhere);
      expect(trip.engine.cameraMode()).toBe('FREE');

      trip.engine.recenterNavigationCamera();
      vi.advanceTimersByTime(1_000);
      expect(trip.engine.cameraMode()).toBe('FOLLOWING');
      expect(drift()).toBeLessThan(0.01);
    });

    it('keeps the vehicle turned the right way when the map no longer follows it', () => {
      trip.drive(0, 900);
      trip.map.moveByHand({ focus: START });
      trip.drive(910, 1_300);
      // The map still has the north at the top; the vehicle now goes east.
      expect(trip.vehicleAngle).toBeCloseTo(90, 0);
    });

    it('changes the zoom with the buttons without letting the vehicle go', () => {
      trip.drive(0, 60);
      const before = trip.map.view.zoom;
      button('Dézoomer').click();
      trip.drive(70, 150);
      expect(trip.map.view.zoom).toBeCloseTo(before - 1, 1);
      expect(trip.engine.cameraMode()).toBe('FOLLOWING');
      expect(drift()).toBeLessThan(0.01);
      for (let index = 0; index < 12; index += 1) button('Zoomer').click();
      trip.drive(160, 240);
      expect(trip.map.view.zoom).toBeCloseTo(trip.map.abilities.maxZoom, 1);
      // Seeing the whole trip and coming back restores the automatic zoom.
      trip.engine.setTopView(true);
      vi.advanceTimersByTime(1_000);
      trip.engine.setTopView(false);
      trip.drive(250, 300);
      expect(trip.map.view.zoom).toBeCloseTo(before, 0);
    });

    it('shows what is left of the trip from above, north up', () => {
      trip.drive(0, 200);
      trip.engine.setTopView(true);
      vi.advanceTimersByTime(1_500);
      expect(trip.engine.cameraMode()).toBe('OVERVIEW');
      expect(trip.map.view.bearing ?? 0).toBe(0);
      expect(trip.map.view.tilt ?? 0).toBe(0);
      for (const point of [trip.vehicle.position, ROAD.pointAt(1_000), END])
        expect(inFrame(point, 40)).toBe(true);
      expect(trip.vehicleAngle).toBeCloseTo(0, 0);
    });

    it('comes to the street of the destination at the arrival', () => {
      trip.drive(1_300, 1_480);
      trip.fix(END, { arrived: true, routes: [], speedKmh: 0 });
      vi.advanceTimersByTime(1_000);
      expect(trip.engine.cameraMode()).toBe('ARRIVAL');
      expect(trip.map.view.zoom).toBeGreaterThanOrEqual(16);
      expect(trip.map.view.bearing ?? 0).toBe(0);
      expect(inFrame(END, 60)).toBe(true);
    });

    it('shows the destination even when the arrival is declared from far away', () => {
      trip.map.resize({ width: 360, height: 480 });
      trip.drive(0, 100);
      trip.fix(ROAD.pointAt(100), { arrived: true, routes: [], speedKmh: 0 });
      vi.advanceTimersByTime(1_000);
      expect(trip.map.view.zoom).toBeGreaterThanOrEqual(16);
      expect(inFrame(END, 60)).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('shows a vehicle that waits a few houses away too', () => {
      const near = offsetPoint(END, 270, 180);
      trip.map.resize({ width: 360, height: 480 });
      trip.drive(0, 60);
      trip.fix(near, { arrived: true, routes: [], speedKmh: 0 });
      vi.advanceTimersByTime(1_000);
      expect(inFrame(END, 24)).toBe(true);
      expect(inFrame(near, 24)).toBe(true);
    });
  });

  it('goes from one view to the other without a jump', async () => {
    await trip.start();
    trip.drive(0, 200);
    let { zoom, bearing = 0 } = trip.map.view;
    const frames = (): void => {
      for (let index = 0; index < 60; index += 1) {
        vi.advanceTimersByTime(17);
        const { view } = trip.map;
        expect(Math.abs(view.zoom - zoom)).toBeLessThan(0.6);
        expect(Math.abs((view.bearing ?? 0) - bearing)).toBeLessThan(12);
        ({ zoom, bearing = 0 } = view);
      }
    };
    trip.engine.setTopView(true);
    frames();
    expect(zoom).toBeLessThan(16);
    trip.engine.setTopView(false);
    frames();
    expect(zoom).toBeGreaterThan(18);
  });

  it('lets a map made of images animate its own zoom, once', async () => {
    trip.abilities = IMAGE_MAP;
    await trip.start();
    trip.drive(0, 200);
    trip.map.moves.length = 0;
    trip.engine.setTopView(true);
    vi.advanceTimersByTime(1_000);
    expect(trip.map.moves.filter(({ smoothly }) => smoothly)).toHaveLength(1);
    expect(trip.map.moves[0].smoothly).toBe(true);
    for (const { camera } of trip.map.moves) expect(Number.isInteger(camera.zoom)).toBe(true);
  });

  it('keeps north up on a map that cannot turn', async () => {
    trip.abilities = { ...IMAGE_MAP, rotation: false };
    await trip.start();
    trip.drive(900, 1_200);
    expect(trip.map.view.bearing ?? 0).toBe(0);
    expect(trip.map.view.ahead ?? 0).toBe(0);
    expect(trip.vehicleAngle).toBeCloseTo(90, 0);
  });

  it('does not shake with the compass', async () => {
    await trip.start();
    trip.fix(START);
    trip.engine.setCompassHeading(200);
    vi.advanceTimersByTime(2_000);
    expect(trip.map.view.bearing).toBeCloseTo(200, 0);
    const { bearing } = trip.map.view;
    for (const tremor of [201.5, 198.6, 202, 199]) {
      trip.engine.setCompassHeading(tremor);
      vi.advanceTimersByTime(300);
      expect(trip.map.view.bearing).toBe(bearing);
    }
    trip.engine.setCompassHeading(260);
    vi.advanceTimersByTime(2_000);
    expect(trip.map.view.bearing).toBeCloseTo(260, 0);
  });

  it('shows more road at speed on images, without hesitating', async () => {
    trip.abilities = IMAGE_MAP;
    await trip.start();
    trip.drive(0, 60, { step: 10 });
    expect(trip.map.view.zoom).toBe(17);
    trip.drive(70, 110, { step: 13 });
    expect(trip.map.view.zoom).toBe(16);
    trip.drive(120, 150, { step: 11 });
    expect(trip.map.view.zoom).toBe(16);
    trip.drive(160, 200, { step: 8 });
    expect(trip.map.view.zoom).toBe(17);
  });

  it('loads the road ahead of a driver only', async () => {
    await trip.start();
    trip.drive(0, 20, { step: 2 });
    expect(trip.map.prepared).toHaveLength(0);
    trip.drive(20, 60);
    const { path } = trip.map.prepared.at(-1)!;
    expect(distanceMeters(path[0], trip.vehicle.position)).toBeLessThan(25);
    expect(distanceMeters(path[0], path.at(-1)!)).toBeLessThanOrEqual(701);
    const before = trip.map.prepared.length;
    trip.drive(70, 100, CLIENT);
    expect(trip.map.prepared).toHaveLength(before);
  });

  it('makes room for the instructions over a driver’s map', async () => {
    await trip.start();
    const bar = trip.host.querySelector<HTMLElement>('.jokko-map-zoom')!;
    trip.fix(START);
    expect(parseInt(bar.style.marginTop, 10)).toBeGreaterThan(60);
    trip.fix(START, CLIENT);
    expect(parseInt(bar.style.marginTop, 10)).toBe(0);
  });

  describe('for the client', () => {
    beforeEach(async () => {
      trip.engine.setTopView(true);
      await trip.start();
    });

    it('holds still while the vehicle stays in view, and comes closer as it approaches', () => {
      trip.drive(0, 30, CLIENT);
      const first = trip.map.view.zoom;
      const moves = trip.map.moves.length;
      trip.drive(40, 200, CLIENT);
      expect(trip.map.moves).toHaveLength(moves);
      trip.drive(210, 1_350, { ...CLIENT, step: 20 }, () =>
        expect(inFrame(trip.vehicle.position, 15)).toBe(true),
      );
      expect(trip.map.view.zoom).toBeGreaterThan(first + 0.9);
      expect(inFrame(END, 15)).toBe(true);
    });

    it('never takes the place of the driver', () => {
      trip.engine.setTopView(false);
      trip.drive(0, 100, CLIENT);
      expect(trip.engine.cameraMode()).toBe('OVERVIEW');
      expect(trip.map.view.bearing ?? 0).toBe(0);
    });

    it('follows a vehicle that takes another way', () => {
      trip.drive(0, 100, CLIENT);
      for (let west = 100; west <= 1_500; west += 100)
        trip.fix(offsetPoint(ROAD.pointAt(100), 270, west), { ...CLIENT, speedKmh: 0 });
      vi.advanceTimersByTime(1_000);
      expect(inFrame(trip.vehicle.position, 15)).toBe(true);
      expect(inFrame(END, 15)).toBe(true);
    });

    it('comes back to the whole trip after looking elsewhere', () => {
      trip.drive(0, 100, CLIENT);
      button('Zoomer').click();
      expect(trip.engine.cameraMode()).toBe('FREE');
      trip.map.moveByHand({ focus: offsetPoint(START, 180, 5_000) });
      trip.drive(110, 150, CLIENT);
      expect(inFrame(END)).toBe(false);
      trip.engine.recenterNavigationCamera();
      vi.advanceTimersByTime(1_000);
      expect(trip.engine.cameraMode()).toBe('OVERVIEW');
      expect(inFrame(END, 40)).toBe(true);
    });

    it('frames the trip again when the map changes size', () => {
      trip.drive(0, 100, CLIENT);
      trip.map.resize({ width: 1_000, height: 300 });
      vi.advanceTimersByTime(1_000);
      for (const point of [trip.vehicle.position, ROAD.pointAt(1_000), END])
        expect(inFrame(point, 20)).toBe(true);
    });

    it('waits for the map to have a size', () => {
      trip.map.dimensions = { width: 0, height: 0 };
      trip.drive(0, 50, CLIENT);
      expect(trip.map.moves).toHaveLength(0);
      trip.map.resize({ width: 400, height: 600 });
      vi.advanceTimersByTime(1_000);
      expect(inFrame(END, 40)).toBe(true);
    });

    it('shows the destination while nobody has left yet', () => {
      trip.engine.render(trip.state({ ...CLIENT, provider: null, routes: [] }));
      vi.advanceTimersByTime(1_000);
      expect(inFrame(END, 100)).toBe(true);
    });

    it('frames another destination at once', () => {
      trip.drive(0, 100, CLIENT);
      const next = offsetPoint(END, 90, 4_000);
      trip.fix(ROAD.pointAt(110), {
        ...CLIENT,
        destination: next,
        routes: [route({ coordinates: [ROAD.pointAt(110), END, next] })],
      });
      vi.advanceTimersByTime(1_000);
      expect(inFrame(next, 40)).toBe(true);
    });
  });
});
