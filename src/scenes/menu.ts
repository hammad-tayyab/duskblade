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
  onUiHover?: () => void;
  onUiClick?: () => void;
}

const MAP_OPTIONS: ReadonlyArray<{ id: MenuMapChoice; label: string; hint: string }> = [
  { id: 'campaign', label: 'Campaign', hint: 'Stages 1–35' },
  { id: 'urban', label: 'Urban Town', hint: 'Golden Boulevard' },
  { id: 'countryside', label: 'Countryside', hint: 'Mill & Pond' },
  { id: 'snow', label: 'Snowy Mts', hint: 'Glacier Outpost' },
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

function createFiligreeDivider(position: 'top' | 'bottom'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 360 22');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('menu-filigree', `menu-filigree-${position}`);

  const paths = [
    // Symmetrical hairline branches
    'M 12 11 L 154 11 M 206 11 L 348 11',
    // Center botanical diamond emblem
    'M 180 3 L 188 11 L 180 19 L 172 11 Z',
    // Inner leaf flourishes flanking diamond
    'M 164 11 C 158 6, 152 6, 146 11 C 152 16, 158 16, 164 11',
    'M 196 11 C 202 6, 208 6, 214 11 C 208 16, 202 16, 196 11',
    // Outer finial tips
    'M 12 11 L 20 7 M 12 11 L 20 15 M 348 11 L 340 7 M 348 11 L 340 15',
    // Tiny vertical sprig accent
    'M 180 1 L 180 3 M 180 19 L 180 21',
  ];
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.25');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
  }
  const coreDot = document.createElementNS(ns, 'circle');
  coreDot.setAttribute('cx', '180');
  coreDot.setAttribute('cy', '11');
  coreDot.setAttribute('r', '2.1');
  coreDot.setAttribute('fill', 'currentColor');
  svg.append(coreDot);

  return svg;
}

export class MainMenuOverlay {
  private readonly root: HTMLElement;
  private readonly bestStatTextEl: HTMLSpanElement;
  private readonly biomeCaptionEl: HTMLSpanElement;
  private readonly playButton: HTMLButtonElement;
  private readonly mapButtons = new Map<MenuMapChoice, HTMLButtonElement>();
  private readonly stageValueEl: HTMLSpanElement;
  private readonly presetButtons = new Map<number, HTMLButtonElement>();
  private readonly battlefieldDrawer: HTMLDivElement;
  private readonly stageDrawer: HTMLDivElement;
  private readonly controlsDrawer: HTMLDivElement;
  private selectedMap: MenuMapChoice = 'campaign';
  private startStage = 1;
  private openDrawer: 'none' | 'battlefield' | 'stage' | 'controls' = 'none';
  private visible = false;

  public constructor(container: HTMLElement, callbacks: MainMenuCallbacks) {
    this.root = document.createElement('section');
    this.root.id = 'main-menu';
    this.root.className = 'main-menu main-menu-scenic';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Duskblade main menu');

    // Atmospheric vignette framing layer (Everpath silhouette feel, clear sunlit center)
    const vignette = document.createElement('div');
    vignette.className = 'menu-vignette';
    vignette.setAttribute('aria-hidden', 'true');

    // Floating centered scenic composition (Treetopians + Everpath inspired)
    const center = document.createElement('div');
    center.className = 'menu-scenic-center';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'menu-scenic-title-wrap';
    const title = document.createElement('h1');
    title.className = 'menu-scenic-title';
    title.textContent = 'DUSKBLADE';
    const subtitle = document.createElement('p');
    subtitle.className = 'menu-scenic-subtitle';
    subtitle.textContent = '35 Stages · 3 Biomes · 8 Forged Weapons';
    titleWrap.append(title, subtitle);

    const topFiligree = createFiligreeDivider('top');

    // Minimalist centered uppercase text menu list
    const nav = document.createElement('nav');
    nav.className = 'menu-scenic-nav';
    nav.setAttribute('aria-label', 'Main menu actions');

    const attachAudio = (btn: HTMLButtonElement): void => {
      btn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
      btn.addEventListener('click', () => callbacks.onUiClick?.());
    };

    const makeNavItem = (label: string, id?: string, isPrimary = false): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      if (id) btn.id = id;
      btn.className = isPrimary ? 'menu-nav-item menu-nav-primary' : 'menu-nav-item';
      const diamondL = document.createElement('span');
      diamondL.className = 'menu-nav-diamond';
      diamondL.setAttribute('aria-hidden', 'true');
      diamondL.textContent = '◆';
      const text = document.createElement('span');
      text.className = 'menu-nav-label';
      text.textContent = label;
      const diamondR = document.createElement('span');
      diamondR.className = 'menu-nav-diamond';
      diamondR.setAttribute('aria-hidden', 'true');
      diamondR.textContent = '◆';
      btn.append(diamondL, text, diamondR);
      attachAudio(btn);
      return btn;
    };

