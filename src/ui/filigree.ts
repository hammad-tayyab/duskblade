export type FiligreeVariant = 'gold' | 'crimson';

/**
 * Symmetrical SVG hairline botanical & diamond flourish shared across the Start Screen,
 * Pause, Settings, You Fell, and Victory full-screen scenic overlays.
 */
export function createFiligreeDivider(
  position: 'top' | 'bottom',
  variant: FiligreeVariant = 'gold',
): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 360 22');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('menu-filigree', `menu-filigree-${position}`);
  if (variant === 'crimson') {
    svg.classList.add('menu-filigree-crimson');
  }

  const paths = [
    // Symmetrical hairline branches
    'M 12 11 L 154 11 M 206 11 L 348 11',
    // Center botanical diamond emblem
    'M 180 3 L 188 11 L 180 19 L 172 11 Z',
    // Inner leaf flourishes flanking diamond
    'M 164 11 C 158 6, 152 6, 146 11 C 152 16, 158 16, 164 11',
    'M 196 11 C 202 6, 208 6, 214 11 C 208 16, 202 16, 196 11',
    // Outer finial tips
    'M 12 11 L 20 7 M 12 11 L 20 15 M 348 11 L 340 7 M 348 11 L 340 15',
    // Tiny vertical sprig accent
    'M 180 1 L 180 3 M 180 19 L 180 21',
  ];
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.25');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
  }
  const coreDot = document.createElementNS(ns, 'circle');
  coreDot.setAttribute('cx', '180');
  coreDot.setAttribute('cy', '11');
  coreDot.setAttribute('r', '2.1');
  coreDot.setAttribute('fill', 'currentColor');
  svg.append(coreDot);

  return svg;
}

export interface ScenicNavButtonOptions {
  id?: string;
  primary?: boolean;
  variant?: FiligreeVariant;
  extraClass?: string;
  onHover?: () => void;
  onClick?: () => void;
}

/**
 * Borderless uppercase tracked scenic button with flanking diamond indicators (`◆`),
 * warm hover glow, and accessible `>= 44px` touch target.
 */
export function createScenicNavButton(
  label: string,
  options?: ScenicNavButtonOptions,
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  if (options?.id) {
    btn.id = options.id;
  }
  btn.className = options?.primary ? 'menu-nav-item menu-nav-primary' : 'menu-nav-item';
  if (options?.variant === 'crimson') {
    btn.classList.add('menu-nav-crimson');
  }
  if (options?.extraClass) {
    btn.classList.add(options.extraClass);
  }

  const diamondL = document.createElement('span');
  diamondL.className = 'menu-nav-diamond';
  diamondL.setAttribute('aria-hidden', 'true');
  diamondL.textContent = '◆';

  const text = document.createElement('span');
  text.className = 'menu-nav-label';
  text.textContent = label;

  const diamondR = document.createElement('span');
  diamondR.className = 'menu-nav-diamond';
  diamondR.setAttribute('aria-hidden', 'true');
  diamondR.textContent = '◆';

  btn.append(diamondL, text, diamondR);

  if (options?.onHover) {
    btn.addEventListener('mouseenter', options.onHover);
  }
  if (options?.onClick) {
    btn.addEventListener('click', options.onClick);
  }
  return btn;
}
