import { drawDestination, drawTraveler } from './tracking-marker-content';
import type { TrackingDestinationMarker, TrackingTravelerMarker } from './tracking-map.models';

const VEHICLE: TrackingTravelerMarker = {
  kind: 'vehicle',
  imageUrl: '/moto.webp',
  initials: 'MO',
  name: 'Moto',
  roleLabel: 'Moto',
};
const DESTINATION: TrackingDestinationMarker = {
  title: 'Destination de retrait',
  subtitle: '2 km',
  etaLabel: '6 min',
  accent: 'blue',
};

describe('drawTraveler', () => {
  it('turns a vehicle around its middle, at the size of the view', () => {
    const { content, anchor, turn, scale } = drawTraveler(VEHICLE, false);
    expect(anchor).toBe('center');
    turn(42);
    scale(0.6);
    const vehicle = content.querySelector<HTMLElement>('.jokko-tracking-vehicle')!;
    expect(vehicle.style.transform).toBe('rotate(42deg)');
    expect(vehicle.parentElement!.style.transform).toBe('scale(0.6)');
  });

  it('shows an arrow until the picture arrives, and keeps it without one', () => {
    const { content } = drawTraveler(VEHICLE, false);
    const image = content.querySelector('img')!;
    expect(content.querySelector('svg')).not.toBeNull();
    expect(image.style.display).toBe('none');
    image.dispatchEvent(new Event('load'));
    expect(content.querySelector('svg')).toBeNull();
    expect(image.style.display).toBe('');

    const broken = drawTraveler(VEHICLE, false).content;
    broken.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(broken.querySelector('img')).toBeNull();
    expect(broken.querySelector('.jokko-tracking-vehicle svg')).not.toBeNull();
  });

  it('puts a face upright on its position, with a wedge towards the way it goes', () => {
    const { content, anchor, turn } = drawTraveler(
      { ...VEHICLE, kind: 'avatar', imageUrl: '/face.jpg', roleLabel: 'Plombier' },
      false,
    );
    expect(anchor).toEqual({ x: 60, y: 24 });
    const wedge = content.querySelector<HTMLElement>('.jokko-tracking-heading')!;
    expect(wedge.style.display).toBe('none');
    turn(90);
    expect(wedge.style.display).toBe('block');
    expect(wedge.style.transform).toBe('rotate(90deg)');
    expect(content.querySelector<HTMLElement>('img')!.style.transform).toBe('');
    turn(null);
    expect(wedge.style.display).toBe('none');
    expect(content.textContent).toContain('Plombier');
  });

  it('shows the initials of someone without a picture', () => {
    const drawn = drawTraveler({ ...VEHICLE, kind: 'avatar', imageUrl: null }, false);
    expect(drawn.content.textContent).toContain('MO');
    const broken = drawTraveler({ ...VEHICLE, kind: 'avatar' }, false).content;
    broken.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(broken.textContent).toContain('MO');
  });

  it('points an arrow for the person driving, or a dot while the route is computed', () => {
    const marker = { ...VEHICLE, kind: 'navigation' as const };
    const arrow = drawTraveler(marker, false);
    arrow.turn(10);
    const turning = arrow.content.querySelector<HTMLElement>('.jokko-tracking-navigation-arrow')!;
    expect(turning.style.transform).toBe('rotate(10deg)');
    const dot = drawTraveler(marker, true).content;
    expect(dot.querySelector('.jokko-tracking-navigation-dot')).not.toBeNull();
    expect(dot.querySelector('svg')).toBeNull();
  });
});

describe('drawDestination', () => {
  it('shows the whole address, on several lines when needed', () => {
    const { content, anchor } = drawDestination(DESTINATION);
    expect(anchor).toBe('bottom');
    const title = [...content.querySelectorAll('strong')].find(
      (node) => node.textContent === 'Destination de retrait',
    )!;
    expect(title.style.overflowWrap).toBe('anywhere');
    expect(title.style.textOverflow).not.toBe('ellipsis');
    expect(content.textContent).toContain('6 min');
  });

  it.each([
    ['pharmacy', '/pharmacy-map-marker.jpg'],
    ['hardware', '/hardware-store-map-marker.svg'],
  ] as const)('shows a %s as in the search', (icon, source) => {
    const person = {
      imageUrl: null,
      initials: 'PH',
      name: 'Pharmacie',
      label: 'Retrait',
      badgeAccent: 'blue' as const,
      icon,
    };
    const { content } = drawDestination({ ...DESTINATION, person });
    expect(content.querySelector('img')!.getAttribute('src')).toBe(source);
    expect(content.textContent).toContain('Retrait');
  });

  it('shows the initials when the picture fails', () => {
    const person = {
      imageUrl: '/x.jpg',
      initials: 'MN',
      name: 'M N',
      label: 'Moi',
      badgeAccent: 'red' as const,
    };
    const { content } = drawDestination({ ...DESTINATION, person });
    content.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(content.textContent).toContain('MN');
  });
});
