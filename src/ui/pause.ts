import { DEFAULT_GRAPHICS_SETTINGS, type GameSettings, type GraphicsSettings } from '../systems/storage';
import { createFiligreeDivider, createScenicNavButton } from './filigree';

export type PauseMode = 'pause' | 'settings_only';

export interface PauseOverlayCallbacks {
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
  onBackFromSettings: () => void;
  onSettingsChange: (next: GameSettings) => void;
  onGraphicsChange?: (next: GraphicsSettings) => void;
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
  private syncPresetHighlightFn: () => void = (): void => {};

  private currentSettings: GameSettings = {
    shadows: true,
    bloom: true,
    screenShake: true,
    sound: true,
    volume: 0.7,
  };
  private currentGraphics: GraphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS };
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

    // One-click borderless quality presets strip (LOW / BALANCED / HIGH)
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
        bloom: true,
        gfx: { ssao: false, volumetrics: true, planarReflections: false, motionBlur: false, colorGrade: true },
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

    // Borderless 2-column hairline settings grid matching the start screen
    const settingsGrid = document.createElement('div');
    settingsGrid.className = 'settings-grid scenic-settings-grid';

    const settingsHeading = document.createElement('h2');
    settingsHeading.className = 'settings-heading';
    settingsHeading.textContent = 'Graphics & Audio';
    settingsGrid.append(settingsHeading);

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
      settingsGrid.append(row);
      return input;
    };

    this.shadowsInput = addToggleRow('setting-shadows', 'Soft Shadows', emit);
    this.bloomInput = addToggleRow('setting-bloom', 'Emissive Bloom', emit);
    this.ssaoInput = addToggleRow('setting-ssao', 'Ambient Occlusion', emitGraphics);
    this.volumetricsInput = addToggleRow('setting-volumetrics', 'Volumetric Light & Fog', emitGraphics);
    this.reflectionsInput = addToggleRow('setting-reflections', 'Planar Reflections', emitGraphics);
    this.motionBlurInput = addToggleRow('setting-motion-blur', 'Motion Blur', emitGraphics);
    this.colorGradeInput = addToggleRow('setting-color-grade', 'Color Grading', emitGraphics);
    this.shakeInput = addToggleRow('setting-shake', 'Screen Shake', emit);
    this.soundInput = addToggleRow('setting-sound', 'Sound Effects', emit);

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
    settingsGrid.append(volumeRow);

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
      presetBar,
      settingsGrid,
      bottomFiligree,
      this.settingsBackEl,
    );
    this.root.append(vignette, stage);
    container.append(this.root);
  }

  public show(
    mode: PauseMode,
    settings: GameSettings,
    graphics?: GraphicsSettings,
  ): void {
    this.mode = mode;
    this.visible = true;
    this.currentSettings = { ...settings };
    if (graphics) {
      this.currentGraphics = { ...graphics };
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
