import type * as Leaflet from 'leaflet';
import type { MapPoint } from './map.models';
import { metersPerPixel, offsetPoint } from './map-geometry';
import type { MapSurfaceOptions } from './map-surface';
import { LeafletMapSurface } from './leaflet-map-surface';
import { loadLeaflet } from './leaflet-loader';

const WIDTH = 400;
const HEIGHT = 600;
const DAKAR = { lat: 14.7, lng: -17.45 };

describe('LeafletMapSurface', () => {
  let leaflet: typeof Leaflet;
  let host: HTMLElement;
  let surface: LeafletMapSurface | null = null;
  const size = { width: WIDTH, height: HEIGHT };

  beforeEach(async () => {
    leaflet = await loadLeaflet();
    for (const [property, side] of [
      ['clientWidth', 'width'],
      ['clientHeight', 'height'],
    ] as const)
      Object.defineProperty(HTMLElement.prototype, property, {
        configurable: true,
        get(this: HTMLElement) {
          return this.style[side].endsWith('px') ? parseFloat(this.style[side]) : size[side];
        },
      });
    host = document.createElement('div');
    document.body.appendChild(host);
    host.getBoundingClientRect = () => new DOMRect(0, 0, size.width, size.height);
  });

  afterEach(() => {
    surface?.close();
    surface = null;
    host.remove();
    size.width = WIDTH;
    Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
    vi.unstubAllGlobals();
  });

  const open = (options: Partial<MapSurfaceOptions> = {}): LeafletMapSurface =>
    (surface = new LeafletMapSurface(
      leaflet,
      host,
      { camera: { focus: DAKAR, zoom: 17 }, ...options },
      {
        tileUrl: 'https://tiles.test/{z}/{x}/{y}.png',
        maxZoom: 19,
        credits: ['Test ', { label: 'Provider', href: 'https://provider.test' }],
      },
    ));
  const map = (): Leaflet.Map => surface!['map'];
  const rotor = (): HTMLElement => host.querySelector<HTMLElement>('.jokko-map-rotor')!;
  const under = (clientX: number, clientY: number): MapPoint => {
    const point = map().mouseEventToLatLng({ clientX, clientY } as MouseEvent);
    return { lat: point.lat, lng: point.lng };
  };
  const pointer = (type: string, clientX: number, clientY: number, target: EventTarget): void => {
    const event = new MouseEvent(type, { clientX, clientY, bubbles: true, button: 0 });
    Object.assign(event, { pointerId: 1 });
    Object.defineProperty(event, 'isPrimary', { value: true });
    target.dispatchEvent(event);
  };

  it('knows the ground under the pointer on a turned map', () => {
    const pixel = metersPerPixel(DAKAR.lat, 17);
    open().setCamera({ focus: DAKAR, zoom: 17, bearing: 90, ahead: 60 * pixel });
    // The focus is 60 px below the middle; 100 px higher is 100 px to the east.
    const focus = under(WIDTH / 2, HEIGHT / 2 + 60);
    expect(focus.lat).toBeCloseTo(DAKAR.lat, 4);
    expect(focus.lng).toBeCloseTo(DAKAR.lng, 4);
    const east = offsetPoint(DAKAR, 90, 100 * pixel);
    const ahead = under(WIDTH / 2, HEIGHT / 2 - 40);
    expect(ahead.lat).toBeCloseTo(east.lat, 4);
    expect(ahead.lng).toBeCloseTo(east.lng, 4);
  });

  it('keeps the ground under the finger that drags a turned map', () => {
    const gesture = vi.fn();
    open({ events: { gesture } }).setCamera({ focus: DAKAR, zoom: 17, bearing: 120 });
    const held = under(150, 200);
    pointer('pointerdown', 150, 200, rotor());
    pointer('pointermove', 210, 170, window);
    pointer('pointermove', 260, 240, window);
    pointer('pointerup', 260, 240, window);
    const now = under(260, 240);
    expect(now.lat).toBeCloseTo(held.lat, 4);
    expect(now.lng).toBeCloseTo(held.lng, 4);
    expect(gesture).toHaveBeenCalledOnce();
    pointer('pointermove', 400, 400, window);
    expect(under(260, 240)).toEqual(now);
  });

  it('does not take a tap for a movement', () => {
    const gesture = vi.fn();
    open({ events: { gesture } }).setCamera({ focus: DAKAR, zoom: 17, bearing: 120 });
    const before = under(150, 200);
    pointer('pointerdown', 150, 200, rotor());
    pointer('pointermove', 152, 201, window);
    pointer('pointerup', 152, 201, window);
    expect(under(150, 200)).toEqual(before);
    expect(gesture).not.toHaveBeenCalled();
  });

  it('leaves dragging to the library when north is up', () => {
    const map = open();
    expect(map['map'].dragging.enabled()).toBe(true);
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 10 });
    expect(map['map'].dragging.enabled()).toBe(false);
    map.setCamera({ focus: DAKAR, zoom: 17 });
    expect(map['map'].dragging.enabled()).toBe(true);
  });

  it('cannot be moved by hand when it is only a picture', () => {
    const map = open({ interactive: false });
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 10 });
    map.setCamera({ focus: DAKAR, zoom: 17 });
    expect(map['map'].dragging.enabled()).toBe(false);
    expect(map['map'].scrollWheelZoom.enabled()).toBe(false);
  });

  it('covers the corners of a turned map, and the place shown ahead', () => {
    const map = open();
    const pixel = metersPerPixel(DAKAR.lat, 17);
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 45, ahead: 50 * pixel });
    const side = parseFloat(rotor().style.width);
    expect(side).toBeGreaterThanOrEqual(Math.hypot(WIDTH, HEIGHT) + 100);
    expect(rotor().style.height).toBe(rotor().style.width);
    // A pixel more or less does not reload the images.
    const invalidate = vi.spyOn(map['map'], 'invalidateSize');
    for (const ahead of [49, 51, 50.4, 49.6])
      map.setCamera({ focus: DAKAR, zoom: 17, bearing: 45, ahead: ahead * pixel });
    expect(invalidate).not.toHaveBeenCalled();
    map.setCamera({ focus: DAKAR, zoom: 17 });
    expect(rotor().style.width).toBe('100%');
  });

  it('does not tremble, whatever the place shown ahead', () => {
    const map = open();
    const pixel = metersPerPixel(DAKAR.lat, 17);
    const drawnAhead = (): number => Number(/, ?(-?[\d.]+)px/.exec(rotor().style.transform)![1]);
    for (let ahead = 30; ahead < 70; ahead += 0.5) {
      const show = (pixels: number): void =>
        map.setCamera({ focus: DAKAR, zoom: 17, bearing: 0, ahead: pixels * pixel });
      show(ahead);
      const before = drawnAhead();
      const invalidate = vi.spyOn(map['map'], 'invalidateSize');
      show(ahead - 0.01);
      show(ahead + 0.01);
      expect(Math.abs(drawnAhead() - before), `${ahead} px ahead`).toBeLessThan(0.1);
      expect(invalidate, `${ahead} px ahead`).not.toHaveBeenCalled();
      invalidate.mockRestore();
    }
  });

  it('waits for the end of a zoom to move what is on the map', () => {
    const map = open();
    const content = document.createElement('div');
    const marker = map.addMarker({ position: DAKAR, content, anchor: 'center' });
    const next = offsetPoint(DAKAR, 90, 200);
    const camera = vi.spyOn(map['map'], 'setView');
    map['map'].fire('zoomanim', { zoom: 18 });
    marker.setPosition(offsetPoint(DAKAR, 90, 100));
    marker.setPosition(next);
    map.setCamera({ focus: next, zoom: 18 });
    const drawn = (): Leaflet.LatLng => {
      let found!: Leaflet.LatLng;
      map['map'].eachLayer((layer) => {
        if (layer instanceof leaflet.Marker) found = layer.getLatLng();
      });
      return found;
    };
    expect(drawn().lng).toBeCloseTo(DAKAR.lng, 6);
    expect(camera).not.toHaveBeenCalled();
    map['map'].fire('zoomend');
    expect(drawn().lng).toBeCloseTo(next.lng, 6);
    expect(camera).toHaveBeenCalledOnce();
  });

  it('goes on turning during a zoom', () => {
    const map = open();
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 10 });
    map['map'].fire('zoomanim', { zoom: 18 });
    map.setCamera({ focus: DAKAR, zoom: 18, bearing: 40 });
    expect(rotor().style.transform).toContain('rotate(-40deg)');
    expect(rotor().style.getPropertyValue('--jokko-map-bearing')).toBe('40deg');
  });

  it('does not redraw a map that stays where it is', () => {
    const map = open();
    const moved = vi.fn();
    map['map'].on('moveend', moved);
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 20, ahead: 30 });
    moved.mockClear();
    const pixel = metersPerPixel(DAKAR.lat, 17);
    // Turning, and moving by less than a pixel, need no image and no line redrawn.
    map.setCamera({ focus: offsetPoint(DAKAR, 90, 0.4 * pixel), zoom: 17, bearing: 24, ahead: 30 });
    expect(moved).not.toHaveBeenCalled();
    expect(rotor().style.transform).toContain('rotate(-24deg)');
    // Small steps add up: the map follows before the gap shows.
    for (let step = 1; step <= 30; step += 1)
      map.setCamera({
        focus: offsetPoint(DAKAR, 90, step * 0.4 * pixel),
        zoom: 17,
        bearing: 24,
        ahead: 30,
      });
    expect(moved.mock.calls.length).toBeGreaterThan(4);
    const focus = offsetPoint(DAKAR, 90, 12 * pixel);
    const seen = under(WIDTH / 2, HEIGHT / 2 + 30 / pixel);
    expect(Math.abs(seen.lng - focus.lng) * 111_320).toBeLessThan(1.2 * pixel);
  });

  it('forgets the movements of a marker removed during a zoom', () => {
    const map = open();
    const marker = map.addMarker({
      position: DAKAR,
      content: document.createElement('div'),
      anchor: 'center',
    });
    map['map'].fire('zoomanim', { zoom: 18 });
    marker.setPosition(offsetPoint(DAKAR, 90, 100));
    marker.remove();
    expect(() => map['map'].fire('zoomend')).not.toThrow();
  });

  it('loads the images of the road once, before the camera gets there', () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        set src(url: string) {
          asked.push(url);
        }
      },
    );
    const map = open();
    const road = [DAKAR, offsetPoint(DAKAR, 0, 300)];
    map.prepare(road, 17);
    expect(asked.length).toBeGreaterThan(8);
    expect(asked[0]).toMatch(/^https:\/\/tiles\.test\/17\/\d+\/\d+\.png$/);
    const first = asked.length;
    map.prepare(road, 17);
    expect(asked.length).toBe(first);
  });

  it('shows the credits its provider requires', () => {
    open();
    const credits = host.querySelector('.leaflet-control-attribution')!;
    expect(credits.textContent).toBe('Test Provider');
    expect(credits.querySelector('a')!.href).toBe('https://provider.test/');
  });

  it('asks for a new camera when its size changes', () => {
    let resized = (): void => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    const change = vi.fn();
    const map = open({ events: { change } });
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 45 });
    const side = parseFloat(rotor().style.width);
    size.width = 900;
    resized();
    expect(change).toHaveBeenCalledOnce();
    expect(parseFloat(rotor().style.width)).toBeGreaterThan(side);
    expect(map['map'].getSize().x).toBe(parseFloat(rotor().style.width));
  });
});
