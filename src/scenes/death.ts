export class DeathOverlay {
  private readonly root: HTMLElement;
  private readonly killsEl: HTMLParagraphElement;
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

    const title = document.createElement('h1');
    title.className = 'death-title';
    title.textContent = 'You Fell';

    this.killsEl = document.createElement('p');
    this.killsEl.className = 'death-stat';
    this.killsEl.textContent = 'Villagers defeated: 0';

    this.restartButton = document.createElement('button');
    this.restartButton.id = 'restart-button';
    this.restartButton.type = 'button';
    this.restartButton.className = 'death-restart-btn';
    this.restartButton.textContent = 'Restart Run';
    this.restartButton.addEventListener('click', () => {
      onRestart();
    });

    const hint = document.createElement('p');
    hint.className = 'death-hint';
    hint.textContent = 'Press R to restart';

    card.append(title, this.killsEl, this.restartButton, hint);
    this.root.append(card);
    container.append(this.root);
  }

  public show(kills: number, stage = 1, gold = 0): void {
    this.visible = true;
    this.killsEl.textContent = `Stage ${stage} · Villagers defeated: ${kills} · Gold: ${gold}`;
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
