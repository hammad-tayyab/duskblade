import { DEFAULT_GRAPHICS_SETTINGS, type GameSettings, type GraphicsSettings } from '../systems/storage';
import { createSvgIcon } from './icons';

export type PauseMode = 'pause' | 'settings_only';

export interface PauseOverlayCallbacks {
  onResume: () => void;
  onRestart: () => void;
  onMainMenu: () => void;
  onBackFromSettings: () => void;
  onSettingsChange: (next: GameSettings) => void;
  onGraphicsChange?: (next: GraphicsSettings) => void;
}

export class PauseOverlay {
  private readonly root: HTMLElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly pauseActionsEl: HTMLDivElement;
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
    this.root.className = 'pause-screen';
    this.root.dataset.visible = 'false';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Pause and settings');

    const card = document.createElement('div');
    card.className = 'pause-card';

    const titleHeader = document.createElement('div');
    titleHeader.className = 'modal-title-row';
    titleHeader.append(createSvgIcon('settings', 'ui-icon modal-crest-icon'));
    this.titleEl = document.createElement('h1');
    this.titleEl.className = 'pause-title';
    this.titleEl.textContent = 'Paused';
    titleHeader.append(this.titleEl);

    const rule = document.createElement('div');
    rule.className = 'menu-rule';

    this.pauseActionsEl = document.createElement('div');
    this.pauseActionsEl.className = 'pause-actions';

    this.resumeButton = document.createElement('button');
    this.resumeButton.id = 'pause-resume-button';
    this.resumeButton.type = 'button';
    this.resumeButton.className = 'menu-play-btn';
    this.resumeButton.append(createSvgIcon('play', 'ui-icon btn-icon'));
    const resumeLbl = document.createElement('span');
    resumeLbl.textContent = 'Resume';
    this.resumeButton.append(resumeLbl);
    this.resumeButton.addEventListener('click', () => {
      callbacks.onResume();
    });

    const restartButton = document.createElement('button');
    restartButton.id = 'pause-restart-button';
    restartButton.type = 'button';
    restartButton.className = 'menu-secondary-btn';
    restartButton.textContent = 'Restart Run';
    restartButton.addEventListener('click', () => {
      callbacks.onRestart();
    });

    const menuButton = document.createElement('button');
    menuButton.id = 'pause-menu-button';
    menuButton.type = 'button';
    menuButton.className = 'menu-secondary-btn';
    menuButton.textContent = 'Main Menu';
    menuButton.addEventListener('click', () => {
      callbacks.onMainMenu();
    });

    this.pauseActionsEl.append(this.resumeButton, restartButton, menuButton);

    const settingsGrid = document.createElement('div');
    settingsGrid.className = 'settings-grid';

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
      callbacks.onGraphicsChange?.(nextGfx);
    };

    const addToggleRow = (
      id: string,
      labelText: string,
      onChange: () => void,
    ): HTMLInputElement => {
      const row = document.createElement('label');
      row.className = 'setting-row';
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
      input.addEventListener('change', onChange);
      const track = document.createElement('span');
      track.className = 'ui-switch-track';
      const thumb = document.createElement('span');
      thumb.className = 'ui-switch-thumb';
      track.append(thumb);
      switchWrap.append(input, track);

      row.append(text, switchWrap);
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
    volumeRow.className = 'setting-row setting-volume-row';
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

    this.settingsBackEl = document.createElement('div');
    this.settingsBackEl.className = 'pause-actions';
    this.backButton = document.createElement('button');
    this.backButton.id = 'settings-back-button';
    this.backButton.type = 'button';
    this.backButton.className = 'menu-play-btn';
    this.backButton.textContent = 'Done';
    this.backButton.addEventListener('click', () => {
      callbacks.onBackFromSettings();
    });
    this.settingsBackEl.append(this.backButton);

    card.append(titleHeader, rule, this.pauseActionsEl, settingsGrid, this.settingsBackEl);
    this.root.append(card);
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

    if (mode === 'settings_only') {
      this.titleEl.textContent = 'Settings';
      this.pauseActionsEl.style.display = 'none';
      this.settingsBackEl.style.display = 'flex';
      this.root.dataset.visible = 'true';
      this.backButton.focus();
    } else {
      this.titleEl.textContent = 'Paused';
      this.pauseActionsEl.style.display = 'flex';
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
