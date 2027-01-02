import {
  DEFAULT_GRAPHICS_SETTINGS,
  DEFAULT_RESOLUTION_PRESET,
  type GameSettings,
  type GraphicsSettings,
  type ResolutionPreset,
} from '../systems/storage';
import { createFiligreeDivider, createScenicNavButton } from './filigree';

export type PauseMode = 'pause' | 'settings_only';
export type SettingsTabId = 'graphics' | 'display' | 'audio';

export interface PauseOverlayCallbacks {
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
  onBackFromSettings: () => void;
  onSettingsChange: (next: GameSettings) => void;
  onGraphicsChange?: (next: GraphicsSettings) => void;
  onResolutionChange?: (next: ResolutionPreset) => void;
  onUiHover?: () => void;
  onUiClick?: () => void;
}

export class PauseOverlay {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly pauseActionsEl: HTMLDivElement;
  private readonly pauseDividerEl: HTMLDivElement;
  private readonly settingsBackEl: HTMLDivElement;
  private readonly resumeButton: HTMLButtonElement;
  private readonly backButton: HTMLButtonElement;
  private readonly tabButtons = new Map<SettingsTabId, HTMLButtonElement>();
  private readonly tabPanels = new Map<SettingsTabId, HTMLDivElement>();
  private activeTab: SettingsTabId = 'graphics';

  private readonly shadowsInput: HTMLInputElement;
  private readonly bloomInput: HTMLInputElement;
  private readonly ssaoInput: HTMLInputElement;
  private readonly volumetricsInput: HTMLInputElement;
  private readonly reflectionsInput: HTMLInputElement;
  private readonly motionBlurInput: HTMLInputElement;
  private readonly colorGradeInput: HTMLInputElement;
  private readonly shakeInput: HTMLInputElement;
  private readonly soundInput: HTMLInputElement;
  private readonly volumeInput: HTMLInputElement;
  private readonly volumeValueEl: HTMLSpanElement;
  private readonly presetButtons = new Map<'low' | 'balanced' | 'high', HTMLButtonElement>();
  private readonly resolutionButtons = new Map<ResolutionPreset, HTMLButtonElement>();
  private syncPresetHighlightFn: () => void = (): void => {};
  private syncResolutionHighlightFn: () => void = (): void => {};

  private currentSettings: GameSettings = {
    shadows: true,
    bloom: true,
    screenShake: true,
    sound: true,
    volume: 0.7,
  };
  private currentGraphics: GraphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
  private currentResolution: ResolutionPreset = DEFAULT_RESOLUTION_PRESET;
  private mode: PauseMode = 'pause';
  private visible = false;

  public constructor(container: HTMLElement, callbacks: PauseOverlayCallbacks) {
    this.root = document.createElement('section');
    this.root.id = 'pause-screen';
    this.root.className = 'pause-screen scenic-fullscreen-overlay';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Pause and settings');

    const vignette = document.createElement('div');
    vignette.className = 'scenic-overlay-vignette';
    vignette.setAttribute('aria-hidden', 'true');

    const stage = document.createElement('div');
    stage.className = 'scenic-overlay-center scenic-settings-stage';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'menu-scenic-title-wrap';
    this.titleEl = document.createElement('h1');
    this.titleEl.className = 'scenic-overlay-title';
    this.titleEl.textContent = 'PAUSED';
    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'menu-scenic-subtitle';
    this.subtitleEl.textContent = 'Graphics & Audio';
    titleWrap.append(this.titleEl, this.subtitleEl);

    const topFiligree = createFiligreeDivider('top', 'gold');

    // Borderless scenic pause actions row (shown in 'pause' mode)
    this.pauseActionsEl = document.createElement('div');
    this.pauseActionsEl.className = 'scenic-pause-actions';

    this.resumeButton = createScenicNavButton('RESUME', {
      id: 'pause-resume-button',
      primary: true,
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        callbacks.onResume();
      },
    });

