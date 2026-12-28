import type { MapId } from '../data';
import type { SavedProgress } from '../systems/storage';

export type MenuMapChoice = 'campaign' | MapId;

export interface MenuStartSelection {
  mapChoice: MenuMapChoice;
  startStage: number;
}

export interface MainMenuCallbacks {
  onPlay: (selection: MenuStartSelection) => void;
  onSelectMap: (choice: MenuMapChoice) => void;
  onOpenSettings: () => void;
}

const MAP_OPTIONS: ReadonlyArray<{ id: MenuMapChoice; label: string; hint: string }> = [
  { id: 'campaign', label: 'Campaign', hint: 'Auto 1–35' },
  { id: 'urban', label: 'Urban Town', hint: 'Any level' },
  { id: 'countryside', label: 'Countryside', hint: 'Any level' },
  { id: 'snow', label: 'Snowy Mts', hint: 'Any level' },
];

const QUICK_STAGES: readonly number[] = [1, 5, 10, 15, 25, 35];

export class MainMenuOverlay {
  private readonly root: HTMLElement;
  private readonly bestStatEl: HTMLParagraphElement;
  private readonly playButton: HTMLButtonElement;
  private readonly mapButtons = new Map<MenuMapChoice, HTMLButtonElement>();
  private readonly stageValueEl: HTMLSpanElement;
  private readonly presetButtons = new Map<number, HTMLButtonElement>();
  private selectedMap: MenuMapChoice = 'campaign';
  private startStage = 1;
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

    // Map selector (any map playable at any level)
    const mapSection = document.createElement('div');
    mapSection.className = 'menu-section';
    const mapLabel = document.createElement('div');
    mapLabel.className = 'menu-section-label';
    mapLabel.textContent = 'Select Map';
    const mapGrid = document.createElement('div');
    mapGrid.className = 'menu-map-grid';
    mapGrid.setAttribute('role', 'radiogroup');
    mapGrid.setAttribute('aria-label', 'Map selection');

    for (const opt of MAP_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `menu-map-${opt.id}`;
      btn.className = 'menu-map-btn';
      btn.setAttribute('role', 'radio');
      btn.dataset.selected = opt.id === this.selectedMap ? 'true' : 'false';
      btn.setAttribute('aria-checked', opt.id === this.selectedMap ? 'true' : 'false');

      const nameSpan = document.createElement('span');
      nameSpan.className = 'menu-map-name';
      nameSpan.textContent = opt.label;
      const hintSpan = document.createElement('span');
      hintSpan.className = 'menu-map-hint';
      hintSpan.textContent = opt.hint;
      btn.append(nameSpan, hintSpan);

      btn.addEventListener('click', () => {
        this.setSelectedMap(opt.id);
        callbacks.onSelectMap(opt.id);
      });
      this.mapButtons.set(opt.id, btn);
      mapGrid.append(btn);
    }
    mapSection.append(mapLabel, mapGrid);

    // Starting stage selector (1–35)
    const stageSection = document.createElement('div');
    stageSection.className = 'menu-section';
    const stageHeader = document.createElement('div');
    stageHeader.className = 'menu-stage-header';
    const stageLabel = document.createElement('span');
    stageLabel.className = 'menu-section-label';
    stageLabel.textContent = 'Starting Level';

    const stepper = document.createElement('div');
    stepper.className = 'menu-stage-stepper';
    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'menu-step-btn';
    decBtn.setAttribute('aria-label', 'Decrease starting level');
    decBtn.textContent = '−';
    decBtn.addEventListener('click', () => {
      this.setStartStage(this.startStage - 1);
    });

    this.stageValueEl = document.createElement('span');
    this.stageValueEl.id = 'menu-stage-value';
    this.stageValueEl.className = 'menu-stage-value';
    this.stageValueEl.textContent = 'Stage 1';

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'menu-step-btn';
    incBtn.setAttribute('aria-label', 'Increase starting level');
    incBtn.textContent = '+';
    incBtn.addEventListener('click', () => {
      this.setStartStage(this.startStage + 1);
    });
    stepper.append(decBtn, this.stageValueEl, incBtn);
    stageHeader.append(stageLabel, stepper);

    const presetsRow = document.createElement('div');
    presetsRow.className = 'menu-stage-presets';
    for (const s of QUICK_STAGES) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'menu-preset-btn';
      pBtn.textContent = s % 5 === 0 ? `${s} ★` : String(s);
      pBtn.title = s % 5 === 0 ? `Boss stage ${s}` : `Stage ${s}`;
      pBtn.dataset.active = s === this.startStage ? 'true' : 'false';
      pBtn.addEventListener('click', () => {
        this.setStartStage(s);
      });
      this.presetButtons.set(s, pBtn);
      presetsRow.append(pBtn);
    }
    stageSection.append(stageHeader, presetsRow);

    const actions = document.createElement('div');
    actions.className = 'menu-actions';

    this.playButton = document.createElement('button');
    this.playButton.id = 'menu-play-button';
    this.playButton.type = 'button';
    this.playButton.className = 'menu-play-btn';
    this.playButton.textContent = 'Play Run';
    this.playButton.addEventListener('click', () => {
      callbacks.onPlay({
        mapChoice: this.selectedMap,
        startStage: this.startStage,
      });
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

    card.append(title, subtitle, this.bestStatEl, mapSection, stageSection, actions, controls);
    this.root.append(card);
    container.append(this.root);
  }

  public setSelectedMap(choice: MenuMapChoice): void {
    this.selectedMap = choice;
    for (const [id, btn] of this.mapButtons) {
      const selected = id === choice;
      btn.dataset.selected = selected ? 'true' : 'false';
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    }
  }

  public setStartStage(stage: number): void {
    const clamped = Math.min(35, Math.max(1, Math.floor(stage)));
    this.startStage = clamped;
    this.stageValueEl.textContent = `Stage ${clamped}`;
    for (const [s, btn] of this.presetButtons) {
      btn.dataset.active = s === clamped ? 'true' : 'false';
    }
  }

  public getSelection(): MenuStartSelection {
    return {
      mapChoice: this.selectedMap,
      startStage: this.startStage,
    };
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
