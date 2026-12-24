import { TestBed } from '@angular/core/testing';
import { MapProviderService } from '../../../shared/maps/map-provider.service';
import { TrackingGeoapifyMapRendererService } from './tracking-geoapify-map-renderer.service';
import type { TrackingMapRenderState } from './tracking-map.models';

describe('TrackingGeoapifyMapRendererService', () => {
  it.each([
    ['pharmacy', '/pharmacy-map-marker.jpg'],
    ['hardware', '/hardware-store-map-marker.svg'],
  ] as const)('affiche le repere %s au retrait et l avatar client au depot', (icon, image) => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        { provide: MapProviderService, useValue: {} },
      ],
    });
    try {
      const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
      const state: TrackingMapRenderState = {
        provider: null,
        destination: null,
        routes: [],
        travelerMarker: {
          kind: 'vehicle',
          imageUrl: null,
          initials: 'LV',
          name: 'Livreur',
          roleLabel: 'En route',
        },
        destinationMarker: {
          title: 'Retrait',
          subtitle: '',
          etaLabel: '5 min',
          accent: 'blue',
          person: {
            imageUrl: null,
            initials: 'CO',
            name: 'Commerce',
            label: 'Commerce',
            badgeAccent: 'blue',
            icon,
          },
        },
        remainingLabel: '5 min',
        statusLabel: 'En route',
        headingDegrees: null,
        arrived: false,
      };
      const pickup = renderer['destinationContent'](state);
      expect(pickup.querySelector('img')?.getAttribute('src')).toBe(image);

      state.destinationMarker.person = {
        imageUrl: '/uploads/awa.png',
        initials: 'AN',
        name: 'Awa Ndiaye',
        label: 'Moi',
        badgeAccent: 'blue',
      };
      const dropoff = renderer['destinationContent'](state);
      expect(dropoff.querySelector('img')?.getAttribute('src')).toBe('/uploads/awa.png');
      expect(dropoff.textContent).toContain('Moi');
    } finally {
      TestBed.resetTestingModule();
    }
  });

  it('oriente le marqueur selon le deplacement et tourne par le plus court chemin', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    element.style.cssText = 'width:400px;height:400px;';
    document.body.appendChild(element);
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const state: TrackingMapRenderState = {
        provider: { lat: 14.7, lng: -17.45 },
        destination: null,
        routes: [],
        travelerMarker: {
          kind: 'avatar',
          imageUrl: null,
          initials: 'AB',
          name: 'A',
          roleLabel: 'En route',
        },
        destinationMarker: { title: 'x', subtitle: '', etaLabel: '', accent: 'blue' },
        remainingLabel: '',
        statusLabel: '',
        headingDegrees: null,
        arrived: false,
      };
      const pointer = () => element.querySelector<HTMLElement>('.jokko-tracking-heading')!;
      renderer.render(state);
      expect(pointer().style.display).toBe('none');

      renderer.render({ ...state, provider: { lat: 14.7, lng: -17.449 } });
      expect(pointer().style.transform).toBe('rotate(90deg)');

      renderer.setHeading(350);
      renderer.setHeading(10);
      expect(pointer().style.transform).toBe('rotate(10deg)');
      renderer.setHeading(350);
      expect(pointer().style.transform).toBe('rotate(-10deg)');
    } finally {
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('anticipe la position d un vehicule rapide et revient au point reel a l arret', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    document.body.appendChild(element);
    let frame: FrameRequestCallback | undefined;
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frame = callback;
      return 1;
    });
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const state: TrackingMapRenderState = {
        provider: { lat: 14.7, lng: -17.45 },
        destination: null,
        routes: [],
        travelerMarker: {
          kind: 'vehicle',
          imageUrl: null,
          initials: 'AB',
          name: 'A',
          roleLabel: '',
        },
        destinationMarker: { title: 'x', subtitle: '', etaLabel: '', accent: 'blue' },
        remainingLabel: '',
        statusLabel: '',
        headingDegrees: 0,
        speedKmh: 90,
        positionTimestampMs: 1_000,
        arrived: false,
      };
      const finishGlide = () => frame!(performance.now() + 10_000);
      renderer.render(state);
      renderer.render({
        ...state,
        provider: { lat: 14.7002, lng: -17.45 },
        positionTimestampMs: 2_000,
      });
      finishGlide();
      // 25 m/s during a one second interval.
      expect((renderer['traveler']!.getLatLng().lat - 14.7002) * 111_320).toBeCloseTo(25, 0);

      renderer.render({
        ...state,
        provider: { lat: 14.7002, lng: -17.45 },
        speedKmh: 0,
        positionTimestampMs: 3_000,
      });
      finishGlide();
      expect(renderer['traveler']!.getLatLng().lat).toBeCloseTo(14.7002, 6);
    } finally {
      request.mockRestore();
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('continue sur la route quand un vehicule perd le signal, puis reprend la vraie position', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    document.body.appendChild(element);
    let frame: FrameRequestCallback | undefined;
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frame = callback;
      return 1;
    });
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const state: TrackingMapRenderState = {
        provider: { lat: 14.7, lng: -17.45 },
        destination: null,
        routes: [
          {
            id: 'r',
            selected: true,
            coordinates: [
              { lat: 14.7, lng: -17.45 },
              { lat: 14.72, lng: -17.45 },
            ],
          },
        ],
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'AB',
          name: 'A',
          roleLabel: '',
        },
        destinationMarker: { title: 'x', subtitle: '', etaLabel: '', accent: 'blue' },
        remainingLabel: '',
        statusLabel: '',
        headingDegrees: 0,
        speedKmh: 90,
        positionTimestampMs: 1_000,
        arrived: false,
      };
      const latitude = () => renderer['traveler']!.getLatLng().lat;
      renderer.render(state);
      renderer.render({
        ...state,
        provider: { lat: 14.7002, lng: -17.45 },
        positionTimestampMs: 2_000,
      });
      frame!(performance.now() + 10_000);
      const lastKnown = latitude();

      vi.advanceTimersByTime(1_500);
      const start = performance.now();
      frame!(start + 1_000);
      frame!(start + 2_000);
      expect((latitude() - lastKnown) * 111_320).toBeGreaterThan(25);

      renderer.render({
        ...state,
        provider: { lat: 14.701, lng: -17.45 },
        speedKmh: 0,
        positionTimestampMs: 9_000,
      });
      frame!(performance.now() + 10_000);
      expect(latitude()).toBeCloseTo(14.701, 6);
    } finally {
      vi.useRealTimers();
      request.mockRestore();
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('garde le vehicule sur la route, a la bonne taille, et le suit quand on zoome', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    document.body.appendChild(element);
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const state: TrackingMapRenderState = {
        // About 11 m east of a road going north.
        provider: { lat: 14.701, lng: -17.4499 },
        destination: null,
        accuracyMeters: 15,
        routes: [
          {
            id: 'r',
            selected: true,
            coordinates: [
              { lat: 14.7, lng: -17.45 },
              { lat: 14.72, lng: -17.45 },
            ],
          },
        ],
        travelerMarker: {
          kind: 'vehicle',
          imageUrl: '/vehicles/moto.png',
          initials: 'AB',
          name: 'A',
          roleLabel: '',
        },
        destinationMarker: { title: 'x', subtitle: '', etaLabel: '', accent: 'blue' },
        remainingLabel: '',
        statusLabel: '',
        headingDegrees: 0,
        speedKmh: 20,
        arrived: false,
      };
      const longitude = () => renderer['traveler']!.getLatLng().lng;
      renderer.render(state);
      expect(longitude()).toBeCloseTo(-17.45, 6);
      renderer['placeTraveler']({ lat: 14.702, lng: -17.45 });
      const driven = renderer['driven']!.getLatLngs() as { lat: number }[];
      expect(driven.map((point) => point.lat)).toEqual([14.7, 14.702]);
      const icon = renderer['traveler']!.options.icon!.options;
      expect(icon.iconAnchor).toEqual([60, 36]);

      renderer['scaleMarker'](14);
      const vehicle = element.querySelector<HTMLElement>('.jokko-tracking-vehicle')!;
      expect(vehicle.style.transform).toBe('rotate(0deg) scale(0.64)');

      renderer.render({ ...state, routeMatchMode: 'SUSPECTED_OFF_ROUTE' });
      expect(longitude()).toBeCloseTo(-17.4499, 6);

      renderer.recenterNavigationCamera();
      renderer['zoomBy'](-1);
      expect(renderer['chosenZoom']).toBe(16);
      expect(renderer['mode']).toBe('FOLLOWING');
    } finally {
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('suit la boussole a l arret et la route en mouvement', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    document.body.appendChild(element);
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const state: TrackingMapRenderState = {
        provider: { lat: 14.7, lng: -17.45 },
        destination: null,
        routes: [],
        travelerMarker: {
          kind: 'avatar',
          imageUrl: null,
          initials: 'AB',
          name: 'A',
          roleLabel: '',
        },
        destinationMarker: { title: 'x', subtitle: '', etaLabel: '', accent: 'blue' },
        remainingLabel: '',
        statusLabel: '',
        headingDegrees: null,
        speedKmh: 0,
        arrived: false,
      };
      const pointer = () => element.querySelector<HTMLElement>('.jokko-tracking-heading')!;
      renderer.render(state);
      renderer.setCompassHeading(180);
      expect(pointer().style.transform).toBe('rotate(180deg)');

      renderer.render({ ...state, provider: { lat: 14.7, lng: -17.449 }, speedKmh: 30 });
      renderer.setCompassHeading(270);
      expect(pointer().style.transform).toBe('rotate(90deg)');
    } finally {
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('garde le cadrage global stable et respecte la vue libre avant le recentrage', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    element.style.cssText = 'width:400px;height:400px;';
    document.body.appendChild(element);
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const map = renderer['map']!;
      const fitBounds = vi.spyOn(map, 'fitBounds');
      const setView = vi.spyOn(map, 'setView');
      const state: TrackingMapRenderState = {
        provider: { lat: 14.7, lng: -17.45 },
        destination: { lat: 14.72, lng: -17.46 },
        routes: [
          {
            id: 'route-0',
            selected: true,
            coordinates: [
              { lat: 14.7, lng: -17.45 },
              { lat: 14.71, lng: -17.455 },
              { lat: 14.72, lng: -17.46 },
            ],
          },
        ],
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'PR',
          name: 'Prestataire',
          roleLabel: 'En route',
        },
        destinationMarker: {
          title: 'Chez le client',
          subtitle: 'Dakar',
          etaLabel: '5 min',
          accent: 'blue',
        },
        remainingLabel: '5 min',
        statusLabel: 'En route',
        headingDegrees: null,
        arrived: false,
      };

      renderer.setTopView(true);
      renderer.render(state);
      expect(renderer.getCameraMode()).toBe('OVERVIEW');
      const overviewBounds = fitBounds.mock.calls[0]?.[0] as {
        contains(point: [number, number]): boolean;
      };
      expect(overviewBounds.contains([14.7, -17.45])).toBe(true);
      expect(overviewBounds.contains([14.72, -17.46])).toBe(true);
      const firstFitCount = fitBounds.mock.calls.length;
      renderer.render({ ...state, provider: { lat: 14.705, lng: -17.452 } });
      expect(fitBounds).toHaveBeenCalledTimes(firstFitCount);

      renderer.setTopView(false);
      expect(renderer.getCameraMode()).toBe('FOLLOWING');
      expect(setView).toHaveBeenCalled();
      const faceCenter = setView.mock.lastCall?.[0] as [number, number];
      expect(faceCenter[0]).toBeGreaterThan(14.7);
      map.fire('dragstart');
      expect(renderer.getCameraMode()).toBe('FREE');
      const viewCount = setView.mock.calls.length;
      renderer.setTopView(false);
      renderer.render({ ...state, provider: { lat: 14.71, lng: -17.455 } });
      expect(renderer.getCameraMode()).toBe('FREE');
      expect(setView).toHaveBeenCalledTimes(viewCount);
      renderer.recenterNavigationCamera();
      expect(renderer.getCameraMode()).toBe('FOLLOWING');
      expect(setView.mock.calls.length).toBeGreaterThan(viewCount);
    } finally {
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('initialise une seule carte et affiche les deux avatars et la route', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    element.style.cssText = 'width:400px;height:400px;';
    document.body.appendChild(element);
    try {
      await Promise.all([
        renderer.initializeRouteMap(element, false, () => undefined),
        renderer.initializeRouteMap(element, false, () => undefined),
      ]);
      const state: TrackingMapRenderState = {
        provider: { lat: 14.7, lng: -17.45 },
        destination: { lat: 14.71, lng: -17.46 },
        routes: [
          {
            id: 'route-0',
            selected: true,
            coordinates: [
              { lat: 14.7, lng: -17.45 },
              { lat: 14.71, lng: -17.46 },
            ],
          },
        ],
        travelerMarker: {
          kind: 'avatar',
          imageUrl: null,
          initials: 'PR',
          name: 'Prestataire',
          roleLabel: 'Prestataire',
        },
        destinationMarker: {
          title: 'Chez le client',
          subtitle: 'Dakar',
          etaLabel: '5 min',
          accent: 'blue',
          person: {
            imageUrl: null,
            initials: 'CL',
            name: 'Client',
            label: 'Client',
            badgeAccent: 'blue',
          },
        },
        remainingLabel: '5 min',
        statusLabel: 'En route',
        headingDegrees: 0,
        arrived: false,
      };
      renderer.render(state);
      expect(element.textContent).toContain('PR');
      expect(element.textContent).toContain('CL');
      expect(element.querySelectorAll('.leaflet-interactive').length).toBeGreaterThan(0);
      const withManeuver = {
        ...state,
        routes: [
          {
            ...state.routes[0],
            navigationSteps: [
              { instruction: 'Tournez a droite', start: { lat: 14.7, lng: -17.45 } },
            ],
          },
        ],
      } as TrackingMapRenderState;
      renderer.render(withManeuver);
      expect(renderer['maneuverMarkers']).toHaveLength(0);
      renderer.render({ ...withManeuver, showManeuverMarkers: true });
      expect(renderer['maneuverMarkers']).toHaveLength(1);
      renderer.render({ ...withManeuver, showManeuverMarkers: false });
      expect(renderer['maneuverMarkers']).toHaveLength(0);
      renderer.render({
        ...state,
        travelerMarker: {
          kind: 'navigation',
          imageUrl: '/client-avatar.png',
          initials: 'CL',
          name: 'Client',
          roleLabel: '5 min',
        },
      });
      const arrow = element.querySelector<HTMLElement>('.jokko-tracking-navigation-arrow');
      expect(arrow?.querySelector('svg path')?.getAttribute('fill')).toBe('#1a73e8');
      expect(arrow?.style.transform).toMatch(/^rotate\(/);
      renderer.render({
        ...state,
        provider: { lat: 14.705, lng: -17.45 },
        routes: [
          {
            id: 'route-0',
            selected: true,
            coordinates: [
              { lat: 14.7, lng: -17.45 },
              { lat: 14.71, lng: -17.45 },
            ],
          },
        ],
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'CL',
          name: 'Client',
          roleLabel: '5 min',
        },
      });
      expect(
        element.querySelector<HTMLElement>('.jokko-tracking-navigation-arrow')?.style.transform,
      ).toBe('rotate(0deg) scale(1)');
      expect(renderer['traveler']?.getLatLng().lat).toBeCloseTo(14.705);
      renderer.render({
        ...state,
        provider: { lat: 14.7, lng: -17.445 },
        routes: [
          {
            id: 'route-0',
            selected: true,
            coordinates: [
              { lat: 14.7, lng: -17.45 },
              { lat: 14.7, lng: -17.44 },
            ],
          },
        ],
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'CL',
          name: 'Client',
          roleLabel: '5 min',
        },
      });
      expect(
        element.querySelector<HTMLElement>('.jokko-tracking-navigation-arrow')?.style.transform,
      ).toBe('rotate(90deg) scale(1)');
      renderer.render({
        ...state,
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'CL',
          name: 'Client',
          roleLabel: '5 min',
        },
        routeCalculating: true,
      });
      expect(element.querySelector('.jokko-tracking-navigation-dot')).not.toBeNull();
      renderer.render({
        ...state,
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'CL',
          name: 'Client',
          roleLabel: '5 min',
        },
        routeCalculating: false,
      });
      expect(element.querySelector('.jokko-tracking-navigation-arrow')).not.toBeNull();
    } finally {
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('recentre la carte a l arrivee meme lorsque les deux marqueurs sont au meme point', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    element.style.cssText = 'width:400px;height:400px;';
    document.body.appendChild(element);
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const map = renderer['map']!;
      const setView = vi.spyOn(map, 'setView');
      const arrival = { lat: 14.72, lng: -17.46 };
      renderer.render({
        provider: arrival,
        destination: arrival,
        routes: [],
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'PR',
          name: 'Prestataire',
          roleLabel: 'Arrive',
        },
        destinationMarker: {
          title: 'Chez le client',
          subtitle: 'Dakar',
          etaLabel: 'Arrive',
          accent: 'blue',
        },
        remainingLabel: '0 min',
        statusLabel: 'Sur place',
        headingDegrees: null,
        arrived: true,
      });
      expect(setView.mock.lastCall?.[0]).toEqual([arrival.lat, arrival.lng]);
      expect(renderer['traveler']?.getLatLng().lat).toBeCloseTo(arrival.lat);
      expect(renderer.getCameraMode()).toBe('ARRIVAL');
    } finally {
      renderer.destroy();
      element.remove();
      TestBed.resetTestingModule();
    }
  });

  it('anime le voyageur sur la route sans anticiper le GPS puis arrete l animation a l arrivee', async () => {
    TestBed.configureTestingModule({
      providers: [
        TrackingGeoapifyMapRendererService,
        {
          provide: MapProviderService,
          useValue: {
            config: async () => ({ provider: 'geoapify', geoapifyBrowserApiKey: 'test-key' }),
          },
        },
      ],
    });
    const renderer = TestBed.inject(TrackingGeoapifyMapRendererService);
    const element = document.createElement('div');
    element.style.cssText = 'width:400px;height:400px;';
    document.body.appendChild(element);
    try {
      await renderer.initializeRouteMap(element, false, () => undefined);
      const start = { lat: 14.7, lng: -17.5 };
      const corner = { lat: 14.7, lng: -17.499 };
      const end = { lat: 14.701, lng: -17.499 };
      const state: TrackingMapRenderState = {
        provider: start,
        positionTimestampMs: 1_000,
        destination: end,
        routes: [{ id: 'route-0', selected: true, coordinates: [start, corner, end] }],
        travelerMarker: {
          kind: 'navigation',
          imageUrl: null,
          initials: 'PR',
          name: 'Prestataire',
          roleLabel: 'En route',
        },
        destinationMarker: {
          title: 'Chez le client',
          subtitle: 'Dakar',
          etaLabel: '5 min',
          accent: 'blue',
        },
        remainingLabel: '5 min',
        statusLabel: 'En route',
        headingDegrees: null,
        arrived: false,
      };
      renderer.render(state);
      const callbacks = new Map<number, FrameRequestCallback>();
      let nextId = 1;
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        callbacks.set(nextId, callback);
        return nextId++;
      });
      vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
      const startedAt = performance.now();
      renderer.render({ ...state, provider: end, positionTimestampMs: 2_000 });
      expect(renderer['traveler']?.getLatLng().lat).toBeCloseTo(start.lat);
      const firstFrame = renderer['travelerFrame']!;
      callbacks.get(firstFrame)!(startedAt + 500);
      expect(renderer['traveler']?.getLatLng().lng).toBeCloseTo(corner.lng, 4);
      const lastFrame = renderer['travelerFrame']!;
      callbacks.get(lastFrame)!(startedAt + 1_000);
      expect(renderer['traveler']?.getLatLng().lat).toBeCloseTo(end.lat);
      renderer.render({
        ...state,
        provider: end,
        positionTimestampMs: 3_000,
        arrived: true,
        routes: [],
      });
      expect(renderer['travelerFrame']).toBeNull();
      expect(renderer['traveler']?.getLatLng().lng).toBeCloseTo(end.lng);
      const distant = { lat: 14.71, lng: -17.49 };
      renderer.render({ ...state, provider: distant, positionTimestampMs: 4_000 });
      expect(renderer['travelerFrame']).toBeNull();
      expect(renderer['traveler']?.getLatLng().lat).toBeCloseTo(distant.lat);
      renderer.render({ ...state, provider: end, positionTimestampMs: 10_000 });
      expect(renderer['travelerFrame']).toBeNull();
      expect(renderer['traveler']?.getLatLng().lat).toBeCloseTo(end.lat);
    } finally {
      renderer.destroy();
      element.remove();
      vi.unstubAllGlobals();
      TestBed.resetTestingModule();
    }
  });
});