    const restartButton = createScenicNavButton('RESTART RUN', {
      id: 'pause-restart-button',
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        callbacks.onRestart();
      },
    });

    const menuButton = createScenicNavButton('MAIN MENU', {
      id: 'pause-menu-button',
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        callbacks.onMainMenu();
      },
    });

    this.pauseActionsEl.append(this.resumeButton, restartButton, menuButton);

    this.pauseDividerEl = document.createElement('div');
    this.pauseDividerEl.className = 'scenic-hairline-divider';

    // Tab bar for organized settings (Graphics | Display | Audio)
    const tabBar = document.createElement('div');
    tabBar.className = 'settings-tab-bar';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', 'Settings categories');

    const TAB_SPECS: ReadonlyArray<{ id: SettingsTabId; label: string }> = [
      { id: 'graphics', label: 'GRAPHICS' },
      { id: 'display', label: 'DISPLAY' },
      { id: 'audio', label: 'AUDIO' },
    ];

    const graphicsPanel = document.createElement('div');
    graphicsPanel.id = 'settings-panel-graphics';
    graphicsPanel.className = 'settings-tab-panel';
    graphicsPanel.setAttribute('role', 'tabpanel');
    graphicsPanel.dataset.active = 'true';

    const displayPanel = document.createElement('div');
    displayPanel.id = 'settings-panel-display';
    displayPanel.className = 'settings-tab-panel';
    displayPanel.setAttribute('role', 'tabpanel');
    displayPanel.dataset.active = 'false';

    const audioPanel = document.createElement('div');
    audioPanel.id = 'settings-panel-audio';
    audioPanel.className = 'settings-tab-panel';
    audioPanel.setAttribute('role', 'tabpanel');
    audioPanel.dataset.active = 'false';

    this.tabPanels.set('graphics', graphicsPanel);
    this.tabPanels.set('display', displayPanel);
    this.tabPanels.set('audio', audioPanel);

    for (const tab of TAB_SPECS) {
      const tBtn = document.createElement('button');
      tBtn.type = 'button';
      tBtn.id = `settings-tab-${tab.id}`;
      tBtn.className = 'settings-tab-btn';
      tBtn.setAttribute('role', 'tab');
      tBtn.setAttribute('aria-controls', `settings-panel-${tab.id}`);
      tBtn.dataset.active = tab.id === this.activeTab ? 'true' : 'false';
      tBtn.setAttribute('aria-selected', tab.id === this.activeTab ? 'true' : 'false');
      tBtn.textContent = tab.label;
      tBtn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
      tBtn.addEventListener('click', () => {
        callbacks.onUiClick?.();
        this.setActiveTab(tab.id);
      });
      this.tabButtons.set(tab.id, tBtn);
      tabBar.append(tBtn);
    }

    // One-click quality presets strip inside Graphics tab (LOW / BALANCED / HIGH)
    const presetBar = document.createElement('div');
    presetBar.className = 'scenic-preset-bar';
    presetBar.setAttribute('role', 'group');
    presetBar.setAttribute('aria-label', 'Graphics quality preset');
    const presetLabel = document.createElement('span');
    presetLabel.className = 'scenic-preset-label';
    presetLabel.textContent = 'QUALITY';
    presetBar.append(presetLabel);

    const PRESETS: Record<
      'low' | 'balanced' | 'high',
      { label: string; shadows: boolean; bloom: boolean; gfx: GraphicsSettings }
    > = {
      low: {
        label: 'LOW',
        shadows: false,
        bloom: false,
        gfx: { ssao: false, volumetrics: false, planarReflections: false, motionBlur: false, colorGrade: true },
      },
      balanced: {
        label: 'BALANCED',
        shadows: true,
        bloom: false,
        gfx: { ssao: true, volumetrics: false, planarReflections: false, motionBlur: false, colorGrade: true },
      },
      high: {
        label: 'HIGH',
        shadows: true,
        bloom: true,
        gfx: { ssao: true, volumetrics: true, planarReflections: true, motionBlur: true, colorGrade: true },
      },
    };

    const syncPresetHighlight = (): void => {
      for (const [key, btn] of this.presetButtons) {
        const p = PRESETS[key];
        const matches =
          this.shadowsInput.checked === p.shadows &&
          this.bloomInput.checked === p.bloom &&
          this.ssaoInput.checked === p.gfx.ssao &&
          this.volumetricsInput.checked === p.gfx.volumetrics &&
          this.reflectionsInput.checked === p.gfx.planarReflections &&
          this.motionBlurInput.checked === p.gfx.motionBlur &&
          this.colorGradeInput.checked === p.gfx.colorGrade;
        btn.dataset.active = matches ? 'true' : 'false';
      }
    };
    this.syncPresetHighlightFn = syncPresetHighlight;

    for (const key of ['low', 'balanced', 'high'] as const) {
      const p = PRESETS[key];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `preset-${key}`;
      btn.className = 'menu-preset-btn scenic-quality-btn';
      btn.textContent = p.label;
      btn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
      btn.addEventListener('click', () => {
        callbacks.onUiClick?.();
        this.shadowsInput.checked = p.shadows;
        this.bloomInput.checked = p.bloom;
        this.ssaoInput.checked = p.gfx.ssao;
        this.volumetricsInput.checked = p.gfx.volumetrics;
        this.reflectionsInput.checked = p.gfx.planarReflections;
        this.motionBlurInput.checked = p.gfx.motionBlur;
        this.colorGradeInput.checked = p.gfx.colorGrade;
        emit();
        emitGraphics();
        syncPresetHighlight();
      });
      this.presetButtons.set(key, btn);
      presetBar.append(btn);
    }

    const graphicsGrid = document.createElement('div');
    graphicsGrid.className = 'settings-grid scenic-settings-grid';

    const displayGrid = document.createElement('div');
    displayGrid.className = 'settings-grid scenic-settings-grid settings-grid-single';

    const audioGrid = document.createElement('div');
    audioGrid.className = 'settings-grid scenic-settings-grid settings-grid-single';

    const emit = (): void => {
      const next: GameSettings = {
        shadows: this.shadowsInput.checked,
        bloom: this.bloomInput.checked,
        screenShake: this.shakeInput.checked,
        sound: this.soundInput.checked,
        volume: Number(this.volumeInput.value) / 100,
      };
      this.currentSettings = next;
      this.volumeValueEl.textContent = `${Math.round(next.volume * 100)}%`;
      syncPresetHighlight();
      callbacks.onSettingsChange(next);
    };

    const emitGraphics = (): void => {
      const nextGfx: GraphicsSettings = {
        ssao: this.ssaoInput.checked,
        volumetrics: this.volumetricsInput.checked,
        planarReflections: this.reflectionsInput.checked,
        motionBlur: this.motionBlurInput.checked,
        colorGrade: this.colorGradeInput.checked,
      };
      this.currentGraphics = nextGfx;
      syncPresetHighlight();
      callbacks.onGraphicsChange?.(nextGfx);
    };

    const addToggleRow = (
      targetGrid: HTMLElement,
      id: string,
      labelText: string,
      onChange: () => void,
    ): HTMLInputElement => {
      const row = document.createElement('label');
      row.className = 'setting-row scenic-setting-row';
      row.htmlFor = id;
      const text = document.createElement('span');
      text.className = 'setting-label';
      text.textContent = labelText;

      const switchWrap = document.createElement('span');
      switchWrap.className = 'ui-switch';
      const input = document.createElement('input');
      input.id = id;
      input.type = 'checkbox';
      input.className = 'ui-switch-input';
      input.addEventListener('change', () => {
        callbacks.onUiClick?.();
        onChange();
      });
      const track = document.createElement('span');
      track.className = 'ui-switch-track';
      const thumb = document.createElement('span');
      thumb.className = 'ui-switch-thumb';
      track.append(thumb);
      switchWrap.append(input, track);

      row.append(text, switchWrap);
      row.addEventListener('mouseenter', () => callbacks.onUiHover?.());
      targetGrid.append(row);
      return input;
    };

    // Graphics tab toggles
    this.shadowsInput = addToggleRow(graphicsGrid, 'setting-shadows', 'Soft Shadows', emit);
    this.bloomInput = addToggleRow(graphicsGrid, 'setting-bloom', 'Emissive Bloom', emit);
    this.ssaoInput = addToggleRow(graphicsGrid, 'setting-ssao', 'Ambient Occlusion', emitGraphics);
    this.volumetricsInput = addToggleRow(graphicsGrid, 'setting-volumetrics', 'Volumetric Light', emitGraphics);
    this.reflectionsInput = addToggleRow(graphicsGrid, 'setting-reflections', 'Planar Reflections', emitGraphics);
    this.motionBlurInput = addToggleRow(graphicsGrid, 'setting-motion-blur', 'Motion Blur', emitGraphics);
    this.colorGradeInput = addToggleRow(graphicsGrid, 'setting-color-grade', 'Color Grading', emitGraphics);
    graphicsPanel.append(presetBar, graphicsGrid);

    // Display tab controls
    const resolutionRow = document.createElement('div');
    resolutionRow.className = 'setting-row scenic-setting-row setting-resolution-row';
    resolutionRow.setAttribute('role', 'group');
    resolutionRow.setAttribute('aria-label', 'Render resolution');
    const resolutionLabel = document.createElement('span');
    resolutionLabel.className = 'setting-label';
    resolutionLabel.textContent = 'Resolution';
    const resolutionWrap = document.createElement('div');
    resolutionWrap.className = 'setting-resolution-options';

    const RESOLUTION_OPTIONS: ReadonlyArray<{ id: ResolutionPreset; label: string }> = [
      { id: '540p', label: '540P' },
      { id: '720p', label: '720P' },
      { id: '1080p', label: '1080P' },
      { id: 'native', label: 'NATIVE' },
    ];

    const syncResolutionHighlight = (): void => {
      for (const [key, btn] of this.resolutionButtons) {
        const active = key === this.currentResolution;
        btn.dataset.active = active ? 'true' : 'false';
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    };
    this.syncResolutionHighlightFn = syncResolutionHighlight;

    for (const opt of RESOLUTION_OPTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `setting-resolution-${opt.id}`;
      btn.className = 'menu-preset-btn scenic-resolution-btn';
      btn.textContent = opt.label;
      btn.dataset.active = opt.id === this.currentResolution ? 'true' : 'false';
      btn.setAttribute('aria-pressed', opt.id === this.currentResolution ? 'true' : 'false');
      btn.addEventListener('mouseenter', () => callbacks.onUiHover?.());
      btn.addEventListener('click', () => {
        callbacks.onUiClick?.();
        this.currentResolution = opt.id;
        syncResolutionHighlight();
        callbacks.onResolutionChange?.(opt.id);
      });
      this.resolutionButtons.set(opt.id, btn);
      resolutionWrap.append(btn);
    }
    resolutionRow.append(resolutionLabel, resolutionWrap);
    displayGrid.append(resolutionRow);
    this.shakeInput = addToggleRow(displayGrid, 'setting-shake', 'Screen Shake', emit);
    displayPanel.append(displayGrid);

    // Audio tab controls
    this.soundInput = addToggleRow(audioGrid, 'setting-sound', 'Sound Effects', emit);
    const volumeRow = document.createElement('label');
    volumeRow.className = 'setting-row scenic-setting-row setting-volume-row';
    volumeRow.htmlFor = 'setting-volume';
    const volumeLabel = document.createElement('span');
    volumeLabel.className = 'setting-label';
    volumeLabel.textContent = 'Master Volume';
    const volumeWrap = document.createElement('div');
    volumeWrap.className = 'setting-volume-wrap';
    this.volumeInput = document.createElement('input');
    this.volumeInput.id = 'setting-volume';
    this.volumeInput.type = 'range';
    this.volumeInput.className = 'ui-slider';
    this.volumeInput.min = '0';
    this.volumeInput.max = '100';
    this.volumeInput.step = '5';
    this.volumeInput.addEventListener('input', emit);
    this.volumeValueEl = document.createElement('span');
    this.volumeValueEl.className = 'setting-volume-value';
    this.volumeValueEl.textContent = '70%';
    volumeWrap.append(this.volumeInput, this.volumeValueEl);
    volumeRow.append(volumeLabel, volumeWrap);
    audioGrid.append(volumeRow);
    audioPanel.append(audioGrid);

    const tabBody = document.createElement('div');
    tabBody.className = 'settings-tab-body';
    tabBody.append(graphicsPanel, displayPanel, audioPanel);

    const bottomFiligree = createFiligreeDivider('bottom', 'gold');

    this.settingsBackEl = document.createElement('div');
    this.settingsBackEl.className = 'scenic-settings-footer';
    this.backButton = createScenicNavButton('DONE', {
      id: 'settings-back-button',
      primary: true,
      onHover: () => callbacks.onUiHover?.(),
      onClick: () => {
        callbacks.onUiClick?.();
        callbacks.onBackFromSettings();
      },
    });
    this.settingsBackEl.append(this.backButton);

    stage.append(
      titleWrap,
      topFiligree,
      this.pauseActionsEl,
      this.pauseDividerEl,
      tabBar,
      tabBody,
      bottomFiligree,
      this.settingsBackEl,
    );
    this.root.append(vignette, stage);
    container.append(this.root);
  }

  public setActiveTab(tab: SettingsTabId): void {
    this.activeTab = tab;
    for (const [id, btn] of this.tabButtons) {
      const active = id === tab;
      btn.dataset.active = active ? 'true' : 'false';
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const [id, panel] of this.tabPanels) {
      panel.dataset.active = id === tab ? 'true' : 'false';
    }
  }

  public show(
    mode: PauseMode,
    settings: GameSettings,
    graphics?: GraphicsSettings,
    resolution?: ResolutionPreset,
  ): void {
    this.mode = mode;
    this.visible = true;
    this.currentSettings = { ...settings };
    if (graphics) {
      this.currentGraphics = { ...graphics };
    }
    if (resolution) {
      this.currentResolution = resolution;
    }
    this.shadowsInput.checked = settings.shadows;
    this.bloomInput.checked = settings.bloom;
    this.ssaoInput.checked = this.currentGraphics.ssao;
    this.volumetricsInput.checked = this.currentGraphics.volumetrics;
    this.reflectionsInput.checked = this.currentGraphics.planarReflections;
    this.motionBlurInput.checked = this.currentGraphics.motionBlur;
    this.colorGradeInput.checked = this.currentGraphics.colorGrade;
    this.shakeInput.checked = settings.screenShake;
    this.soundInput.checked = settings.sound;
    this.volumeInput.value = String(Math.round(settings.volume * 100));
    this.volumeValueEl.textContent = `${Math.round(settings.volume * 100)}%`;
    this.syncPresetHighlightFn();
    this.syncResolutionHighlightFn();

    if (mode === 'settings_only') {
      this.titleEl.textContent = 'SETTINGS';
      this.subtitleEl.textContent = 'Graphics & Audio';
      this.pauseActionsEl.style.display = 'none';
      this.pauseDividerEl.style.display = 'none';
      this.settingsBackEl.style.display = 'flex';
      this.root.dataset.visible = 'true';
      this.backButton.focus();
    } else {
      this.titleEl.textContent = 'PAUSED';
      this.subtitleEl.textContent = 'The Dusk Waits';
      this.pauseActionsEl.style.display = 'flex';
      this.pauseDividerEl.style.display = 'block';
      this.settingsBackEl.style.display = 'none';
      this.root.dataset.visible = 'true';
      this.resumeButton.focus();
    }
  }

  public hide(): void {
    this.visible = false;
    this.root.dataset.visible = 'false';
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public getMode(): PauseMode {
    return this.mode;
  }

  public getSettings(): GameSettings {
    return { ...this.currentSettings };
  }

  public getGraphicsSettings(): GraphicsSettings {
    return { ...this.currentGraphics };
  }

  public dispose(): void {
    this.root.remove();
  }
}
