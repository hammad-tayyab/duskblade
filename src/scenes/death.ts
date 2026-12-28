import { createSvgIcon } from '../ui/icons';

export class DeathOverlay {
  private readonly root: HTMLElement;
  private readonly stageValEl: HTMLSpanElement;
  private readonly killsValEl: HTMLSpanElement;
  private readonly goldValEl: HTMLSpanElement;
  private readonly restartButton: HTMLButtonElement;
  private visible = false;

  public constructor(container: HTMLElement, onRestart: () => void) {
    this.root = document.createElement('section');
    this.root.id = 'death-screen';
    this.root.className = 'death-screen';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'You fell');

    const card = document.createElement('div');
    card.className = 'death-card';

    const emblem = document.createElement('div');
    emblem.className = 'end-emblem death-emblem';
    emblem.append(createSvgIcon('sword_broken', 'ui-icon end-emblem-svg'));

    const title = document.createElement('h1');
    title.className = 'death-title';
    title.textContent = 'You Fell';

    const rule = document.createElement('div');
    rule.className = 'menu-rule death-rule';

    const statsGrid = document.createElement('div');
    statsGrid.className = 'end-stats-grid';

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

    this.stageValEl = makeStat('Stage Reached');
    this.killsValEl = makeStat('Defeated');
    this.goldValEl = makeStat('Gold Earned');

    this.restartButton = document.createElement('button');
    this.restartButton.id = 'restart-button';
    this.restartButton.type = 'button';
    this.restartButton.className = 'menu-play-btn death-restart-btn';
    this.restartButton.append(createSvgIcon('play', 'ui-icon btn-icon'));
    const rText = document.createElement('span');
    rText.textContent = 'Restart Run';
    this.restartButton.append(rText);
    this.restartButton.addEventListener('click', () => {
      onRestart();
    });

    const hint = document.createElement('p');
    hint.className = 'death-hint';
    const rKey = document.createElement('kbd');
    rKey.className = 'ui-keycap';
    rKey.textContent = 'R';
    hint.append('Press ', rKey, ' to jump back in');

    card.append(emblem, title, rule, statsGrid, this.restartButton, hint);
    this.root.append(card);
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
