import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import type { GeocodedAddress } from './map.models';
import { GoogleMapsLoaderService } from './google-maps-loader.service';
import { GoogleMapSurface } from './google-map-surface';
import { LeafletMapSurface } from './leaflet-map-surface';
import { MapAdaptersService } from './map-adapters.service';
import { MapProviderService, type MapPublicConfig } from './map-provider.service';
import { MapsApiService } from './maps-api.service';
import { fakeGoogleMaps } from './testing/fake-google-maps';

const CAMERA = { focus: { lat: 14.7, lng: -17.45 }, zoom: 15 };

describe('MapAdaptersService', () => {
  const authenticationFailed$ = new Subject<void>();
  const autocomplete = vi.fn();
  let google = fakeGoogleMaps();
  let host: HTMLElement;

  const adapters = (config: Partial<Record<keyof MapPublicConfig, string>>): MapAdaptersService => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: MapProviderService,
          useValue: { config: () => Promise.resolve({ geoapifyBrowserApiKey: 'key', ...config }) },
        },
        {
          provide: GoogleMapsLoaderService,
          useValue: { load: () => Promise.resolve(google.runtime), authenticationFailed$ },
        },
        { provide: MapsApiService, useValue: { autocomplete } },
      ],
    });
    return TestBed.inject(MapAdaptersService);
  };

  beforeEach(() => {
    google = fakeGoogleMaps();
    autocomplete.mockReset();
    host = document.createElement('div');
    document.body.appendChild(host);
  });
  afterEach(() => host.remove());

  it('opens the map of the provider chosen on the server', async () => {
    const adapter = await adapters({ provider: 'geoapify' }).current();
    const surface = await adapter.open(host, { camera: CAMERA });
    expect(surface).toBeInstanceOf(LeafletMapSurface);
    expect(host.textContent).toContain('Geoapify');
    surface.close();
  });

  it('opens Google Maps the same way', async () => {
    const adapter = await adapters({ provider: 'google' }).current();
    const surface = await adapter.open(host, { camera: CAMERA });
    expect(surface).toBeInstanceOf(GoogleMapSurface);
    surface.close();
  });

  it('says so when the server uses a provider this site does not know', async () => {
    await expect(adapters({ provider: 'mapbox' }).current()).rejects.toThrow(
      'Fournisseur de cartes non pris en charge : mapbox.',
    );
  });

  it('does not open a map without its key', async () => {
    const adapter = await adapters({ provider: 'geoapify', geoapifyBrowserApiKey: '' }).current();
    await expect(adapter.open(host, { camera: CAMERA })).rejects.toThrow(
      'Clé navigateur Geoapify manquante.',
    );
  });

  it('reports a key refused after the map opened, until it closes', async () => {
    const failure = vi.fn();
    const adapter = await adapters({ provider: 'google' }).current();
    const surface = await adapter.open(host, { camera: CAMERA, events: { failure } });
    authenticationFailed$.next();
    expect(failure).toHaveBeenCalledOnce();
    surface.close();
    authenticationFailed$.next();
    expect(failure).toHaveBeenCalledOnce();
  });

  it('suggests addresses found by the server', async () => {
    const found: GeocodedAddress = {
      latitude: 14.7,
      longitude: -17.4,
      formattedAddress: 'Rue 10, Dakar',
      placeId: 'p1',
    };
    autocomplete.mockReturnValue(of([found, { ...found, placeId: null }]));
    const adapter = await adapters({ provider: 'geoapify' }).current();
    const suggestions = await adapter.suggest('rue');
    expect(autocomplete).toHaveBeenCalledWith('rue');
    expect(suggestions.map(({ label }) => label)).toEqual(['Rue 10, Dakar', 'Rue 10, Dakar']);
    expect(new Set(suggestions.map(({ id }) => id)).size).toBe(2);
    await expect(suggestions[0].resolve()).resolves.toEqual(found);
    expect(adapter.credit).toEqual({ label: 'Geoapify', href: 'https://www.geoapify.com/' });
  });

  it('suggests addresses found by Google, in one paid session per choice', async () => {
    const tokens: object[] = [];
    const place = {
      formattedAddress: 'Rue 10, Dakar',
      location: { lat: () => 14.7, lng: () => -17.4 },
      fetchFields: vi.fn().mockResolvedValue(undefined),
    };
    google.runtime.maps['places'] = {
      AutocompleteSessionToken: class {},
      AutocompleteSuggestion: {
        fetchAutocompleteSuggestions: ({ sessionToken }: { sessionToken: object }) => {
          tokens.push(sessionToken);
          const placePrediction = { placeId: 'p1', text: 'Rue 10', toPlace: () => place };
          return Promise.resolve({ suggestions: [{ placePrediction }, {}] });
        },
      },
    };
    const adapter = await adapters({ provider: 'google' }).current();
    await adapter.suggest('ru');
    const suggestions = await adapter.suggest('rue');
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].label).toBe('Rue 10');
    await expect(suggestions[0].resolve()).resolves.toEqual({
      latitude: 14.7,
      longitude: -17.4,
      formattedAddress: 'Rue 10, Dakar',
      placeId: 'p1',
    });
    await adapter.suggest('autre');
    expect(tokens[1]).toBe(tokens[0]);
    expect(tokens[2]).not.toBe(tokens[0]);
    expect(autocomplete).not.toHaveBeenCalled();
    expect(adapter.credit).toEqual({ label: 'Google' });
  });
});
