import type { MapId } from '../data';
import type { SavedProgress } from '../systems/storage';
import { createFiligreeDivider, createScenicNavButton } from '../ui/filigree';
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
  onDrawerChange?: (drawer: 'none' | 'battlefield' | 'stage' | 'controls') => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

const MAP_OPTIONS: ReadonlyArray<{ id: MenuMapChoice; label: string; hint: string }> = [
  { id: 'campaign', label: 'Campaign', hint: 'Stages 1–36' },
  { id: 'urban', label: 'Urban Town', hint: 'Sunny Boulevard' },
  { id: 'countryside', label: 'Countryside', hint: 'Mill & Pond' },
  { id: 'snow', label: 'Snowy Mts', hint: 'Glacier Outpost' },
  { id: 'swamp', label: 'Swamp', hint: 'All 7 Revived Bosses' },
];

const QUICK_STAGES: readonly number[] = [1, 5, 10, 15, 25, 30, 36];

const CONTROL_KEYCAPS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'WASD', label: 'Move' },
  { key: 'Space', label: 'Jump' },
  { key: 'Shift', label: 'Dash' },
  { key: 'LMB', label: 'Attack' },
  { key: 'Q', label: 'Hatchet' },
  { key: 'M', label: 'Medkit' },
  { key: 'E', label: 'Chest' },
  { key: '1–9', label: 'Weapons' },
  { key: 'P', label: 'Pause' },
];

export class MainMenuOverlay {
  private readonly root: HTMLElement;
  private readonly bestStageValEl: HTMLSpanElement;
  private readonly bestKillsValEl: HTMLSpanElement;
  private readonly bestWinsValEl: HTMLSpanElement;
  private readonly playButton: HTMLButtonElement;
  private readonly battlefieldBtn: HTMLButtonElement;
  private readonly stageBtn: HTMLButtonElement;
  private readonly settingsBtn: HTMLButtonElement;
  private readonly controlsBtn: HTMLButtonElement;
  private readonly sidePanel: HTMLDivElement;
  private readonly sidePanelTitleEl: HTMLHeadingElement;
  private readonly mapButtons = new Map<MenuMapChoice, HTMLButtonElement>();
  private readonly stageValueEl: HTMLSpanElement;
  private readonly presetButtons = new Map<number, HTMLButtonElement>();
  private readonly battlefieldDrawer: HTMLDivElement;
  private readonly stageDrawer: HTMLDivElement;
  private readonly controlsDrawer: HTMLDivElement;
  private readonly callbacks: MainMenuCallbacks;
  private selectedMap: MenuMapChoice = 'campaign';
  private startStage = 1;
  private openDrawer: 'none' | 'battlefield' | 'stage' | 'controls' = 'none';
  private settingsOpen = false;
  private visible = false;

  public constructor(container: HTMLElement, callbacks: MainMenuCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement('section');
    this.root.id = 'main-menu';
    this.root.className = 'main-menu main-menu-scenic';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Duskblade main menu');

    // Atmospheric sunlit painted town background
    const vignette = document.createElement('div');
    vignette.className = 'menu-vignette';
    vignette.setAttribute('aria-hidden', 'true');

    // Left-aligned primary menu window
    const center = document.createElement('div');
    center.className = 'menu-scenic-center';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'menu-scenic-title-wrap';
    const title = document.createElement('h1');
    title.className = 'menu-scenic-title';
    title.textContent = 'DUSKBLADE';
    const subtitle = document.createElement('p');
    subtitle.className = 'menu-scenic-subtitle';
    subtitle.textContent = '36 Stages · 4 Biomes · 9 Weapons + Q Hatchet';
    titleWrap.append(title, subtitle);

    const topFiligree = createFiligreeDivider('top', 'gold');

    const nav = document.createElement('nav');
    nav.className = 'menu-scenic-nav';
    nav.setAttribute('aria-label', 'Main menu actions');

    const attachAudio = (btn: HTMLButtonElement): void => {
      btn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
      btn.addEventListener('click', () => callbacks.onUiClick?.());
    };

    this.playButton = createScenicNavButton('NEW RUN', {
      id: 'menu-play-button',
      primary: true,
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        callbacks.onPlay({
          mapChoice: this.selectedMap,
          startStage: this.startStage,
        });
      },
    });

