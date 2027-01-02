import type { AudioHandle } from './meme-audio';

export type MusicMode = 'none' | 'menu' | 'gameplay';
export type ActiveMusicMode = Exclude<MusicMode, 'none'>;

export interface MusicTrackSpec {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly gain?: number;
}

export interface BackgroundMusicOptions {
  enabled?: boolean;
  volume?: number;
  baseUrl?: string;
  rng?: () => number;
  createAudio?: (url: string) => AudioHandle;
  menuTracks?: readonly MusicTrackSpec[];
  gameplayTracks?: readonly MusicTrackSpec[];
}

export const MENU_MUSIC_BASE_GAIN = 0.36;
export const GAMEPLAY_MUSIC_BASE_GAIN = 0.3;
export const MUSIC_MIN_DUCK_MULTIPLIER = 0.15;

/**
 * Verified vocal-free instrumental tracks for the Main Menu (RDR2 & Kingdom Come: Deliverance).
 * Played in an equal shuffled cycle so every track plays once before repeating.
 */
export const MENU_MUSIC_TRACKS: readonly MusicTrackSpec[] = [
  {
    id: 'menu-rdr2-a-new-future-imagined',
    title: 'Red Dead Redemption 2 — A New Future Imagined',
    path: 'audio/music/menu/rdr2-a-new-future-imagined.mp3',
    gain: 1.0,
  },
  {
    id: 'menu-rdr2-at-rest',
    title: 'Red Dead Redemption 2 — At Rest',
    path: 'audio/music/menu/rdr2-at-rest.mp3',
    gain: 1.0,
  },
  {
    id: 'menu-kcd-people-of-the-land',
    title: 'Kingdom Come: Deliverance — People of the Land',
    path: 'audio/music/menu/kcd-people-of-the-land.mp3',
    gain: 0.95,
  },
  {
    id: 'menu-kcd2-tavern',
    title: 'Kingdom Come: Deliverance II — Tavern',
    path: 'audio/music/menu/kcd2-tavern.mp3',
    gain: 0.85,
  },
];

/**
 * Instrumental gameplay background loop tracks.
 * Drop vocal-free MP3s into public/audio/music/gameplay/ and uncomment the matching entries:
 *
 *  {
 *    id: 'play-quetta-ka-pathan',
 *    title: 'Quetta Ka Pathan (Instrumental)',
 *    path: 'audio/music/gameplay/quetta-ka-pathan-instrumental.mp3',
 *    gain: 1.0,
 *  },
 *  {
 *    id: 'play-bhaag-dk-bose',
 *    title: 'Bhaag D.K. Bose (Instrumental)',
 *    path: 'audio/music/gameplay/bhaag-dk-bose-instrumental.mp3',
 *    gain: 1.0,
 *  },
 *  {
 *    id: 'play-monster-peacemaker',
 *    title: 'Reckless Love — Monster (Instrumental)',
 *    path: 'audio/music/gameplay/monster-peacemaker-instrumental.mp3',
 *    gain: 1.0,
 *  },
 *  {
 *    id: 'play-monster-skillet',
 *    title: 'Skillet — Monster (Instrumental)',
 *    path: 'audio/music/gameplay/monster-skillet-instrumental.mp3',
 *    gain: 1.0,
 *  },
 */
export const GAMEPLAY_MUSIC_TRACKS: readonly MusicTrackSpec[] = [];

