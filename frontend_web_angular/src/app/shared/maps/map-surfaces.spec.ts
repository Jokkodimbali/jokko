import type { MapPoint } from './map.models';
import { distanceMeters, metersPerPixel, offsetPoint } from './map-geometry';
import type { MapSurface, MapSurfaceOptions } from './map-surface';
import { HEIGHT, MAP_PROBES, WIDTH, sizeElements, type MapProbe } from './testing/map-probes';

const DAKAR = { lat: 14.7, lng: -17.45 };

describe.each(MAP_PROBES)('MapSurface contract: %s', (_name, createProbe) => {
  let host: HTMLElement;
  let probe: MapProbe;
  let surface: MapSurface | null;
  let restoreSizes: () => void;

  beforeEach(() => {
    restoreSizes = sizeElements();
    host = document.createElement('div');
    document.body.appendChild(host);
    probe = createProbe();
    surface = null;
  });

  afterEach(() => {
    surface?.close();
    host.remove();
    restoreSizes();
  });

  const open = async (options: Partial<MapSurfaceOptions> = {}): Promise<MapSurface> => {
    surface = await probe.open(host, { camera: { focus: DAKAR, zoom: 16 }, ...options });
    return surface;
  };
  const positionOf = (content: HTMLElement): MapPoint | null =>
    probe.markers().find((marker) => marker.content.contains(content))?.position ?? null;

  it('opens on the requested place, north up', async () => {
    const map = await open();
    expect(map.size()).toEqual({ width: WIDTH, height: HEIGHT });
    expect(probe.zoom()).toBe(16);
    const center = probe.screen(DAKAR);
    expect(center.x).toBeCloseTo(WIDTH / 2, 0);
    expect(center.y).toBeCloseTo(HEIGHT / 2, 0);
    const north = probe.screen(offsetPoint(DAKAR, 0, 100 * metersPerPixel(DAKAR.lat, 16)));
    expect(Math.abs(center.y - north.y - 100)).toBeLessThanOrEqual(1);
  });

  it('turns with the bearing and shows the road ahead of the focus', async () => {
    const map = await open();
    const pixel = metersPerPixel(DAKAR.lat, 17);
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 90, ahead: 60 * pixel });
    const focus = probe.screen(DAKAR);
    expect(focus.x).toBeCloseTo(WIDTH / 2, 0);
    expect(Math.abs(focus.y - (HEIGHT / 2 + 60))).toBeLessThanOrEqual(1);
    // Driving east: the east is at the top.
    const ahead = probe.screen(offsetPoint(DAKAR, 90, 100 * pixel));
    expect(ahead.x).toBeCloseTo(focus.x, 0);
    expect(Math.abs(focus.y - ahead.y - 100)).toBeLessThanOrEqual(1);

    map.setCamera({ focus: DAKAR, zoom: 17 });
    expect(probe.screen(DAKAR).y).toBeCloseTo(HEIGHT / 2, 0);
    expect(probe.screen(offsetPoint(DAKAR, 90, 100 * pixel)).x).toBeGreaterThan(WIDTH / 2 + 90);
  });

  it('tells where it looks, even after a hand moved it', async () => {
    const map = await open();
    const middle = (): MapPoint => {
      const { focus, bearing = 0, ahead = 0 } = map.camera();
      return offsetPoint(focus, bearing, ahead);
    };
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 90, ahead: 40 });
    expect(map.camera().zoom).toBe(17);
    expect(map.camera().bearing).toBe(90);
    expect(distanceMeters(middle(), offsetPoint(DAKAR, 90, 40))).toBeLessThan(1);

    map.setCamera({ focus: DAKAR, zoom: 17 });
    expect(map.camera().bearing ?? 0).toBe(0);
    const left = offsetPoint(DAKAR, 200, 300);
    probe.leaveAt(left);
    probe.zoomByHand(15);
    expect(map.camera().zoom).toBe(15);
    expect(distanceMeters(middle(), left)).toBeLessThan(3);
  });

  it('keeps markers at their place, always upright', async () => {
    const map = await open();
    const content = document.createElement('div');
    const marker = map.addMarker({ position: DAKAR, content, anchor: { x: 10, y: 20 } });
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 120 });
    expect(probe.markerAngle(content)).toBeCloseTo(0, 5);
    expect(distanceMeters(positionOf(content)!, DAKAR)).toBeLessThan(0.01);

    const next = offsetPoint(DAKAR, 45, 30);
    marker.setPosition(next);
    expect(distanceMeters(positionOf(content)!, next)).toBeLessThan(0.01);

    const other = document.createElement('span');
    marker.setContent(other, 'bottom');
    expect(positionOf(content)).toBeNull();
    expect(positionOf(other)).not.toBeNull();
    marker.remove();
    expect(positionOf(other)).toBeNull();
  });

  it('answers a click on a marker without also clicking the map', async () => {
    const clickMap = vi.fn();
    const clickMarker = vi.fn();
    const map = await open({ events: { click: clickMap } });
    const content = document.createElement('button');
    map.addMarker({ position: DAKAR, content, anchor: 'bottom', onClick: clickMarker });
    // The library may not attach the content to the page in a test.
    if (!content.isConnected) {
      let root: HTMLElement = content;
      while (root.parentElement) root = root.parentElement;
      host.appendChild(root);
    }
    content.click();
    expect(clickMarker).toHaveBeenCalledOnce();
    expect(clickMap).not.toHaveBeenCalled();

    probe.clickMap(DAKAR);
    expect(clickMap).toHaveBeenCalledWith(DAKAR);
  });

  it('draws lines, shortens them and removes them', async () => {
    const map = await open();
    const onClick = vi.fn();
    const path = [DAKAR, offsetPoint(DAKAR, 0, 100), offsetPoint(DAKAR, 0, 200)];
    const line = map.addLine({ path, color: '#865221', weight: 7, onClick });
    expect(probe.lines()).toEqual([{ path, weight: 7 }]);
    probe.clickLine(0);
    expect(onClick).toHaveBeenCalledOnce();

    line.setPath(path.slice(1));
    line.setWeight(12);
    expect(probe.lines()).toEqual([{ path: path.slice(1), weight: 12 }]);
    line.remove();
    expect(probe.lines()).toEqual([]);
  });

  it('tells a hand on the map from its own movements', async () => {
    const gesture = vi.fn();
    const zoom = vi.fn();
    const map = await open({ events: { gesture, zoom } });
    map.setCamera({ focus: offsetPoint(DAKAR, 90, 500), zoom: 14 });
    map.setCamera({ focus: DAKAR, zoom: 17, bearing: 30 });
    expect(gesture).not.toHaveBeenCalled();
    expect(zoom).toHaveBeenLastCalledWith(17);

    probe.dragByHand();
    expect(gesture).toHaveBeenCalledTimes(1);
    probe.zoomByHand(15);
    expect(gesture).toHaveBeenCalledTimes(2);
    expect(zoom).toHaveBeenLastCalledWith(15);
  });

  it('zooms by steps from its own buttons', async () => {
    const gesture = vi.fn();
    const map = await open({ events: { gesture } });
    map.zoomBy(1);
    expect(probe.zoom()).toBe(17);
    map.zoomBy(-2);
    expect(probe.zoom()).toBe(15);
    expect(gesture).not.toHaveBeenCalled();
  });

  it('gives the place back when it closes', async () => {
    const own = document.createElement('p');
    host.appendChild(own);
    const map = await open();
    map.addMarker({ position: DAKAR, content: document.createElement('div'), anchor: 'center' });
    map.addLine({ path: [DAKAR, offsetPoint(DAKAR, 0, 50)], color: '#000', weight: 3 });
    expect(host.children.length).toBeGreaterThan(1);
    map.close();
    surface = null;
    // What the page put there stays; another map can open at the same place.
    expect([...host.children]).toEqual([own]);
    await open();
    expect(probe.zoom()).toBe(16);
  });
});
