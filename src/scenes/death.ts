import { createFiligreeDivider, createScenicNavButton } from '../ui/filigree';
import { createSvgIcon } from '../ui/icons';

export interface DeathOverlayOptions {
  onMainMenu?: () => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

export class DeathOverlay {
  private readonly root: HTMLElement;
  private readonly stageValEl: HTMLSpanElement;
  private readonly killsValEl: HTMLSpanElement;
  private readonly goldValEl: HTMLSpanElement;
  private readonly restartButton: HTMLButtonElement;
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
    stage.className = 'scenic-overlay-center scenic-end-stage';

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
    this.root.append(vignette, stage);
    container.append(this.root);
  }

  public show(kills: number, stage = 1, gold = 0): void {
    this.visible = true;
    this.stageValEl.textContent = String(stage);
    this.killsValEl.textContent = String(kills);
    this.goldValEl.textContent = `${gold}g`;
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
