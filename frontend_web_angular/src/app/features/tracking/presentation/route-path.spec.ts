import { distanceMeters } from '../../../shared/maps/map-geometry';
import { RoutePath } from './route-path';

const START = { lat: 14.7, lng: -17.45 };
const CORNER = { lat: 14.701, lng: -17.45 };
const END = { lat: 14.701, lng: -17.449 };
const CORNER_METERS = distanceMeters(START, CORNER);

describe('RoutePath', () => {
  const route = new RoutePath([START, CORNER, END]);

  it('finds the place of a position on the road', () => {
    const place = route.project({ lat: 14.7005, lng: -17.4499 })!;
    expect(place.progress).toBeCloseTo(CORNER_METERS / 2, 0);
    expect(place.distance).toBeCloseTo(10.8, 0);
  });

  it('gives the point and the direction at a distance', () => {
    expect(route.pointAt(0)).toEqual(START);
    expect(route.pointAt(route.length + 50)).toEqual(END);
    expect(route.pointAt(CORNER_METERS + 5).lng).toBeGreaterThan(-17.45);
    expect(route.headingAt(20)).toBeCloseTo(0, 1);
    // A bend is taken progressively, half way in the corner.
    expect(route.headingAt(CORNER_METERS)).toBeCloseTo(45, 0);
    expect(route.headingAt(CORNER_METERS + 20)).toBeCloseTo(90, 1);
  });

  it('keeps only what is left to drive', () => {
    const left = route.after(CORNER_METERS / 2);
    expect(left).toHaveLength(3);
    expect(left[0].lat).toBeCloseTo(14.7005, 6);
    expect(left.slice(1)).toEqual([CORNER, END]);
    expect(route.after(CORNER_METERS + 10)).toHaveLength(2);
    expect(route.after(0)).toEqual([START, CORNER, END]);
    expect(route.after(route.length)).toHaveLength(0);
  });

  it('stops the remaining path at a given distance', () => {
    const next = route.after(CORNER_METERS - 20, 30);
    expect(next).toHaveLength(3);
    expect(distanceMeters(next[0], next[1]) + distanceMeters(next[1], next[2])).toBeCloseTo(30, 1);
  });

  it('keeps the current passage where the road crosses itself', () => {
    const loop = new RoutePath([
      START,
      { lat: 14.702, lng: -17.45 },
      { lat: 14.702, lng: -17.449 },
      { lat: 14.7, lng: -17.44995 },
    ]);
    const near = { lat: 14.70005, lng: -17.44999 };
    expect(loop.project(near, 5)!.progress).toBeLessThan(20);
    expect(loop.project(near, loop.length - 10)!.progress).toBeGreaterThan(loop.length - 20);
  });

  it('looks ahead in a hairpin, where before and after are the same place', () => {
    const hairpin = new RoutePath([START, CORNER, START]);
    expect(hairpin.headingAt(CORNER_METERS)).toBeCloseTo(180, 0);
  });

  it('ignores repeated points', () => {
    const doubled = new RoutePath([START, START, CORNER, CORNER, END]);
    expect(doubled.length).toBeCloseTo(route.length, 3);
    expect(doubled.headingAt(0)).toBeCloseTo(0, 1);
  });
});
