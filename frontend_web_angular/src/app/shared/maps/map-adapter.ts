import type { GeocodedAddress } from './map.models';
import type { MapSurface, MapSurfaceOptions } from './map-surface';

export type AddressSuggestion = {
  id: string;
  label: string;
  /** The place, which some providers only give once it is chosen. */
  resolve(): Promise<GeocodedAddress | null>;
};

/** Everything the application asks of a map provider. */
export interface MapAdapter {
  /** Shown with the addresses it suggests, as providers require. */
  readonly credit: { label: string; href?: string };
  open(host: HTMLElement, options: MapSurfaceOptions): Promise<MapSurface>;
  suggest(text: string): Promise<AddressSuggestion[]>;
}
