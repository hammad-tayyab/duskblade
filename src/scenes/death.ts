import { createFiligreeDivider, createScenicNavButton } from '../ui/filigree';
import { createSvgIcon } from '../ui/icons';

export interface DeathOverlayOptions {
  onMainMenu?: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

const KEY_CANVAS_SIZE = 248;
const KEY_FRAME_INTERVAL_MS = 40; // ~25 FPS smooth chroma-key render while death screen is visible

/**
 * Flood-fills connected near-white backdrop pixels from the outer edges of a frame
 * to produce clean alpha transparency while preserving interior white shirts/gloves.
 */
function chromaKeyWhiteBackdrop(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  visited: Uint8Array,
  queue: Int32Array,
): void {
  const total = width * height;
  visited.fill(0);

  const isBgWhite = (idx: number): boolean => {
    const p = idx * 4;
    const a = data[p + 3];
    if (a < 32) {
      return true;
    }
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    return minC >= 216 && maxC - minC <= 34;
  };

  let head = 0;
  let tail = 0;
  const pushIfBg = (x: number, y: number): void => {
    const idx = y * width + x;
    if (visited[idx] === 0 && isBgWhite(idx)) {
      visited[idx] = 1;
      queue[tail] = idx;
      tail += 1;
    }
  };

  for (let x = 0; x < width; x += 1) {
    pushIfBg(x, 0);
    pushIfBg(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    pushIfBg(0, y);
    pushIfBg(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head];
    head += 1;
    data[idx * 4 + 3] = 0;

    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) {
      const n = idx - 1;
      if (visited[n] === 0 && isBgWhite(n)) {
        visited[n] = 1;
        queue[tail] = n;
        tail += 1;
      }
    }
    if (x + 1 < width) {
      const n = idx + 1;
      if (visited[n] === 0 && isBgWhite(n)) {
        visited[n] = 1;
        queue[tail] = n;
        tail += 1;
      }
    }
    if (y > 0) {
      const n = idx - width;
      if (visited[n] === 0 && isBgWhite(n)) {
        visited[n] = 1;
        queue[tail] = n;
        tail += 1;
      }
    }
    if (y + 1 < height) {
      const n = idx + width;
      if (visited[n] === 0 && isBgWhite(n)) {
        visited[n] = 1;
        queue[tail] = n;
        tail += 1;
      }
    }
  }

  // Soft 1-px de-fringe pass on pixels bordering transparent background
  for (let idx = 0; idx < total; idx += 1) {
    if (visited[idx] !== 0) {
      continue;
    }
    const x = idx % width;
    const y = (idx - x) / width;
    const touchesBg =
      (x > 0 && visited[idx - 1] === 1) ||
      (x + 1 < width && visited[idx + 1] === 1) ||
      (y > 0 && visited[idx - width] === 1) ||
      (y + 1 < height && visited[idx + width] === 1);
    if (!touchesBg) {
      continue;
    }
    const p = idx * 4;
    const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
    if (lum > 185) {
      const factor = Math.max(0, 1 - (lum - 185) / 70);
      data[p + 3] = Math.round(data[p + 3] * factor * 0.55);
    }
  }
}

export class DeathOverlay {
  private readonly root: HTMLElement;
  private readonly stageValEl: HTMLSpanElement;
  private readonly killsValEl: HTMLSpanElement;
  private readonly goldValEl: HTMLSpanElement;
  private readonly restartButton: HTMLButtonElement;
  private readonly dancersImg: HTMLImageElement;
  private readonly dancersCanvas: HTMLCanvasElement;
  private readonly dancersCtx: CanvasRenderingContext2D | null;
  private readonly keyVisited = new Uint8Array(KEY_CANVAS_SIZE * KEY_CANVAS_SIZE);
  private readonly keyQueue = new Int32Array(KEY_CANVAS_SIZE * KEY_CANVAS_SIZE);
  private readonly dancersSrc: string;
  private dancersRafId: number | null = null;
  private lastKeyFrameMs = 0;
  private visible = false;

  public constructor(
    container: HTMLElement,
    onRestart: () => void,
    options?: DeathOverlayOptions,
  ) {
    this.root = document.createElement('section');
    this.root.id = 'death-screen';
    this.root.className = 'death-screen scenic-fullscreen-overlay scenic-death-overlay';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'You fell');

    const vignette = document.createElement('div');
    vignette.className = 'scenic-overlay-vignette scenic-death-vignette';
    vignette.setAttribute('aria-hidden', 'true');

    const stage = document.createElement('div');
    stage.className = 'scenic-overlay-center scenic-end-stage scenic-death-stage';

    const emblem = document.createElement('div');
    emblem.className = 'scenic-end-emblem scenic-death-emblem';
    emblem.append(createSvgIcon('sword_broken', 'ui-icon scenic-end-emblem-svg'));

    const titleWrap = document.createElement('div');
    titleWrap.className = 'menu-scenic-title-wrap';
    const title = document.createElement('h1');
    title.className = 'scenic-overlay-title scenic-death-title';
    title.textContent = 'YOU FELL';
    const subtitle = document.createElement('p');
    subtitle.className = 'menu-scenic-subtitle scenic-death-subtitle';
    subtitle.textContent = 'The Dusk Claims Another Wanderer';
    titleWrap.append(title, subtitle);

    const topFiligree = createFiligreeDivider('top', 'crimson');

    // Borderless horizontal stat strip separated by subtle vertical hairlines
    const statsGrid = document.createElement('div');
    statsGrid.className = 'scenic-stats-strip';

