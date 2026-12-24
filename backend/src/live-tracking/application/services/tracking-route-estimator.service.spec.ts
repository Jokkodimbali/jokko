import type { GeocodeAddressUseCase } from '../../../geolocation/application/use-cases/geocode-address.use-case';
import type { ComputeRoutesUseCase } from '../../../routing/application/use-cases/compute-routes.use-case';
import type { ReservationTrackingView } from '../ports/live-tracking-repository.port';
import { TrackingRouteEstimatorService } from './tracking-route-estimator.service';

describe('TrackingRouteEstimatorService', () => {
  const tracking: ReservationTrackingView = {
    reservationId: 'reservation-id',
    clientUserId: 'client-id',
    professionalId: 'professional-id',
    professionalUserId: 'professional-user-id',
    trackingStatus: 'EN_ROUTE',
    startedAt: new Date(),
    endedAt: null,
    lastLatitude: 14.7167,
    lastLongitude: -17.4677,
    lastAccuracyMeters: 8,
    lastHeadingDegrees: 120,
    lastSpeedKmh: 25,
    lastLocationLabel: 'Dakar',
    lastPositionAt: new Date(),
    updatedAt: new Date(),
    presence: {
      professionalId: 'professional-id',
      isOnline: true,
      status: 'EN_ROUTE',
      lastLatitude: 14.7167,
      lastLongitude: -17.4677,
      lastAccuracyMeters: 8,
      lastHeadingDegrees: 120,
      lastSpeedKmh: 25,
      lastLocationLabel: 'Dakar',
      lastPositionAt: new Date(),
      lastSeenAt: new Date(),
      updatedAt: new Date(),
    },
  };

  it('enriches tracking with distance, duration, ETA and polyline', async () => {
    const geocode = {
      execute: jest.fn().mockResolvedValue({
        latitude: 14.6937,
        longitude: -17.4441,
        formattedAddress: 'Dakar Plateau',
        placeId: 'place-id',
      }),
    } as unknown as jest.Mocked<GeocodeAddressUseCase>;
    const routes = {
      execute: jest.fn().mockResolvedValue([
        {
          id: 'route-0',
          distanceMeters: 4200,
          durationSeconds: 720,
          encodedPolyline: 'encoded',
          coordinates: [
            { latitude: 14.7167, longitude: -17.4677 },
            { latitude: 14.6937, longitude: -17.4441 },
          ],
        },
      ]),
    } as unknown as jest.Mocked<ComputeRoutesUseCase>;
    const service = new TrackingRouteEstimatorService(geocode, routes);

    const result = await service.enrich(tracking, 'Dakar Plateau');

    expect(result.route).toMatchObject({
      distanceRemainingMeters: 4200,
      durationRemainingSeconds: 720,
      encodedPolyline: 'encoded',
    });
    expect(result.route?.estimatedArrivalAt).toBeTruthy();
  });

  it('routes to the point the client saved instead of geocoding the address', async () => {
    const geocode = {
      execute: jest.fn().mockResolvedValue({
        latitude: 14.6937,
        longitude: -17.4441,
        formattedAddress: 'Dakar Plateau',
        placeId: 'place-id',
      }),
    } as unknown as jest.Mocked<GeocodeAddressUseCase>;
    const routes = {
      execute: jest.fn().mockResolvedValue([
        {
          id: 'route-0',
          distanceMeters: 4200,
          durationSeconds: 720,
          encodedPolyline: 'encoded',
          coordinates: [
            { latitude: 14.7167, longitude: -17.4677 },
            { latitude: 14.6937, longitude: -17.4441 },
          ],
        },
      ]),
    } as unknown as jest.Mocked<ComputeRoutesUseCase>;
    const service = new TrackingRouteEstimatorService(geocode, routes);

    const result = await service.enrich(tracking, 'Dakar Plateau', {
      latitude: 14.67,
      longitude: -17.434,
    });

    expect(result.route).not.toBeNull();
    expect(geocode.execute).not.toHaveBeenCalled();
  });

  it('uses the persisted actor polyline for the client even when Google estimates another route', async () => {
    const geocode = {
      execute: jest
        .fn()
        .mockResolvedValue({ latitude: 14.8, longitude: -17.3 }),
    } as unknown as jest.Mocked<GeocodeAddressUseCase>;
    const routes = {
      execute: jest.fn().mockResolvedValue([
        {
          distanceMeters: 4200,
          durationSeconds: 720,
          encodedPolyline: 'different-server-route',
          coordinates: [
            { latitude: 14.7, longitude: -17.4 },
            { latitude: 14.8, longitude: -17.3 },
          ],
          navigationSteps: [],
        },
      ]),
    } as unknown as jest.Mocked<ComputeRoutesUseCase>;
    const selectedRoute = {
      reservationId: tracking.reservationId,
      sessionStartedAt: tracking.startedAt!.toISOString(),
      routeId: 'route-1',
      coordinates: [
        { lat: 14.7, lng: -17.4 },
        { lat: 14.75, lng: -17.35 },
        { lat: 14.8, lng: -17.3 },
      ],
      distanceKm: 5,
      durationMinutes: 12,
      navigationSteps: [],
      selectedAt: new Date().toISOString(),
    };
    const service = new TrackingRouteEstimatorService(geocode, routes);
    const result = await service.enrich(
      { ...tracking, selectedRoute },
      'Dakar Plateau',
    );
    expect(result.route?.selectedRouteId).toBe('route-1');
    expect(result.route?.coordinates).toEqual(
      selectedRoute.coordinates.map(({ lat, lng }) => ({
        latitude: lat,
        longitude: lng,
      })),
    );
    expect(result.route?.encodedPolyline).toBe('');
  });

  it('reuses a recent estimate for a nearby position', async () => {
    const geocode = {
      execute: jest.fn().mockResolvedValue({
        latitude: 14.6937,
        longitude: -17.4441,
      }),
    } as unknown as jest.Mocked<GeocodeAddressUseCase>;
    const routes = {
      execute: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<ComputeRoutesUseCase>;
    const service = new TrackingRouteEstimatorService(geocode, routes);

    await service.enrich(tracking, 'Dakar Plateau');
    await service.enrich(
      { ...tracking, lastLatitude: 14.716704 },
      'Dakar Plateau',
    );

    expect(geocode.execute).toHaveBeenCalledTimes(1);
    expect(routes.execute).toHaveBeenCalledTimes(1);
  });

  it('reuses the latest route across polling and realtime coordinates below 40 metres', async () => {
    const geocode = {
      execute: jest.fn().mockResolvedValue({
        latitude: 14.6937,
        longitude: -17.4441,
      }),
    } as unknown as jest.Mocked<GeocodeAddressUseCase>;
    const routes = {
      execute: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<ComputeRoutesUseCase>;
    const service = new TrackingRouteEstimatorService(geocode, routes);

    await service.enrich(tracking, 'Dakar Plateau');
    await service.enrich(
      { ...tracking, lastLatitude: 14.71685 },
      'Dakar Plateau',
    );

    expect(geocode.execute).toHaveBeenCalledTimes(1);
    expect(routes.execute).toHaveBeenCalledTimes(1);
  });

  it('does not reuse a cached route from an older journey session', async () => {
    const geocode = {
      execute: jest
        .fn()
        .mockResolvedValue({ latitude: 14.6937, longitude: -17.4441 }),
    } as unknown as jest.Mocked<GeocodeAddressUseCase>;
    const routes = {
      execute: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<ComputeRoutesUseCase>;
    const service = new TrackingRouteEstimatorService(geocode, routes);

    await service.enrich(tracking, 'Dakar Plateau');
    await service.enrich(
      {
        ...tracking,
        startedAt: new Date(tracking.startedAt!.getTime() + 60_000),
      },
      'Dakar Plateau',
    );

    expect(routes.execute).toHaveBeenCalledTimes(2);
  });
});
