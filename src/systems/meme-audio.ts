export type MemeChannel = 'coffin' | 'damage' | 'attack' | 'death' | 'victory';
export type OneShotMemeChannel = Exclude<MemeChannel, 'coffin'>;

export interface MemeClipSpec {
  readonly id: string;
  readonly path: string;
  readonly maxDurationSec?: number;
  readonly gain?: number;
}

export interface AudioHandle {
  loop: boolean;
  volume: number;
  currentTime: number;
  readonly paused: boolean;
  readonly ended: boolean;
  preload: string;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: 'ended' | 'error', listener: () => void): void;
  removeEventListener(type: 'ended' | 'error', listener: () => void): void;
}

export interface MemeAudioOptions {
  enabled?: boolean;
  volume?: number;
  baseUrl?: string;
  rng?: () => number;
  createAudio?: (url: string) => AudioHandle;
}

export const COFFIN_LOW_HP_THRESHOLD = 15;
export const COFFIN_LOW_HP_MIN_VOLUME = 0.05;
export const COFFIN_LOW_HP_MAX_VOLUME = 0.4;
export const COFFIN_DEATH_VOLUME = 1.0;

export const DAMAGE_MEME_CHANCE = 0.3;
export const ATTACK_MEME_CHANCE = 0.3;

export const COFFIN_SONG_CLIP: MemeClipSpec = {
  id: 'coffin-dance',
  path: 'audio/memes/coffin-dance.mp3',
  gain: 1.0,
};

export const DEATH_MEME_CLIPS: readonly MemeClipSpec[] = [
  {
    id: 'death-khatam',
    path: 'audio/memes/death-khatam.mp3',
    gain: 1.0,
  },
];

export const DAMAGE_MEME_CLIPS: readonly MemeClipSpec[] = [
  // Getting-hit / damaged memes (all selected equally via shuffled cycle bag)
  { id: 'dmg-sparrow-ouch', path: 'audio/memes/dmg-sparrow-ouch.mp3', gain: 0.95 },
  { id: 'dmg-mkb-aag', path: 'audio/memes/dmg-mkb-aag.mp3', gain: 0.95 },
  { id: 'dmg-abey-saale', path: 'audio/memes/dmg-abey-saale.mp3', gain: 1.0 },
  { id: 'dmg-fahh', path: 'audio/memes/dmg-fahh.mp3', gain: 0.95 },
  {
    id: 'dmg-ale-le-le',
    path: 'audio/memes/dmg-ale-le-le.mp3',
    maxDurationSec: 4.5,
    gain: 0.95,
  },
  { id: 'dmg-are-baap-re', path: 'audio/memes/dmg-are-baap-re.mp3', gain: 1.0 },
  { id: 'dmg-aayein', path: 'audio/memes/dmg-aayein.mp3', gain: 1.0 },
  { id: 'dmg-hamko-maaro', path: 'audio/memes/dmg-hamko-maaro.mp3', gain: 1.0 },
  { id: 'dmg-iss-sajjan', path: 'audio/memes/dmg-iss-sajjan.mp3', gain: 1.0 },
  { id: 'dmg-maro-mujhe', path: 'audio/memes/dmg-maro-mujhe.mp3', gain: 0.95 },
  { id: 'dmg-gormint', path: 'audio/memes/dmg-gormint.mp4', gain: 1.0 },
  { id: 'dmg-gaddari', path: 'audio/memes/dmg-gaddari.mp3', gain: 0.9 },
  { id: 'dmg-he-prabhu', path: 'audio/memes/dmg-he-prabhu.mp3', gain: 1.0 },
  { id: 'dmg-tauba-tauba', path: 'audio/memes/dmg-tauba-tauba.mp3', gain: 1.0 },
  { id: 'dmg-kya-gunda', path: 'audio/memes/dmg-kya-gunda.mp3', gain: 1.0 },
  // Additional Pakistani & Indian getting-hit memes
  { id: 'dmg-kya-kar-raha', path: 'audio/memes/dmg-kya-kar-raha.mp3', gain: 1.0 },
  { id: 'dmg-peeche-dekho', path: 'audio/memes/dmg-peeche-dekho.mp3', gain: 0.95 },
  { id: 'dmg-oye-mummy', path: 'audio/memes/dmg-oye-mummy.mp3', gain: 1.0 },
  { id: 'dmg-kehna-kya', path: 'audio/memes/dmg-kehna-kya.mp3', gain: 1.0 },
  { id: 'dmg-topibaaz', path: 'audio/memes/dmg-topibaaz.mp3', gain: 1.0 },
  { id: 'dmg-kuch-bhi', path: 'audio/memes/dmg-kuch-bhi.mp3', gain: 1.0 },
  { id: 'dmg-dhoti', path: 'audio/memes/dmg-dhoti.mp3', gain: 1.0 },
  {
    id: 'dmg-bhai-kya-ho-raha',
    path: 'audio/memes/dmg-bhai-kya-ho-raha.mp3',
    maxDurationSec: 4.5,
    gain: 1.0,
  },
];

