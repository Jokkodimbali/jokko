import type * as Leaflet from 'leaflet';
import type { MapPoint } from './map.models';
import { MIN_ZOOM, metersPerPixel, type MapSize } from './map-geometry';
import {
  anchorContent,
  mapElement,
  markerHolder,
  type MapAbilities,
  type MapAnchor,
  type MapCamera,
  type MapLine,
  type MapLineOptions,
  type MapMarker,
  type MapMarkerOptions,
  type MapSurface,
  type MapSurfaceEvents,
  type MapSurfaceOptions,
} from './map-surface';
import { tilesAlong } from './tiles-along';

/** Any provider of map images is described by this alone. */
export type RasterMapStyle = {
  tileUrl: string;
  maxZoom: number;
  /** Credits the provider requires, as text or links. */
  credits: readonly (string | { label: string; href: string })[];
};

type Pixels = { x: number; y: number };

const SMOOTH_SECONDS = 0.4;
/** A finger trembles by a few pixels when it taps. */
const DRAG_PIXELS = 4;
const MAX_PREPARED_TILES = 2_000;
/** Pixels a turned map keeps in reserve, so that a small change does not reload it. */
const SIDE_MARGIN = 32;

/**
 * A map made of images, drawn by Leaflet, that turns. Leaflet only knows
 * north-up maps: this one lives in an element turned as a whole around the focus,
 * so a bend never makes a vehicle slide. The hand works at any angle: positions
 * and movements of the pointer are turned back before Leaflet uses them.
 */
export class LeafletMapSurface implements MapSurface {
  readonly abilities: MapAbilities;
  private readonly rotor: HTMLElement;
  private readonly credits = document.createElement('div');
  private readonly map: Leaflet.Map;
  private readonly events: MapSurfaceEvents;
  private readonly interactive: boolean;
  private readonly observer: ResizeObserver | null = null;
  private readonly prepared = new Set<string>();
  /** Degrees from north at the top of the screen. */
  private bearing = 0;
  /** Pixels between the middle of the screen and the focus. */
  private ahead = 0;
  private turned = false;
  /** Side of the square that covers the screen while turned, or 0. */
  private side = 0;
  /** The current movement comes from the application, not from a hand. */
  private own = false;
  /** Leaflet is animating a zoom: what moves meanwhile waits for its end. */
  private zooming = false;
  private readonly waiting = new Map<object, () => void>();
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;

