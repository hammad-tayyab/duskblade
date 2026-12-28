import { createSvgIcon } from '../ui/icons';

export interface VictorySummary {
  kills: number;
  gold: number;
  itemsCollected: number;
  elapsedSeconds: number;
}

export class VictoryOverlay {
  private readonly root: HTMLElement;
  private readonly killsValEl: HTMLSpanElement;
  private readonly goldValEl: HTMLSpanElement;
  private readonly itemsValEl: HTMLSpanElement;
  private readonly timeValEl: HTMLSpanElement;
  private readonly restartButton: HTMLButtonElement;
  private visible = false;

  public constructor(container: HTMLElement, onRestart: () => void) {
    this.root = document.createElement('section');
    this.root.id = 'victory-screen';
    this.root.className = 'victory-screen';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Victory');

    const card = document.createElement('div');
    card.className = 'victory-card';

    const emblem = document.createElement('div');
    emblem.className = 'end-emblem victory-emblem';
    emblem.append(createSvgIcon('crown', 'ui-icon end-emblem-svg'));

    const title = document.createElement('h1');
    title.className = 'victory-title';
    title.textContent = 'Victory';

    const subtitle = document.createElement('p');
    subtitle.className = 'victory-subtitle';
    subtitle.textContent = 'All 35 Stages Conquered · Level 35';

    const rule = document.createElement('div');
    rule.className = 'menu-rule';

    const statsGrid = document.createElement('div');
    statsGrid.className = 'end-stats-grid end-stats-grid-4';

    const makeStat = (label: string): HTMLSpanElement => {
      const box = document.createElement('div');
      box.className = 'end-stat-box';
      const val = document.createElement('span');
      val.className = 'end-stat-val';
      val.textContent = '0';
      const lbl = document.createElement('span');
      lbl.className = 'end-stat-lbl';
      lbl.textContent = label;
      box.append(val, lbl);
      statsGrid.append(box);
      return val;
    };

    this.killsValEl = makeStat('Defeated');
    this.goldValEl = makeStat('Gold');
    this.itemsValEl = makeStat('Powerups');
    this.timeValEl = makeStat('Clear Time');

    this.restartButton = document.createElement('button');
    this.restartButton.id = 'victory-restart-button';
    this.restartButton.type = 'button';
    this.restartButton.className = 'victory-restart-btn';
    this.restartButton.append(createSvgIcon('play', 'ui-icon btn-icon'));
    const pText = document.createElement('span');
    pText.textContent = 'Play Again';
    this.restartButton.append(pText);
    this.restartButton.addEventListener('click', () => {
      onRestart();
    });

    const hint = document.createElement('p');
    hint.className = 'death-hint';
    const rKey = document.createElement('kbd');
    rKey.className = 'ui-keycap';
    rKey.textContent = 'R';
    hint.append('Press ', rKey, ' to start a new run');

    card.append(emblem, title, subtitle, rule, statsGrid, this.restartButton, hint);
    this.root.append(card);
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