export const ATTACK_MEME_CLIPS: readonly MemeClipSpec[] = [
  { id: 'atk-ye-le', path: 'audio/memes/atk-ye-le.mp3', gain: 1.0 },
  { id: 'atk-maar-saale-ko', path: 'audio/memes/atk-maar-saale-ko.mp3', gain: 0.95 },
  {
    id: 'atk-ae-vedya',
    path: 'audio/memes/atk-ae-vedya.mp3',
    maxDurationSec: 6.5,
    gain: 0.95,
  },
  {
    id: 'atk-bhaag',
    path: 'audio/memes/atk-bhaag.mp4',
    maxDurationSec: 3.4,
    gain: 0.95,
  },
  { id: 'atk-dhat-teri-ki', path: 'audio/memes/atk-dhat-teri-ki.mp3', gain: 1.0 },
  { id: 'atk-chhoti-bachi', path: 'audio/memes/atk-chhoti-bachi.mp3', gain: 1.0 },
];

export const VICTORY_MEME_CLIPS: readonly MemeClipSpec[] = [
  { id: 'vic-maza-aaya', path: 'audio/memes/vic-maza-aaya.mp3', gain: 1.0 },
  { id: 'vic-systumm', path: 'audio/memes/vic-systumm.mp3', gain: 0.95 },
  {
    id: 'vic-apun-bhagwan',
    path: 'audio/memes/vic-apun-bhagwan.mp4',
    maxDurationSec: 3.9,
    gain: 0.95,
  },
  { id: 'vic-elvish-bhai', path: 'audio/memes/vic-elvish-bhai.mp3', gain: 0.95 },
];

export const MEME_CLIPS_BY_CHANNEL: Readonly<Record<OneShotMemeChannel, readonly MemeClipSpec[]>> = {
  damage: DAMAGE_MEME_CLIPS,
  attack: ATTACK_MEME_CLIPS,
  death: DEATH_MEME_CLIPS,
  victory: VICTORY_MEME_CLIPS,
};

interface ActivePlayback {
  readonly channel: OneShotMemeChannel;
  readonly clip: MemeClipSpec;
  readonly audio: AudioHandle;
  readonly onEnded: () => void;
  readonly onError: () => void;
  timerId: ReturnType<typeof setTimeout> | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

/**
 * Computes the logical Coffin Dance volume (0..1) before master volume scaling:
 * - Alive with HP >= 15: 0 (off)
 * - Alive with 0 < HP < 15: ramps smoothly from 5% (just below 15 HP) up to max 40% as HP approaches 0
 * - Dead (not alive or HP <= 0): 1.0 (100% full volume)
 */
export function computeCoffinTargetVolume(hp: number, alive: boolean): number {
  if (!alive || !Number.isFinite(hp) || hp <= 0) {
    return COFFIN_DEATH_VOLUME;
  }
  if (hp >= COFFIN_LOW_HP_THRESHOLD) {
    return 0;
  }
  const closenessToZero = clamp(
    (COFFIN_LOW_HP_THRESHOLD - hp) / COFFIN_LOW_HP_THRESHOLD,
    0,
    1,
  );
  return clamp(
    COFFIN_LOW_HP_MIN_VOLUME +
      (COFFIN_LOW_HP_MAX_VOLUME - COFFIN_LOW_HP_MIN_VOLUME) * closenessToZero,
    COFFIN_LOW_HP_MIN_VOLUME,
    COFFIN_LOW_HP_MAX_VOLUME,
  );
}

/**
 * Creates a freshly shuffled cycle of every clip so each clip plays exactly once
 * before the cycle restarts, avoiding an immediate repeat across cycle boundaries.
 */
export function buildShuffledBag(
  clips: readonly MemeClipSpec[],
  lastId: string | null,
  rng: () => number,
): MemeClipSpec[] {
  const bag = [...clips];
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(clamp(rng(), 0, 0.999999) * (i + 1));
    const tmp = bag[i];
    bag[i] = bag[j];
    bag[j] = tmp;
  }
  // Avoid repeating the exact clip that finished the previous cycle as the first item of the next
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
  el.preload = 'auto';
  return el as unknown as AudioHandle;
}

