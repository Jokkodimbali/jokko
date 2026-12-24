import { afterEach, expect, it } from 'vitest';
import { TrackingMapRotor } from './tracking-map-rotor';

afterEach(() => document.body.replaceChildren());

it('turns the map around the vehicle, kept below the middle of the screen', () => {
  const host = document.createElement('div');
  Object.defineProperty(host, 'clientHeight', { value: 500 });
  Object.defineProperty(host, 'clientWidth', { value: 400 });
  document.body.appendChild(host);
  const rotor = new TrackingMapRotor(host);

  rotor.turnTo(90);
  expect(rotor.element.style.transform).toBe('translateY(35px) rotate(-90deg)');
  // Large enough to leave no empty corner at any angle.
  expect(rotor.element.style.width).toBe(`${Math.ceil(Math.hypot(400, 500)) + 70}px`);

  rotor.turnTo(null);
  expect(rotor.element.style.transform).toBe('');
  expect(rotor.element.style.width).toBe('100%');
  rotor.destroy();
});
