import type { MapAbilities } from '../../../shared/maps/map-surface';
import { metersPerPixel } from '../../../shared/maps/map-geometry';
import { driverCamera, type DriverCameraInput } from './driver-camera';

const VECTOR: MapAbilities = {
  rotation: true,
  tilt: true,
  smoothZoom: true,
  satellite: true,
  maxZoom: 21,
};
const IMAGES: MapAbilities = { ...VECTOR, tilt: false, smoothZoom: false, maxZoom: 19 };

const camera = (input: Partial<DriverCameraInput> = {}) =>
  driverCamera({
    speedKmh: 40,
    accuracyMeters: 8,
    maneuverMeters: null,
    latitude: 14.7,
    size: { width: 400, height: 600 },
    abilities: VECTOR,
    chosenZoom: null,
    wide: false,
    ...input,
  });

describe('driverCamera', () => {
  it('shows more road, from higher, as the vehicle drives faster', () => {
    const views = [0, 20, 50, 85, 130].map((speedKmh) => camera({ speedKmh }));
    expect(views[0]).toEqual({ zoom: 19.7, tilt: 67, ahead: 14 });
    expect(views[4]).toEqual({ zoom: 17.6, tilt: 64, ahead: 145 });
    for (let index = 1; index < views.length; index += 1) {
      expect(views[index].zoom).toBeLessThan(views[index - 1].zoom);
      expect(views[index].tilt).toBeLessThanOrEqual(views[index - 1].tilt);
      expect(views[index].ahead).toBeGreaterThan(views[index - 1].ahead);
    }
    expect(camera({ speedKmh: 200 })).toEqual(views[4]);
  });

  it('comes closer to a manoeuvre', () => {
    const far = camera({ maneuverMeters: 250 });
    const near = camera({ maneuverMeters: 20 });
    expect(far).toEqual(camera());
    expect(near.zoom - far.zoom).toBeCloseTo(0.2, 6);
    expect(near.tilt - far.tilt).toBeCloseTo(-3, 6);
  });

  it('looks less far ahead with a vague position or a small screen', () => {
    const { ahead } = camera();
    expect(camera({ accuracyMeters: 140 }).ahead).toBeCloseTo(ahead * 0.3, 6);
    expect(camera({ accuracyMeters: null }).ahead).toBeCloseTo(ahead * 0.78, 6);
    expect(camera({ size: { width: 900, height: 500 } }).ahead).toBeCloseTo(ahead * 0.82, 6);
    expect(camera({ size: { width: 390, height: 844 } }).ahead).toBeCloseTo(ahead * 1.08, 6);
  });

  it('keeps the vehicle on the screen at any chosen zoom', () => {
    const view = camera({ speedKmh: 130, chosenZoom: 21 });
    expect(view.zoom).toBe(21);
    const pixels = (view.ahead / metersPerPixel(14.7, 21)) * Math.cos((view.tilt * Math.PI) / 180);
    expect(pixels).toBeLessThanOrEqual(600 * 0.3 + 1);
  });

  it('uses whole levels and a fixed place on a map made of images', () => {
    const town = camera({ abilities: IMAGES });
    expect(town.zoom).toBe(17);
    expect(town.tilt).toBe(0);
    expect(town.ahead / metersPerPixel(14.7, 17)).toBeCloseTo(600 * 0.07, 6);
    expect(camera({ abilities: IMAGES, wide: true }).zoom).toBe(16);
    expect(camera({ abilities: IMAGES, wide: true, chosenZoom: 18 }).zoom).toBe(18);
  });

  it('never leans a map that cannot', () => {
    const flat = camera({ abilities: { ...VECTOR, tilt: false }, speedKmh: 130 });
    expect(flat.tilt).toBe(0);
    expect(flat.ahead / metersPerPixel(14.7, flat.zoom)).toBeLessThanOrEqual(600 * 0.3 + 0.001);
  });
});