    const makeStat = (label: string): HTMLSpanElement => {
      const box = document.createElement('div');
      box.className = 'scenic-stat-item';
      const val = document.createElement('span');
      val.className = 'scenic-stat-val';
      val.textContent = '0';
      const lbl = document.createElement('span');
      lbl.className = 'scenic-stat-lbl';
      lbl.textContent = label;
      box.append(val, lbl);
      statsGrid.append(box);
      return val;
    };

    this.stageValEl = makeStat('Stage Reached');
    this.killsValEl = makeStat('Defeated');
    this.goldValEl = makeStat('Gold Earned');

    const bottomFiligree = createFiligreeDivider('bottom', 'crimson');

    const actions = document.createElement('nav');
    actions.className = 'menu-scenic-nav';
    actions.setAttribute('aria-label', 'Defeat actions');

    this.restartButton = createScenicNavButton('RESTART RUN', {
      id: 'restart-button',
      primary: true,
      variant: 'crimson',
      onHover: () => options?.onUiHover?.(),
      onClick: () => {
        options?.onUiClick?.();
        onRestart();
      },
    });
    actions.append(this.restartButton);

    if (options?.onMainMenu) {
      const menuBtn = createScenicNavButton('MAIN MENU', {
        id: 'death-menu-button',
        variant: 'crimson',
        onHover: () => options.onUiHover?.(),
        onClick: () => {
          options.onUiClick?.();
          options.onMainMenu?.();
        },
      });
      actions.append(menuBtn);
    }

    const hint = document.createElement('p');
    hint.className = 'death-hint scenic-end-hint';
    const rKey = document.createElement('kbd');
    rKey.className = 'ui-keycap';
    rKey.textContent = 'R';
    hint.append('Press ', rKey, ' to jump back in');

    stage.append(emblem, titleWrap, topFiligree, statsGrid, bottomFiligree, actions, hint);

    // Transparent chroma-keyed Coffin Dance pallbearers positioned cleanly BELOW the death window
    this.dancersSrc = '/video/coffin-dancers.webp';

    const dancersWrap = document.createElement('div');
    dancersWrap.className = 'death-coffin-dancers';
    dancersWrap.setAttribute('aria-hidden', 'true');

    this.dancersImg = document.createElement('img');
    this.dancersImg.id = 'death-coffin-dancers-img';
    this.dancersImg.className = 'death-coffin-dancers-source';
    this.dancersImg.alt = 'Coffin Dance pallbearers';
    this.dancersImg.decoding = 'async';

    this.dancersCanvas = document.createElement('canvas');
    this.dancersCanvas.id = 'death-coffin-dancers-canvas';
    this.dancersCanvas.className = 'death-coffin-dancers-canvas';
    this.dancersCanvas.width = KEY_CANVAS_SIZE;
    this.dancersCanvas.height = KEY_CANVAS_SIZE;
    this.dancersCtx = this.dancersCanvas.getContext('2d', { willReadFrequently: true });

    if (this.dancersCtx) {
      dancersWrap.append(this.dancersImg, this.dancersCanvas);
    } else {
      this.dancersImg.className = 'death-coffin-dancers-canvas';
      dancersWrap.append(this.dancersImg);
    }

    this.root.append(vignette, stage, dancersWrap);
    container.append(this.root);
  }

  public show(kills: number, stage = 1, gold = 0): void {
    this.visible = true;
    this.stageValEl.textContent = String(stage);
    this.killsValEl.textContent = String(kills);
    this.goldValEl.textContent = `${gold}g`;
    if (this.dancersImg.getAttribute('src') !== this.dancersSrc) {
      this.dancersImg.src = this.dancersSrc;
    }
    this.root.dataset.visible = 'true';
    this.startDancersLoop();
    this.restartButton.focus();
  }

  public hide(): void {
    this.visible = false;
    this.root.dataset.visible = 'false';
    this.stopDancersLoop();
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public dispose(): void {
    this.stopDancersLoop();
    this.root.remove();
  }

  private startDancersLoop(): void {
    if (!this.dancersCtx || this.dancersRafId !== null) {
      return;
    }
    this.lastKeyFrameMs = 0;
    const tick = (now: number): void => {
      if (!this.visible || !this.dancersCtx) {
        this.dancersRafId = null;
        return;
      }
      if (now - this.lastKeyFrameMs >= KEY_FRAME_INTERVAL_MS) {
        this.lastKeyFrameMs = now;
        this.renderKeyedDancersFrame();
      }
      this.dancersRafId = requestAnimationFrame(tick);
    };
    this.dancersRafId = requestAnimationFrame(tick);
  }

  private stopDancersLoop(): void {
    if (this.dancersRafId !== null) {
      cancelAnimationFrame(this.dancersRafId);
      this.dancersRafId = null;
    }
  }

  private renderKeyedDancersFrame(): void {
    const ctx = this.dancersCtx;
    if (!ctx || !this.dancersImg.complete || this.dancersImg.naturalWidth <= 0) {
      return;
    }
    ctx.clearRect(0, 0, KEY_CANVAS_SIZE, KEY_CANVAS_SIZE);
    ctx.drawImage(this.dancersImg, 0, 0, KEY_CANVAS_SIZE, KEY_CANVAS_SIZE);
    const frame = ctx.getImageData(0, 0, KEY_CANVAS_SIZE, KEY_CANVAS_SIZE);
    chromaKeyWhiteBackdrop(
      frame.data,
      KEY_CANVAS_SIZE,
      KEY_CANVAS_SIZE,
      this.keyVisited,
      this.keyQueue,
    );
    ctx.putImageData(frame, 0, 0);
  }
}
