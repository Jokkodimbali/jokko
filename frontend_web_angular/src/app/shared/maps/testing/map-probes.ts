import type * as Leaflet from 'leaflet';
import type { GoogleMapsRuntime } from '../google-maps-loader.service';
import { GoogleMapSurface } from '../google-map-surface';
import { loadLeaflet } from '../leaflet-loader';
import { LeafletMapSurface } from '../leaflet-map-surface';
import { screenPoint } from '../map-geometry';
import type { MapSurface, MapSurfaceOptions } from '../map-surface';
import type { MapPoint } from '../map.models';
import { fakeGoogleMaps, type FakeGoogleMaps } from './fake-google-maps';

/** Size of every map in these tests. */
export const WIDTH = 400;
export const HEIGHT = 600;

/** One provider seen from outside: what ends up on the screen. */
export type MapProbe = {
  open(host: HTMLElement, options: MapSurfaceOptions): Promise<MapSurface>;
  /** Pixel where a point of the ground is drawn, from the top left of the map. */
  screen(point: MapPoint): { x: number; y: number };
  zoom(): number;
  lines(): { path: MapPoint[]; weight: number }[];
  /** Angle at which a marker's content is seen. */
  markerAngle(content: HTMLElement): number;
  markers(): { content: HTMLElement; position: MapPoint }[];
  dragByHand(): void;
  /** Someone leaves the map with this point in the middle. */
  leaveAt(point: MapPoint): void;
  zoomByHand(zoom: number): void;
  clickMap(point: MapPoint): void;
  clickLine(index: number): void;
};

function turn(x: number, y: number, degrees: number): { x: number; y: number } {
  const angle = (degrees * Math.PI) / 180;
  return {
    x: x * Math.cos(angle) - y * Math.sin(angle),
    y: x * Math.sin(angle) + y * Math.cos(angle),
  };
}

function rotation(style: string): number {
  return Number(/rotate\((-?[\d.e-]+)deg\)/.exec(style)?.[1] ?? 0);
}

function leafletProbe(): MapProbe {
  let surface: LeafletMapSurface;
  let host: HTMLElement;
  let leaflet: typeof Leaflet;
  const map = (): Leaflet.Map => surface['map'];
  const layers = <T>(type: new (...args: never[]) => T): T[] => {
    const found: T[] = [];
    map().eachLayer((layer) => {
      if (layer instanceof type) found.push(layer as T);
    });
    return found;
  };
  const rotor = (): HTMLElement => host.querySelector<HTMLElement>('.jokko-map-rotor')!;
  return {
    async open(element, options) {
      host = element;
      leaflet = await loadLeaflet();
      surface = new LeafletMapSurface(leaflet, element, options, {
        tileUrl: 'https://tiles.test/{z}/{x}/{y}.png',
        maxZoom: 19,
        credits: ['Test'],
      });
      return surface;
    },
    screen(point) {
      const local = map().latLngToContainerPoint([point.lat, point.lng]);
      const size = map().getSize();
      const style = rotor().style.transform;
      const seen = turn(local.x - size.x / 2, local.y - size.y / 2, rotation(style));
      const [, x, y] = /translate\((-?[\d.e-]+)px, ?(-?[\d.e-]+)px\)/.exec(style) ?? [0, 0, 0];
      return { x: WIDTH / 2 + seen.x + Number(x), y: HEIGHT / 2 + seen.y + Number(y) };
    },
    zoom: () => map().getZoom(),
    lines: () =>
      layers(leaflet.Polyline).map((line) => ({
        path: (line.getLatLngs() as Leaflet.LatLng[]).map(({ lat, lng }) => ({ lat, lng })),
        weight: line.options.weight!,
      })),
    markerAngle(content) {
      let angle = rotation(rotor().style.transform);
      for (
        let element: HTMLElement | null = content;
        element && element !== rotor();
        element = element.parentElement
      ) {
        const own = element.style.transform.replace(
          'var(--jokko-map-bearing)',
          rotor().style.getPropertyValue('--jokko-map-bearing'),
        );
        angle += rotation(own);
      }
      return angle;
    },
    markers: () =>
      layers(leaflet.Marker).map((marker) => {
        const { lat, lng } = marker.getLatLng();
        return { content: marker.getElement()!, position: { lat, lng } };
      }),
    dragByHand: () => map().fire('dragstart'),
    leaveAt: ({ lat, lng }) => map().panTo([lat, lng], { animate: false }),
    zoomByHand: (zoom) => map().setZoom(zoom),
    clickMap: ({ lat, lng }) => map().fire('click', { latlng: leaflet.latLng(lat, lng) }),
    clickLine: (index) => layers(leaflet.Polyline)[index].fire('click'),
  };
}

function googleProbe(): MapProbe {
  let fake: FakeGoogleMaps;
  const map = () => fake.maps[0];
  return {
    async open(element, options) {
      fake = fakeGoogleMaps();
      return new GoogleMapSurface(fake.runtime as unknown as GoogleMapsRuntime, element, options);
    },
    screen(point) {
      const { center, zoom, heading } = map().view;
      const flat = screenPoint(point, { focus: center, zoom }, { width: WIDTH, height: HEIGHT });
      const seen = turn(flat.x - WIDTH / 2, flat.y - HEIGHT / 2, -heading);
      return { x: WIDTH / 2 + seen.x, y: HEIGHT / 2 + seen.y };
    },
    zoom: () => map().view.zoom,
    lines: () =>
      fake.lines
        .filter((line) => line.map)
        .map((line) => ({ path: line.path, weight: Number(line.options['strokeWeight']) })),
    markerAngle: () => 0,
    markers: () =>
      fake.markers
        .filter(({ map: shown }) => shown)
        .map(({ content, position }) => ({ content: content!, position })),
    dragByHand: () => map().fire('dragstart'),
    leaveAt: (point) => (map().view.center = point),
    zoomByHand: (zoom) => {
      map().view.zoom = zoom;
      map().fire('zoom_changed');
    },
    clickMap: ({ lat, lng }) => map().fire('click', { latLng: { lat: () => lat, lng: () => lng } }),
    clickLine: (index) => fake.lines[index].fire('click'),
  };
}

/** Every provider the application knows: the same tests run on each. */
export const MAP_PROBES: [name: string, create: () => MapProbe][] = [
  ['a raster map (Leaflet)', leafletProbe],
  ['a vector map (Google)', googleProbe],
];

/** jsdom has no layout: gives every element the size written in its style. */
export function sizeElements(): () => void {
  const sides = [
    ['width', 'clientWidth', WIDTH],
    ['height', 'clientHeight', HEIGHT],
  ] as const;
  for (const [side, property, whole] of sides) {
    Object.defineProperty(HTMLElement.prototype, property, {
      configurable: true,
      get(this: HTMLElement) {
        const value = this.style[side];
        return value.endsWith('px') ? parseFloat(value) : whole;
      },
    });
  }
  return () => {
    for (const [, property] of sides) Reflect.deleteProperty(HTMLElement.prototype, property);
  };
}
