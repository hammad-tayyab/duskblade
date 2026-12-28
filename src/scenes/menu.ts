import type { SavedProgress } from '../systems/storage';

export interface MainMenuCallbacks {
  onPlay: () => void;
  onOpenSettings: () => void;
}

export class MainMenuOverlay {
  private readonly root: HTMLElement;
  private readonly bestStatEl: HTMLParagraphElement;
  private readonly playButton: HTMLButtonElement;
  private visible = false;

  public constructor(container: HTMLElement, callbacks: MainMenuCallbacks) {
    this.root = document.createElement('section');
    this.root.id = 'main-menu';
    this.root.className = 'main-menu';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Sundown Roguelite main menu');

    const card = document.createElement('div');
    card.className = 'menu-card';

    const title = document.createElement('h1');
    title.className = 'menu-title';
    title.textContent = 'Sundown Roguelite';

    const subtitle = document.createElement('p');
    subtitle.className = 'menu-subtitle';
    subtitle.textContent = '35 Stages · 3 Biomes · 7 Weapons · No Shop';

    this.bestStatEl = document.createElement('p');
    this.bestStatEl.id = 'menu-best-stat';
    this.bestStatEl.className = 'menu-best-stat';
    this.bestStatEl.textContent = 'Best Stage: 0 / 35 · Best Kills: 0';

    const actions = document.createElement('div');
    actions.className = 'menu-actions';

    this.playButton = document.createElement('button');
    this.playButton.id = 'menu-play-button';
    this.playButton.type = 'button';
    this.playButton.className = 'menu-play-btn';
    this.playButton.textContent = 'Play Run';
    this.playButton.addEventListener('click', () => {
      callbacks.onPlay();
    });

    const settingsButton = document.createElement('button');
    settingsButton.id = 'menu-settings-button';
    settingsButton.type = 'button';
    settingsButton.className = 'menu-secondary-btn';
    settingsButton.textContent = 'Settings';
    settingsButton.addEventListener('click', () => {
      callbacks.onOpenSettings();
    });

    actions.append(this.playButton, settingsButton);

    const controls = document.createElement('p');
    controls.className = 'menu-controls';
    controls.textContent =
      'WASD Move · Space Jump · Shift Dash · LMB/F Attack · E Chest · 1–7 Weapons · P Pause';

    card.append(title, subtitle, this.bestStatEl, actions, controls);
    this.root.append(card);
    container.append(this.root);
  }

  public show(progress: SavedProgress): void {
    this.visible = true;
    const victorySuffix =
      progress.victories > 0 ? ` · Victories: ${progress.victories}` : '';
    this.bestStatEl.textContent = `Best Stage: ${progress.bestStage} / 35 · Best Kills: ${progress.bestKills}${victorySuffix}`;
    this.root.dataset.visible = 'true';
    this.playButton.focus();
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