interface ActiveMusicPlayback {
  readonly mode: ActiveMusicMode;
  readonly track: MusicTrackSpec;
  readonly audio: AudioHandle;
  readonly onEnded: () => void;
  readonly onError: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

/**
 * Ducks gameplay background music smoothly as Coffin Dance rises in volume at low HP (< 15),
 * and fully silences BGM at death (coffinVolume >= 1).
 */
export function computeMusicDuckMultiplier(coffinVolume: number): number {
  if (!Number.isFinite(coffinVolume) || coffinVolume <= 0) {
    return 1.0;
  }
  if (coffinVolume >= 1) {
    return 0;
  }
  return clamp(1 - coffinVolume * 2.0, MUSIC_MIN_DUCK_MULTIPLIER, 1.0);
}

/**
 * Fisher-Yates shuffled cycle bag ensuring every track plays equally once before repeating,
 * without repeating the last-played track immediately across cycle boundaries.
 */
export function buildShuffledTrackBag(
  tracks: readonly MusicTrackSpec[],
  lastId: string | null,
  rng: () => number,
): MusicTrackSpec[] {
  const bag = [...tracks];
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(clamp(rng(), 0, 0.999999) * (i + 1));
    const tmp = bag[i];
    bag[i] = bag[j];
    bag[j] = tmp;
  }
  if (bag.length > 1 && lastId !== null && bag[bag.length - 1].id === lastId) {
    const swapIdx = Math.floor(clamp(rng(), 0, 0.999999) * (bag.length - 1));
    const tmp = bag[bag.length - 1];
    bag[bag.length - 1] = bag[swapIdx];
    bag[swapIdx] = tmp;
  }
  return bag;
}

function defaultCreateAudio(url: string): AudioHandle | null {
  if (typeof Audio === 'undefined') {
    return null;
  }
  const el = new Audio(url);
  el.preload = 'metadata';
  return el as unknown as AudioHandle;
}

export class BackgroundMusicSystem {
  private readonly baseUrl: string;
  private readonly rng: () => number;
  private readonly createAudioFn: (url: string) => AudioHandle | null;
  private readonly playlists: Readonly<Record<ActiveMusicMode, readonly MusicTrackSpec[]>>;

  private enabled: boolean;
  private volume: number;
  private paused = false;
  private disposed = false;

  private mode: MusicMode = 'none';
  private active: ActiveMusicPlayback | null = null;
  private isPlayingAudio = false;
  private awaitingUnlock = false;
  private consecutiveErrors = 0;

  private fadeLevel = 1.0;
  private duckMultiplier = 1.0;
  private targetDuckMultiplier = 1.0;

  private readonly shuffleBags = new Map<ActiveMusicMode, MusicTrackSpec[]>();
  private readonly lastTrackByMode = new Map<ActiveMusicMode, string>();
  private readonly cachedAudio = new Map<string, AudioHandle>();

  public constructor(options?: BackgroundMusicOptions) {
    this.enabled = options?.enabled ?? true;
    this.volume = clamp(
      Number.isFinite(options?.volume) ? (options?.volume as number) : 0.7,
      0,
      1,
    );
    const rawBase = options?.baseUrl ?? '/';
    this.baseUrl = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
    this.rng = options?.rng ?? Math.random;
    this.createAudioFn = options?.createAudio ?? defaultCreateAudio;
    this.playlists = {
      menu: options?.menuTracks ?? MENU_MUSIC_TRACKS,
      gameplay: options?.gameplayTracks ?? GAMEPLAY_MUSIC_TRACKS,
    };
  }

  public unlock(): void {
    if (this.disposed || !this.enabled || this.paused || this.mode === 'none') {
      return;
    }
    if (this.active && !this.isPlayingAudio) {
      this.awaitingUnlock = false;
      this.startPlaybackHandle(this.active);
      return;
    }
    if (!this.active || this.awaitingUnlock) {
      this.awaitingUnlock = false;
      this.startNextTrackForMode(this.mode);
    }
  }

  public setMode(mode: MusicMode): void {
    if (this.disposed) {
      return;
    }
    if (this.mode === mode) {
      if (mode !== 'none' && this.enabled && !this.paused && !this.active) {
        this.startNextTrackForMode(mode);
      }
      return;
    }
    this.mode = mode;
    this.consecutiveErrors = 0;
    this.stopCurrentPlayback(true);

    if (mode === 'none') {
      this.awaitingUnlock = false;
      return;
    }
    if (mode === 'menu') {
      this.targetDuckMultiplier = 1.0;
      this.duckMultiplier = 1.0;
    }
    if (this.enabled && !this.paused) {
      this.startNextTrackForMode(mode);
    }
  }

