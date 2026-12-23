import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SenegalGeolocationService } from '../../../core/location/senegal-geolocation.service';

const STATIONARY_SPEED_KMH = 3;
const MIN_MOVEMENT_METERS = 4;
const MAX_ACCEPTED_ACCURACY_METERS = 100;
const MAX_PLAUSIBLE_VEHICLE_SPEED_KMH = 220;
const GPS_RELOCATION_CONFIRMATIONS = 3;
// About 120 km/h.
const MAX_CONFIRMATION_SPEED_MS = 33;
// A new spot reported this long is real even if the person has stopped there.
const STABLE_RELOCATION_MS = 6000;

type GpsRelocationCandidate = {
  position: ProviderGpsPosition;
  confirmations: number;
  firstSeenAt: number;
};

export type ProviderGpsPosition = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  headingDegrees: number | null;
  speedKmh: number | null;
  recordedAt: number;
};

@Injectable({ providedIn: 'root' })
export class ProviderLocationService {
  private readonly geolocation = inject(SenegalGeolocationService);

  async requestOrientationPermission(): Promise<void> {
    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') return;
    const orientationEvent = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: (absolute?: boolean) => Promise<'granted' | 'denied'>;
    };
    if (typeof orientationEvent.requestPermission !== 'function') return;

    try {
      await orientationEvent.requestPermission(true);
    } catch {
      // GPS course remains available when the device denies compass access.
    }
  }

  watch(
    intervalMilliseconds = 1000,
    initialPosition: ProviderGpsPosition | null = null,
    onCompass?: (headingDegrees: number) => void,
  ): Observable<ProviderGpsPosition> {
    return new Observable((subscriber) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        subscriber.error(new Error('GEOLOCATION_UNAVAILABLE'));
        return undefined;
      }

      let lastGpsEmissionAt = 0;
      let lastOrientationEmissionAt = 0;
      let filteredPosition: ProviderGpsPosition | null = initialPosition;
      let relocationCandidate: GpsRelocationCandidate | null = null;
      let stableHeading: number | null = null;
      let compassHeading: number | null = null;
      const handleOrientation = (event: DeviceOrientationEvent): void => {
        const eventWithCompass = event as DeviceOrientationEvent & {
          webkitCompassHeading?: number;
        };
        const screenAngle = this.screenOrientationAngle();
        const isAbsoluteOrientation = event.absolute || event.type === 'deviceorientationabsolute';
        const measuredHeading =
          typeof eventWithCompass.webkitCompassHeading === 'number' &&
          Number.isFinite(eventWithCompass.webkitCompassHeading)
            ? eventWithCompass.webkitCompassHeading + screenAngle
            : isAbsoluteOrientation &&
                typeof event.alpha === 'number' &&
                Number.isFinite(event.alpha)
              ? 360 - event.alpha + screenAngle
              : null;
        if (measuredHeading === null) return;
        const normalized = this.normalizeHeading(measuredHeading);
        if (compassHeading === null) {
          compassHeading = normalized;
        } else {
          const difference = Math.abs(((normalized - compassHeading + 540) % 360) - 180);
          if (difference < 2) return;
          compassHeading = this.smoothHeading(compassHeading, normalized, 0.22);
        }
        // The screen follows the phone at once, without waiting for a GPS fix.
        onCompass?.(compassHeading!);

        if (!filteredPosition) return;
        const now = Date.now();
        if (now - lastOrientationEmissionAt < intervalMilliseconds) return;
        const orientedPosition = this.applyCompassHeading(
          filteredPosition,
          stableHeading,
          compassHeading,
        );
        filteredPosition = orientedPosition;
        stableHeading = orientedPosition.headingDegrees;
        lastOrientationEmissionAt = now;
      };
      window.addEventListener('deviceorientationabsolute', handleOrientation, true);
      window.addEventListener('deviceorientation', handleOrientation, true);
      const watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (!this.geolocation.isInSenegal(position.coords.latitude, position.coords.longitude)) {
            return;
          }
          const now = Date.now();
          if (now - lastGpsEmissionAt < intervalMilliseconds) return;
          lastGpsEmissionAt = now;
          const recordedAt =
            Number.isFinite(position.timestamp) && position.timestamp > 0
              ? position.timestamp
              : now;
          // watchPosition peut republier une mesure mise en cache. Elle ne doit
          // ni consommer une frame d'interpolation ni remplacer un point frais.
          if (filteredPosition && recordedAt < filteredPosition.recordedAt) return;
          if (
            filteredPosition &&
            recordedAt === filteredPosition.recordedAt &&
            Math.abs(position.coords.latitude - filteredPosition.latitude) < 1e-9 &&
            Math.abs(position.coords.longitude - filteredPosition.longitude) < 1e-9
          ) {
            return;
          }
          const rawPosition: ProviderGpsPosition = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: Number.isFinite(position.coords.accuracy)
              ? Math.max(1, position.coords.accuracy)
              : MAX_ACCEPTED_ACCURACY_METERS,
            headingDegrees:
              typeof position.coords.heading === 'number' &&
              Number.isFinite(position.coords.heading)
                ? position.coords.heading
                : null,
            speedKmh:
              typeof position.coords.speed === 'number' && Number.isFinite(position.coords.speed)
                ? Math.max(0, position.coords.speed * 3.6)
                : null,
            recordedAt,
          };
          const filtered = this.filterPosition(
            rawPosition,
            filteredPosition,
            stableHeading,
            relocationCandidate,
          );
          relocationCandidate = filtered.relocationCandidate;
          const orientedPosition = this.applyCompassHeading(
            filtered.position,
            stableHeading,
            compassHeading,
          );
          filteredPosition = orientedPosition;
          stableHeading = orientedPosition.headingDegrees;
          subscriber.next(orientedPosition);
        },
        (error) => subscriber.error(error),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 },
      );

      return () => {
        navigator.geolocation.clearWatch(watchId);
        window.removeEventListener('deviceorientationabsolute', handleOrientation, true);
        window.removeEventListener('deviceorientation', handleOrientation, true);
      };
    });
  }

  private applyCompassHeading(
    position: ProviderGpsPosition,
    previousHeading: number | null,
    compassHeading: number | null,
  ): ProviderGpsPosition {
    if (compassHeading === null) return position;
    const speed = position.speedKmh ?? 0;
    const compassWeight = speed >= 20 ? 0.15 : speed >= 8 ? 0.45 : 0.82;
    const gpsHeading = position.headingDegrees;
    const target =
      gpsHeading === null
        ? compassHeading
        : this.smoothHeading(gpsHeading, compassHeading, compassWeight);
    return {
      ...position,
      headingDegrees: this.smoothHeading(previousHeading, target, speed >= 8 ? 0.68 : 0.52),
    };
  }

  private filterPosition(
    raw: ProviderGpsPosition,
    previous: ProviderGpsPosition | null,
    previousHeading: number | null,
    relocationCandidate: GpsRelocationCandidate | null,
  ): { position: ProviderGpsPosition; relocationCandidate: GpsRelocationCandidate | null } {
    if (!previous) {
      const moving = (raw.speedKmh ?? 0) >= STATIONARY_SPEED_KMH;
      return {
        position: { ...raw, headingDegrees: moving ? raw.headingDegrees : null },
        relocationCandidate: null,
      };
    }
    if (raw.recordedAt < previous.recordedAt) {
      return { position: previous, relocationCandidate };
    }

    const rawDistance = this.distanceMeters(previous, raw);
    const elapsedSeconds = Math.max(0.1, (raw.recordedAt - previous.recordedAt) / 1000);
    const inferredSpeedKmh = (rawDistance / elapsedSeconds) * 3.6;
    const effectiveSpeedKmh = raw.speedKmh ?? inferredSpeedKmh;
    const reportedSpeedKmh = raw.speedKmh ?? previous.speedKmh ?? 0;
    const accuracyAllowance = Math.max(25, raw.accuracyMeters + previous.accuracyMeters);
    const plausibleDistance =
      (Math.max(reportedSpeedKmh, 15) / 3.6) * elapsedSeconds + accuracyAllowance;
    const impossibleJump =
      inferredSpeedKmh > MAX_PLAUSIBLE_VEHICLE_SPEED_KMH && rawDistance > plausibleDistance;
    const stationaryRadius = Math.max(MIN_MOVEMENT_METERS, Math.min(12, raw.accuracyMeters * 0.5));
    const reportedSpeed = raw.speedKmh ?? previous.speedKmh;
    const reportedStationary = reportedSpeed === null || reportedSpeed < STATIONARY_SPEED_KMH;
    const stationaryUncertainty = Math.max(
      stationaryRadius,
      Math.min(35, (raw.accuracyMeters + previous.accuracyMeters) * 1.1),
    );
    const moving = effectiveSpeedKmh >= STATIONARY_SPEED_KMH && rawDistance >= 1.2;
    const poorAccuracyJump =
      raw.accuracyMeters > MAX_ACCEPTED_ACCURACY_METERS && rawDistance < raw.accuracyMeters * 1.5;
    const unconfirmedStationaryJump =
      reportedStationary && rawDistance > stationaryUncertainty && rawDistance > 18;

    if (impossibleJump || unconfirmedStationaryJump) {
      const candidateDistance = relocationCandidate
        ? this.distanceMeters(relocationCandidate.position, raw)
        : Number.POSITIVE_INFINITY;
      // Two candidate fixes of a moving vehicle are as far apart as it drove in
      // between, so the radius grows with the time separating them.
      const confirmationRadius = Math.max(
        25,
        raw.accuracyMeters * 1.5,
        relocationCandidate
          ? ((raw.recordedAt - relocationCandidate.position.recordedAt) / 1000) *
              MAX_CONFIRMATION_SPEED_MS
          : 0,
      );
      const extendsMovement =
        !unconfirmedStationaryJump ||
        !relocationCandidate ||
        rawDistance >= this.distanceMeters(previous, relocationCandidate.position) + 3;
      // A walker does not gain 3 m between two samples: keep the candidate
      // until the movement shows, instead of starting over at every step.
      const nextCandidate =
        candidateDistance > confirmationRadius
          ? { position: raw, confirmations: 1, firstSeenAt: raw.recordedAt }
          : extendsMovement
            ? {
                position: raw,
                confirmations: relocationCandidate!.confirmations + 1,
                firstSeenAt: relocationCandidate!.firstSeenAt,
              }
            : relocationCandidate!;
      // After a tunnel or a signal loss the phone reports one new spot and stays
      // there: waiting for more movement would freeze the old position forever.
      const settled =
        relocationCandidate !== null &&
        candidateDistance <= Math.max(25, raw.accuracyMeters * 1.5) &&
        raw.recordedAt - relocationCandidate.firstSeenAt >= STABLE_RELOCATION_MS;
      if (settled || nextCandidate.confirmations >= GPS_RELOCATION_CONFIRMATIONS) {
        // Keep the movement known to the next fix when the phone gives no
        // speed, otherwise every following sample is doubted again.
        const elapsedSinceCandidate = relocationCandidate
          ? (raw.recordedAt - relocationCandidate.position.recordedAt) / 1000
          : 0;
        const confirmedSpeedKmh =
          raw.speedKmh ??
          (elapsedSinceCandidate > 0
            ? (this.distanceMeters(relocationCandidate!.position, raw) / elapsedSinceCandidate) *
              3.6
            : null);
        return {
          position: {
            ...raw,
            speedKmh: confirmedSpeedKmh,
            headingDegrees: raw.headingDegrees ?? previousHeading,
          },
          relocationCandidate: null,
        };
      }
      return {
        position: {
          ...raw,
          latitude: previous.latitude,
          longitude: previous.longitude,
          headingDegrees: previousHeading,
          speedKmh: previous.speedKmh,
        },
        relocationCandidate: nextCandidate,
      };
    }

    // Une mesure isolée dans la marge d'erreur du capteur ne déplace pas le
    // point de départ, même si le déplacement apparent induit une vitesse élevée.
    if (
      (reportedStationary && rawDistance <= stationaryUncertainty) ||
      (!moving && rawDistance <= stationaryRadius) ||
      poorAccuracyJump
    ) {
      return {
        position: {
          ...raw,
          latitude: previous.latitude,
          longitude: previous.longitude,
          headingDegrees: previousHeading,
          speedKmh: 0,
        },
        relocationCandidate: null,
      };
    }

    const alpha = this.positionSmoothingFactor(raw.accuracyMeters, effectiveSpeedKmh);
    const latitude = previous.latitude + (raw.latitude - previous.latitude) * alpha;
    const longitude = previous.longitude + (raw.longitude - previous.longitude) * alpha;
    const filteredDistance = this.distanceMeters(previous, { ...raw, latitude, longitude });
    const measuredHeading =
      moving && raw.headingDegrees !== null
        ? raw.headingDegrees
        : filteredDistance >= MIN_MOVEMENT_METERS
          ? this.bearing(previous, { ...raw, latitude, longitude })
          : previousHeading;

    return {
      position: {
        ...raw,
        latitude,
        longitude,
        speedKmh: effectiveSpeedKmh,
        headingDegrees: this.smoothHeading(previousHeading, measuredHeading, moving ? 0.72 : 0.4),
      },
      relocationCandidate: null,
    };
  }

  private positionSmoothingFactor(accuracyMeters: number, speedKmh: number | null): number {
    if ((speedKmh ?? 0) >= 60) return 0.96;
    if ((speedKmh ?? 0) >= 25) return 0.9;
    if ((speedKmh ?? 0) >= 8) return 0.78;
    if (accuracyMeters <= 10) return 0.68;
    if (accuracyMeters <= 25) return 0.52;
    return 0.38;
  }

  private smoothHeading(
    previous: number | null,
    next: number | null,
    factor: number,
  ): number | null {
    if (next === null) return previous;
    if (previous === null) return this.normalizeHeading(next);
    const delta = ((next - previous + 540) % 360) - 180;
    return this.normalizeHeading(previous + delta * factor);
  }

  private bearing(from: ProviderGpsPosition, to: ProviderGpsPosition): number {
    const fromLat = (from.latitude * Math.PI) / 180;
    const toLat = (to.latitude * Math.PI) / 180;
    const longitudeDelta = ((to.longitude - from.longitude) * Math.PI) / 180;
    const y = Math.sin(longitudeDelta) * Math.cos(toLat);
    const x =
      Math.cos(fromLat) * Math.sin(toLat) -
      Math.sin(fromLat) * Math.cos(toLat) * Math.cos(longitudeDelta);
    return this.normalizeHeading((Math.atan2(y, x) * 180) / Math.PI);
  }

  private distanceMeters(from: ProviderGpsPosition, to: ProviderGpsPosition): number {
    const earthRadius = 6_371_000;
    const latitudeDelta = ((to.latitude - from.latitude) * Math.PI) / 180;
    const longitudeDelta = ((to.longitude - from.longitude) * Math.PI) / 180;
    const fromLatitude = (from.latitude * Math.PI) / 180;
    const toLatitude = (to.latitude * Math.PI) / 180;
    const haversine =
      Math.sin(latitudeDelta / 2) ** 2 +
      Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
    return earthRadius * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  }

  private normalizeHeading(value: number): number {
    return ((value % 360) + 360) % 360;
  }

  private screenOrientationAngle(): number {
    const screenAngle = globalThis.screen?.orientation?.angle;
    if (typeof screenAngle === 'number' && Number.isFinite(screenAngle)) {
      return screenAngle;
    }
    const legacyAngle = (globalThis as typeof globalThis & { orientation?: number }).orientation;
    return typeof legacyAngle === 'number' && Number.isFinite(legacyAngle) ? legacyAngle : 0;
  }
}