export class MemeAudioSystem {
  private readonly baseUrl: string;
  private readonly rng: () => number;
  private readonly createAudioFn: (url: string) => AudioHandle | null;

  private enabled: boolean;
  private volume: number;
  private paused = false;
  private disposed = false;

  private readonly activeChannels = new Map<OneShotMemeChannel, ActivePlayback>();
  private readonly lastClipByChannel = new Map<OneShotMemeChannel, string>();
  private readonly shuffleBags = new Map<OneShotMemeChannel, MemeClipSpec[]>();
  private readonly cachedAudio = new Map<string, AudioHandle>();

  private coffinAudio: AudioHandle | null = null;
  private coffinPlaying = false;
  private coffinLogicalVolume = 0;
  private coffinTargetVolume = 0;

  public constructor(options?: MemeAudioOptions) {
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
  }

  public unlock(): void {
    if (this.disposed) {
      return;
    }
    // Lazily prepare coffin song and death clip audio objects so playback starts instantly
    if (!this.coffinAudio) {
      const audio = this.createAudio(COFFIN_SONG_CLIP.path);
      if (audio) {
        audio.loop = true;
        audio.volume = 0;
        this.coffinAudio = audio;
      }
    }
    const deathClip = DEATH_MEME_CLIPS[0];
    if (deathClip && !this.cachedAudio.has(deathClip.path)) {
      const deathAudio = this.createAudio(deathClip.path);
      if (deathAudio) {
        this.cachedAudio.set(deathClip.path, deathAudio);
      }
    }
    if (this.enabled && !this.paused && this.coffinTargetVolume > 0.001 && !this.coffinPlaying) {
      this.ensureCoffinPlaying();
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pauseCoffin(false);
      this.stopAllOneShots();
      return;
    }
    this.syncVolumes();
    if (!this.paused && this.coffinTargetVolume > 0.001) {
      this.ensureCoffinPlaying();
    }
  }

  public setVolume(volume: number): void {
    this.volume = clamp(Number.isFinite(volume) ? volume : this.volume, 0, 1);
    this.syncVolumes();
  }

  public setPaused(paused: boolean): void {
    if (this.disposed || this.paused === paused) {
      return;
    }
    this.paused = paused;
    if (paused) {
      if (this.coffinAudio && this.coffinPlaying) {
        try {
          this.coffinAudio.pause();
        } catch {
          // Ignore pause error
        }
      }
      for (const active of this.activeChannels.values()) {
        try {
          active.audio.pause();
        } catch {
          // Ignore pause error
        }
      }
    } else if (this.enabled) {
      if (this.coffinAudio && this.coffinPlaying && this.coffinTargetVolume > 0.001) {
        this.safePlay(this.coffinAudio, () => {
          this.coffinPlaying = false;
        });
      }
      for (const active of this.activeChannels.values()) {
        if (!active.audio.ended) {
          this.safePlay(active.audio, () => {
            this.finishActivePlayback(active);
          });
        }
      }
    }
  }

  /**
   * Updates Coffin Dance volume & loop state from current player health.
   * - Below 15 HP (alive): ramps from 5% up to max 40% as HP approaches 0
   * - Dead: plays at full 100% volume
   * - At or above 15 HP (alive): fades out cleanly and stops
   */
  public updateHealth(hp: number, alive: boolean, dt = 0.016, immediate = false): void {
    if (this.disposed) {
      return;
    }
    const target = computeCoffinTargetVolume(hp, alive);
    this.coffinTargetVolume = target;

    if (!this.enabled || this.paused) {
      if (target <= 0) {
        this.coffinLogicalVolume = 0;
        this.pauseCoffin(true);
      }
      return;
    }

    if (target > 0) {
      if (immediate || !this.coffinPlaying || !alive) {
        this.coffinLogicalVolume = target;
      } else {
        const rate = 6.5;
        const alpha = 1 - Math.exp(-rate * Math.max(0.001, dt));
        this.coffinLogicalVolume += (target - this.coffinLogicalVolume) * alpha;
        if (Math.abs(target - this.coffinLogicalVolume) < 0.002) {
          this.coffinLogicalVolume = target;
        }
      }
      this.ensureCoffinPlaying();
      this.applyCoffinVolume();
    } else if (this.coffinPlaying || this.coffinLogicalVolume > 0) {
      if (immediate) {
        this.coffinLogicalVolume = 0;
      } else {
        const fadeRate = 4.5;
        const alpha = 1 - Math.exp(-fadeRate * Math.max(0.001, dt));
        this.coffinLogicalVolume += (0 - this.coffinLogicalVolume) * alpha;
      }
      if (this.coffinLogicalVolume <= 0.008) {
        this.coffinLogicalVolume = 0;
        this.pauseCoffin(true);
      } else {
        this.applyCoffinVolume();
      }
    }
  }

