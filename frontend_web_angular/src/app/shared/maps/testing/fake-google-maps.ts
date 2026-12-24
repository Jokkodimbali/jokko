import type { MapPoint } from '../map.models';

/** Google Maps as the application sees it, for tests: it keeps what it was told. */
export type FakeGoogleMap = {
  options: Record<string, unknown>;
  view: { center: MapPoint; zoom: number; heading: number; tilt: number };
  renderingType: string;
  type: string;
  fire(event: string, payload?: unknown): void;
};
export type FakeGoogleLine = {
  options: Record<string, unknown>;
  path: MapPoint[];
  map: unknown;
  fire(event: string): void;
};
export type FakeGoogleMarker = {
  content: HTMLElement | null;
  position: MapPoint;
  map: unknown;
  zIndex: number;
};
export type FakeGoogleMaps = {
  runtime: { mapId: string; maps: Record<string, unknown> };
  maps: FakeGoogleMap[];
  lines: FakeGoogleLine[];
  markers: FakeGoogleMarker[];
};

class Emitter {
  private readonly listeners = new Map<string, Set<(payload?: unknown) => void>>();

  addListener(event: string, listener: (payload?: unknown) => void): { remove(): void } {
    const listeners = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, listeners.add(listener));
    return { remove: () => listeners.delete(listener) };
  }
  clearListeners(): void {
    this.listeners.clear();
  }
  fire(event: string, payload?: unknown): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(payload);
  }
}

export function fakeGoogleMaps(renderingType = 'VECTOR'): FakeGoogleMaps {
  const maps: FakeGoogleMap[] = [];
  const lines: FakeGoogleLine[] = [];
  const markers: FakeGoogleMarker[] = [];

  class FakeMap extends Emitter implements FakeGoogleMap {
    readonly view: FakeGoogleMap['view'];
    renderingType = renderingType;
    type: string;
    constructor(
      element: HTMLElement,
      readonly options: Record<string, unknown>,
    ) {
      super();
      this.view = {
        center: options['center'] as MapPoint,
        zoom: options['zoom'] as number,
        heading: (options['heading'] as number) ?? 0,
        tilt: (options['tilt'] as number) ?? 0,
      };
      this.type = options['mapTypeId'] as string;
      element.appendChild(document.createElement('div')).className = 'gm-style';
      maps.push(this);
    }
    moveCamera(camera: Partial<FakeGoogleMap['view']>): void {
      const zoom = this.view.zoom;
      Object.assign(this.view, camera);
      if (this.view.zoom !== zoom) this.fire('zoom_changed');
    }
    getZoom(): number {
      return this.view.zoom;
    }
    getCenter(): { lat(): number; lng(): number } {
      const { lat, lng } = this.view.center;
      return { lat: () => lat, lng: () => lng };
    }
    getHeading(): number {
      return this.view.heading;
    }
    getTilt(): number {
      return this.view.tilt;
    }
    getRenderingType(): string {
      return this.renderingType;
    }
    setMapTypeId(type: string): void {
      this.type = type;
    }
  }

  class FakePolyline extends Emitter implements FakeGoogleLine {
    path: MapPoint[];
    map: unknown;
    constructor(readonly options: Record<string, unknown>) {
      super();
      this.path = options['path'] as MapPoint[];
      this.map = options['map'];
      lines.push(this);
    }
    setPath(path: MapPoint[]): void {
      this.path = path;
    }
    setOptions(options: Record<string, unknown>): void {
      Object.assign(this.options, options);
    }
    setMap(map: unknown): void {
      this.map = map;
    }
  }

  class FakeMarker implements FakeGoogleMarker {
    content: HTMLElement | null;
    position: MapPoint;
    map: unknown;
    zIndex: number;
    constructor(options: Record<string, unknown>) {
      this.content = options['content'] as HTMLElement;
      this.position = options['position'] as MapPoint;
      this.map = options['map'];
      this.zIndex = options['zIndex'] as number;
      markers.push(this);
    }
  }

  return {
    runtime: {
      mapId: 'test',
      maps: {
        Map: FakeMap,
        Polyline: FakePolyline,
        marker: { AdvancedMarkerElement: FakeMarker },
        event: { clearInstanceListeners: (instance: Emitter) => instance.clearListeners() },
      },
    },
    maps,
    lines,
    markers,
  };
}
