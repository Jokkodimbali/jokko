import type { GoogleMapsMapInstance, GoogleMapsRuntime } from './google-maps-loader.service';
import type { MapPoint } from './map.models';
import { MIN_ZOOM, offsetPoint, type MapSize } from './map-geometry';
import {
  anchorContent,
  mapElement,
  markerHolder,
  type MapAbilities,
  type MapCamera,
  type MapLine,
  type MapLineOptions,
  type MapMarker,
  type MapMarkerOptions,
  type MapSurface,
  type MapSurfaceEvents,
  type MapSurfaceOptions,
} from './map-surface';

const MAX_ZOOM = 21;
/** A smaller difference is Google rounding the zoom it was given. */
const ZOOM_TOLERANCE = 0.08;

const VECTOR: MapAbilities = {
  rotation: true,
  tilt: true,
  smoothZoom: true,
  satellite: true,
  maxZoom: MAX_ZOOM,
};
/** Google falls back to images on a phone without WebGL. */
const RASTER: MapAbilities = { ...VECTOR, rotation: false, tilt: false, smoothZoom: false };

/** A map drawn by Google Maps, which turns, leans and zooms by itself. */
export class GoogleMapSurface implements MapSurface {
  private readonly element: HTMLElement;
  private readonly map: GoogleMapsMapInstance;
  private readonly events: MapSurfaceEvents;
  private readonly observer: ResizeObserver | null = null;
  /** The zoom the application asked for: any other comes from a hand. */
  private zoom = 0;
  private lines = 0;

  constructor(
    private readonly google: GoogleMapsRuntime,
    private readonly host: HTMLElement,
    options: MapSurfaceOptions,
    private readonly closed: () => void = () => undefined,
  ) {
    this.events = options.events ?? {};
    this.element = mapElement(host, 'jokko-google-map');
    const interactive = options.interactive ?? true;
    this.map = new google.maps.Map(this.element, {
      ...this.view(options.camera, VECTOR),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      mapId: google.mapId,
      renderingType: 'VECTOR',
      mapTypeId: options.satellite ? 'hybrid' : 'roadmap',
      // The application draws its own buttons, the same for every provider.
      disableDefaultUI: true,
      cameraControl: false,
      keyboardShortcuts: false,
      gestureHandling: interactive ? 'greedy' : 'none',
      headingInteractionEnabled: false,
      tiltInteractionEnabled: false,
      // A place's own window would hide the point someone is choosing.
      clickableIcons: interactive && !this.events.click,
    });
    this.map.addListener('dragstart', () => this.events.gesture?.());
    this.map.addListener('zoom_changed', () => this.zoomChanged());
    this.map.addListener('renderingtype_changed', () => this.events.change?.());
    this.map.addListener('click', ({ latLng }) => {
      if (latLng) this.events.click?.({ lat: latLng.lat(), lng: latLng.lng() });
    });
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.events.change?.());
      this.observer.observe(host);
    }
  }

  get abilities(): MapAbilities {
    return this.map.getRenderingType?.() === 'RASTER' ? RASTER : VECTOR;
  }

  size(): MapSize {
    return { width: this.host.clientWidth, height: this.host.clientHeight };
  }

  camera(): MapCamera {
    const center = this.map.getCenter()!;
    return {
      focus: { lat: center.lat(), lng: center.lng() },
      zoom: this.map.getZoom() ?? this.zoom,
      bearing: this.map.getHeading() ?? 0,
      tilt: this.map.getTilt() ?? 0,
    };
  }

  setCamera(camera: MapCamera): void {
    this.map.moveCamera(this.view(camera, this.abilities));
  }

  zoomBy(step: number): void {
    this.zoom = this.within((this.map.getZoom() ?? this.zoom) + step);
    this.map.moveCamera({ zoom: this.zoom });
  }

  addMarker(options: MapMarkerOptions): MapMarker {
    const holder = markerHolder(options);
    const marker = new this.google.maps.marker!.AdvancedMarkerElement({
      map: this.map,
      position: options.position,
      content: holder,
      title: options.title ?? '',
      zIndex: options.zIndex ?? 0,
    });
    return {
      setPosition: (position) => (marker.position = position),
      setContent: (content, anchor) => anchorContent(holder, content, anchor),
      remove: () => {
        marker.map = null;
        // Google may keep the element: it no longer belongs to the page.
        holder.replaceChildren();
      },
    };
  }

  addLine(options: MapLineOptions): MapLine {
    const line = new this.google.maps.Polyline({
      map: this.map,
      path: options.path,
      strokeColor: options.color,
      strokeWeight: options.weight,
      strokeOpacity: options.opacity ?? 1,
      clickable: !!options.onClick,
      zIndex: (this.lines += 1),
    });
    if (options.onClick) line.addListener('click', options.onClick);
    return {
      setPath: (path) => line.setPath([...path]),
      setWeight: (weight) => line.setOptions({ strokeWeight: weight }),
      remove: () => {
        this.google.maps.event?.clearInstanceListeners(line);
        line.setMap(null);
      },
    };
  }

  setSatellite(enabled: boolean): void {
    this.map.setMapTypeId(enabled ? 'hybrid' : 'roadmap');
  }

  close(): void {
    this.observer?.disconnect();
    this.google.maps.event?.clearInstanceListeners(this.map);
    this.element.remove();
    this.closed();
  }

  private view(
    camera: MapCamera,
    { rotation, tilt, smoothZoom }: MapAbilities,
  ): { center: MapPoint; zoom: number; heading?: number; tilt?: number } {
    this.zoom = this.within(smoothZoom ? camera.zoom : Math.round(camera.zoom));
    return {
      center: offsetPoint(camera.focus, camera.bearing ?? 0, camera.ahead ?? 0),
      zoom: this.zoom,
      ...(rotation && { heading: camera.bearing ?? 0 }),
      ...(tilt && { tilt: camera.tilt ?? 0 }),
    };
  }

  private within(zoom: number): number {
    return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
  }

  private zoomChanged(): void {
    const zoom = this.map.getZoom();
    if (zoom === undefined) return;
    if (Math.abs(zoom - this.zoom) > ZOOM_TOLERANCE) {
      this.zoom = zoom;
      this.events.gesture?.();
    }
    this.events.zoom?.(zoom);
  }
}
