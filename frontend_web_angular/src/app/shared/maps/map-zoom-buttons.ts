export type MapZoomButtons = {
  /** Leaves room for a banner over the top of the map. */
  lower(pixels: number): void;
  remove(): void;
};

/** The same + and − on every map: libraries draw their own differently, or not at all. */
export function addZoomButtons(host: HTMLElement, onStep: (step: number) => void): MapZoomButtons {
  const bar = document.createElement('div');
  bar.className = 'jokko-map-zoom';
  for (const [sign, label, step] of [
    ['+', 'Zoomer', 1],
    ['−', 'Dézoomer', -1],
  ] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = sign;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => onStep(step));
    bar.append(button);
  }
  host.append(bar);
  return {
    lower: (pixels) => (bar.style.marginTop = `${pixels}px`),
    remove: () => bar.remove(),
  };
}
