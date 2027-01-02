export interface GameSettings {
  shadows: boolean;
  bloom: boolean;
  screenShake: boolean;
  sound: boolean;
  volume: number;
}

export interface SavedProgress {
  bestStage: number;
  bestKills: number;
  victories: number;
  settings: GameSettings;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const STORAGE_KEY = 'lowpoly-roguelite:v1';

export const DEFAULT_SETTINGS: GameSettings = {
  shadows: true,
  bloom: false,
  screenShake: true,
  sound: true,
  volume: 0.7,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeSettings(raw: unknown): GameSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const vol = typeof obj.volume === 'number' && Number.isFinite(obj.volume) ? obj.volume : DEFAULT_SETTINGS.volume;
  return {
    shadows: typeof obj.shadows === 'boolean' ? obj.shadows : DEFAULT_SETTINGS.shadows,
    bloom: typeof obj.bloom === 'boolean' ? obj.bloom : DEFAULT_SETTINGS.bloom,
    screenShake: typeof obj.screenShake === 'boolean' ? obj.screenShake : DEFAULT_SETTINGS.screenShake,
    sound: typeof obj.sound === 'boolean' ? obj.sound : DEFAULT_SETTINGS.sound,
    volume: clamp(vol, 0, 1),
  };
}

function defaultProgress(): SavedProgress {
  return {
    bestStage: 0,
    bestKills: 0,
    victories: 0,
    settings: { ...DEFAULT_SETTINGS },
  };
}

function persistProgress(progress: SavedProgress, storage: StorageLike | null): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore quota or restricted-storage failures silently
  }
}

export function loadSaveData(storage?: StorageLike | null): SavedProgress {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  if (!target) {
    return defaultProgress();
  }
  try {
    const raw = target.getItem(STORAGE_KEY);
    if (!raw) {
      return defaultProgress();
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return defaultProgress();
    }
    const obj = parsed as Record<string, unknown>;
    const bestStage =
      typeof obj.bestStage === 'number' && Number.isFinite(obj.bestStage)
        ? clamp(Math.floor(obj.bestStage), 0, 35)
        : 0;
    const bestKills =
      typeof obj.bestKills === 'number' && Number.isFinite(obj.bestKills)
        ? Math.max(0, Math.floor(obj.bestKills))
        : 0;
    const victories =
      typeof obj.victories === 'number' && Number.isFinite(obj.victories)
        ? Math.max(0, Math.floor(obj.victories))
        : 0;
    return {
      bestStage,
      bestKills,
      victories,
      settings: sanitizeSettings(obj.settings),
    };
  } catch {
    return defaultProgress();
  }
}

export function saveSettings(
  settings: GameSettings,
  storage?: StorageLike | null,
): SavedProgress {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  const current = loadSaveData(target);
  const next: SavedProgress = {
    ...current,
    settings: sanitizeSettings(settings),
  };
  persistProgress(next, target);
  return next;
}

export function recordRunProgress(
  stage: number,
  kills: number,
  victory: boolean,
  storage?: StorageLike | null,
): SavedProgress {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  const current = loadSaveData(target);
  const safeStage = Number.isFinite(stage) ? clamp(Math.floor(stage), 1, 35) : 1;
  const safeKills = Number.isFinite(kills) ? Math.max(0, Math.floor(kills)) : 0;
  const next: SavedProgress = {
    bestStage: Math.max(current.bestStage, safeStage),
    bestKills: Math.max(current.bestKills, safeKills),
    victories: current.victories + (victory ? 1 : 0),
    settings: current.settings,
  };
  persistProgress(next, target);
  return next;
}

export interface GraphicsSettings {
  ssao: boolean;
  volumetrics: boolean;
  motionBlur: boolean;
  colorGrade: boolean;
  planarReflections: boolean;
}

export const GRAPHICS_STORAGE_KEY = 'duskblade-graphics:v1';

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  ssao: true,
  volumetrics: false,
  motionBlur: false,
  colorGrade: true,
  planarReflections: false,
};

function sanitizeGraphicsSettings(raw: unknown): GraphicsSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    ssao: typeof obj.ssao === 'boolean' ? obj.ssao : DEFAULT_GRAPHICS_SETTINGS.ssao,
    volumetrics:
      typeof obj.volumetrics === 'boolean'
        ? obj.volumetrics
        : DEFAULT_GRAPHICS_SETTINGS.volumetrics,
    motionBlur:
      typeof obj.motionBlur === 'boolean'
        ? obj.motionBlur
        : DEFAULT_GRAPHICS_SETTINGS.motionBlur,
    colorGrade:
      typeof obj.colorGrade === 'boolean'
        ? obj.colorGrade
        : DEFAULT_GRAPHICS_SETTINGS.colorGrade,
    planarReflections:
      typeof obj.planarReflections === 'boolean'
        ? obj.planarReflections
        : DEFAULT_GRAPHICS_SETTINGS.planarReflections,
  };
}

export function loadGraphicsSettings(storage?: StorageLike | null): GraphicsSettings {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  if (!target) {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
  try {
    const raw = target.getItem(GRAPHICS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_GRAPHICS_SETTINGS };
    }
    return sanitizeGraphicsSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
}

export function saveGraphicsSettings(
  graphics: GraphicsSettings,
  storage?: StorageLike | null,
): GraphicsSettings {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  const clean = sanitizeGraphicsSettings(graphics);
  if (target) {
    try {
      target.setItem(GRAPHICS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore quota or restricted-storage failures silently
    }
  }
  return clean;
}

export type ResolutionPreset = '540p' | '720p' | '1080p' | 'native';

export const RESOLUTION_STORAGE_KEY = 'duskblade-resolution:v1';

export const DEFAULT_RESOLUTION_PRESET: ResolutionPreset = 'native';

const VALID_RESOLUTION_PRESETS = new Set<ResolutionPreset>(['540p', '720p', '1080p', 'native']);

function sanitizeResolutionPreset(raw: unknown): ResolutionPreset {
  if (typeof raw === 'string' && VALID_RESOLUTION_PRESETS.has(raw as ResolutionPreset)) {
    return raw as ResolutionPreset;
  }
  return DEFAULT_RESOLUTION_PRESET;
}

export function loadResolutionPreset(storage?: StorageLike | null): ResolutionPreset {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  if (!target) {
    return DEFAULT_RESOLUTION_PRESET;
  }
  try {
    const raw = target.getItem(RESOLUTION_STORAGE_KEY);
    return sanitizeResolutionPreset(raw);
  } catch {
    return DEFAULT_RESOLUTION_PRESET;
  }
}

export function saveResolutionPreset(
  preset: ResolutionPreset,
  storage?: StorageLike | null,
): ResolutionPreset {
  const target = storage === undefined ? resolveDefaultStorage() : storage;
  const clean = sanitizeResolutionPreset(preset);
  if (target) {
    try {
      target.setItem(RESOLUTION_STORAGE_KEY, clean);
    } catch {
      // Ignore quota or restricted-storage failures silently
    }
  }
  return clean;
}

export function computeResolutionPixelRatio(
  preset: ResolutionPreset,
  viewportHeight: number,
  devicePixelRatio: number,
): number {
  const safeH = Math.max(1, viewportHeight);
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  switch (preset) {
    case '540p':
      return clamp(540 / safeH, 0.35, 2.0);
    case '720p':
      return clamp(720 / safeH, 0.35, 2.0);
    case '1080p':
      return clamp(1080 / safeH, 0.35, 2.5);
    case 'native':
    default:
      return clamp(safeDpr, 0.5, 1.5);
  }
}
