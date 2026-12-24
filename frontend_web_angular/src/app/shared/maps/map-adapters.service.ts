import { Injectable, Injector, inject, type Type } from '@angular/core';
import { GeoapifyMapAdapter } from './geoapify-map.adapter';
import { GoogleMapAdapter } from './google-map.adapter';
import type { MapAdapter } from './map-adapter';
import { MapProviderService, type MapPublicConfig } from './map-provider.service';

/**
 * Adding a provider to `MapPublicConfig` does not compile until its adapter is
 * listed here. Nothing else in the application names a provider.
 */
const MAP_ADAPTERS: Record<MapPublicConfig['provider'], Type<MapAdapter>> = {
  google: GoogleMapAdapter,
  geoapify: GeoapifyMapAdapter,
};

@Injectable({ providedIn: 'root' })
export class MapAdaptersService {
  private readonly injector = inject(Injector);
  private readonly provider = inject(MapProviderService);

  /** The adapter of the provider chosen on the server. */
  async current(): Promise<MapAdapter> {
    const { provider } = await this.provider.config();
    // The server may be more recent than the site a phone kept in its cache.
    const adapter: Type<MapAdapter> | undefined = MAP_ADAPTERS[provider];
    if (!adapter) throw new Error(`Fournisseur de cartes non pris en charge : ${provider}.`);
    return this.injector.get(adapter);
  }
}
