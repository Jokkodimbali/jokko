import { LiveTrackingGateway } from './live-tracking.gateway';

describe('LiveTrackingGateway route synchronization', () => {
  it('sends the initial snapshot once and restores the selected route', async () => {
    const selectedRoute = { routeId: 'route-1' };
    const tracking = {
      reservationId: 'reservation-1',
      selectedRoute,
    };
    const getReservationTracking = jest.fn().mockResolvedValue(tracking);
    const emit = jest.fn();
    const join = jest.fn().mockResolvedValue(undefined);
    const gateway = new LiveTrackingGateway(
      {} as never,
      {} as never,
      { getReservationTracking } as never,
      {} as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    const client = { id: 'socket-1', join, emit } as never;
    // Seeds the private socket registry the way a real connection would.
    const { socketUsers } = gateway as unknown as {
      socketUsers: Map<string, { sub: string }>;
    };
    socketUsers.set('socket-1', { sub: 'client-1' });

    // A successful subscription answers through events, never with an ack.
    await expect(
      gateway.handleSubscribe(client, { reservationId: 'reservation-1' }),
    ).resolves.toBeUndefined();

    expect(getReservationTracking).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'client-1' }),
      'reservation-1',
    );
    expect(join).toHaveBeenCalledWith('tracking:reservation:reservation-1');
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenNthCalledWith(1, 'tracking.snapshot', tracking);
    expect(emit).toHaveBeenNthCalledWith(
      2,
      'tracking.route.selected',
      selectedRoute,
    );
  });

  it('broadcasts a selected route only after the actor selection is persisted', async () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    const selectRoute = jest.fn().mockResolvedValue(true);
    const gateway = new LiveTrackingGateway(
      {} as never,
      {} as never,
      { selectRoute } as never,
      {} as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    gateway.server = { to } as never;
    const client = { id: 'socket-1' } as never;
    const { socketUsers } = gateway as unknown as {
      socketUsers: Map<string, { sub: string }>;
    };
    socketUsers.set('socket-1', { sub: 'actor-1' });
    const selection = {
      reservationId: 'reservation-1',
      sessionStartedAt: '2026-09-28T10:00:00.000Z',
      routeId: 'route-1',
      coordinates: [
        { lat: 14.7, lng: -17.4 },
        { lat: 14.8, lng: -17.3 },
      ],
      distanceKm: 10,
      durationMinutes: 15,
      navigationSteps: [],
      selectedAt: '2026-09-28T10:01:00.000Z',
    };
    await gateway.handleRouteSelection(client, selection);
    expect(selectRoute).toHaveBeenCalledWith(
      expect.objectContaining({ sub: 'actor-1' }),
      selection,
    );
    expect(emit).toHaveBeenCalledWith('tracking.route.selected', selection);
    selectRoute.mockResolvedValue(false);
    emit.mockClear();
    await gateway.handleRouteSelection(client, selection);
    expect(emit).not.toHaveBeenCalled();
  });

  it('broadcasts the resumed delivery session before its route is calculated', () => {
    const emit = jest.fn();
    const room: { emit: jest.Mock; to?: jest.Mock } = { emit };
    const to = jest.fn().mockReturnValue(room);
    room.to = to;
    const gateway = new LiveTrackingGateway(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    gateway.server = { to } as never;
    const tracking = {
      reservationId: 'reservation-1',
      clientUserId: 'client-1',
      professionalId: 'courier-1',
      professionalUserId: 'pro-user-1',
      trackingStatus: 'EN_ROUTE',
      startedAt: new Date('2026-09-28T10:00:00.000Z'),
      route: null,
    } as never;

    gateway.handleTrackingSessionResumed(tracking);

    expect(to.mock.calls.map(([name]) => String(name))).toEqual([
      'tracking:reservation:reservation-1',
      'user:client-1',
      'user:pro-user-1',
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('tracking.snapshot', tracking);
  });

  it('sends the recalculated route to the reservation participants only', () => {
    const emit = jest.fn();
    const room: { emit: jest.Mock; to?: jest.Mock } = { emit };
    const to = jest.fn().mockReturnValue(room);
    room.to = to;
    const gateway = new LiveTrackingGateway(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    gateway.server = { to } as never;
    const payload = {
      reservationId: 'reservation-1',
      clientUserId: 'client-1',
      professionalId: 'courier-1',
      positionTimestamp: '2026-09-16T15:00:00.000Z',
      route: {
        distanceRemainingMeters: 1200,
        durationRemainingSeconds: 180,
        estimatedArrivalAt: '2026-09-16T15:03:00.000Z',
        positionTimestamp: '2026-09-16T15:00:00.000Z',
        encodedPolyline: 'dropoff-route',
        coordinates: [],
      },
    };

    gateway.handleTrackingRouteMetadataUpdate(payload);

    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith('tracking:reservation:reservation-1');
    expect(emit).toHaveBeenCalledWith(
      'tracking.route-metadata.updated',
      payload,
    );
  });

  it('sends a GPS position to the reservation participants only', () => {
    const emit = jest.fn();
    const room: { emit: jest.Mock; to?: jest.Mock } = { emit };
    const to = jest.fn().mockReturnValue(room);
    room.to = to;
    const gateway = new LiveTrackingGateway(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    gateway.server = { to } as never;
    const position = {
      reservationId: 'reservation-1',
      clientUserId: 'client-1',
      professionalId: 'professional-1',
      latitude: 14.7,
      longitude: -17.4,
      positionTimestamp: '2026-09-16T15:00:00.000Z',
    };

    gateway.handleTrackingRealtimeUpdate(position);

    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith('tracking:reservation:reservation-1');
    expect(emit).toHaveBeenCalledWith('tracking.location.updated', position);
  });

  it('sends an arrival snapshot to the reservation participants only', async () => {
    const emit = jest.fn();
    const room: { emit: jest.Mock; to?: jest.Mock } = { emit };
    const to = jest.fn().mockReturnValue(room);
    room.to = to;
    const tracking = {
      reservationId: 'reservation-1',
      clientUserId: 'client-1',
      professionalId: 'professional-1',
      professionalUserId: 'pro-user-1',
      trackingStatus: 'TERMINEE',
    };
    const gateway = new LiveTrackingGateway(
      {} as never,
      {} as never,
      {
        getReservationTracking: jest.fn().mockResolvedValue(tracking),
      } as never,
      {} as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    gateway.server = { to } as never;

    await gateway.handleMissionStatusUpdated({
      nom: 'tracking.provider.arrived',
      payload: {
        reservationId: 'reservation-1',
        clientUserId: 'client-1',
        professionalId: 'professional-1',
      },
      dateOccurrence: new Date('2026-09-17T10:00:00.000Z'),
    });

    expect(to.mock.calls.map(([name]) => String(name))).toEqual([
      'tracking:reservation:reservation-1',
      'user:client-1',
      'user:pro-user-1',
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'tracking.mission.updated',
      expect.objectContaining({
        type: 'tracking.provider.arrived',
        tracking,
      }),
    );
  });
});

describe('LiveTrackingGateway account status', () => {
  const buildGateway = (isActive: jest.Mock) => {
    const verifyAsync = jest.fn().mockResolvedValue({
      sub: 'user-1',
      role: 'CLIENT',
      phoneNumber: '+221770000000',
    });
    const gateway = new LiveTrackingGateway(
      { verifyAsync } as never,
      { get: jest.fn().mockReturnValue('access-key') } as never,
      { syncProfessionalConnection: jest.fn() } as never,
      { emit: jest.fn() } as never,
      { isActive } as never,
    );
    return gateway;
  };
  const buildClient = () =>
    ({
      id: 'socket-1',
      handshake: { auth: { token: 'valid-token' }, headers: {} },
      join: jest.fn().mockResolvedValue(undefined),
      emit: jest.fn(),
      disconnect: jest.fn(),
    }) as never as {
      join: jest.Mock;
      disconnect: jest.Mock;
    } & Parameters<LiveTrackingGateway['handleConnection']>[0];

  it('refuses a connection whose token is valid but whose account is blocked', async () => {
    const gateway = buildGateway(jest.fn().mockResolvedValue(false));
    const client = buildClient();

    await gateway.handleConnection(client);

    expect(client.disconnect).toHaveBeenCalled();
    expect(client.join).not.toHaveBeenCalled();
  });

  it('accepts a connection from an active account', async () => {
    const gateway = buildGateway(jest.fn().mockResolvedValue(true));
    const client = buildClient();

    await gateway.handleConnection(client);

    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.join).toHaveBeenCalledWith('user:user-1');
  });

  it('drops the live connections of an account that has just been blocked', () => {
    const disconnectSockets = jest.fn();
    const inRoom = jest.fn().mockReturnValue({ disconnectSockets });
    const gateway = buildGateway(jest.fn());
    gateway.server = { in: inRoom } as never;

    gateway.handleAccountStatusChanged({ userId: 'user-1', active: false });

    expect(inRoom).toHaveBeenCalledWith('user:user-1');
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });

  it('leaves the connections alone when an account is unblocked', () => {
    const inRoom = jest.fn();
    const gateway = buildGateway(jest.fn());
    gateway.server = { in: inRoom } as never;

    gateway.handleAccountStatusChanged({ userId: 'user-1', active: true });

    expect(inRoom).not.toHaveBeenCalled();
  });

  it('waits for the token check before serving an immediate subscription', async () => {
    const gateway = new LiveTrackingGateway(
      {
        verifyAsync: jest
          .fn()
          .mockImplementation(
            () =>
              new Promise((resolve) =>
                setTimeout(
                  () => resolve({ sub: 'client-1', role: 'CLIENT' }),
                  20,
                ),
              ),
          ),
      } as never,
      { get: jest.fn() } as never,
      {
        getProfessionalPresence: jest.fn().mockResolvedValue({
          professionalId: 'professional-1',
          lastLatitude: 14.7,
          lastLongitude: -17.4,
        }),
        syncProfessionalConnection: jest.fn(),
      } as never,
      { emit: jest.fn() } as never,
      { isActive: jest.fn().mockResolvedValue(true) } as never,
    );
    const client = {
      id: 'socket-1',
      handshake: { auth: { token: 'token' }, headers: {} },
      join: jest.fn(),
      disconnect: jest.fn(),
    } as never as Parameters<LiveTrackingGateway['handleConnection']>[0];

    const connecting = gateway.handleConnection(client);
    const reply = await gateway.handlePresenceSubscribe(client, {
      professionalId: 'professional-1',
    });
    await connecting;

    expect(client.disconnect).not.toHaveBeenCalled();
    // A professional's position is never readable through the public room.
    expect(reply?.data).toMatchObject({
      lastLatitude: null,
      lastLongitude: null,
    });
  });
});
