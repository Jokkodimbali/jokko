import { describe, expect, it } from 'vitest';
import { findNavigationGuidance } from './navigation-guidance';

// One degree of latitude is 111 320 m: three 200 m legs heading north.
const north = (metres: number): [number, number] => [14.7 + metres / 111_320, -17.45];
const route = [north(0), north(200), north(400), north(600)];
const step = (id: string, metres: number) => ({
  id,
  start: { lat: north(metres)[0], lng: -17.45 },
});
const steps = [step('depart', 0), step('gauche', 200), step('droite', 400), step('arrivee', 600)];
const at = (metres: number) => ({ lat: north(metres)[0], lng: -17.45 });

describe('findNavigationGuidance', () => {
  it('announces the manoeuvre still ahead, with the road distance to it', () => {
    const guidance = findNavigationGuidance(route, steps, at(50))!;

    expect(guidance.step.id).toBe('gauche');
    expect(guidance.distanceMeters).toBeCloseTo(150, 0);
    expect(guidance.nextStep?.id).toBe('droite');
  });

  it('moves to the following manoeuvre once a turn is passed', () => {
    expect(findNavigationGuidance(route, steps, at(230))!.step.id).toBe('droite');
  });

  it('keeps the arrival at the end of the road', () => {
    const guidance = findNavigationGuidance(route, steps, at(599))!;

    expect(guidance.step.id).toBe('arrivee');
    expect(guidance.distanceMeters).toBeCloseTo(1, 0);
    expect(guidance.nextStep).toBeNull();
  });

  it('measures along the bend, not as the crow flies', () => {
    const east = 200 / (111_320 * Math.cos((14.7 * Math.PI) / 180));
    const bend: [number, number][] = [north(0), north(200), [north(200)[0], -17.45 + east]];
    const turn = { id: 'fin', start: { lat: bend[2][0], lng: bend[2][1] } };

    const guidance = findNavigationGuidance(bend, [turn], at(100))!;

    expect(guidance.distanceMeters).toBeCloseTo(300, -1);
    expect(guidance.remainingMeters).toBeCloseTo(300, -1);
  });

  it('gives nothing without a road or a step', () => {
    expect(findNavigationGuidance([], steps, at(0))).toBeNull();
    expect(findNavigationGuidance(route, [], at(0))).toBeNull();
  });
});