  /**
   * Called when the player takes non-lethal damage: 30% chance to play a damage meme.
   * Never overlaps another damage meme; allowed alongside attack/coffin/other types.
   */
  public onPlayerDamaged(): boolean {
    return this.tryPlayChannel('damage', DAMAGE_MEME_CHANCE);
  }

  /**
   * Called when the player lands a hit on an enemy or boss: 30% chance to play an attack meme.
   * Never overlaps another attack meme; allowed alongside damage/coffin/other types.
   */
  public onPlayerHitEnemy(): boolean {
    return this.tryPlayChannel('attack', ATTACK_MEME_CHANCE);
  }

  /**
   * Called when the player dies:
   * - Plays Coffin Dance at full 100% volume (looping on death screen)
   * - Plays death meme ("Khatam!") simultaneously (different channel type)
   */
  public onPlayerDeath(): void {
    if (this.disposed) {
      return;
    }
    this.stopChannel('victory');
    this.updateHealth(0, false, 0, true);
    this.tryPlayChannel('death', 1.0);
  }

  /**
   * Called on victories (stage clear / boss defeat / campaign victory):
   * Plays one of the victory memes without overlapping another victory meme.
   */
  public onVictory(stopCoffin = false): boolean {
    if (this.disposed) {
      return false;
    }
    if (stopCoffin) {
      this.coffinTargetVolume = 0;
      this.coffinLogicalVolume = 0;
      this.pauseCoffin(true);
    }
    return this.tryPlayChannel('victory', 1.0);
  }

  public stopAll(): void {
    this.coffinTargetVolume = 0;
    this.coffinLogicalVolume = 0;
    this.pauseCoffin(true);
    this.stopAllOneShots();
  }

  public isChannelPlaying(channel: MemeChannel): boolean {
    if (channel === 'coffin') {
      return this.coffinPlaying;
    }
    return this.activeChannels.has(channel);
  }

  public isCoffinPlaying(): boolean {
    return this.coffinPlaying;
  }

  public getCoffinVolume(): number {
    return this.coffinLogicalVolume;
  }

  public getActiveClipId(channel: MemeChannel): string | null {
    if (channel === 'coffin') {
      return this.coffinPlaying ? COFFIN_SONG_CLIP.id : null;
    }
    return this.activeChannels.get(channel)?.clip.id ?? null;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopAll();
    this.coffinAudio = null;
    this.cachedAudio.clear();
    this.lastClipByChannel.clear();
    this.shuffleBags.clear();
  }

  private drawNextClip(channel: OneShotMemeChannel): MemeClipSpec | null {
    const pool = MEME_CLIPS_BY_CHANNEL[channel];
    if (pool.length === 0) {
      return null;
    }
    let bag = this.shuffleBags.get(channel);
    if (!bag || bag.length === 0) {
      bag = buildShuffledBag(pool, this.lastClipByChannel.get(channel) ?? null, this.rng);
      this.shuffleBags.set(channel, bag);
    }
    return bag.pop() ?? null;
  }

  private tryPlayChannel(channel: OneShotMemeChannel, chance: number): boolean {
    if (this.disposed || !this.enabled || this.paused || this.volume <= 0.001) {
      return false;
    }
    // Enforce strict no-overlap invariant within the same meme channel type
    if (this.activeChannels.has(channel)) {
      return false;
    }
    if (chance < 1 && this.rng() >= chance) {
      return false;
    }

    const clip = this.drawNextClip(channel);
    if (!clip) {
      return false;
    }

    const audio = this.acquireAudio(clip.path);
    if (!audio) {
      return false;
    }

    this.lastClipByChannel.set(channel, clip.id);
    audio.loop = false;
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore seek error before metadata loads
    }
    audio.volume = clamp((clip.gain ?? 1.0) * this.volume, 0, 1);

