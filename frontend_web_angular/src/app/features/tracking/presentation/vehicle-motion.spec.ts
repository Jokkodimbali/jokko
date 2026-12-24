import type { MapPoint } from '../../../shared/maps/map.models';
import { distanceMeters, offsetPoint } from '../../../shared/maps/map-geometry';
import { RoutePath } from './route-path';
import { VehicleMotion, type VehicleSample } from './vehicle-motion';

const START = { lat: 14.7, lng: -17.45 };
const NORTH = new RoutePath([START, { lat: 14.72, lng: -17.45 }]);

/** A fix on the road, `progress` metres after its start. */
function onRoad(route: RoutePath, progress: number, at: number, speedKmh: number): VehicleSample {
  return {
    at,
    position: route.pointAt(progress),
    progress,
    speedKmh,
    heading: null,
    predict: true,
  };
}

function offRoad(position: MapPoint, at: number | null, speedKmh = 0): VehicleSample {
  return { at, position, progress: null, speedKmh, heading: null, predict: true };
}

describe('VehicleMotion', () => {
  it('shows the first position at once', () => {
    const motion = new VehicleMotion();
    expect(motion.at(0)).toBeNull();
    motion.accept(onRoad(NORTH, 10, 1_000, 0), NORTH, 0);
    expect(motion.at(0)).toEqual({ position: NORTH.pointAt(10), progress: 10, moving: false });
  });

  it('glides during the time between two fixes instead of jumping', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 10), NORTH, 0);
    motion.accept(onRoad(NORTH, 8, 3_000, 10), NORTH, 5_000);
    expect(motion.at(5_000)!.progress).toBeCloseTo(0, 5);
    expect(motion.at(6_000)!.progress).toBeCloseTo(4, 5);
    expect(motion.at(6_000)!.moving).toBe(true);
    expect(motion.at(7_000)).toEqual({ position: NORTH.pointAt(8), progress: 8, moving: false });
  });

  it('drives a fast vehicle where it is now, not where its last fix was', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 90), NORTH, 0);
    motion.accept(onRoad(NORTH, 25, 2_000, 90), NORTH, 1_000);
    expect(motion.at(2_000)!.progress).toBeCloseTo(50, 5);
  });

  it.each([
    ['on time', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ['late or early', [0, 120, -80, 150, -100, 60, 140, -120, 90, 0]],
  ])('moves without stopping when fixes come %s', (_label, delays) => {
    const motion = new VehicleMotion();
    const speed = 50 / 3.6;
    let next = 0;
    let slowest = Number.POSITIVE_INFINITY;
    let fastest = 0;
    let before: number | null = null;
    for (let now = 0; now <= 9_000; now += 20) {
      while (next < delays.length && now >= next * 1_000 + Math.max(0, delays[next])) {
        motion.accept(onRoad(NORTH, next * speed, next * 1_000, 50), NORTH, now);
        next += 1;
      }
      const progress = motion.at(now)!.progress!;
      // The first glide starts from rest and catches up.
      if (before !== null && now > 2_500) {
        slowest = Math.min(slowest, (progress - before) / 0.02);
        fastest = Math.max(fastest, (progress - before) / 0.02);
      }
      before = progress;
    }
    expect(slowest).toBeGreaterThan(speed * 0.7);
    expect(fastest).toBeLessThan(speed * 1.3);
  });

  it('follows the bend of the road between two fixes', () => {
    const corner = { lat: 14.7, lng: -17.499 };
    const bend = new RoutePath([{ lat: 14.7, lng: -17.5 }, corner, { lat: 14.701, lng: -17.499 }]);
    const motion = new VehicleMotion();
    motion.accept(onRoad(bend, 0, 1_000, 0), bend, 0);
    motion.accept(onRoad(bend, bend.length, 2_000, 0), bend, 0);
    expect(distanceMeters(motion.at(490)!.position, corner)).toBeLessThan(3);
  });

  it('keeps driving along the road when the signal is lost, then joins the real position', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 72), NORTH, 0);
    motion.accept(onRoad(NORTH, 20, 2_000, 72), NORTH, 1_000);
    // 20 m/s: at once after the glide, without a pause.
    expect(motion.at(2_500)!.progress).toBeCloseTo(50, 5);
    expect(motion.at(7_000)!.progress).toBeCloseTo(140, 5);
    // Not for ever.
    expect(motion.at(60_000)!.progress).toBeCloseTo(40 + 30 * 20, 5);
    expect(motion.at(60_000)!.moving).toBe(false);

    motion.accept(onRoad(NORTH, 500, 61_000, 0), NORTH, 60_000);
    expect(motion.at(61_000)!.progress).toBeCloseTo(500, 5);
  });

  it('never announces an arrival nobody has confirmed', () => {
    const short = new RoutePath([START, offsetPoint(START, 0, 100)]);
    const motion = new VehicleMotion();
    motion.accept(onRoad(short, 0, 1_000, 72), short, 0);
    motion.accept(onRoad(short, 20, 2_000, 72), short, 1_000);
    expect(motion.at(20_000)!.progress).toBeCloseTo(short.length - 30, 5);
  });

  it('waits when braking rather than driving backwards, then shows the true stop', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 90), NORTH, 0);
    motion.accept(onRoad(NORTH, 25, 2_000, 90), NORTH, 1_000);
    expect(motion.at(2_000)!.progress).toBeCloseTo(50, 5);

    motion.accept(onRoad(NORTH, 38, 3_000, 12), NORTH, 2_000);
    expect(motion.at(2_500)!.progress).toBeCloseTo(50, 5);
    expect(motion.at(3_000)!.progress).toBeCloseTo(50, 5);

    motion.accept(onRoad(NORTH, 41, 4_000, 0), NORTH, 3_000);
    expect(motion.at(4_000)!.progress).toBeCloseTo(41, 5);
  });

  it('drives the road the other way as smoothly', () => {
    const motion = new VehicleMotion();
    let before = Number.POSITIVE_INFINITY;
    for (let second = 0; second <= 12; second += 1) {
      const now = second * 1_000;
      const progress = 500 - second * 10;
      motion.accept({ ...onRoad(NORTH, progress, now, 36), heading: 180 }, NORTH, now);
      for (let part = 0; part < 1_000; part += 100) {
        const shown = motion.at(now + part)!.progress!;
        if (second > 2) {
          // Neither waiting nor catching up: about a metre each tenth of a second.
          expect(before - shown).toBeGreaterThan(0.5);
          expect(before - shown).toBeLessThan(2);
          expect(Math.abs(shown - (progress - part / 100))).toBeLessThan(12);
        }
        before = shown;
      }
    }
    // Nothing is guessed when the signal is lost: it may turn around at any moment.
    expect(motion.at(13_500)!.moving).toBe(false);
  });

  it('goes at once to a position too far to be driven', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 30), NORTH, 0);
    const far = offsetPoint(START, 90, 900);
    motion.accept(offRoad(far, 2_000), NORTH, 1_000);
    expect(motion.at(1_000)!.position).toEqual(far);
  });

  it('goes at once to the position when the fix has no time', () => {
    const motion = new VehicleMotion();
    motion.accept(offRoad(START, null), null, 0);
    motion.accept(offRoad(offsetPoint(START, 90, 40), null), null, 1_000);
    expect(distanceMeters(motion.at(1_000)!.position, START)).toBeCloseTo(40, 1);
  });

  it('ignores the same fix drawn again', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 50), NORTH, 0);
    const fix = onRoad(NORTH, 14, 2_000, 50);
    motion.accept(fix, NORTH, 1_000);
    const expected = motion.at(1_800);
    motion.accept({ ...fix }, NORTH, 1_400);
    expect(motion.at(1_800)).toEqual(expected);
  });

  it('ignores a fix older than the one already shown', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 50), NORTH, 0);
    motion.accept(onRoad(NORTH, 14, 2_000, 50), NORTH, 1_000);
    const expected = motion.at(1_500);
    motion.accept(onRoad(NORTH, 7, 1_500, 50), NORTH, 1_200);
    expect(motion.at(1_500)).toEqual(expected);
  });

  it('leaves the road little by little', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 0, 1_000, 10), NORTH, 0);
    const beside = offsetPoint(NORTH.pointAt(10), 90, 20);
    motion.accept(offRoad(beside, 3_000, 10), NORTH, 0);
    const half = motion.at(1_000)!;
    expect(distanceMeters(half.position, NORTH.pointAt(half.progress!))).toBeCloseTo(10, 0);
    expect(distanceMeters(motion.at(2_000)!.position, beside)).toBeLessThan(0.5);
  });

  it('does not jump when a new itinerary replaces the old one', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 100, 1_000, 50), NORTH, 0);
    motion.accept(onRoad(NORTH, 114, 2_000, 50), NORTH, 1_000);
    const before = motion.at(1_500)!.position;
    const shorter = new RoutePath([NORTH.pointAt(100), NORTH.pointAt(2_000)]);
    motion.accept(onRoad(shorter, 14, 2_000, 50), shorter, 1_500);
    expect(distanceMeters(motion.at(1_500)!.position, before)).toBeLessThan(0.5);
    expect(motion.at(2_000)!.progress).toBeCloseTo(14 + 50 / 3.6, 0);
  });

  it('forgets everything for a new trip', () => {
    const motion = new VehicleMotion();
    motion.accept(onRoad(NORTH, 100, 1_000, 50), NORTH, 0);
    motion.reset();
    expect(motion.at(0)).toBeNull();
  });
});
