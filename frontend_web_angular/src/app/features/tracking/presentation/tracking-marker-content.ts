import type { MapAnchor } from '../../../shared/maps/map-surface';
import { MERCHANT_MAP_STYLE } from '../../../shared/maps/merchant-map-assets';
import { createNavigationArrowIcon } from './navigation-arrow-icon';
import type { TrackingDestinationMarker, TrackingTravelerMarker } from './tracking-map.models';

const BLUE = '#2f80ff';
const RED = '#ff3b30';
/** The scale follows the zoom, which some maps animate on their own. */
const SCALE_TRANSITION = 'transition:transform .25s;';

export type TravelerDrawing = {
  content: HTMLElement;
  anchor: MapAnchor;
  /** Direction on the screen, in degrees from the top; null while unknown. */
  turn(degrees: number | null): void;
  scale(value: number): void;
};

/** The traveller on the map: a vehicle seen from above, a face, or an arrow. */
export function drawTraveler(
  marker: TrackingTravelerMarker,
  routeCalculating: boolean,
): TravelerDrawing {
  if (marker.kind === 'vehicle') return drawVehicle(marker);
  if (marker.kind === 'navigation') return drawArrow(marker, routeCalculating);
  return drawFace(marker);
}

function drawVehicle(marker: TrackingTravelerMarker): TravelerDrawing {
  const content = box(
    `display:grid;place-items:center;width:72px;height:72px;pointer-events:none;${SCALE_TRANSITION}`,
  );
  const vehicle = box('display:grid;place-items:center;width:72px;height:72px;');
  vehicle.className = 'jokko-tracking-vehicle';
  // Shows the way before the picture arrives, and instead of it when it does not.
  const arrow = createNavigationArrowIcon(40);
  vehicle.appendChild(arrow);
  if (marker.imageUrl) {
    const image = picture(marker.imageUrl, marker.name, 'contain');
    image.style.display = 'none';
    image.onload = () => {
      image.style.display = '';
      arrow.remove();
    };
    image.onerror = () => image.remove();
    vehicle.appendChild(image);
  }
  content.appendChild(vehicle);
  return {
    content,
    anchor: 'center',
    turn: (degrees) => rotate(vehicle, degrees ?? 0),
    scale: (value) => (content.style.transform = `scale(${value})`),
  };
}

function drawArrow(marker: TrackingTravelerMarker, routeCalculating: boolean): TravelerDrawing {
  const content = box(
    `display:grid;place-items:center;width:42px;height:42px;border-radius:50%;box-sizing:border-box;pointer-events:none;${SCALE_TRANSITION}`,
  );
  content.setAttribute('aria-label', marker.name || 'Navigation');
  const inside = box('display:grid;place-items:center;');
  if (routeCalculating) {
    content.style.background = 'rgba(134,82,33,.22)';
    inside.className = 'jokko-tracking-navigation-dot';
    inside.style.cssText +=
      'width:28px;height:28px;border:3px solid #fff;border-radius:50%;background:#865221;box-shadow:0 2px 5px rgba(15,23,42,.35);box-sizing:border-box;';
  } else {
    content.style.background = '#fff';
    content.style.boxShadow = '0 9px 18px rgba(15,23,42,.22)';
    inside.className = 'jokko-tracking-navigation-arrow';
    inside.appendChild(createNavigationArrowIcon(29));
  }
  content.appendChild(inside);
  return {
    content,
    anchor: 'center',
    turn: (degrees) => rotate(inside, degrees ?? 0),
    scale: (value) => (content.style.transform = `scale(${value})`),
  };
}

function drawFace(marker: TrackingTravelerMarker): TravelerDrawing {
  const content = box(
    'display:flex;flex-direction:column;align-items:center;width:120px;pointer-events:none;',
  );
  const face = box('position:relative;display:flex;');
  const wedge = box('display:none;position:absolute;inset:-13px;');
  wedge.className = 'jokko-tracking-heading';
  wedge.appendChild(
    box(
      `position:absolute;top:0;left:50%;margin-left:-7px;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:11px solid ${BLUE};filter:drop-shadow(0 1px 2px #0f172a66);`,
    ),
  );
  face.append(
    wedge,
    avatar(marker.imageUrl, marker.name, marker.initials, 48, BLUE, '0 8px 18px #0f172a44'),
  );
  content.appendChild(face);
  if (marker.roleLabel)
    content.appendChild(badge(marker.roleLabel, marker.badgeAccent === 'red' ? RED : BLUE, 116));
  return {
    content,
    anchor: { x: 60, y: 24 },
    turn: (degrees) => {
      wedge.style.display = degrees === null ? 'none' : 'block';
      if (degrees !== null) rotate(wedge, degrees);
    },
    // A face keeps its size: it must stay recognisable from above.
    scale: () => undefined,
  };
}

