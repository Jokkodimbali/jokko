import { AppointmentDetailPageComponent } from './appointment-detail-page.component';

describe('AppointmentDetailPageComponent - rerouting state contracts', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('affiche le client comme destination pour les deux rôles lorsque le scénario fait déplacer le prestataire', () => {
    const component = bareComponent();
    const appointment = {
      travelMode: null,
      clientName: 'Awa Ndiaye',
      clientAvatarUrl: '/uploads/awa.png',
    };
    component['isParcelTransportAppointment'] = () => false;
    component['clientTravelsToProvider'] = () => false;
    component['providerTravelsToClient'] = () => true;
    component['clientFirstNameLabel'] = () => 'Awa';

    component['isClientViewer'] = () => false;
    expect(component['destinationMapMarkerPerson'](appointment)).toMatchObject({
      imageUrl: '/uploads/awa.png',
      name: 'Awa Ndiaye',
    });

    component['isClientViewer'] = () => true;
    expect(component['destinationMapMarkerPerson'](appointment)).toMatchObject({
      imageUrl: '/uploads/awa.png',
      name: 'Awa Ndiaye',
      label: 'Moi',
    });
  });

  it('retrouve la destination du client depuis le trajet partagé si la réservation ancienne n’a pas de coordonnées', () => {
    const component = bareComponent();
    component['appointment'] = () => ({ id: 'reservation-1', clientLatitude: null, clientLongitude: null });
    component['isParcelTransportAppointment'] = () => false;
    component['currentRouteDestinationCoordinates'] = () => null;
    component['destinationCoordinates'] = writableValue<{ lat: number; lng: number } | null>(null);
    component['destinationStatus'] = writableValue<'idle' | 'ready'>('idle');

    component['restoreDestinationFromRoute']([
      { latitude: 14.7, longitude: -17.5 },
      { latitude: 14.72, longitude: -17.46 },
    ]);

    expect(component['destinationCoordinates']()).toEqual({ lat: 14.72, lng: -17.46 });
    expect(component['destinationStatus']()).toBe('ready');
  });

  it('conserve le point de retrait du colis fourni par le serveur sur la carte du livreur', () => {
    const component = bareComponent();
    component['appointment'] = () => ({ id: 'colis-1', travelMode: 'TRANSPORT_COLIS' });
    component['isParcelTransportAppointment'] = () => true;
    component['isParcelPickupValidated'] = () => false;
    component['destinationCoordinates'] = writableValue<{ lat: number; lng: number } | null>(null);
    component['destinationStatus'] = writableValue<'idle' | 'ready'>('idle');
    component['currentRouteDestinationCoordinates'] = () => null;
    component['updateTrackingMap'] = vi.fn();
    component['_trackingValue'].route = {
      coordinates: [{ latitude: 14.7, longitude: -17.5 }, { latitude: 14.72, longitude: -17.46 }],
    };

    component['restoreDestinationFromRoute'](component['_trackingValue'].route.coordinates);
    component['resolveDestinationCoordinates']('Adresse textuelle du retrait');

    expect(component['destinationCoordinates']()).toEqual({ lat: 14.72, lng: -17.46 });
    expect(component['destinationStatus']()).toBe('ready');
    expect(component['updateTrackingMap']).toHaveBeenCalled();
  });

  it.each(['prestation', 'consultation'])(
    'restaure une arrivee %s confirmee apres rechargement',
    () => {
      const component = bareComponent();
      component['routeSessionStartedAtMs'] = 0;
      component['isParcelDropoffNavigationActive'] = () => false;

      expect(
        component['trackingIndicatesArrival']({
          trackingStatus: 'TERMINEE',
          startedAt: '2026-09-22T10:00:00.000Z',
          endedAt: '2026-09-22T10:15:00.000Z',
        }),
      ).toBe(true);
    },
  );

  it('replace les avatars au lieu de prestation apres rechargement', () => {
    const component = bareComponent();
    component['isParcelDeliveryFlow'] = () => false;
    component['pinnedArrivalPoint'] = () => ({ lat: 14.7, lng: -17.5 });
    const destination = { lat: 14.72, lng: -17.46 };

    expect(
      component['resolveArrivalPoint'](destination, {
        lastLatitude: 14.7,
        lastLongitude: -17.5,
      }),
    ).toEqual(destination);
  });

  it('garde le marqueur de navigation a destination apres Sur place meme si le dernier GPS est au depart', () => {
    const component = bareComponent();
    const destination = { lat: 14.72, lng: -17.46 };
    component['_trackingValue'] = {
      ...component['_trackingValue'],
      trackingStatus: 'EN_ROUTE',
      lastLatitude: 14.7,
      lastLongitude: -17.5,
      startedAt: '2026-10-14T10:00:00.000Z',
    };
    component['appointment'] = () => ({ id: 'reservation-1' });
    component['mapRenderer'] = { render: vi.fn() };
    component['destinationMapMarker'] = () => ({});
    component['travelerMapMarker'] = () => ({});
    component['isRouteActorViewer'] = () => true;

    component['renderArrivalOnMap']({ id: 'reservation-1' }, destination, null);

    expect(component['mapRenderer'].render).toHaveBeenCalledWith(
      expect.objectContaining({ provider: destination, destination, arrived: true, routes: [] }),
    );
  });

  it('passe de la vue chauffeur à la vue globale en un seul geste, même après avoir déplacé la carte', () => {
    const component = bareComponent();
    const isMapTopView = writableValue(false);
    const setTopView = vi.fn();
    component['isRouteActorViewer'] = () => true;
    component['isMapTopView'] = isMapTopView;
    component['mapRenderer'] = { cameraMode: () => 'FREE', setTopView };

    component['toggleMapPerspective']();
    expect(isMapTopView()).toBe(true);
    expect(setTopView).toHaveBeenLastCalledWith(true);
    component['toggleMapPerspective']();
    expect(isMapTopView()).toBe(false);
    expect(setTopView).toHaveBeenLastCalledWith(false);
  });

  it('rouvre une carte qui a échoué', async () => {
    const component = bareComponent();
    const calls: string[] = [];
    component['trackingMapElement'] = { isConnected: true };
    component['isSatelliteMapEnabled'] = () => false;
    component['isMapTopView'] = () => false;
    component['hasTrackingCoordinates'] = () => false;
    component['destinationCoordinates'] = () => null;
    component['updateTrackingMap'] = () => calls.push('update');
    component['mapRenderer'] = {
      destroyRouteMap: () => calls.push('close'),
      initializeRouteMap: async () => calls.push('open'),
      setTopView: vi.fn(),
    };

    await component['reopenTrackingMap']();
    expect(calls).toEqual(['close', 'open', 'update']);
  });

  it.each(['colis simple', 'medicaments', 'materiel'])(
    "restaure l'arrivee chez le destinataire pour une livraison de %s",
    () => {
      const component = bareComponent();
      component['routeSessionStartedAtMs'] = 0;
      component['isParcelDropoffNavigationActive'] = () => true;
      component['parcelDropoffRouteObserved'] = false;
      component['isPersistedParcelDropoffArrival'] = () => true;

      expect(
        component['trackingIndicatesArrival']({
          trackingStatus: 'TERMINEE',
          startedAt: '2026-09-22T11:00:00.000Z',
          endedAt: '2026-09-22T11:30:00.000Z',
        }),
      ).toBe(true);
    },
  );

  it('ne confond pas l arrivee au retrait avec celle au depot juste apres le scan', () => {
    const component = bareComponent();
    component['routeSessionStartedAtMs'] = 0;
    component['isParcelDropoffNavigationActive'] = () => true;
    component['parcelDropoffRouteObserved'] = false;
    component['appointment'] = () => ({
      id: 'colis-1',
      status: 'EN_COURS',
      updatedAt: '2026-09-22T10:16:00.000Z',
    });
    component['isParcelTransportAppointment'] = () => true;
    component['isParcelPickupValidated'] = () => true;

    expect(component['trackingIndicatesArrival']({
      trackingStatus: 'TERMINEE',
      startedAt: '2026-09-22T10:00:00.000Z',
      endedAt: '2026-09-22T10:15:00.000Z',
    })).toBe(false);
    expect(component['trackingIndicatesArrival']({
      trackingStatus: 'TERMINEE',
      startedAt: '2026-09-22T10:17:00.000Z',
      endedAt: '2026-09-22T10:30:00.000Z',
    })).toBe(true);
  });

  it('replace le livreur et le destinataire au point de depot apres rechargement', () => {
    const component = bareComponent();
    component['pinnedArrivalPoint'] = () => ({ lat: 14.69, lng: -17.48 });
    const dropoff = { lat: 14.73, lng: -17.44 };

    expect(
      component['resolveArrivalPoint'](dropoff, {
        lastLatitude: 14.69,
        lastLongitude: -17.48,
      }),
    ).toEqual(dropoff);
  });

  it.each(['client', 'livreur'])('affiche la route serveur au %s sans attendre une sélection locale', (viewer) => {
    const component = bareComponent();
    component['appointment'] = () => ({ id: 'colis-1', travelMode: 'TRANSPORT_COLIS' });
    component['isParcelTransportAppointment'] = () => true;
    component['isParcelDropoffNavigationActive'] = () => false;
    component['isRouteActorViewer'] = () => viewer === 'livreur';
    component['restoreDestinationFromRoute'] = vi.fn();
    component['trackingStore'] = { setRouteMetadata: () => true };
    component['routeDistanceKm'] = writableValue<number | null>(null);
    component['routeDurationMinutes'] = writableValue<number | null>(null);
    component['routeOptions'] = [];
    component['routeStatus'] = writableValue<'idle' | 'ready'>('idle');
    component['selectedRouteId'] = writableValue('route-0');
    component['routeService'] = {
      mapTrackingRoute: (_route: unknown, coordinates: Array<[number, number]>) => ({
        id: 'route-0', coordinates, navigationSteps: [], distanceKm: 2, durationMinutes: 5,
      }),
    };
    component['updateTrackingMap'] = vi.fn();

    component['applyRealtimeRouteMetadata']({
      reservationId: 'colis-1',
      positionTimestamp: '2026-09-22T10:17:00.000Z',
      route: {
        distanceRemainingMeters: 2_000,
        durationRemainingSeconds: 300,
        estimatedArrivalAt: '2026-09-22T10:22:00.000Z',
        encodedPolyline: '',
        coordinates: [
          { latitude: 14.7, longitude: -17.5 },
          { latitude: 14.72, longitude: -17.46 },
        ],
      },
    });

    expect(component['routeOptions']).toHaveLength(1);
    expect(component['routeStatus']()).toBe('ready');
    expect(component['updateTrackingMap']).toHaveBeenCalled();
  });

  it('affiche le destinataire et son avatar lorsque le colis rejoint le client', () => {
    const component = bareComponent();
    const appointment = {
      travelMode: 'TRANSPORT_COLIS',
      notes: 'Destinataire: Client. Arrivee destinataire: Dakar',
      clientName: 'Awa Ndiaye',
      clientAvatarUrl: '/uploads/awa.png',
    };
    component['isParcelTransportAppointment'] = () => true;
    component['isParcelPickupValidated'] = () => true;
    component['isClientViewer'] = () => true;

    expect(component['destinationMapMarkerPerson'](appointment)).toMatchObject({
      imageUrl: '/uploads/awa.png',
      name: 'Awa Ndiaye',
      label: 'Moi',
    });
    component['isClientViewer'] = () => false;
    expect(component['destinationMapMarkerPerson'](appointment)).toMatchObject({
      imageUrl: '/uploads/awa.png',
      name: 'Awa Ndiaye',
    });
  });

  it('affiche les initiales du destinataire tiers sans lui attribuer l avatar du client', () => {
    const component = bareComponent();
    component['isParcelTransportAppointment'] = () => true;
    component['isParcelPickupValidated'] = () => true;
    component['isClientViewer'] = () => true;

    expect(component['destinationMapMarkerPerson']({
      notes: 'Destinataire: Moussa Fall - +221771234567. Arrivee destinataire: Dakar',
      clientName: 'Awa Ndiaye',
      clientAvatarUrl: '/uploads/awa.png',
    })).toMatchObject({ imageUrl: null, initials: 'MF', name: 'Moussa Fall' });
  });

  it.each([
    {
      kind: 'médicaments',
      notes: 'Type de livraison: Medicaments. Expediteur: Pharmacie Jokko. Depart colis: Pharmacie Mermoz. Destinataire: Client. Arrivee destinataire: Client Ouakam.',
      icon: 'pharmacy',
      pickup: 'Pharmacie Mermoz',
      dropoff: 'Client Ouakam',
    },
    {
      kind: 'matériel',
      notes: 'Type de livraison: Materiel de prestation. Expediteur: Quincaillerie Jokko. Depart colis: Quincaillerie Liberté. Destinataire: Awa Ndiaye. Arrivee destinataire: Client Almadies.',
      icon: 'hardware',
      pickup: 'Quincaillerie Liberté',
      dropoff: 'Client Almadies',
    },
  ])('garde le retrait et le dépôt visibles pour la livraison de $kind', ({ notes, icon, pickup, dropoff }) => {
    const component = bareComponent();
    const appointment = {
      travelMode: 'TRANSPORT_COLIS', notes,
      clientName: 'Awa Ndiaye', clientAvatarUrl: '/uploads/awa.png',
      addressLabel: dropoff,
    };
    let pickupValidated = false;
    component['isParcelTransportAppointment'] = () => true;
    component['isParcelPickupValidated'] = () => pickupValidated;
    component['isMedicineDelivery'] = () => icon === 'pharmacy';
    component['isMaterialDelivery'] = () => icon === 'hardware';
    component['parcelPickupAddress'] = () => component['extractAppointmentNoteValue'](notes, 'Depart colis');
    component['parcelDropoffAddress'] = () => component['extractAppointmentNoteValue'](notes, 'Arrivee destinataire');

    for (const viewer of ['client', 'livreur']) {
      component['isClientViewer'] = () => viewer === 'client';
      expect(component['currentRouteDestinationAddress'](appointment)).toBe(pickup);
      expect(component['destinationMapMarkerPerson'](appointment)).toMatchObject({
        icon,
        name: icon === 'pharmacy' ? 'Pharmacie Jokko' : 'Quincaillerie Jokko',
      });
    }

    pickupValidated = true;
    for (const viewer of ['client', 'livreur']) {
      component['isClientViewer'] = () => viewer === 'client';
      expect(component['currentRouteDestinationAddress'](appointment)).toBe(dropoff);
      expect(component['destinationMapMarkerPerson'](appointment)).toMatchObject({
        imageUrl: '/uploads/awa.png',
        name: 'Awa Ndiaye',
        label: viewer === 'client' ? 'Moi' : 'Awa Ndiaye',
      });
    }
  });

  it('starts the autonomous timer when a valid fast reroute is installed', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    component['routeMatchMode'] = 'REROUTING';
    component['routeCoordinatesKey'] = 'route-key';
    component['routeRequestContext'] = new Map([[1, {
      provider: [0, 0],
      destination: [0, 0.01],
      key: 'route-key',
      preserveCurrentRoute: true,
      fastReroute: true,
      requestedAtMs: Date.now(),
    }]]);
    component['currentReservationTrackingPoint'] = () => ({ lat: 0, lng: 0 });
    component['routeService'] = {
      mapRoutes: () => [{
        id: 'google',
        coordinates: [[0, 0], [0, 0.01]],
        distanceKm: 4.2,
        durationMinutes: 10,
        navigationSteps: [],
      }],
    };
    component['selectedRouteId'] = writableValue('route-old');
    component['routeOptions'] = [];
    component['routeDestinationKey'] = '';
    component['routeAlternatives'] = writableValue([]);
    component['refreshRouteAlternatives'] = vi.fn();
    component['clearNavigationRetry'] = vi.fn();
    component['updateTrackingMap'] = vi.fn();
    component['announceNavigationInstruction'] = vi.fn();
    component['geo'].routePointKey = () => 'destination';
    component['appointment'] = () => null;
    component['isRouteActorViewer'] = () => false;

    component['applyRouteRecalculationResult']({
      request: {
        generation: 1,
        requestedAtMs: Date.now(),
        origin: { lat: 0, lng: 0 },
        input: {
          origin: { latitude: 0, longitude: 0 },
          destination: { latitude: 0, longitude: 0.01 },
        },
      },
      result: [{}],
    });

    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
    expect(component['routeJoinTimeoutId']).toBeDefined();
  });

  it('expires JOINING_ROUTE autonomously at 8 seconds without a new GPS sample', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    const retry = vi.fn();
    component['scheduleNavigationRetry'] = retry;

    component['startRouteJoiningTimer']();
    expect(component['routeJoinTimeoutId']).toBeDefined();
    vi.advanceTimersByTime(7_999);
    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
    expect(retry).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(component['routeMatchMode']).toBe('REROUTING');
    expect(component['routeCoordinates']).toHaveLength(2);
    expect(component['routeDistanceKm']()).toBe(4.2);
    expect(retry).toHaveBeenCalledOnce();
    expect(retry).toHaveBeenCalledWith(0);
  });

  it('recalculates from the latest raw GPS when the autonomous timer expires', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    const load = vi.fn();
    component['appointment'] = () => ({ id: 'reservation' });
    component['isAppointmentCompleted'] = () => false;
    component['isProviderOnTheWay'] = () => true;
    component['isParcelDropoffNavigationActive'] = () => false;
    component['destinationCoordinates'] = () => ({ lat: 14.75, lng: -17.43 });
    component['trackingLatitude'] = () => 14.725;
    component['trackingLongitude'] = () => -17.455;
    component['loadRouteCoordinates'] = load;
    component['startRouteJoiningTimer']();

    vi.advanceTimersByTime(8_000);
    vi.runOnlyPendingTimers();

    expect(load).toHaveBeenCalledWith(
      [14.725, -17.455],
      [14.75, -17.43],
      true,
      true,
    );
    expect(component['navigationRetryAttempts']).toBe(1);
  });

  it('expires even when the same timestamp is repeated during the whole join window', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    const retry = vi.fn();
    component['scheduleNavigationRetry'] = retry;
    component['startRouteJoiningTimer']();

    for (let index = 0; index < 8; index += 1) {
      component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
      vi.advanceTimersByTime(1_000);
    }

    expect(component['routeMatchMode']).toBe('REROUTING');
    expect(retry).toHaveBeenCalledOnce();
  });

  it('cancels the autonomous timer immediately after MATCHED is confirmed', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    const retry = vi.fn();
    component['scheduleNavigationRetry'] = retry;
    component['startRouteJoiningTimer']();

    component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    component['confirmJoiningRoute']([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
    expect(component['routeMatchMode']).toBe('MATCHED');
    expect(component['routeJoinTimeoutId']).toBeUndefined();

    vi.advanceTimersByTime(8_000);
    expect(retry).not.toHaveBeenCalled();
  });

  it('prevents an old timer generation from changing a newer JOINING_ROUTE', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    const retry = vi.fn();
    component['scheduleNavigationRetry'] = retry;
    component['startRouteJoiningTimer']();
    const oldGeneration = component['routeJoinGeneration'];
    component['startRouteJoiningTimer']();
    expect(component['routeJoinGeneration']).toBeGreaterThan(oldGeneration);

    vi.advanceTimersByTime(7_999);
    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(retry).toHaveBeenCalledOnce();
  });

  it('cleans the timer on destroy and ignores every late callback', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    const retry = vi.fn();
    component['scheduleNavigationRetry'] = retry;
    component['startRouteJoiningTimer']();
    component['refreshParcelCheckpoints'] = vi.fn();
    component['appointment'] = () => null;
    component['stopLiveNavigation'] = vi.fn();
    component['exitMapFullscreen'] = vi.fn();
    component['clearNavigationRetry'] = vi.fn();
    component['routeRecalculation'] = { destroy: vi.fn() };
    component['clearLocationRecovery'] = vi.fn();
    component['trackingStore'] = { reset: vi.fn() };
    component['reservationsRealtime'] = { stopWatching: vi.fn() };
    component['isProviderViewer'] = () => false;
    component['closeTeleconsultationDocumentPreview'] = vi.fn();
    component['closePrescriptionPreview'] = vi.fn();
    component['calls'] = {
      call: () => null,
      isEmbeddedVideoSession: () => false,
      teleconsultationOpen: { set: vi.fn() },
    };

    component['ngOnDestroy']();

    vi.advanceTimersByTime(20_000);
    expect(retry).not.toHaveBeenCalled();
    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
    expect(component['componentDestroyed']).toBe(true);
    expect(component['routeJoinTimeoutId']).toBeUndefined();
  });

  it('never schedules a fourth retry or a concurrent retry timer', () => {
    vi.useFakeTimers();
    const component = joiningComponent();
    component['navigationRetryAttempts'] = 3;
    component['scheduleNavigationRetry'](0);
    expect(component['navigationRetryTimeoutId']).toBeUndefined();
    expect(component['navigationRetryAttempts']).toBe(3);
  });

  it('keeps JOINING_ROUTE for one timestamp and matches only after two distinct samples', () => {
    const component = bareComponent();
    component['routeCoordinates'] = [[0, 0], [0, 0.01]];
    component['routeMatchMode'] = 'JOINING_ROUTE';
    component['routeJoinStartedAtMs'] = Date.now();

    const confirm = component['confirmJoiningRoute'].bind(component);
    confirm([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
    expect(component['routeJoinConfirmations']).toBe(1);

    confirm([0.00001, 0.0011], 1_000, { lat: 0, lng: 0.01 });
    expect(component['routeJoinConfirmations']).toBe(1);
    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');

    confirm([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
    expect(component['routeMatchMode']).toBe('MATCHED');
  });

  it('keeps JOINING_ROUTE when raw GPS remains outside the route corridor', () => {
    const component = bareComponent();
    component['routeCoordinates'] = [[0, 0], [0, 0.01]];
    component['routeMatchMode'] = 'JOINING_ROUTE';
    component['routeJoinStartedAtMs'] = Date.now();

    component['confirmJoiningRoute']([0.001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    component['confirmJoiningRoute']([0.001, 0.0011], 2_000, { lat: 0, lng: 0.01 });

    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
    expect(component['routeJoinConfirmations']).toBe(0);
  });

  it('accepts two eastbound samples with a GPS heading close to 90 degrees', () => {
    const component = joiningComponent({ heading: 92, speedKmh: 20 });
    component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    component['confirmJoiningRoute']([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
    expect(component['routeMatchMode']).toBe('MATCHED');
  });

  it('rejects an opposite 270 degree heading on an eastbound route', () => {
    const component = joiningComponent({ heading: 270, speedKmh: 20 });
    component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    component['confirmJoiningRoute']([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
    expect(component['routeJoinConfirmations']).toBe(0);
    expect(component['routeMatchMode']).toBe('JOINING_ROUTE');
  });

  it('resets confirmations when the second sample points in the opposite direction', () => {
    const component = joiningComponent({ heading: 90, speedKmh: 20 });
    component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    component['_trackingValue'].lastHeadingDegrees = 270;
    component['confirmJoiningRoute']([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
    expect(component['routeJoinConfirmations']).toBe(0);
  });

  it('uses the shortest angular path for 359 degrees against a 1 degree segment', () => {
    const component = joiningComponent({ heading: 359, speedKmh: 20 });
    component['routeCoordinates'] = [[0, 0], [0.01, 0.0001745]];
    component['confirmJoiningRoute']([0.001, 0.000017], 1_000, { lat: 0.01, lng: 0.0001745 });
    component['confirmJoiningRoute']([0.0012, 0.000021], 2_000, { lat: 0.01, lng: 0.0001745 });
    expect(component['routeMatchMode']).toBe('MATCHED');
  });

  it('does not make unstable heading blocking below 5 km/h', () => {
    const component = joiningComponent({ heading: 270, speedKmh: 4.9 });
    component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
    component['confirmJoiningRoute']([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
    expect(component['routeMatchMode']).toBe('MATCHED');
  });

  it.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY])(
    'uses corridor and progression when heading is unavailable: %s',
    (heading) => {
      const component = joiningComponent({ heading, speedKmh: 20 });
      component['confirmJoiningRoute']([0.00001, 0.001], 1_000, { lat: 0, lng: 0.01 });
      component['confirmJoiningRoute']([0.00001, 0.0012], 2_000, { lat: 0, lng: 0.01 });
      expect(component['routeMatchMode']).toBe('MATCHED');
    },
  );

  it('notices a U-turn although the traveller is still on the line', () => {
    const component = bareComponent();
    component['routeCoordinates'] = [[14.7, -17.45], [14.71, -17.45]];
    component['geo'] = { distanceMetersBetweenPoints: (a: { lat: number }, b: { lat: number }) =>
      Math.abs(b.lat - a.lat) * 110_540 };
    const at = (lat: number) => component['isGoingBackAlongRoute']({ lat, lng: -17.45 }, 8);
    expect(at(14.701)).toBe(false);
    expect(at(14.704)).toBe(false);
    // GPS jitter backwards is not a U-turn.
    expect(at(14.70385)).toBe(false);
    expect(at(14.7035)).toBe(true);
  });

  it.each([
    ['stale age', 14_000, 0],
    ['origin drift', 100, 100],
  ])('releases calculating and preserves the old route after %s', (_label, ageMs, driftMeters) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-13T12:00:09.000Z'));
    const component = bareComponent();
    const status = writableValue<'calculating' | 'ready' | 'unavailable'>('calculating');
    const retry = vi.fn();
    component['routeStatus'] = status;
    component['routeCoordinates'] = [[0, 0], [0, 0.01]];
    component['routeCoordinatesKey'] = 'route-key';
    component['routeRequestedDestinationKey'] = 'destination';
    component['routeMatchMode'] = 'REROUTING';
    component['routeRequestContext'] = new Map([[1, {
      provider: [0, 0],
      destination: [0, 0.01],
      key: 'route-key',
      preserveCurrentRoute: true,
      fastReroute: true,
      requestedAtMs: Date.now() - ageMs,
    }]]);
    component['currentReservationTrackingPoint'] = () => ({ lat: 0, lng: 0 });
    component['geo'] = {
      ...component['geo'],
      distanceMetersBetweenPoints: () => driftMeters,
    };
    component['scheduleNavigationRetry'] = retry;
    component['routeService'] = { mapRoutes: () => [] };

    component['applyRouteRecalculationResult']({
      request: {
        generation: 1,
        requestedAtMs: Date.now() - ageMs,
        origin: { lat: 0, lng: 0 },
        input: {
          origin: { latitude: 0, longitude: 0 },
          destination: { latitude: 0, longitude: 0.01 },
        },
      },
      result: [],
    });

    expect(status()).toBe('ready');
    expect(component['routeCoordinates']).toHaveLength(2);
    expect(component['routeCoordinatesKey']).toBe('');
    expect(component['routeMatchMode']).toBe('REROUTING');
    expect(retry).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});

function bareComponent(): Record<string, any> {
  const component = Object.create(AppointmentDetailPageComponent.prototype) as Record<string, any>;
  component['routeJoinConfirmations'] = 0;
  component['routeJoinLastPositionTimestampMs'] = null;
  component['routeJoinLastProgressMeters'] = null;
  component['routeJoinStartedAtMs'] = 0;
  component['routeJoinGeneration'] = 0;
  component['routeJoinTimeoutId'] = undefined;
  component['componentDestroyed'] = false;
  component['_trackingValue'] = {
    lastAccuracyMeters: 8,
    lastHeadingDegrees: null,
    lastSpeedKmh: null,
    presence: {},
  };
  component['tracking'] = () => component['_trackingValue'];
  component['geo'] = {
    distanceMetersBetweenPoints: (
      first: { lat: number; lng: number },
      second: { lat: number; lng: number },
    ) => Math.hypot(first.lat - second.lat, first.lng - second.lng) * 111_320,
    isCoordinateInSenegal: () => true,
  };
  return component;
}

function joiningComponent(options: { heading?: number | null; speedKmh?: number } = {}): Record<string, any> {
  const component = bareComponent();
  component['routeCoordinates'] = [[0, 0], [0, 0.01]];
  component['routeMatchMode'] = 'JOINING_ROUTE';
  component['routeCoordinatesKey'] = 'route';
  component['routeRequestedDestinationKey'] = 'destination';
  component['routeDistanceKm'] = writableValue<number | null>(4.2);
  component['routeDurationMinutes'] = writableValue<number | null>(10);
  component['routeStatus'] = writableValue<'ready' | 'unavailable'>('ready');
  component['navigationRetryAttempts'] = 0;
  component['componentDestroyed'] = false;
  component['_trackingValue'].lastHeadingDegrees = options.heading ?? null;
  component['_trackingValue'].lastSpeedKmh = options.speedKmh ?? null;
  return component;
}

function writableValue<T>(initial: T): (() => T) & { set(value: T): void } {
  let value = initial;
  const accessor = (() => value) as (() => T) & { set(value: T): void };
  accessor.set = (next) => { value = next; };
  return accessor;
}