    const playback: ActivePlayback = {
      channel,
      clip,
      audio,
      onEnded: () => {
        this.finishActivePlayback(playback);
      },
      onError: () => {
        this.finishActivePlayback(playback);
      },
      timerId: null,
    };

    audio.addEventListener('ended', playback.onEnded);
    audio.addEventListener('error', playback.onError);

    if (clip.maxDurationSec !== undefined && clip.maxDurationSec > 0) {
      playback.timerId = setTimeout(() => {
        this.finishActivePlayback(playback);
      }, Math.round(clip.maxDurationSec * 1000));
    }

    // Register channel synchronously before play() promise settles to prevent same-frame overlap
    this.activeChannels.set(channel, playback);
    this.safePlay(audio, () => {
      this.finishActivePlayback(playback);
    });
    return true;
  }

  private finishActivePlayback(playback: ActivePlayback): void {
    if (playback.timerId !== null) {
      clearTimeout(playback.timerId);
      playback.timerId = null;
    }
    playback.audio.removeEventListener('ended', playback.onEnded);
    playback.audio.removeEventListener('error', playback.onError);
    try {
      playback.audio.pause();
      playback.audio.currentTime = 0;
    } catch {
      // Ignore stop errors
    }
    if (this.activeChannels.get(playback.channel) === playback) {
      this.activeChannels.delete(playback.channel);
    }
  }

  private stopChannel(channel: OneShotMemeChannel): void {
    const active = this.activeChannels.get(channel);
    if (active) {
      this.finishActivePlayback(active);
    }
  }

  private stopAllOneShots(): void {
    for (const active of [...this.activeChannels.values()]) {
      this.finishActivePlayback(active);
    }
  }

  private ensureCoffinPlaying(): void {
    if (this.disposed || !this.enabled || this.paused) {
      return;
    }
    if (!this.coffinAudio) {
      const audio = this.createAudio(COFFIN_SONG_CLIP.path);
      if (!audio) {
        return;
      }
      audio.loop = true;
      this.coffinAudio = audio;
    }
    this.coffinAudio.loop = true;
    this.applyCoffinVolume();
    if (!this.coffinPlaying) {
      this.coffinPlaying = true;
      this.safePlay(this.coffinAudio, () => {
        this.coffinPlaying = false;
      });
    }
  }

  private pauseCoffin(resetTime: boolean): void {
    this.coffinPlaying = false;
    if (!this.coffinAudio) {
      return;
    }
    try {
      this.coffinAudio.pause();
      if (resetTime) {
        this.coffinAudio.currentTime = 0;
      }
    } catch {
      // Ignore pause errors
    }
  }

  private applyCoffinVolume(): void {
    if (!this.coffinAudio) {
      return;
    }
    const effective = this.enabled
      ? clamp(this.coffinLogicalVolume * (COFFIN_SONG_CLIP.gain ?? 1.0) * this.volume, 0, 1)
      : 0;
    this.coffinAudio.volume = effective;
  }

  private syncVolumes(): void {
    this.applyCoffinVolume();
    for (const active of this.activeChannels.values()) {
      active.audio.volume = this.enabled
        ? clamp((active.clip.gain ?? 1.0) * this.volume, 0, 1)
        : 0;
    }
  }

  private acquireAudio(relativePath: string): AudioHandle | null {
    const cached = this.cachedAudio.get(relativePath);
    if (cached) {
      // Never reuse an audio handle currently playing on another channel
      let inUse = false;
      for (const active of this.activeChannels.values()) {
        if (active.audio === cached) {
          inUse = true;
          break;
        }
      }
      if (!inUse) {
        return cached;
      }
    }
    const fresh = this.createAudio(relativePath);
    if (fresh && !cached) {
      this.cachedAudio.set(relativePath, fresh);
    }
    return fresh;
  }

  private createAudio(relativePath: string): AudioHandle | null {
    const normalized = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
    const url = `${this.baseUrl}${normalized}`;
    try {
      return this.createAudioFn(url);
    } catch {
      return null;
    }
  }

  private safePlay(audio: AudioHandle, onFailure: () => void): void {
    try {
      const result = audio.play();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {
          onFailure();
        });
      }
    } catch {
      onFailure();
    }
  }
}
