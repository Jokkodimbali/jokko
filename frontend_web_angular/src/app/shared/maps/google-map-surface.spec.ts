import type { GoogleMapsRuntime } from './google-maps-loader.service';
import { GoogleMapSurface } from './google-map-surface';
import { distanceMeters, offsetPoint } from './map-geometry';
import type { MapSurfaceOptions } from './map-surface';
import { fakeGoogleMaps, type FakeGoogleMaps } from './testing/fake-google-maps';

const DAKAR = { lat: 14.7, lng: -17.45 };

describe('GoogleMapSurface', () => {
  let google: FakeGoogleMaps;
  const open = (
    renderingType: string,
    options: Partial<MapSurfaceOptions> = {},
  ): GoogleMapSurface => {
    google = fakeGoogleMaps(renderingType);
    return new GoogleMapSurface(
      google.runtime as unknown as GoogleMapsRuntime,
      document.createElement('div'),
      { camera: { focus: DAKAR, zoom: 16 }, ...options },
    );
  };

  it('turns, leans and zooms continuously', () => {
    const map = open('VECTOR');
    expect(map.abilities).toMatchObject({ rotation: true, tilt: true, smoothZoom: true });
    map.setCamera({ focus: DAKAR, zoom: 18.4, bearing: 42, tilt: 60, ahead: 80 });
    expect(google.maps[0].view).toMatchObject({ zoom: 18.4, heading: 42, tilt: 60 });
    const { center } = google.maps[0].view;
    expect(distanceMeters(center, offsetPoint(DAKAR, 42, 80))).toBeLessThan(0.01);
  });

  it('stays flat and north up on a phone that cannot draw the vector map', () => {
    const change = vi.fn();
    const map = open('UNINITIALIZED', { events: { change } });
    expect(map.abilities.rotation).toBe(true);
    google.maps[0].renderingType = 'RASTER';
    google.maps[0].fire('renderingtype_changed');
    expect(change).toHaveBeenCalledOnce();
    expect(map.abilities).toMatchObject({ rotation: false, tilt: false, smoothZoom: false });

    map.setCamera({ focus: DAKAR, zoom: 17.6, bearing: 42, tilt: 60, ahead: 80 });
    expect(google.maps[0].view).toMatchObject({ zoom: 18, heading: 0, tilt: 0 });
    // The road ahead stays visible, in its real direction.
    const { center } = google.maps[0].view;
    expect(distanceMeters(center, offsetPoint(DAKAR, 42, 80))).toBeLessThan(0.01);
  });

  it('does not take the rounding of its own zoom for a hand', () => {
    const gesture = vi.fn();
    const map = open('VECTOR', { events: { gesture } });
    map.setCamera({ focus: DAKAR, zoom: 17.32 });
    google.maps[0].view.zoom = 17.3;
    google.maps[0].fire('zoom_changed');
    expect(gesture).not.toHaveBeenCalled();
    google.maps[0].view.zoom = 17.6;
    google.maps[0].fire('zoom_changed');
    expect(gesture).toHaveBeenCalledOnce();
  });

  it('shows the satellite on demand', () => {
    const map = open('VECTOR', { satellite: true });
    expect(google.maps[0].type).toBe('hybrid');
    map.setSatellite(false);
    expect(google.maps[0].type).toBe('roadmap');
  });

  it('opens the window of a place only where nobody is choosing a point', () => {
    open('VECTOR');
    expect(google.maps[0].options['clickableIcons']).toBe(true);
    open('VECTOR', { events: { click: vi.fn() } });
    expect(google.maps[0].options['clickableIcons']).toBe(false);
    open('VECTOR', { interactive: false });
    expect(google.maps[0].options).toMatchObject({
      clickableIcons: false,
      gestureHandling: 'none',
    });
  });

  it('draws the last line above the others', () => {
    const map = open('VECTOR');
    const line = { path: [DAKAR, offsetPoint(DAKAR, 0, 10)], color: '#000', weight: 4 };
    map.addLine(line);
    map.addLine(line);
    const [first, second] = google.lines.map((drawn) => Number(drawn.options['zIndex']));
    expect(second).toBeGreaterThan(first);
  });
});
