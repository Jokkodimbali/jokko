import { angleGap, offsetPoint } from '../../../shared/maps/map-geometry';
import { VehicleHeading } from './vehicle-heading';

const PLACE = { lat: 14.7, lng: -17.45 };

describe('VehicleHeading', () => {
  let heading: VehicleHeading;
  beforeEach(() => (heading = new VehicleHeading()));

  const drive = (bearing: number): void => {
    heading.observe(PLACE, 30);
    heading.observe(offsetPoint(PLACE, bearing, 10), 30);
  };

  it('knows the way it goes from real movements, not from GPS noise', () => {
    heading.observe(PLACE, 30);
    heading.observe(offsetPoint(PLACE, 200, 4), 30);
    expect(heading.movement).toBeNull();
    heading.observe(offsetPoint(PLACE, 90, 12), 30);
    expect(heading.movement).toBeCloseTo(90, 0);
    // Waiting at a red light, positions wander by several metres.
    heading.observe(offsetPoint(PLACE, 90, 3), 0);
    expect(heading.movement).toBeCloseTo(90, 0);
    // An unknown speed says nothing: positions still do.
    heading.observe(offsetPoint(PLACE, 0, 40), null);
    expect(heading.movement).not.toBeCloseTo(90, 0);
  });

  it('follows the road unless the vehicle drives the other way', () => {
    drive(20);
    expect(heading.aim({ speedKmh: 30, gps: null, road: 0 })).toBe(0);
    drive(180);
    expect(angleGap(heading.aim({ speedKmh: 30, gps: null, road: 0 })!, 180)).toBeLessThan(10);
  });

  it('is not fooled by errors from one side to the other', () => {
    for (let meters = 0; meters <= 200; meters += 10) {
      const side = meters % 20 ? 90 : 270;
      heading.observe(offsetPoint(offsetPoint(PLACE, 0, meters), side, 9), 36);
      if (meters > 20) expect(angleGap(heading.movement!, 0)).toBeLessThan(50);
    }
  });

  it('sees a turn at once', () => {
    let place = PLACE;
    const advance = (bearing: number): void => {
      place = offsetPoint(place, bearing, 10);
      heading.observe(place, 36);
    };
    for (let index = 0; index < 5; index += 1) advance(0);
    advance(90);
    expect(angleGap(heading.movement!, 90)).toBeLessThan(30);
    advance(90);
    expect(angleGap(heading.movement!, 90)).toBeLessThan(10);
  });

  it('uses what the GPS says until the vehicle has moved', () => {
    expect(heading.aim({ speedKmh: 30, gps: null, road: null })).toBeNull();
    expect(heading.aim({ speedKmh: 30, gps: 70, road: null })).toBe(70);
    expect(heading.aim({ speedKmh: 30, gps: null, road: 45 })).toBe(45);
    drive(300);
    expect(heading.aim({ speedKmh: 30, gps: 70, road: null })).toBeCloseTo(300, 0);
  });

  it('turns with the phone before leaving, not at a red light', () => {
    heading.compass = 200;
    expect(heading.aim({ speedKmh: 0, gps: null, road: 0 })).toBe(200);
    expect(heading.aim({ speedKmh: 30, gps: null, road: 0 })).toBe(0);
    drive(10);
    // Metal around the phone fools the compass: the road is sure.
    expect(heading.aim({ speedKmh: 0, gps: null, road: 0 })).toBe(0);
    // Stopped away from the road, only the phone knows.
    expect(heading.aim({ speedKmh: 0, gps: null, road: null })).toBe(200);
  });

  it('forgets a trip', () => {
    drive(90);
    heading.reset();
    expect(heading.movement).toBeNull();
  });
});