/** Where the trip ends, with the person or the shop that waits there. */
export function drawDestination(marker: TrackingDestinationMarker): {
  content: HTMLElement;
  anchor: MapAnchor;
} {
  const content = box(
    'display:flex;flex-direction:column;align-items:center;max-width:188px;pointer-events:none;',
  );
  const card = box(
    'display:flex;align-items:center;gap:7px;box-sizing:border-box;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:7px;box-shadow:0 8px 20px #0f172a33;',
  );
  const words = box('display:flex;flex-direction:column;min-width:0;');
  words.append(
    text('strong', marker.title, '800 12px/1.3', 'color:#111827;overflow-wrap:anywhere;'),
    text('small', marker.subtitle, '700 11px/1.3', 'color:#475569;'),
  );
  card.append(
    text(
      'strong',
      marker.etaLabel,
      '800 12px/1.1',
      `background:${marker.accent === 'red' ? RED : BLUE};color:#fff;border-radius:9px;padding:7px;white-space:nowrap;`,
    ),
    words,
  );
  content.appendChild(card);
  const { person } = marker;
  if (person) {
    const shop =
      person.icon === 'pharmacy'
        ? MERCHANT_MAP_STYLE.PHARMACY
        : person.icon === 'hardware'
          ? MERCHANT_MAP_STYLE.MATERIAL
          : null;
    const color = shop?.color ?? (person.badgeAccent === 'red' ? RED : BLUE);
    const face = avatar(
      shop?.image ?? person.imageUrl,
      person.name,
      person.initials,
      46,
      color,
      '0 5px 12px #0f172a33',
    );
    face.style.marginTop = '-2px';
    content.append(face, badge(person.label, color, 188));
  }
  return { content, anchor: 'bottom' };
}

function avatar(
  imageUrl: string | null,
  name: string,
  initials: string,
  size: number,
  color: string,
  shadow: string,
): HTMLElement {
  const circle = box(
    `display:grid;place-items:center;flex:none;width:${size}px;height:${size}px;border:3px solid ${color};border-radius:50%;background:#eff6ff;overflow:hidden;box-shadow:${shadow};`,
  );
  const letters = (): HTMLElement => text('span', initials || 'JK', '900 14px/1', 'color:#0f172a;');
  if (!imageUrl) {
    circle.appendChild(letters());
    return circle;
  }
  const image = picture(imageUrl, name, 'cover');
  image.onerror = () => image.replaceWith(letters());
  circle.appendChild(image);
  return circle;
}

function badge(label: string, color: string, maxWidth: number): HTMLElement {
  return text(
    'span',
    label,
    '800 12px/1',
    `background:${color};color:#fff;border:2px solid #fff;border-radius:9px;padding:5px 8px;box-sizing:border-box;max-width:${maxWidth}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;`,
  );
}

function picture(url: string, name: string, fit: 'contain' | 'cover'): HTMLImageElement {
  const image = document.createElement('img');
  image.src = url;
  image.alt = name;
  image.referrerPolicy = 'no-referrer';
  image.style.cssText = `width:100%;height:100%;object-fit:${fit};`;
  return image;
}

function text(tag: string, value: string, font: string, css: string): HTMLElement {
  const element = document.createElement(tag);
  element.textContent = value;
  element.style.cssText = `font:${font} sans-serif;${css}`;
  return element;
}

function box(css: string): HTMLElement {
  const element = document.createElement('div');
  element.style.cssText = css;
  return element;
}

function rotate(element: HTMLElement, degrees: number): void {
  element.style.transform = `rotate(${degrees}deg)`;
}
