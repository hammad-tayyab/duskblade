import type { MapId } from '../data';
import type { SavedProgress } from '../systems/storage';
import { createSvgIcon, getMapIconId } from '../ui/icons';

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
  { id: 'urban', label: 'Urban Town', hint: 'Dusk Streets' },
  { id: 'countryside', label: 'Countryside', hint: 'Mill & Meadow' },
  { id: 'snow', label: 'Snowy Mts', hint: 'Alpine Outpost' },
];

const QUICK_STAGES: readonly number[] = [1, 5, 10, 15, 25, 35];

const CONTROL_KEYCAPS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'WASD', label: 'Move' },
  { key: 'Space', label: 'Jump' },
  { key: 'Shift', label: 'Dash' },
  { key: 'LMB', label: 'Attack' },
  { key: 'M', label: 'Medkit' },
  { key: 'E', label: 'Chest' },
  { key: '1–8', label: 'Weapons' },
  { key: 'P', label: 'Pause' },
];

export class MainMenuOverlay {
  private readonly root: HTMLElement;
  private readonly bestStatTextEl: HTMLSpanElement;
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
    this.root.setAttribute('aria-label', 'Duskblade main menu');

    // Top-right floating record badge
    const bestPill = document.createElement('div');
    bestPill.id = 'menu-best-stat';
    bestPill.className = 'menu-best-pill';
    bestPill.append(createSvgIcon('crown', 'ui-icon menu-best-icon'));
    this.bestStatTextEl = document.createElement('span');
    this.bestStatTextEl.textContent = 'Best Stage 0 / 35 · 0 Kills';
    bestPill.append(this.bestStatTextEl);

    // Asymmetric left-docked title rail leaving live 3D arena exposed on the right
    const rail = document.createElement('div');
    rail.className = 'menu-rail';

    const eyebrow = document.createElement('p');
    eyebrow.className = 'menu-eyebrow';
    eyebrow.textContent = '35 STAGES · 3 BIOMES · 8 WEAPONS';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'menu-title-wrap';
    const title = document.createElement('h1');
    title.className = 'menu-title';
    title.textContent = 'Duskblade';
    const titleSub = document.createElement('span');
    titleSub.className = 'menu-title-sub';
    titleSub.textContent = 'ROGUELITE';
    titleWrap.append(title, titleSub);

    const rule = document.createElement('div');
    rule.className = 'menu-rule';

    // Map / Biome selector (2x2 visual emblem cards)
    const mapSection = document.createElement('div');
    mapSection.className = 'menu-section menu-map-section';
    const mapLabel = document.createElement('div');
    mapLabel.className = 'menu-section-label';
    mapLabel.textContent = 'Choose Battlefield';
    const mapGrid = document.createElement('div');
    mapGrid.className = 'menu-map-grid';
    mapGrid.setAttribute('role', 'radiogroup');
    mapGrid.setAttribute('aria-label', 'Map selection');

    for (const opt of MAP_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `menu-map-${opt.id}`;
      btn.className = 'menu-map-btn';
      btn.dataset.biome = opt.id;
      btn.setAttribute('role', 'radio');
      btn.dataset.selected = opt.id === this.selectedMap ? 'true' : 'false';
      btn.setAttribute('aria-checked', opt.id === this.selectedMap ? 'true' : 'false');

      const iconWrap = document.createElement('span');
      iconWrap.className = 'menu-map-icon-wrap';
      iconWrap.append(createSvgIcon(getMapIconId(opt.id), 'ui-icon menu-map-icon'));

      const textWrap = document.createElement('span');
      textWrap.className = 'menu-map-text';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'menu-map-name';
      nameSpan.textContent = opt.label;
      const hintSpan = document.createElement('span');
      hintSpan.className = 'menu-map-hint';
      hintSpan.textContent = opt.hint;
      textWrap.append(nameSpan, hintSpan);

      btn.append(iconWrap, textWrap);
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
    stageSection.className = 'menu-section menu-stage-section';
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

    // Primary CTA row
    const actions = document.createElement('div');
    actions.className = 'menu-actions';

    this.playButton = document.createElement('button');
    this.playButton.id = 'menu-play-button';
    this.playButton.type = 'button';
    this.playButton.className = 'menu-play-btn';
    this.playButton.append(createSvgIcon('play', 'ui-icon btn-icon'));
    const playText = document.createElement('span');
    playText.textContent = 'Play Run';
    this.playButton.append(playText);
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
    settingsButton.append(createSvgIcon('settings', 'ui-icon btn-icon'));
    const setText = document.createElement('span');
    setText.textContent = 'Settings';
    settingsButton.append(setText);
    settingsButton.addEventListener('click', () => {
      callbacks.onOpenSettings();
    });

    actions.append(this.playButton, settingsButton);

    rail.append(eyebrow, titleWrap, rule, mapSection, stageSection, actions);

    // Bottom-right floating keycap controls strip
    const controlsBar = document.createElement('div');
    controlsBar.className = 'menu-controls-bar';
    for (const c of CONTROL_KEYCAPS) {
      const pair = document.createElement('span');
      pair.className = 'menu-key-item';
      const kbd = document.createElement('kbd');
      kbd.className = 'ui-keycap';
      kbd.textContent = c.key;
      const lbl = document.createElement('span');
      lbl.textContent = c.label;
      pair.append(kbd, lbl);
      controlsBar.append(pair);
    }

    this.root.append(bestPill, rail, controlsBar);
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
      progress.victories > 0 ? ` · ${progress.victories} Win${progress.victories > 1 ? 's' : ''}` : '';
    this.bestStatTextEl.textContent = `Best Stage ${progress.bestStage} / 35 · ${progress.bestKills} Kills${victorySuffix}`;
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
