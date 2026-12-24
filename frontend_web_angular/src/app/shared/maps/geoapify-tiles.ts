export function geoapifyTileUrl(key: string): string {
  return `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(key)}`;
}

/** Same credits as `GEOAPIFY_ATTRIBUTION`, for maps that build their own control. */
export const GEOAPIFY_ATTRIBUTION_LINKS = [
  { label: 'Geoapify', href: 'https://www.geoapify.com/' },
  { label: '© OpenMapTiles', href: 'https://openmaptiles.org/' },
  { label: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
] as const;

export const GEOAPIFY_ATTRIBUTION =
  'Powered by <a href="https://www.geoapify.com/">Geoapify</a> | ' +
  '<a href="https://openmaptiles.org/">&copy; OpenMapTiles</a> ' +
  '<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap</a> contributors';
