import { createFiligreeDivider, createScenicNavButton } from '../ui/filigree';
import { createSvgIcon } from '../ui/icons';

export interface VictorySummary {
  kills: number;
  gold: number;
  itemsCollected: number;
  elapsedSeconds: number;
}

export interface VictoryOverlayOptions {
  onMainMenu?: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

export class VictoryOverlay {
  private readonly root: HTMLElement;
  private readonly killsValEl: HTMLSpanElement;
  private readonly goldValEl: HTMLSpanElement;
  private readonly itemsValEl: HTMLSpanElement;
  private readonly timeValEl: HTMLSpanElement;
  private readonly restartButton: HTMLButtonElement;
  private visible = false;

  public constructor(
    container: HTMLElement,
    onRestart: () => void,
    options?: VictoryOverlayOptions,
  ) {
    this.root = document.createElement('section');
    this.root.id = 'victory-screen';
    this.root.className = 'victory-screen scenic-fullscreen-overlay scenic-victory-overlay';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Victory');

    const vignette = document.createElement('div');
    vignette.className = 'scenic-overlay-vignette scenic-victory-vignette';
    vignette.setAttribute('aria-hidden', 'true');

    const stage = document.createElement('div');
    stage.className = 'scenic-overlay-center scenic-end-stage';

    const emblem = document.createElement('div');
    emblem.className = 'scenic-end-emblem scenic-victory-emblem';
    emblem.append(createSvgIcon('crown', 'ui-icon scenic-end-emblem-svg'));

    const titleWrap = document.createElement('div');
    titleWrap.className = 'menu-scenic-title-wrap';
    const title = document.createElement('h1');
    title.className = 'scenic-overlay-title scenic-victory-title';
    title.textContent = 'VICTORY';
    const subtitle = document.createElement('p');
    subtitle.className = 'menu-scenic-subtitle';
    subtitle.textContent = 'All 36 Stages & The Swamp Conquered';
    titleWrap.append(title, subtitle);

    const topFiligree = createFiligreeDivider('top', 'gold');

    const statsGrid = document.createElement('div');
    statsGrid.className = 'scenic-stats-strip scenic-stats-strip-4';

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

    this.killsValEl = makeStat('Defeated');
    this.goldValEl = makeStat('Gold');
    this.itemsValEl = makeStat('Powerups');
    this.timeValEl = makeStat('Clear Time');

    const bottomFiligree = createFiligreeDivider('bottom', 'gold');

    const actions = document.createElement('nav');
    actions.className = 'menu-scenic-nav';
    actions.setAttribute('aria-label', 'Victory actions');

    this.restartButton = createScenicNavButton('PLAY AGAIN', {
      id: 'victory-restart-button',
      primary: true,
      onHover: () => options?.onUiHover?.(),
      onClick: () => {
        options?.onUiClick?.();
        onRestart();
      },
    });
    actions.append(this.restartButton);

    if (options?.onMainMenu) {
      const menuBtn = createScenicNavButton('MAIN MENU', {
        id: 'victory-menu-button',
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
    hint.append('Press ', rKey, ' to start a new run');

    stage.append(emblem, titleWrap, topFiligree, statsGrid, bottomFiligree, actions, hint);
    this.root.append(vignette, stage);
    container.append(this.root);
  }

  public show(summary: VictorySummary): void {
    this.visible = true;
    const mins = Math.floor(summary.elapsedSeconds / 60);
    const secs = Math.floor(summary.elapsedSeconds % 60);
    this.killsValEl.textContent = String(summary.kills);
    this.goldValEl.textContent = `${summary.gold}g`;
    this.itemsValEl.textContent = String(summary.itemsCollected);
    this.timeValEl.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
    this.root.dataset.visible = 'true';
    this.restartButton.focus();
  }

  public hide(): void {
    this.visible = false;
    this.root.dataset.visible = 'false';
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public dispose(): void {
    this.root.remove();
  }
}
