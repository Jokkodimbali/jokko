import { TestBed } from '@angular/core/testing';
import { SenegalGeolocationService } from '../../../core/location/senegal-geolocation.service';
import { ProviderGpsPosition, ProviderLocationService } from './provider-location.service';

describe('ProviderLocationService - real GPS filtering contracts', () => {
  let success: ((position: GeolocationPosition) => void) | undefined;
  let failure: PositionErrorCallback | undefined;
  let options: PositionOptions | undefined;
  let clearWatch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    success = undefined;
    failure = undefined;
    options = undefined;
    clearWatch = vi.fn();
    TestBed.configureTestingModule({
      providers: [ProviderLocationService, SenegalGeolocationService],
    });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition: vi.fn(
          (
            onSuccess: (position: GeolocationPosition) => void,
            onFailure: PositionErrorCallback,
            requestedOptions: PositionOptions,
          ) => {
            success = onSuccess;
            failure = onFailure;
            options = requestedOptions;
            return 42;
          },
        ),
        clearWatch,
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('requests fresh high-accuracy GPS and releases the watcher', () => {
    const subscription = TestBed.inject(ProviderLocationService).watch(0).subscribe();
    expect(options).toEqual({ enableHighAccuracy: true, maximumAge: 0, timeout: 5000 });
    subscription.unsubscribe();
    expect(clearWatch).toHaveBeenCalledWith(42);
  });

  it('converts meters per second to km/h and preserves measurement time', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 7, 90, 10, 1_234));
    subscription.unsubscribe();
    expect(received[0]?.speedKmh).toBe(36);
    expect(received[0]?.recordedAt).toBe(1_234);
  });

  it('follows a vehicle on a phone that reports no speed and samples every 3 s', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    // About 40 km/h northwards: 33 m between two fixes.
    for (let i = 0; i < 12; i += 1) {
      success?.(position(14.7167 + i * 0.0003, -17.4677, 8, null, null, 10_000 + i * 3_000));
    }
    subscription.unsubscribe();
    expect(received.at(-1)!.latitude).toBeGreaterThan(14.7167 + 8 * 0.0003);
  });

  it('follows someone walking on a phone that reports no speed', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    // 1.4 m north every second, for a minute.
    for (let i = 0; i < 60; i += 1) {
      success?.(position(14.7167 + i * 0.0000126, -17.4677, 8, null, null, 10_000 + i * 1_000));
    }
    subscription.unsubscribe();
    expect(received.at(-1)!.latitude).toBeGreaterThan(14.7167 + 40 * 0.0000126);
  });

  it('adopts a new spot after a signal loss once it stays stable', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 8, null, null, 10_000));
    // 500 m away after the loss, then the person stands still.
    for (let i = 0; i < 10; i += 1) {
      success?.(position(14.7212, -17.4677, 8, null, null, 12_000 + i * 1_000));
    }
    subscription.unsubscribe();
    expect(received.at(-1)!.latitude).toBeCloseTo(14.7212, 4);
  });

  it('rejects duplicate and regressive measurement timestamps', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 7, 90, 10, 2_000));
    success?.(position(14.7167, -17.4677, 7, 90, 10, 2_000));
    success?.(position(14.7168, -17.4677, 7, 90, 10, 1_900));
    subscription.unsubscribe();
    expect(received).toHaveLength(1);
  });

  it('keeps a stationary phone fixed despite coordinate and heading drift', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 8, 15, 0, 1_000));
    success?.(position(14.716715, -17.46769, 12, 240, 0, 2_000));
    subscription.unsubscribe();
    expect(received[1]?.latitude).toBe(received[0]?.latitude);
    expect(received[1]?.longitude).toBe(received[0]?.longitude);
    expect(received[1]?.headingDegrees).toBe(received[0]?.headingDegrees);
    expect(received[1]?.speedKmh).toBe(0);
  });

  it('keeps the trip origin fixed when the first watcher GPS drifts within its accuracy', () => {
    const origin: ProviderGpsPosition = {
      latitude: 14.7167,
      longitude: -17.4677,
      accuracyMeters: 12,
      headingDegrees: null,
      speedKmh: 0,
      recordedAt: 1_000,
    };
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0, origin)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7168, -17.4677, 12, 240, 0, 2_000));
    success?.(position(14.71686, -17.4677, 12, 240, 0, 3_000));
    subscription.unsubscribe();
    expect(received[0]?.latitude).toBe(origin.latitude);
    expect(received[1]?.latitude).toBe(origin.latitude);
    expect(received[1]?.speedKmh).toBe(0);
  });

  it('does not move the origin for an isolated stationary GPS jump', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 8, null, 0, 1_000));
    success?.(position(14.7171, -17.4677, 8, null, 0, 2_000));
    subscription.unsubscribe();
    expect(received[1]?.latitude).toBe(received[0]?.latitude);
  });

  it('does not adopt a repeated displaced GPS cluster while the phone is stationary', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 8, null, 0, 1_000));
    success?.(position(14.7171, -17.4677, 8, null, 0, 2_000));
    success?.(position(14.71711, -17.4677, 8, null, 0, 3_000));
    success?.(position(14.7171, -17.4677, 8, null, 0, 4_000));
    subscription.unsubscribe();
    expect(received.every((gps) => gps.latitude === 14.7167)).toBe(true);
  });

  it('accepts confirmed forward movement even when browser speed is stuck at zero', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 8, null, 0, 1_000));
    success?.(position(14.717, -17.4677, 8, null, 0, 2_000));
    success?.(position(14.7171, -17.4677, 8, null, 0, 3_000));
    success?.(position(14.7172, -17.4677, 8, null, 0, 4_000));
    subscription.unsubscribe();
    expect(received[1]?.latitude).toBe(14.7167);
    expect(received[2]?.latitude).toBe(14.7167);
    expect(received[3]?.latitude).toBeCloseTo(14.7172, 6);
  });

  it('ignores an isolated non-zero speed when coordinates only drift', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 8, 90, 0, 1_000));
    success?.(position(14.716706, -17.467696, 10, 90, 15, 2_000));
    subscription.unsubscribe();
    expect(received[1]?.latitude).toBe(received[0]?.latitude);
    expect(received[1]?.longitude).toBe(received[0]?.longitude);
  });

  it.each([
    [4.5, 1.25],
    [20, 5.56],
    [50, 13.89],
    [85, 23.61],
    [130, 36.11],
  ])('accepts coherent movement at %i km/h', (speedKmh, meters) => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 6, 0, speedKmh / 3.6, 1_000));
    success?.(position(14.7167 + meters / 111_111, -17.4677, 6, 0, speedKmh / 3.6, 2_000));
    subscription.unsubscribe();
    expect(received[1]?.latitude).toBeGreaterThan(received[0]?.latitude ?? Infinity);
  });

  it('smooths heading through 359 to 1 without taking the long path', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 6, 359, 20, 1_000));
    success?.(position(14.71673, -17.4677, 6, 1, 20, 2_000));
    subscription.unsubscribe();
    const heading = received[1]?.headingDegrees ?? 180;
    expect(Math.min(Math.abs(heading), Math.abs(360 - heading))).toBeLessThan(2);
  });

  it('rejects an impossible isolated jump but accepts three coherent relocation samples', () => {
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 6, 90, 25, 1_000));
    success?.(position(14.8067, -17.3677, 6, 90, 25, 2_000));
    success?.(position(14.80671, -17.36769, 6, 90, 25, 3_000));
    success?.(position(14.80672, -17.36768, 6, 90, 25, 4_000));
    subscription.unsubscribe();
    expect(received[1]?.latitude).toBe(received[0]?.latitude);
    expect(received[2]?.latitude).toBe(received[0]?.latitude);
    expect(received[3]?.latitude).toBeCloseTo(14.80672, 5);
  });

  it('respects the requested emission interval for irregular browser callbacks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const received: ProviderGpsPosition[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(1_000)
      .subscribe((gps) => received.push(gps));
    success?.(position(14.7167, -17.4677, 6, 90, 10, 1_000));
    vi.advanceTimersByTime(900);
    success?.(position(14.71671, -17.4677, 6, 90, 10, 1_900));
    vi.advanceTimersByTime(100);
    success?.(position(14.71672, -17.4677, 6, 90, 10, 2_000));
    subscription.unsubscribe();
    expect(received.map((gps) => gps.recordedAt)).toEqual([1_000, 2_000]);
  });

  it('forwards native geolocation errors', () => {
    const errors: unknown[] = [];
    const subscription = TestBed.inject(ProviderLocationService)
      .watch(0)
      .subscribe({ error: (error) => errors.push(error) });
    const denied = { code: 1, message: 'denied' } as GeolocationPositionError;
    failure?.(denied);
    subscription.unsubscribe();
    expect(errors).toEqual([denied]);
  });
});

function position(
  latitude: number,
  longitude: number,
  accuracy: number,
  heading: number | null,
  speed: number | null,
  timestamp: number,
): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading,
      speed,
      toJSON: () => ({}),
    },
    timestamp,
    toJSON: () => ({}),
  };
}
