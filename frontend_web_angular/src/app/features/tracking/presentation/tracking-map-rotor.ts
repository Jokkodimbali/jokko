import type * as Leaflet from 'leaflet';
import { GEOAPIFY_ATTRIBUTION_LINKS } from '../../../shared/maps/geoapify-tiles';

/**
 * Turns a Leaflet map heading-up while its controls stay fixed. Leaflet has no
 * rotation: the map lives in a child of the host, turned with CSS, and the
 * controls in a sibling that never turns.
 */
export class TrackingMapRotor {
  readonly element = document.createElement('div');
  private readonly overlay = document.createElement('div');
  private readonly zoom = document.createElement('div');
  private map: Leaflet.Map | null = null;
  private bearing: number | null = null;
  private pointerActive = false;
  private readonly releasePointer = (): void => {
    this.pointerActive = false;
  };
  private readonly holdPointer = (): void => {
    this.pointerActive = true;
    // Dragging a turned map would move it in the wrong direction.
    this.faceNorth();
  };

  constructor(private readonly host: HTMLElement) {
    host.style.overflow = 'hidden';
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    this.element.className = 'jokko-map-rotor';
    this.element.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;';
    this.element.addEventListener('pointerdown', this.holdPointer, true);
    window.addEventListener('pointerup', this.releasePointer);
    window.addEventListener('pointercancel', this.releasePointer);
    host.appendChild(this.element);
  }

  attach(map: Leaflet.Map): void {
    this.map = map;
    this.overlay.className = 'leaflet-control-container';
    // Outside `.leaflet-container`, so its font size has to be set here.
    this.overlay.style.cssText = 'font:11px/1.4 "Helvetica Neue",Arial,sans-serif;';
    this.overlay.append(this.zoomCorner(), this.creditsCorner());
    this.host.appendChild(this.overlay);
  }

  /** `null` returns to a north-up map of the size of its host. */
  turnTo(heading: number | null): void {
    if (heading === null) {
      if (this.bearing === null) return;
      this.faceNorth();
      this.bearing = null;
      this.fit(false);
      return;
    }
    if (this.pointerActive) return;
    // Ignore GPS tremor, otherwise the whole map shivers.
    if (this.bearing !== null && Math.abs(heading - this.bearing) < 3) return;
    const entering = this.bearing === null;
    this.bearing = heading;
    if (entering) this.fit(true);
    this.rotate(heading, !entering);
  }

  faceNorth(): void {
    this.rotate(0, false);
    if (this.bearing !== null) this.bearing = 0;
  }

  /** Follows a host resized while the map is turned (full screen). */
  refit(): void {
    if (this.bearing !== null) this.fit(true);
  }

  /** Moves the zoom buttons below a banner covering the top of the map. */
  lowerZoomControls(pixels: number): void {
    this.zoom.style.marginTop = pixels ? `${pixels}px` : '';
  }

  destroy(): void {
    this.element.removeEventListener('pointerdown', this.holdPointer, true);
    window.removeEventListener('pointerup', this.releasePointer);
    window.removeEventListener('pointercancel', this.releasePointer);
    this.element.remove();
    this.overlay.remove();
    this.map = null;
  }

  private rotate(degrees: number, animate: boolean): void {
    this.element.style.transition = animate ? 'transform 250ms linear' : 'none';
    this.element.style.transform = degrees ? `rotate(${-degrees}deg)` : '';
    // Markers that must stay upright turn back with this angle.
    this.element.style.setProperty('--jokko-map-bearing', `${degrees}deg`);
  }

  /** A turned rectangle leaves empty corners: cover the diagonal while turning. */
  private fit(square: boolean): void {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const side = Math.ceil(Math.hypot(width, height));
    const next =
      square && side > 0
        ? {
            width: `${side}px`,
            height: `${side}px`,
            left: `${(width - side) / 2}px`,
            top: `${(height - side) / 2}px`,
          }
        : { width: '100%', height: '100%', left: '0px', top: '0px' };
    const style = this.element.style;
    if (style.width === next.width && style.height === next.height) return;
    Object.assign(style, next);
    this.map?.invalidateSize({ animate: false });
  }

  private zoomCorner(): HTMLElement {
    const corner = document.createElement('div');
    corner.className = 'leaflet-top leaflet-left';
    this.zoom.className = 'leaflet-control-zoom leaflet-bar leaflet-control';
    for (const [label, name, step] of [
      ['+', 'Zoomer', 1],
      ['−', 'Dézoomer', -1],
    ] as const) {
      const button = document.createElement('a');
      button.href = '#';
      button.setAttribute('role', 'button');
      button.setAttribute('aria-label', name);
      button.textContent = label;
      button.style.cssText = 'width:34px;height:34px;font:700 20px/34px Arial,sans-serif;';
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.map?.setZoom(this.map.getZoom() + step);
      });
      this.zoom.appendChild(button);
    }
    corner.appendChild(this.zoom);
    return corner;
  }

  private creditsCorner(): HTMLElement {
    // Bottom left: the chat bubble sits on the right.
    const corner = document.createElement('div');
    corner.className = 'leaflet-bottom leaflet-left';
    const credits = document.createElement('div');
    credits.className = 'leaflet-control-attribution leaflet-control';
    // Wraps before reaching the chat bubble on a phone.
    credits.style.cssText =
      'background:rgba(255,255,255,.8);padding:0 5px;margin:0;max-width:280px;';
    credits.append('Powered by ');
    GEOAPIFY_ATTRIBUTION_LINKS.forEach(({ label, href }, index) => {
      if (index) credits.append(index === 1 ? ' | ' : ' ');
      const link = document.createElement('a');
      link.href = href;
      link.textContent = label;
      credits.append(link);
    });
    credits.append(' contributors');
    corner.appendChild(credits);
    return corner;
  }
}