    this.playButton = makeNavItem('NEW RUN', 'menu-play-button', true);
    this.playButton.addEventListener('click', () => {
      callbacks.onPlay({
        mapChoice: this.selectedMap,
        startStage: this.startStage,
      });
    });

    const battlefieldBtn = makeNavItem('BATTLEFIELD');
    battlefieldBtn.addEventListener('click', () => {
      this.toggleDrawer('battlefield');
    });

    const stageBtn = makeNavItem('STAGE SELECT');
    stageBtn.addEventListener('click', () => {
      this.toggleDrawer('stage');
    });

    const settingsButton = makeNavItem('SETTINGS', 'menu-settings-button');
    settingsButton.addEventListener('click', () => {
      callbacks.onOpenSettings();
    });

    const controlsBtn = makeNavItem('CONTROLS');
    controlsBtn.addEventListener('click', () => {
      this.toggleDrawer('controls');
    });

    nav.append(this.playButton, battlefieldBtn, stageBtn, settingsButton, controlsBtn);

    const bottomFiligree = createFiligreeDivider('bottom');

    // Expandable floating translucent drawer panels beneath filigree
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

      btn.append(iconWrap, textWrap);
      attachAudio(btn);
      btn.addEventListener('click', () => {
        this.setSelectedMap(opt.id);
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
    decBtn.textContent = '−';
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
    incBtn.textContent = '+';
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
      pBtn.textContent = s % 5 === 0 ? `${s} ★` : String(s);
      pBtn.title = s % 5 === 0 ? `Boss stage ${s}` : `Stage ${s}`;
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

    center.append(
      titleWrap,
      topFiligree,
      nav,
      bottomFiligree,
      this.battlefieldDrawer,
      this.stageDrawer,
      this.controlsDrawer,
    );

    // Subtle bottom corner chrome (record left, active realm right)
    const bestPill = document.createElement('div');
    bestPill.id = 'menu-best-stat';
    bestPill.className = 'menu-best-caption';
    bestPill.append(createSvgIcon('crown', 'ui-icon menu-best-icon'));
    this.bestStatTextEl = document.createElement('span');
    this.bestStatTextEl.textContent = 'Best Stage 0 / 35 · 0 Kills';
    bestPill.append(this.bestStatTextEl);

    const biomeFooter = document.createElement('div');
    biomeFooter.className = 'menu-biome-caption';
    this.biomeCaptionEl = document.createElement('span');
    this.biomeCaptionEl.textContent = 'Campaign · Golden Hour Vista';
    biomeFooter.append(this.biomeCaptionEl);

    this.root.append(vignette, center, bestPill, biomeFooter);
    container.append(this.root);
  }

  private toggleDrawer(target: 'battlefield' | 'stage' | 'controls'): void {
    this.openDrawer = this.openDrawer === target ? 'none' : target;
    this.battlefieldDrawer.dataset.open = String(this.openDrawer === 'battlefield');
    this.stageDrawer.dataset.open = String(this.openDrawer === 'stage');
    this.controlsDrawer.dataset.open = String(this.openDrawer === 'controls');
  }

  public setSelectedMap(choice: MenuMapChoice): void {
    this.selectedMap = choice;
    for (const [id, btn] of this.mapButtons) {
      const selected = id === choice;
      btn.dataset.selected = selected ? 'true' : 'false';
      btn.setAttribute('aria-checked', selected ? 'true' : 'false');
    }
    const found = MAP_OPTIONS.find((m) => m.id === choice);
    this.biomeCaptionEl.textContent = found
      ? `${found.label} · ${found.hint}`
      : 'Campaign · Stages 1–35';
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
