import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { GEOAPIFY_ATTRIBUTION_LINKS, geoapifyTileUrl } from './geoapify-tiles';
import { loadLeaflet } from './leaflet-loader';
import { LeafletMapSurface } from './leaflet-map-surface';
import type { AddressSuggestion, MapAdapter } from './map-adapter';
import { MapProviderService } from './map-provider.service';
import type { MapSurface, MapSurfaceOptions } from './map-surface';
import { MapsApiService } from './maps-api.service';

@Injectable({ providedIn: 'root' })
export class GeoapifyMapAdapter implements MapAdapter {
  readonly credit = { label: 'Geoapify', href: 'https://www.geoapify.com/' };
  private readonly provider = inject(MapProviderService);
  private readonly api = inject(MapsApiService);

  async open(host: HTMLElement, options: MapSurfaceOptions): Promise<MapSurface> {
    const [{ geoapifyBrowserApiKey: key }, leaflet] = await Promise.all([
      this.provider.config(),
      loadLeaflet(),
    ]);
    if (!key) throw new Error('Clé navigateur Geoapify manquante.');
    return new LeafletMapSurface(leaflet, host, options, {
      tileUrl: geoapifyTileUrl(key),
      maxZoom: 19,
      credits: GEOAPIFY_ATTRIBUTION_LINKS,
    });
  }

  async suggest(text: string): Promise<AddressSuggestion[]> {
    const found = await firstValueFrom(this.api.autocomplete(text));
    return found.map((address, index) => ({
      id: `${index}-${address.placeId}`,
      label: address.formattedAddress,
      resolve: () => Promise.resolve(address),
    }));
  }
}