  public setEnabled(enabled: boolean): void {
    if (this.disposed || this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    if (!enabled) {
      this.pauseCurrentAudio();
      this.applyVolume();
      return;
    }
    if (!this.paused && this.mode !== 'none') {
      if (this.active) {
        this.applyVolume();
        this.startPlaybackHandle(this.active);
      } else {
        this.startNextTrackForMode(this.mode);
      }
    }
  }

  public setVolume(volume: number): void {
    this.volume = clamp(Number.isFinite(volume) ? volume : this.volume, 0, 1);
    this.applyVolume();
  }

  public setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) {
      return;
    }
    this.paused = paused;
    if (paused) {
      this.pauseCurrentAudio();
      return;
    }
    if (this.enabled && this.mode !== 'none') {
      if (this.active) {
        this.applyVolume();
        this.startPlaybackHandle(this.active);
      } else {
        this.startNextTrackForMode(this.mode);
      }
    }
  }

  public setCoffinDuck(coffinVolume: number, immediate = false): void {
    if (this.mode !== 'gameplay') {
      this.targetDuckMultiplier = 1.0;
      if (immediate) {
        this.duckMultiplier = 1.0;
        this.applyVolume();
      }
      return;
    }
    this.targetDuckMultiplier = computeMusicDuckMultiplier(coffinVolume);
    if (immediate) {
      this.duckMultiplier = this.targetDuckMultiplier;
      this.applyVolume();
    }
  }

  public update(dt: number): void {
    if (this.disposed || this.paused || !this.enabled || !this.active) {
      return;
    }
    const stepDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0.001, 0.25);
    let dirty = false;

    if (this.fadeLevel < 1.0) {
      const fadeAlpha = 1 - Math.exp(-3.5 * stepDt);
      this.fadeLevel += (1.0 - this.fadeLevel) * fadeAlpha;
      if (1.0 - this.fadeLevel < 0.005) {
        this.fadeLevel = 1.0;
      }
      dirty = true;
    }

    const duckTarget = this.mode === 'gameplay' ? this.targetDuckMultiplier : 1.0;
    if (Math.abs(duckTarget - this.duckMultiplier) > 0.002) {
      const duckAlpha = 1 - Math.exp(-6.0 * stepDt);
      this.duckMultiplier += (duckTarget - this.duckMultiplier) * duckAlpha;
      if (Math.abs(duckTarget - this.duckMultiplier) < 0.003) {
        this.duckMultiplier = duckTarget;
      }
      dirty = true;
    }

    if (dirty) {
      this.applyVolume();
    }
  }

  public getMode(): MusicMode {
    return this.mode;
  }

  public getCurrentTrackId(): string | null {
    return this.active?.track.id ?? null;
  }

  public getCurrentTrackTitle(): string | null {
    return this.active?.track.title ?? null;
  }

  public isPlaying(): boolean {
    return this.isPlayingAudio && this.active !== null && !this.paused && this.enabled;
  }

  public getEffectiveVolume(): number {
    if (!this.enabled || !this.active) {
      return 0;
    }
    const modeBase =
      this.active.mode === 'menu' ? MENU_MUSIC_BASE_GAIN : GAMEPLAY_MUSIC_BASE_GAIN;
    const trackGain = this.active.track.gain ?? 1.0;
    const duck = this.active.mode === 'gameplay' ? this.duckMultiplier : 1.0;
    return clamp(modeBase * trackGain * this.volume * this.fadeLevel * duck, 0, 1);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.mode = 'none';
    this.stopCurrentPlayback(true);
    this.cachedAudio.clear();
    this.shuffleBags.clear();
    this.lastTrackByMode.clear();
  }

  private drawNextTrack(mode: ActiveMusicMode): MusicTrackSpec | null {
    const pool = this.playlists[mode];
    if (pool.length === 0) {
      return null;
    }
    if (pool.length === 1) {
      return pool[0];
    }
    let bag = this.shuffleBags.get(mode);
    if (!bag || bag.length === 0) {
      bag = buildShuffledTrackBag(pool, this.lastTrackByMode.get(mode) ?? null, this.rng);
      this.shuffleBags.set(mode, bag);
    }
    return bag.pop() ?? null;
  }

  private startNextTrackForMode(mode: ActiveMusicMode): void {
    if (this.disposed || this.mode !== mode) {
      return;
    }
    const pool = this.playlists[mode];
    if (pool.length === 0) {
      return;
    }
    const track = this.drawNextTrack(mode);
    if (!track) {
      return;
    }
    const audio = this.acquireAudio(track.path);
    if (!audio) {
      return;
    }

    this.stopCurrentPlayback(true);
    this.lastTrackByMode.set(mode, track.id);
    this.fadeLevel = 0.15;

    // Loop natively when only one track is configured; otherwise auto-advance on ended
    audio.loop = pool.length === 1;
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore seek errors before metadata loads
    }

    const playback: ActiveMusicPlayback = {
      mode,
      track,
      audio,
      onEnded: () => {
        if (this.active !== playback) {
          return;
        }
        this.consecutiveErrors = 0;
        this.isPlayingAudio = false;
        this.stopCurrentPlayback(true);
        if (!this.disposed && this.enabled && !this.paused && this.mode === mode) {
          this.startNextTrackForMode(mode);
        }
      },
      onError: () => {
        if (this.active !== playback) {
          return;
        }
        this.isPlayingAudio = false;
        this.stopCurrentPlayback(true);
        this.consecutiveErrors += 1;
        // Stop retrying if every track in this playlist errored consecutively
        if (
          !this.disposed &&
          this.enabled &&
          !this.paused &&
          this.mode === mode &&
          this.consecutiveErrors < pool.length
        ) {
          this.startNextTrackForMode(mode);
        }
      },
    };

    audio.addEventListener('ended', playback.onEnded);
    audio.addEventListener('error', playback.onError);
    this.active = playback;
    this.applyVolume();
    this.startPlaybackHandle(playback);
  }

  private startPlaybackHandle(playback: ActiveMusicPlayback): void {
    if (this.disposed || !this.enabled || this.paused || this.active !== playback) {
      return;
    }
    this.isPlayingAudio = true;
    try {
      const result = playback.audio.play();
      if (result && typeof (result as Promise<void>).then === 'function') {
        (result as Promise<void>)
          .then(() => {
            if (this.active === playback) {
              this.consecutiveErrors = 0;
              this.awaitingUnlock = false;
            }
          })
          .catch(() => {
            if (this.active === playback) {
              this.isPlayingAudio = false;
              this.awaitingUnlock = true;
            }
          });
      } else {
        this.consecutiveErrors = 0;
        this.awaitingUnlock = false;
      }
    } catch {
      if (this.active === playback) {
        this.isPlayingAudio = false;
        this.awaitingUnlock = true;
      }
    }
  }

  private pauseCurrentAudio(): void {
    this.isPlayingAudio = false;
    if (!this.active) {
      return;
    }
    try {
      this.active.audio.pause();
    } catch {
      // Ignore pause errors
    }
  }

  private stopCurrentPlayback(resetTime: boolean): void {
    this.isPlayingAudio = false;
    const prev = this.active;
    this.active = null;
    if (!prev) {
      return;
    }
    prev.audio.removeEventListener('ended', prev.onEnded);
    prev.audio.removeEventListener('error', prev.onError);
    try {
      prev.audio.pause();
      if (resetTime) {
        prev.audio.currentTime = 0;
      }
    } catch {
      // Ignore stop errors
    }
  }

  private applyVolume(): void {
    if (!this.active) {
      return;
    }
    this.active.audio.volume = this.getEffectiveVolume();
  }

  private acquireAudio(relativePath: string): AudioHandle | null {
    const cached = this.cachedAudio.get(relativePath);
    if (cached) {
      return cached;
    }
    const normalized = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
    const url = `${this.baseUrl}${normalized}`;
    try {
      const fresh = this.createAudioFn(url);
      if (fresh) {
        this.cachedAudio.set(relativePath, fresh);
      }
      return fresh;
    } catch {
      return null;
    }
  }
}