    this.battlefieldBtn = createScenicNavButton('BATTLEFIELD', {
      id: 'menu-battlefield-button',
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        this.toggleDrawer('battlefield');
      },
    });

    this.stageBtn = createScenicNavButton('STAGE SELECT', {
      id: 'menu-stage-button',
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        this.toggleDrawer('stage');
      },
    });

    this.settingsBtn = createScenicNavButton('SETTINGS', {
      id: 'menu-settings-button',
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        this.closeDrawers();
        callbacks.onOpenSettings();
      },
    });

    this.controlsBtn = createScenicNavButton('CONTROLS', {
      id: 'menu-controls-button',
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        this.toggleDrawer('controls');
      },
    });

    nav.append(
      this.playButton,
      this.battlefieldBtn,
      this.stageBtn,
      this.settingsBtn,
      this.controlsBtn,
    );

    const bottomFiligree = createFiligreeDivider('bottom', 'gold');

    center.append(titleWrap, topFiligree, nav, bottomFiligree);

    // Right-of-menu side panel for Battlefield, Stage Select & Controls drawers
    this.sidePanel = document.createElement('div');
    this.sidePanel.id = 'menu-side-panel';
    this.sidePanel.className = 'menu-side-panel';
    this.sidePanel.dataset.open = 'false';

    const sideHeader = document.createElement('div');
    sideHeader.className = 'menu-side-header';
    this.sidePanelTitleEl = document.createElement('h2');
    this.sidePanelTitleEl.className = 'menu-side-title';
    this.sidePanelTitleEl.textContent = 'BATTLEFIELD';
    const sideCloseBtn = document.createElement('button');
    sideCloseBtn.type = 'button';
    sideCloseBtn.className = 'menu-step-btn menu-side-close';
    sideCloseBtn.setAttribute('aria-label', 'Close panel');
    sideCloseBtn.textContent = '×';
    attachAudio(sideCloseBtn);
    sideCloseBtn.addEventListener('click', () => this.closeDrawers());
    sideHeader.append(this.sidePanelTitleEl, sideCloseBtn);

    const sideDivider = createFiligreeDivider('top', 'gold');

    this.battlefieldDrawer = document.createElement('div');
    this.battlefieldDrawer.className = 'menu-drawer';
    this.battlefieldDrawer.dataset.open = 'false';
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

      const indicator = document.createElement('span');
      indicator.className = 'menu-map-diamond';
      indicator.setAttribute('aria-hidden', 'true');
      indicator.textContent = '◆';

      btn.append(iconWrap, textWrap, indicator);
      attachAudio(btn);
      btn.addEventListener('click', () => {
        this.setSelectedMap(opt.id);
        if (opt.id === 'swamp') {
          this.setStartStage(36);
        }
        callbacks.onSelectMap(opt.id);
      });
      this.mapButtons.set(opt.id, btn);
      mapGrid.append(btn);
    }
    this.battlefieldDrawer.append(mapGrid);

    this.stageDrawer = document.createElement('div');
    this.stageDrawer.className = 'menu-drawer';
    this.stageDrawer.dataset.open = 'false';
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
    decBtn.textContent = '‹';
    attachAudio(decBtn);
    decBtn.addEventListener('click', () => this.setStartStage(this.startStage - 1));

    this.stageValueEl = document.createElement('span');
    this.stageValueEl.id = 'menu-stage-value';
    this.stageValueEl.className = 'menu-stage-value';
    this.stageValueEl.textContent = 'Stage 1';

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'menu-step-btn';
    incBtn.setAttribute('aria-label', 'Increase starting level');
    incBtn.textContent = '›';
    attachAudio(incBtn);
    incBtn.addEventListener('click', () => this.setStartStage(this.startStage + 1));

    stepper.append(decBtn, this.stageValueEl, incBtn);
    stageHeader.append(stageLabel, stepper);

    const presetsRow = document.createElement('div');
    presetsRow.className = 'menu-stage-presets';
    for (const s of QUICK_STAGES) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'menu-preset-btn';
      pBtn.textContent = s === 36 ? '36 ★' : s % 5 === 0 ? `${s} ★` : String(s);
      pBtn.title = s === 36 ? 'Swamp — All 7 Revived Bosses' : s % 5 === 0 ? `Boss stage ${s}` : `Stage ${s}`;
      pBtn.dataset.active = s === this.startStage ? 'true' : 'false';
      attachAudio(pBtn);
      pBtn.addEventListener('click', () => this.setStartStage(s));
      this.presetButtons.set(s, pBtn);
      presetsRow.append(pBtn);
    }
    this.stageDrawer.append(stageHeader, presetsRow);

    this.controlsDrawer = document.createElement('div');
    this.controlsDrawer.className = 'menu-drawer menu-drawer-controls';
    this.controlsDrawer.dataset.open = 'false';
    for (const c of CONTROL_KEYCAPS) {
      const pair = document.createElement('span');
      pair.className = 'menu-key-item';
      const kbd = document.createElement('kbd');
      kbd.className = 'ui-keycap';
      kbd.textContent = c.key;
      const lbl = document.createElement('span');
      lbl.textContent = c.label;
      pair.append(kbd, lbl);
      this.controlsDrawer.append(pair);
    }

    this.sidePanel.append(
      sideHeader,
      sideDivider,
      this.battlefieldDrawer,
      this.stageDrawer,
      this.controlsDrawer,
    );

    // Right-hand vertical Best Records list
    const bestPanel = document.createElement('aside');
    bestPanel.id = 'menu-best-stat';
    bestPanel.className = 'menu-best-panel';
    bestPanel.setAttribute('aria-label', 'Best records');

    const bestHeader = document.createElement('div');
    bestHeader.className = 'menu-best-header';
    bestHeader.append(createSvgIcon('crown', 'ui-icon menu-best-icon'));
    const bestHeading = document.createElement('span');
    bestHeading.className = 'menu-best-title';
    bestHeading.textContent = 'BEST RECORDS';
    bestHeader.append(bestHeading);

    const bestDivider = createFiligreeDivider('top', 'gold');

    const bestList = document.createElement('div');
    bestList.className = 'menu-best-list';

    const createBestRow = (
      iconId: 'map_campaign' | 'skull' | 'crown',
      labelText: string,
      initialValue: string,
    ): HTMLSpanElement => {
      const row = document.createElement('div');
      row.className = 'menu-best-row';

      const meta = document.createElement('div');
      meta.className = 'menu-best-row-meta';
      meta.append(createSvgIcon(iconId, 'ui-icon menu-best-row-icon'));
      const lbl = document.createElement('span');
      lbl.className = 'menu-best-row-label';
      lbl.textContent = labelText;
      meta.append(lbl);

      const val = document.createElement('span');
      val.className = 'menu-best-row-value';
      val.textContent = initialValue;

      row.append(meta, val);
      bestList.append(row);
      return val;
    };

    this.bestStageValEl = createBestRow('map_campaign', 'BEST STAGE', '0 / 36');
    this.bestKillsValEl = createBestRow('skull', 'BEST KILLS', '0');
    this.bestWinsValEl = createBestRow('crown', 'VICTORIES', '0');

    bestPanel.append(bestHeader, bestDivider, bestList);

    this.root.append(vignette, center, this.sidePanel, bestPanel);
    container.append(this.root);
  }

  private syncNavActiveState(): void {
    this.battlefieldBtn.dataset.active = String(this.openDrawer === 'battlefield');
    this.stageBtn.dataset.active = String(this.openDrawer === 'stage');
    this.controlsBtn.dataset.active = String(this.openDrawer === 'controls');
    this.settingsBtn.dataset.active = String(this.settingsOpen);
  }

  private toggleDrawer(target: 'battlefield' | 'stage' | 'controls'): void {
    this.openDrawer = this.openDrawer === target ? 'none' : target;
    this.battlefieldDrawer.dataset.open = String(this.openDrawer === 'battlefield');
    this.stageDrawer.dataset.open = String(this.openDrawer === 'stage');
    this.controlsDrawer.dataset.open = String(this.openDrawer === 'controls');
    this.sidePanel.dataset.open = String(this.openDrawer !== 'none');
    if (this.openDrawer === 'battlefield') {
      this.sidePanelTitleEl.textContent = 'BATTLEFIELD';
    } else if (this.openDrawer === 'stage') {
      this.sidePanelTitleEl.textContent = 'STAGE SELECT';
    } else if (this.openDrawer === 'controls') {
      this.sidePanelTitleEl.textContent = 'CONTROLS';
    }
    this.syncNavActiveState();
    this.callbacks.onDrawerChange?.(this.openDrawer);
  }

  public closeDrawers(): void {
    if (this.openDrawer === 'none') {
      return;
    }
    this.openDrawer = 'none';
    this.battlefieldDrawer.dataset.open = 'false';
    this.stageDrawer.dataset.open = 'false';
    this.controlsDrawer.dataset.open = 'false';
    this.sidePanel.dataset.open = 'false';
    this.syncNavActiveState();
  }

  public setSettingsOpen(open: boolean): void {
    this.settingsOpen = open;
    if (open) {
      this.closeDrawers();
    }
    this.syncNavActiveState();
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
    const clamped = Math.min(36, Math.max(1, Math.floor(stage)));
    this.startStage = clamped;
    this.stageValueEl.textContent = clamped === 36 ? 'Stage 36 · Swamp' : `Stage ${clamped}`;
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
    this.bestStageValEl.textContent = `${progress.bestStage} / 36`;
    this.bestKillsValEl.textContent = String(progress.bestKills);
    this.bestWinsValEl.textContent = String(progress.victories);
    this.root.dataset.visible = 'true';
    this.playButton.focus();
  }

  public hide(): void {
    this.visible = false;
    this.settingsOpen = false;
    this.closeDrawers();
    this.syncNavActiveState();
    this.root.dataset.visible = 'false';
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public dispose(): void {
    this.root.remove();
  }
}
