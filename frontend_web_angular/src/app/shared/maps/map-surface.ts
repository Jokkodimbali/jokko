import type { MapPoint } from './map.models';
import type { MapSize } from './map-geometry';

/**
 * What the application asks of a map, whichever library draws it. Pages and the
 * navigation only know this file: a new provider is a new implementation of
 * `MapSurface` and one line in `map-adapters.ts`. Every implementation passes the
 * same tests, in `map-surfaces.spec.ts`.
 */

export type MapCamera = {
  /** Point of the ground around which the map turns. */
  focus: MapPoint;
  /** Metres of ground shown ahead of the focus, along the bearing. */
  ahead?: number;
  /** The world is 256 × 2^zoom pixels wide. */
  zoom: number;
  /** Direction at the top of the screen; north without it. */
  bearing?: number;
  /** Degrees from the vertical, when the map can lean. */
  tilt?: number;
};

/** What the map can do now: the application adapts, it never asks who draws it. */
export type MapAbilities = {
  rotation: boolean;
  tilt: boolean;
  /** Any zoom value; whole levels only without it. */
  smoothZoom: boolean;
  satellite: boolean;
  maxZoom: number;
};

/** The pixel of a marker's content that lies on its position, from the top left. */
export type MapAnchor = { x: number; y: number } | 'bottom' | 'center';

export type MapMarkerOptions = {
  position: MapPoint;
  /** Always drawn upright, even on a turned map. */
  content: HTMLElement;
  anchor: MapAnchor;
  /** Markers with a larger value cover the others. */
  zIndex?: number;
  title?: string;
  onClick?: () => void;
};

export interface MapMarker {
  setPosition(position: MapPoint): void;
  setContent(content: HTMLElement, anchor: MapAnchor): void;
  remove(): void;
}

/** Lines are drawn in the order they were added, below every marker. */
export type MapLineOptions = {
  path: readonly MapPoint[];
  color: string;
  weight: number;
  opacity?: number;
  onClick?: () => void;
};

export interface MapLine {
  setPath(path: readonly MapPoint[]): void;
  setWeight(weight: number): void;
  remove(): void;
}

export type MapSurfaceEvents = {
  /** Someone moved or zoomed the map by hand. */
  gesture?(): void;
  /** The zoom changed, whoever changed it. */
  zoom?(zoom: number): void;
  click?(position: MapPoint): void;
  /** The size or the abilities changed: the camera has to be placed again. */
  change?(): void;
  /** The map can no longer be shown (key refused…). */
  failure?(): void;
};

export type MapSurfaceOptions = {
  camera: MapCamera;
  satellite?: boolean;
  /** False for a picture nobody can move. */
  interactive?: boolean;
  events?: MapSurfaceEvents;
};

export interface MapSurface {
  readonly abilities: MapAbilities;
  size(): MapSize;
  /** What is shown now, wherever a hand or an animation left the map. */
  camera(): MapCamera;
  /** `smoothly` asks for a short movement instead of a cut, where the library has one. */
  setCamera(camera: MapCamera, smoothly?: boolean): void;
  zoomBy(step: number): void;
  addMarker(options: MapMarkerOptions): MapMarker;
  addLine(options: MapLineOptions): MapLine;
  setSatellite(enabled: boolean): void;
  /** Loads what will be seen along a path before the camera gets there. */
  prepare?(path: readonly MapPoint[], zoom: number): void;
  close(): void;
}

/** Element that receives a map; what the page already put in the host stays above it. */
export function mapElement(host: HTMLElement, className: string): HTMLElement {
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const element = document.createElement('div');
  element.className = className;
  element.style.cssText = 'position:absolute;z-index:0;left:0;top:0;width:100%;height:100%;';
  host.prepend(element);
  return element;
}

/**
 * Box without size that holds a marker's content, so that any library places it
 * the same way whatever the size of the content.
 */
export function markerHolder({ content, anchor, onClick }: MapMarkerOptions): HTMLElement {
  const holder = document.createElement('div');
  holder.style.cssText = 'position:relative;width:0;height:0;';
  anchorContent(holder, content, anchor);
  if (onClick) {
    holder.style.pointerEvents = 'auto';
    holder.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
  }
  return holder;
}

/** Puts the given pixel of the content on the holder. */
export function anchorContent(holder: HTMLElement, content: HTMLElement, anchor: MapAnchor): void {
  const [left, top] =
    anchor === 'bottom'
      ? ['-50%', '-100%']
      : anchor === 'center'
        ? ['-50%', '-50%']
        : [`${-anchor.x}px`, `${-anchor.y}px`];
  const shift = document.createElement('div');
  shift.style.cssText = `position:absolute;left:0;top:0;width:max-content;transform:translate(${left},${top});`;
  shift.appendChild(content);
  holder.replaceChildren(shift);
}
