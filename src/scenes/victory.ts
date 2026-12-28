export interface VictorySummary {
  kills: number;
  gold: number;
  itemsCollected: number;
  elapsedSeconds: number;
}

export class VictoryOverlay {
  private readonly root: HTMLElement;
  private readonly statsEl: HTMLParagraphElement;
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

    const title = document.createElement('h1');
    title.className = 'victory-title';
    title.textContent = 'Victory!';

    const subtitle = document.createElement('p');
    subtitle.className = 'victory-subtitle';
    subtitle.textContent = 'All 35 Stages Conquered · Level 35';

    this.statsEl = document.createElement('p');
    this.statsEl.className = 'victory-stat';
    this.statsEl.textContent = 'Enemies defeated: 0 · Gold: 0 · Items: 0';

    this.restartButton = document.createElement('button');
    this.restartButton.id = 'victory-restart-button';
    this.restartButton.type = 'button';
    this.restartButton.className = 'victory-restart-btn';
    this.restartButton.textContent = 'Play Again';
    this.restartButton.addEventListener('click', () => {
      onRestart();
    });

    const hint = document.createElement('p');
    hint.className = 'death-hint';
    hint.textContent = 'Press R to start a new run';

    card.append(title, subtitle, this.statsEl, this.restartButton, hint);
    this.root.append(card);
    container.append(this.root);
  }

  public show(summary: VictorySummary): void {
    this.visible = true;
    const mins = Math.floor(summary.elapsedSeconds / 60);
    const secs = Math.floor(summary.elapsedSeconds % 60);
    this.statsEl.textContent = `Defeated: ${summary.kills} · Gold: ${summary.gold} · Items: ${summary.itemsCollected} · Time: ${mins}:${secs.toString().padStart(2, '0')}`;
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
