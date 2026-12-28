export type SoundEffect =
  | 'punch'
  | 'melee'
  | 'bow'
  | 'pistol'
  | 'shotgun'
  | 'ar'
  | 'rpg'
  | 'explosion'
  | 'hit'
  | 'block'
  | 'player_hurt'
  | 'dash'
  | 'jump'
  | 'pickup_coin'
  | 'pickup_xp'
  | 'pickup_heal'
  | 'pickup_ammo'
  | 'chest_open'
  | 'stage_clear'
  | 'boss_spawn'
  | 'victory'
  | 'death';

interface AudioContextConstructor {
  new (): AudioContext;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

const EFFECT_THROTTLE_MS: Partial<Record<SoundEffect, number>> = {
  ar: 45,
  hit: 40,
  block: 50,
  pickup_coin: 45,
  pickup_xp: 45,
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled: boolean;
  private volume: number;
  private lastPlayed = new Map<SoundEffect, number>();
  private disposed = false;

  public constructor(enabled = true, volume = 0.7) {
    this.enabled = enabled;
    this.volume = clamp(Number.isFinite(volume) ? volume : 0.7, 0, 1);
  }

  public unlock(): void {
    if (this.disposed || !this.enabled) {
      return;
    }
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore browser autoplay policy rejection
      });
    }
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(volume: number): void {
    this.volume = clamp(Number.isFinite(volume) ? volume : this.volume, 0, 1);
  }

  public getVolume(): number {
    return this.volume;
  }

  public play(effect: SoundEffect): void {
    if (this.disposed || !this.enabled || this.volume <= 0.001) {
      return;
    }
    const nowMs = Date.now();
    const minGap = EFFECT_THROTTLE_MS[effect] ?? 35;
    const prev = this.lastPlayed.get(effect) ?? 0;
    if (nowMs - prev < minGap) {
      return;
    }
    this.lastPlayed.set(effect, nowMs);

    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore suspended resume error
      });
    }

    const t = ctx.currentTime;
    const v = this.volume;

    switch (effect) {
      case 'punch':
        this.playTone(ctx, t, 'triangle', 170, 70, 0.09, 0.24 * v);
        break;
      case 'melee':
        this.playNoise(ctx, t, 1400, 0.09, 0.14 * v);
        this.playTone(ctx, t, 'sawtooth', 320, 140, 0.11, 0.12 * v);
        break;
      case 'bow':
        this.playTone(ctx, t, 'triangle', 460, 190, 0.11, 0.2 * v);
        break;
      case 'pistol':
        this.playNoise(ctx, t, 1900, 0.08, 0.22 * v);
        this.playTone(ctx, t, 'square', 240, 80, 0.07, 0.14 * v);
        break;
      case 'shotgun':
        this.playNoise(ctx, t, 900, 0.18, 0.34 * v);
        this.playTone(ctx, t, 'sawtooth', 140, 48, 0.16, 0.22 * v);
        break;
      case 'ar':
        this.playNoise(ctx, t, 2200, 0.06, 0.18 * v);
        this.playTone(ctx, t, 'square', 280, 100, 0.05, 0.1 * v);
        break;
      case 'rpg':
        this.playNoise(ctx, t, 520, 0.28, 0.26 * v);
        this.playTone(ctx, t, 'sawtooth', 180, 75, 0.26, 0.18 * v);
        break;
      case 'explosion':
        this.playNoise(ctx, t, 380, 0.38, 0.36 * v);
        this.playTone(ctx, t, 'sine', 110, 32, 0.34, 0.3 * v);
        break;
      case 'hit':
        this.playTone(ctx, t, 'triangle', 260, 120, 0.06, 0.16 * v);
        break;
      case 'block':
        this.playTone(ctx, t, 'square', 680, 520, 0.08, 0.12 * v);
        break;
      case 'player_hurt':
        this.playTone(ctx, t, 'sawtooth', 190, 68, 0.16, 0.24 * v);
        break;
      case 'dash':
        this.playNoise(ctx, t, 1200, 0.12, 0.14 * v);
        break;
      case 'jump':
        this.playTone(ctx, t, 'sine', 220, 390, 0.11, 0.14 * v);
        break;
      case 'pickup_coin':
        this.playTone(ctx, t, 'sine', 880, 1220, 0.09, 0.14 * v);
        break;
      case 'pickup_xp':
        this.playTone(ctx, t, 'triangle', 620, 940, 0.1, 0.14 * v);
        break;
      case 'pickup_heal':
        this.playTone(ctx, t, 'sine', 440, 660, 0.12, 0.16 * v);
        this.playTone(ctx, t + 0.09, 'sine', 660, 880, 0.15, 0.16 * v);
        break;
      case 'pickup_ammo':
        this.playTone(ctx, t, 'square', 340, 480, 0.07, 0.1 * v);
        break;
      case 'chest_open':
        this.playTone(ctx, t, 'triangle', 420, 630, 0.12, 0.18 * v);
        this.playTone(ctx, t + 0.1, 'triangle', 630, 960, 0.2, 0.2 * v);
        break;
      case 'stage_clear':
        this.playTone(ctx, t, 'triangle', 440, 440, 0.12, 0.18 * v);
        this.playTone(ctx, t + 0.11, 'triangle', 554, 554, 0.12, 0.18 * v);
        this.playTone(ctx, t + 0.22, 'triangle', 660, 880, 0.28, 0.2 * v);
        break;
      case 'boss_spawn':
        this.playTone(ctx, t, 'sawtooth', 120, 56, 0.45, 0.24 * v);
        break;
      case 'victory':
        this.playTone(ctx, t, 'triangle', 523, 523, 0.14, 0.2 * v);
        this.playTone(ctx, t + 0.13, 'triangle', 659, 659, 0.14, 0.2 * v);
        this.playTone(ctx, t + 0.26, 'triangle', 784, 784, 0.16, 0.2 * v);
        this.playTone(ctx, t + 0.42, 'triangle', 1046, 1046, 0.4, 0.22 * v);
        break;
      case 'death':
        this.playTone(ctx, t, 'sawtooth', 260, 92, 0.42, 0.22 * v);
        break;
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lastPlayed.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {
        // Ignore close errors
      });
      this.ctx = null;
      this.noiseBuffer = null;
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    const w = window as unknown as {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    try {
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playTone(
    ctx: AudioContext,
    startTime: number,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    peakGain: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playNoise(
    ctx: AudioContext,
    startTime: number,
    cutoffHz: number,
    duration: number,
    peakGain: number,
  ): void {
    if (!this.noiseBuffer) {
      const sampleRate = ctx.sampleRate || 44100;
      const length = Math.floor(sampleRate * 0.45);
      const buffer = ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, peakGain), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(startTime);
    source.stop(startTime + duration + 0.02);
  }
}
