import type { MapPoint } from '../map.models';
import type { MapSize } from '../map-geometry';
import type {
  MapAbilities,
  MapCamera,
  MapLine,
  MapLineOptions,
  MapMarker,
  MapMarkerOptions,
  MapSurface,
  MapSurfaceOptions,
} from '../map-surface';

export const SMOOTH_MAP: MapAbilities = {
  rotation: true,
  tilt: true,
  smoothZoom: true,
  satellite: true,
  maxZoom: 21,
};
export const IMAGE_MAP: MapAbilities = {
  rotation: true,
  tilt: false,
  smoothZoom: false,
  satellite: false,
  maxZoom: 19,
};

export type DrawnLine = MapLineOptions & { path: MapPoint[] };

/** A map that only remembers what it was told, for tests. */
export class FakeMapSurface implements MapSurface {
  abilities: MapAbilities;
  dimensions: MapSize = { width: 400, height: 600 };
  view: MapCamera;
  /** Every camera asked for, in order. */
  readonly moves: { camera: MapCamera; smoothly: boolean }[] = [];
  /** What is on the map now, in the order it was added. */
  readonly markers: MapMarkerOptions[] = [];
  readonly lines: DrawnLine[] = [];
  readonly prepared: { path: readonly MapPoint[]; zoom: number }[] = [];
  satellite: boolean;
  closed = false;

  constructor(
    readonly options: MapSurfaceOptions,
    abilities: MapAbilities = SMOOTH_MAP,
  ) {
    this.abilities = abilities;
    this.view = options.camera;
    this.satellite = options.satellite ?? false;
  }

  size(): MapSize {
    return this.dimensions;
  }
  camera(): MapCamera {
    return this.view;
  }
  setCamera(camera: MapCamera, smoothly = false): void {
    this.moves.push({ camera, smoothly });
    this.show(camera);
  }
  zoomBy(step: number): void {
    this.show({ ...this.view, zoom: this.view.zoom + step });
  }
  addMarker(options: MapMarkerOptions): MapMarker {
    const marker = { ...options };
    this.markers.push(marker);
    return {
      setPosition: (position) => (marker.position = position),
      setContent: (content, anchor) => Object.assign(marker, { content, anchor }),
      remove: () => this.forget(this.markers, marker),
    };
  }
  addLine(options: MapLineOptions): MapLine {
    const line = { ...options, path: [...options.path] };
    this.lines.push(line);
    return {
      setPath: (path) => (line.path = [...path]),
      setWeight: (weight) => (line.weight = weight),
      remove: () => this.forget(this.lines, line),
    };
  }
  setSatellite(enabled: boolean): void {
    this.satellite = enabled;
  }
  prepare(path: readonly MapPoint[], zoom: number): void {
    this.prepared.push({ path, zoom });
  }
  close(): void {
    this.closed = true;
  }

  /** Someone moves the map. */
  moveByHand(view: Partial<MapCamera>): void {
    this.options.events?.gesture?.();
    this.show({ ...this.view, ...view });
  }
  resize(dimensions: MapSize): void {
    this.dimensions = dimensions;
    this.options.events?.change?.();
  }

  private show(view: MapCamera): void {
    const changed = view.zoom !== this.view.zoom;
    this.view = view;
    if (changed) this.options.events?.zoom?.(view.zoom);
  }
  private forget<T>(list: T[], item: T): void {
    const index = list.indexOf(item);
    if (index < 0) throw new Error('Already removed from the map.');
    list.splice(index, 1);
  }
}
