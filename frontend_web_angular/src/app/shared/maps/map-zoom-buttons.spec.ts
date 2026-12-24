import { addZoomButtons } from './map-zoom-buttons';

describe('addZoomButtons', () => {
  let host: HTMLElement;
  beforeEach(() => (host = document.createElement('div')));

  it('zooms in and out, whichever library draws the map', () => {
    const step = vi.fn();
    addZoomButtons(host, step);
    const buttons = [...host.querySelectorAll('button')];
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Zoomer',
      'Dézoomer',
    ]);
    // Inside a form, a button without a type would send it.
    expect(buttons.every((button) => button.type === 'button')).toBe(true);
    buttons[0].click();
    buttons[1].click();
    expect(step.mock.calls).toEqual([[1], [-1]]);
  });

  it('makes room for a banner and goes away with the map', () => {
    const buttons = addZoomButtons(host, vi.fn());
    const element = host.querySelector<HTMLElement>('.jokko-map-zoom')!;
    buttons.lower(80);
    expect(element.style.marginTop).toBe('80px');
    buttons.lower(0);
    expect(element.style.marginTop).toBe('0px');
    buttons.remove();
    expect(host.children.length).toBe(0);
  });
});
