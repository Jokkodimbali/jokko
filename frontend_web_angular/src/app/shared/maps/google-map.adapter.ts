import { Injectable, inject } from '@angular/core';
import {
  GoogleMapsLoaderService,
  type GoogleMapsAutocompleteSessionToken,
} from './google-maps-loader.service';
import { GoogleMapSurface } from './google-map-surface';
import type { AddressSuggestion, MapAdapter } from './map-adapter';
import type { MapSurface, MapSurfaceOptions } from './map-surface';

const MAX_SUGGESTIONS = 6;

@Injectable({ providedIn: 'root' })
export class GoogleMapAdapter implements MapAdapter {
  readonly credit = { label: 'Google' };
  private readonly loader = inject(GoogleMapsLoaderService);
  /** Google bills the letters typed and the place chosen as one search. */
  private session: GoogleMapsAutocompleteSessionToken | null = null;

  async open(host: HTMLElement, options: MapSurfaceOptions): Promise<MapSurface> {
    const google = await this.loader.load();
    const refused = this.loader.authenticationFailed$.subscribe(() => options.events?.failure?.());
    return new GoogleMapSurface(google, host, options, () => refused.unsubscribe());
  }

  async suggest(text: string): Promise<AddressSuggestion[]> {
    const { places } = (await this.loader.load()).maps;
    if (!places) return [];
    this.session ??= new places.AutocompleteSessionToken();
    const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input: text,
      includedRegionCodes: ['sn'],
      language: 'fr',
      region: 'sn',
      sessionToken: this.session,
    });
    return suggestions
      .flatMap(({ placePrediction: prediction }, index): AddressSuggestion[] =>
        prediction
          ? [
              {
                id: `${index}-${prediction.placeId}`,
                label: prediction.text.toString(),
                resolve: async () => {
                  const place = prediction.toPlace();
                  await place.fetchFields({
                    fields: ['displayName', 'formattedAddress', 'location'],
                  });
                  this.session = null;
                  return place.location
                    ? {
                        latitude: place.location.lat(),
                        longitude: place.location.lng(),
                        formattedAddress:
                          place.formattedAddress || place.displayName || prediction.text.toString(),
                        placeId: prediction.placeId ?? null,
                      }
                    : null;
                },
              },
            ]
          : [],
      )
      .slice(0, MAX_SUGGESTIONS);
  }
}