  constructor(
    private readonly leaflet: typeof Leaflet,
    private readonly host: HTMLElement,
    options: MapSurfaceOptions,
    private readonly style: RasterMapStyle,
  ) {
    this.events = options.events ?? {};
    this.interactive = options.interactive ?? true;
    this.abilities = {
      rotation: true,
      tilt: false,
      smoothZoom: false,
      satellite: false,
      maxZoom: style.maxZoom,
    };
    host.style.overflow = 'hidden';
    this.rotor = mapElement(host, 'jokko-map-rotor');
    this.rotor.after(this.creditsLine());

    const hand = this.interactive;
    this.map = leaflet.map(this.rotor, {
      zoomControl: false,
      attributionControl: false,
      trackResize: false,
      boxZoom: false,
      dragging: hand,
      touchZoom: hand,
      scrollWheelZoom: hand,
      doubleClickZoom: hand,
      keyboard: hand,
      minZoom: MIN_ZOOM,
      maxZoom: style.maxZoom,
    });
    // Leaflet asks this method where the pointer is, for every gesture.
    const pointAtNorth = this.map.mouseEventToContainerPoint.bind(this.map);
    this.map.mouseEventToContainerPoint = (event) =>
      this.turned ? this.pointUnder(event) : pointAtNorth(event);
    this.map.on('dragstart', () => this.events.gesture?.());
    this.map.on('zoomstart', () => {
      if (!this.own) this.events.gesture?.();
    });
    this.map.on('zoomanim', (event) => {
      this.zooming = true;
      this.events.zoom?.(event.zoom);
    });
    this.map.on('zoom', () => {
      if (!this.zooming) this.events.zoom?.(this.map.getZoom());
    });
    this.map.on('zoomend', () => this.afterZoom());
    this.map.on('click', ({ latlng }) => this.events.click?.({ lat: latlng.lat, lng: latlng.lng }));
    if (hand) {
      this.rotor.addEventListener('pointerdown', this.pointerDown, true);
      window.addEventListener('pointermove', this.pointerMove);
      window.addEventListener('pointerup', this.pointerUp);
      window.addEventListener('pointercancel', this.pointerUp);
    }

    this.setCamera(options.camera);
    leaflet
      .tileLayer(style.tileUrl, {
        maxZoom: style.maxZoom,
        // Phones otherwise load images only once the map stops, which a driver's
        // never does; the margin also fills the corners while it turns.
        updateWhenIdle: false,
        keepBuffer: 4,
      })
      .addTo(this.map);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(host);
    }
  }

  size(): MapSize {
    return { width: this.host.clientWidth, height: this.host.clientHeight };
  }

  camera(): MapCamera {
    const { lat, lng } = this.map.getCenter();
    const zoom = this.map.getZoom();
    return {
      focus: { lat, lng },
      zoom,
      ...(this.turned && {
        bearing: this.bearing,
        ahead: this.ahead * metersPerPixel(lat, zoom),
      }),
    };
  }

  setCamera(camera: MapCamera, smoothly = false): void {
    // Leaflet carries the view during its own zoom: moving it would cut it short.
    if (this.zooming) {
      this.waiting.set(this, () => this.setCamera(camera));
      // Turning the whole does not disturb it.
      if (this.turned && camera.bearing !== undefined) {
        this.bearing = camera.bearing;
        this.settle({ x: 0, y: 0 });
      }
      return;
    }
    const { focus } = camera;
    const zoom = Math.max(MIN_ZOOM, Math.min(this.style.maxZoom, Math.round(camera.zoom)));
    this.turnTo(camera, zoom);
    const changesZoom = zoom !== this.currentZoom();
    // Each move of the map redraws every line: below a pixel, the turned element
    // alone is enough.
    if (changesZoom || length(this.offset(focus)) >= 1) {
      this.own = true;
      this.map.setView([focus.lat, focus.lng], zoom, {
        animate: smoothly && !this.sizeless(),
        duration: SMOOTH_SECONDS,
      });
      // An animated zoom starts a frame later, and is still ours until it ends.
      if (changesZoom && this.currentZoom() !== zoom) this.zooming = true;
      else this.own = false;
    }
    this.settle(this.zooming ? { x: 0, y: 0 } : this.offset(focus));
  }

  zoomBy(step: number): void {
    this.own = true;
    const zoom = this.map.getZoom();
    this.map.setZoom(zoom + step);
    if (this.map.getZoom() !== zoom || !this.map.options.zoomAnimation) this.own = false;
    else this.map.once('zoomend', () => (this.own = false));
  }

  addMarker(options: MapMarkerOptions): MapMarker {
    const holder = markerHolder(options);
    // The whole map is turned: markers turn back to stay upright.
    holder.style.transform = 'rotate(var(--jokko-map-bearing))';
    const marker = this.leaflet
      .marker([options.position.lat, options.position.lng], {
        icon: this.leaflet.divIcon({ className: '', html: holder, iconSize: [0, 0] }),
        title: options.title,
        // The content handles its own clicks and keys.
        interactive: false,
        keyboard: false,
        zIndexOffset: (options.zIndex ?? 0) * 1_000,
      })
      .addTo(this.map);
    const place = (position: MapPoint): void => {
      marker.setLatLng([position.lat, position.lng]);
      // Leaflet rounds to whole pixels, which makes a slow vehicle tremble.
      const exact = this.map
        .project([position.lat, position.lng])
        .subtract(this.map.getPixelOrigin());
      holder.style.left = `${exact.x - Math.round(exact.x)}px`;
      holder.style.top = `${exact.y - Math.round(exact.y)}px`;
    };
    return {
      setPosition: (position) => this.whenStill(marker, () => place(position)),
      setContent: (content: HTMLElement, anchor: MapAnchor) =>
        anchorContent(holder, content, anchor),
      remove: () => {
        this.waiting.delete(marker);
        marker.remove();
      },
    };
  }

  addLine(options: MapLineOptions): MapLine {
    const line = this.leaflet
      .polyline(
        options.path.map(({ lat, lng }) => [lat, lng]),
        {
          color: options.color,
          weight: options.weight,
          opacity: options.opacity ?? 1,
          interactive: !!options.onClick,
          bubblingMouseEvents: false,
        },
      )
      .addTo(this.map);
    if (options.onClick) line.on('click', options.onClick);
    return {
      setPath: (path) =>
        this.whenStill(line, () => line.setLatLngs(path.map(({ lat, lng }) => [lat, lng]))),
      setWeight: (weight) => line.setStyle({ weight }),
      remove: () => {
        this.waiting.delete(line);
        line.remove();
      },
    };
  }

  setSatellite(): void {
    // These providers have no satellite images: `abilities` says so.
  }

  prepare(path: readonly MapPoint[], zoom: number): void {
    if (typeof Image === 'undefined') return;
    for (const { x, y, z } of tilesAlong(path, Math.round(zoom))) {
      const url = this.style.tileUrl
        .replace('{z}', `${z}`)
        .replace('{x}', `${x}`)
        .replace('{y}', `${y}`);
      if (this.prepared.has(url)) continue;
      this.prepared.add(url);
      new Image().src = url;
    }
    // Images are billed: remember what was asked, without growing forever.
    if (this.prepared.size > MAX_PREPARED_TILES) this.prepared.clear();
  }

  close(): void {
    this.observer?.disconnect();
    this.waiting.clear();
    this.rotor.removeEventListener('pointerdown', this.pointerDown, true);
    window.removeEventListener('pointermove', this.pointerMove);
    window.removeEventListener('pointerup', this.pointerUp);
    window.removeEventListener('pointercancel', this.pointerUp);
    this.map.remove();
    this.rotor.remove();
    this.credits.remove();
  }

  /** The zoom of a map that has not been placed yet is unknown to Leaflet. */
  private currentZoom(): number | undefined {
    return this.map.getZoom() as number | undefined;
  }

  private sizeless(): boolean {
    return !this.host.clientWidth || !this.host.clientHeight;
  }

  /** Moves what must follow the map, now or once Leaflet's zoom has ended. */
  private whenStill(target: object, move: () => void): void {
    if (this.zooming) this.waiting.set(target, move);
    else move();
  }

  private afterZoom(): void {
    this.zooming = false;
    this.own = false;
    this.events.zoom?.(this.map.getZoom());
    const moves = [...this.waiting.values()];
    this.waiting.clear();
    for (const move of moves) move();
  }

  private resize(): void {
    this.fit();
    this.map.invalidateSize({ animate: false, pan: false });
    this.events.change?.();
  }

  private turnTo(camera: MapCamera, zoom: number): void {
    const turned = camera.bearing !== undefined;
    this.bearing = camera.bearing ?? 0;
    this.ahead = turned ? (camera.ahead ?? 0) / metersPerPixel(camera.focus.lat, zoom) : 0;
    if (turned !== this.turned) {
      this.turned = turned;
      this.drag = null;
      // Leaflet drags along its own axes, and the browser would scroll the page.
      this.rotor.style.touchAction = turned ? 'none' : '';
      for (const hand of [this.map.dragging, this.map.keyboard]) {
        if (!this.interactive) continue;
        if (turned) hand.disable();
        else hand.enable();
      }
    }
    if (this.fit()) this.map.invalidateSize({ animate: false, pan: false });
  }

  /** A turned rectangle leaves empty corners: cover the diagonal while turned. */
  private fit(): boolean {
    const { width, height } = this.size();
    const needed = this.turned ? Math.hypot(width, height) + 2 * Math.abs(this.ahead) : 0;
    // Kept while it is about right: a new size reloads the map.
    if (needed > this.side || needed < this.side - 3 * SIDE_MARGIN)
      this.side = needed ? Math.ceil(needed) + SIDE_MARGIN : 0;
    const { style } = this.rotor;
    const next = this.side
      ? {
          width: `${this.side}px`,
          height: `${this.side}px`,
          left: `${(width - this.side) / 2}px`,
          top: `${(height - this.side) / 2}px`,
        }
      : { width: '100%', height: '100%', left: '0px', top: '0px' };
    if (style.width === next.width && style.left === next.left && style.top === next.top)
      return false;
    Object.assign(style, next);
    return true;
  }

  /** Pixels, along the axes of the map, from its middle to a place. */
  private offset({ lat, lng }: MapPoint): Pixels {
    const { x, y } = this.map
      .project([lat, lng])
      .subtract(this.map.getPixelOrigin())
      .add(this.leaflet.DomUtil.getPosition(this.map.getPanes().mapPane))
      .subtract(this.map.getSize().divideBy(2));
    return { x, y };
  }

  /** Turns the map and puts the focus exactly at its place, below a pixel. */
  private settle(offset: Pixels): void {
    let x = 0;
    let y = this.ahead;
    if (length(offset) < 2) {
      const off = this.seen(-offset.x, -offset.y);
      x += off.x;
      y += off.y;
    }
    const { style } = this.rotor;
    style.transform = this.turned ? `translate(${x}px, ${y}px) rotate(${-this.bearing}deg)` : '';
    // Markers turn back by this angle.
    const bearing = `${this.bearing}deg`;
    if (style.getPropertyValue('--jokko-map-bearing') !== bearing)
      style.setProperty('--jokko-map-bearing', bearing);
  }

  /** A movement of the map as seen on the screen. */
  private seen(x: number, y: number): Pixels {
    return this.rotate(x, y, -this.bearing);
  }

  private rotate(x: number, y: number, degrees: number): Pixels {
    const angle = (degrees * Math.PI) / 180;
    return {
      x: x * Math.cos(angle) - y * Math.sin(angle),
      y: x * Math.sin(angle) + y * Math.cos(angle),
    };
  }

  /** Pixel of the turned map under the pointer. */
  private pointUnder(event: { clientX: number; clientY: number }): Leaflet.Point {
    const box = this.host.getBoundingClientRect();
    const size = this.map.getSize();
    const local = this.rotate(
      event.clientX - box.left - box.width / 2,
      event.clientY - box.top - box.height / 2 - this.ahead,
      this.bearing,
    );
    return this.leaflet.point(size.x / 2 + local.x, size.y / 2 + local.y);
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    // A second finger is a zoom, which Leaflet handles.
    this.drag =
      this.turned && event.isPrimary && event.button === 0
        ? { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
        : null;
  };

  private readonly pointerMove = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    const x = event.clientX - drag.x;
    const y = event.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(x, y) < DRAG_PIXELS) return;
      drag.moved = true;
      this.events.gesture?.();
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    const local = this.rotate(x, y, this.bearing);
    this.map.panBy([-local.x, -local.y], { animate: false });
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    if (this.drag?.id !== event.pointerId) return;
    const moved = this.drag.moved;
    this.drag = null;
    if (!moved) return;
    // Letting go is not a click on what happens to be under the finger.
    const swallow = (click: Event): void => click.stopPropagation();
    this.rotor.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => this.rotor.removeEventListener('click', swallow, true), 0);
  };

  private creditsLine(): HTMLElement {
    // Bottom left: the chat bubble sits on the right.
    this.credits.className = 'leaflet-control-attribution';
    this.credits.style.cssText =
      'position:absolute;left:0;bottom:0;z-index:1000;max-width:280px;padding:0 5px;background:rgba(255,255,255,.8);font:11px/1.4 "Helvetica Neue",Arial,sans-serif;';
    for (const credit of this.style.credits) {
      if (typeof credit === 'string') {
        this.credits.append(credit);
        continue;
      }
      const link = document.createElement('a');
      link.href = credit.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = credit.label;
      this.credits.append(link);
    }
    return this.credits;
  }
}

function length({ x, y }: Pixels): number {
  return Math.hypot(x, y);
}
