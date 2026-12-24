import {
  angleGap,
  bearingDegrees,
  cameraForPoints,
  distanceMeters,
  metersPerPixel,
  offsetPoint,
  screenPoint,
  turnBy,
} from './map-geometry';

const DAKAR = { lat: 14.7, lng: -17.45 };

describe('map geometry', () => {
  it('measures distances and directions on the ground', () => {
    expect(distanceMeters(DAKAR, { lat: 14.701, lng: -17.45 })).toBeCloseTo(111.3, 0);
    expect(bearingDegrees(DAKAR, { lat: 14.71, lng: -17.45 })).toBeCloseTo(0, 5);
    expect(bearingDegrees(DAKAR, { lat: 14.7, lng: -17.44 })).toBeCloseTo(90, 5);
    expect(bearingDegrees(DAKAR, DAKAR)).toBeNull();
  });

  it('moves a point by a distance in a direction', () => {
    const east = offsetPoint(DAKAR, 90, 100);
    expect(distanceMeters(DAKAR, east)).toBeCloseTo(100, 1);
    expect(bearingDegrees(DAKAR, east)).toBeCloseTo(90, 5);
  });

  it('compares directions across north', () => {
    expect(angleGap(350, 10)).toBe(20);
    expect(turnBy(350, 10)).toBe(20);
    expect(turnBy(10, 350)).toBe(-20);
  });

  it('gives the size of a pixel, the same for every provider', () => {
    // 256 px tiles: the whole equator over 256 × 2^17 pixels.
    expect(metersPerPixel(0, 17)).toBeCloseTo(40_075_016.7 / (256 * 2 ** 17), 3);
    expect(metersPerPixel(60, 17)).toBeCloseTo(metersPerPixel(0, 17) / 2, 5);
  });
});

describe('cameraForPoints', () => {
  const size = { width: 400, height: 600 };
  const padding = { top: 120, right: 60, bottom: 80, left: 100 };
  const points = [DAKAR, { lat: 14.72, lng: -17.46 }, { lat: 14.71, lng: -17.44 }];

  it('frames every point inside the margins, as close as possible', () => {
    const camera = cameraForPoints(points, size, padding, { maxZoom: 19 });
    const onScreen = points.map((point) => screenPoint(point, camera, size));
    for (const { x, y } of onScreen) {
      expect(x).toBeGreaterThanOrEqual(100 - 0.01);
      expect(x).toBeLessThanOrEqual(340 + 0.01);
      expect(y).toBeGreaterThanOrEqual(120 - 0.01);
      expect(y).toBeLessThanOrEqual(520 + 0.01);
    }
    const width = Math.max(...onScreen.map(({ x }) => x)) - Math.min(...onScreen.map(({ x }) => x));
    const height =
      Math.max(...onScreen.map(({ y }) => y)) - Math.min(...onScreen.map(({ y }) => y));
    expect(Math.max(width / 240, height / 400)).toBeCloseTo(1, 5);
  });

  it('rounds the zoom down for a map that only has whole levels', () => {
    const exact = cameraForPoints(points, size, padding, { maxZoom: 19 });
    const whole = cameraForPoints(points, size, padding, { maxZoom: 19, wholeZoom: true });
    expect(whole.zoom).toBe(Math.floor(exact.zoom));
  });

  it('does not zoom endlessly on points lying together', () => {
    const camera = cameraForPoints([DAKAR, DAKAR], size, padding, { maxZoom: 17 });
    expect(camera.zoom).toBe(17);
    // The middle of the free area, not of the screen.
    expect(screenPoint(DAKAR, camera, size).x).toBeCloseTo(220, 1);
    expect(screenPoint(DAKAR, camera, size).y).toBeCloseTo(320, 1);
  });

  it('survives a map without a size yet', () => {
    const camera = cameraForPoints(points, { width: 0, height: 0 }, padding, { maxZoom: 17 });
    expect(Number.isFinite(camera.zoom)).toBe(true);
    expect(Number.isFinite(camera.focus.lat)).toBe(true);
  });
});
