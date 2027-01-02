import type { MapMood } from '../render/sky';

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
  | 'footstep'
  | 'land'
  | 'pickup_coin'
  | 'pickup_xp'
  | 'pickup_heal'
  | 'pickup_ammo'
  | 'chest_open'
  | 'chest_spawn'
  | 'level_up'
  | 'stage_clear'
  | 'boss_spawn'
  | 'victory'
  | 'death'
  | 'ui_hover'
  | 'ui_click';

interface AudioContextConstructor {
  new (): AudioContext;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function jitter(amount = 0.06): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}

const EFFECT_THROTTLE_MS: Partial<Record<SoundEffect, number>> = {
  ar: 45,
  hit: 36,
  block: 50,
  footstep: 180,
  ui_hover: 70,
  pickup_coin: 45,
  pickup_xp: 45,
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetBus: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private ambientGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientMood: MapMood = 'urban';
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
    this.syncMasterAndAmbience();
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.syncMasterAndAmbience();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setVolume(volume: number): void {
    this.volume = clamp(Number.isFinite(volume) ? volume : this.volume, 0, 1);
    this.syncMasterAndAmbience();
  }

  public getVolume(): number {
    return this.volume;
  }

  public setBiomeMood(mood: MapMood): void {
    this.ambientMood = mood;
    if (this.ambientFilter && this.ctx) {
      const targetHz =
        mood === 'snow' ? 680 : mood === 'countryside' ? 420 : mood === 'swamp' ? 350 : 310;
      this.ambientFilter.frequency.setTargetAtTime(targetHz, this.ctx.currentTime, 0.45);
    }
  }

  public play(effect: SoundEffect): void {
    if (this.disposed || !this.enabled || this.volume <= 0.001) {
      return;
    }
    const nowMs = Date.now();
    const minGap = EFFECT_THROTTLE_MS[effect] ?? 32;
    const prev = this.lastPlayed.get(effect) ?? 0;
    if (nowMs - prev < minGap) {
      return;
    }
    this.lastPlayed.set(effect, nowMs);

    const ctx = this.ensureContext();
    if (!ctx || !this.dryBus) {
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore suspended resume error
      });
    }

    const t = ctx.currentTime;
    const j = jitter(0.065);

    switch (effect) {
      case 'punch':
        this.playTone(ctx, t, 'triangle', 180 * j, 62, 0.095, 0.28, 0.08);
        this.playNoise(ctx, t, 880 * j, 0.055, 0.12, 'bandpass', 0.08);
        break;
      case 'melee':
        // Layered steel whoosh + metallic ring edge
        this.playNoise(ctx, t, 1750 * j, 0.11, 0.16, 'bandpass', 0.22);
        this.playTone(ctx, t, 'sawtooth', 340 * j, 128, 0.12, 0.12, 0.18);
        this.playTone(ctx, t + 0.015, 'sine', 1640 * j, 1280, 0.09, 0.04, 0.35);
        break;
      case 'bow':
        this.playTone(ctx, t, 'triangle', 520 * j, 165, 0.13, 0.22, 0.22);
        this.playNoise(ctx, t, 3200 * j, 0.075, 0.09, 'highpass', 0.15);
        break;
      case 'pistol':
        this.playNoise(ctx, t, 2200 * j, 0.09, 0.25, 'lowpass', 0.28);
        this.playTone(ctx, t, 'square', 260 * j, 66, 0.075, 0.15, 0.14);
        break;
      case 'shotgun':
        this.playNoise(ctx, t, 980 * j, 0.22, 0.38, 'lowpass', 0.34);
        this.playTone(ctx, t, 'sawtooth', 150 * j, 40, 0.19, 0.26, 0.26);
        break;
      case 'ar':
        this.playNoise(ctx, t, 2500 * j, 0.065, 0.2, 'lowpass', 0.18);
        this.playTone(ctx, t, 'square', 290 * j, 92, 0.052, 0.11, 0.12);
        break;
      case 'rpg':
        this.playNoise(ctx, t, 540 * j, 0.34, 0.28, 'bandpass', 0.28);
        this.playTone(ctx, t, 'sawtooth', 190 * j, 68, 0.28, 0.2, 0.22);
        break;
      case 'explosion':
        this.playNoise(ctx, t, 420, 0.48, 0.42, 'lowpass', 0.48);
        this.playTone(ctx, t, 'sine', 124, 28, 0.44, 0.38, 0.3);
        this.playNoise(ctx, t + 0.06, 1400, 0.24, 0.14, 'bandpass', 0.35);
        break;
      case 'hit':
        this.playTone(ctx, t, 'triangle', 275 * j, 108, 0.068, 0.19, 0.12);
        this.playNoise(ctx, t, 1400 * j, 0.04, 0.09, 'bandpass', 0.08);
        break;
      case 'block':
        // Dual inharmonic metallic clang
        this.playTone(ctx, t, 'square', 720 * j, 540, 0.11, 0.12, 0.36);
        this.playTone(ctx, t, 'triangle', 1480 * j, 1180, 0.14, 0.08, 0.4);
        break;
      case 'player_hurt':
        this.playTone(ctx, t, 'sawtooth', 195 * j, 64, 0.18, 0.26, 0.18);
        this.playNoise(ctx, t, 640, 0.11, 0.12, 'lowpass', 0.1);
        break;
      case 'dash':
        this.playNoise(ctx, t, 1450 * j, 0.14, 0.16, 'bandpass', 0.24);
        this.playTone(ctx, t, 'sine', 340, 140, 0.12, 0.06, 0.18);
        break;
      case 'jump':
        this.playTone(ctx, t, 'sine', 210 * j, 410, 0.12, 0.15, 0.14);
        this.playNoise(ctx, t, 1100, 0.06, 0.06, 'bandpass', 0.1);
        break;
      case 'footstep': {
        const hz = this.ambientMood === 'snow' ? 1600 : this.ambientMood === 'countryside' ? 620 : 880;
        this.playNoise(ctx, t, hz * j, 0.045, 0.065, 'bandpass', 0.06);
        this.playTone(ctx, t, 'triangle', 115 * j, 58, 0.035, 0.04, 0.02);
        break;
      }
      case 'land':
        this.playNoise(ctx, t, 460 * j, 0.095, 0.13, 'lowpass', 0.12);
        this.playTone(ctx, t, 'sine', 120 * j, 44, 0.09, 0.14, 0.08);
        break;
      case 'pickup_coin':
        this.playTone(ctx, t, 'sine', 920 * j, 1320, 0.11, 0.15, 0.3);
        this.playTone(ctx, t + 0.05, 'triangle', 1380 * j, 1760, 0.12, 0.08, 0.36);
        break;
      case 'pickup_xp':
        this.playTone(ctx, t, 'triangle', 640 * j, 980, 0.12, 0.14, 0.32);
        break;
      case 'pickup_heal':
        this.playTone(ctx, t, 'sine', 440, 660, 0.14, 0.16, 0.35);
        this.playTone(ctx, t + 0.09, 'sine', 660, 880, 0.2, 0.16, 0.42);
        break;
      case 'pickup_ammo':
        this.playTone(ctx, t, 'square', 360 * j, 510, 0.075, 0.11, 0.16);
        break;
      case 'chest_spawn':
        this.playTone(ctx, t, 'triangle', 392, 587, 0.16, 0.14, 0.45);
        this.playTone(ctx, t + 0.1, 'sine', 784, 1174, 0.24, 0.1, 0.5);
        break;
      case 'chest_open':
        this.playTone(ctx, t, 'triangle', 420, 630, 0.14, 0.18, 0.42);
        this.playTone(ctx, t + 0.09, 'triangle', 630, 945, 0.18, 0.18, 0.48);
        this.playTone(ctx, t + 0.18, 'sine', 840, 1260, 0.26, 0.15, 0.52);
        break;
      case 'level_up':
        this.playTone(ctx, t, 'triangle', 523.25, 523.25, 0.14, 0.18, 0.45);
        this.playTone(ctx, t + 0.09, 'triangle', 659.25, 659.25, 0.14, 0.18, 0.45);
        this.playTone(ctx, t + 0.18, 'triangle', 783.99, 1046.5, 0.32, 0.22, 0.52);
        break;
      case 'stage_clear':
        this.playTone(ctx, t, 'triangle', 440, 440, 0.14, 0.18, 0.42);
        this.playTone(ctx, t + 0.11, 'triangle', 554.37, 554.37, 0.14, 0.18, 0.42);
        this.playTone(ctx, t + 0.22, 'triangle', 659.25, 880, 0.36, 0.22, 0.55);
        break;
      case 'boss_spawn':
        // Ominous brass horn swell
        this.playTone(ctx, t, 'sawtooth', 110, 55, 0.58, 0.22, 0.58);
        this.playTone(ctx, t, 'triangle', 164.8, 82.4, 0.56, 0.16, 0.58);
        break;
      case 'victory':
        this.playTone(ctx, t, 'triangle', 523.25, 523.25, 0.16, 0.2, 0.5);
        this.playTone(ctx, t + 0.13, 'triangle', 659.25, 659.25, 0.16, 0.2, 0.5);
        this.playTone(ctx, t + 0.26, 'triangle', 783.99, 783.99, 0.18, 0.2, 0.52);
        this.playTone(ctx, t + 0.42, 'triangle', 1046.5, 1046.5, 0.54, 0.24, 0.62);
        break;
      case 'death':
        this.playTone(ctx, t, 'sawtooth', 260, 88, 0.48, 0.22, 0.5);
        this.playTone(ctx, t + 0.06, 'sine', 130, 46, 0.52, 0.18, 0.5);
        break;
      case 'ui_hover':
        this.playTone(ctx, t, 'sine', 580 * j, 690, 0.04, 0.045, 0.18);
        break;
      case 'ui_click':
        this.playTone(ctx, t, 'triangle', 420, 260, 0.055, 0.11, 0.22);
        this.playNoise(ctx, t, 2200, 0.025, 0.05, 'bandpass', 0.1);
        break;
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.lastPlayed.clear();
    if (this.ambientSource) {
      try {
        this.ambientSource.stop();
      } catch {
        // Ignore already stopped source
      }
      this.ambientSource.disconnect();
      this.ambientSource = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {
        // Ignore close errors
      });
      this.ctx = null;
      this.noiseBuffer = null;
      this.masterGain = null;
      this.dryBus = null;
      this.wetBus = null;
      this.ambientFilter = null;
      this.ambientGain = null;
    }
  }

  private syncMasterAndAmbience(): void {
    if (!this.ctx || !this.masterGain) {
      return;
    }
    const targetMaster = this.enabled ? this.volume : 0;
    this.masterGain.gain.setTargetAtTime(targetMaster, this.ctx.currentTime, 0.04);
    if (this.ambientGain) {
      this.ambientGain.gain.setTargetAtTime(
        this.enabled ? 0.045 : 0,
        this.ctx.currentTime,
        0.2,
      );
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
      const ctx = new Ctor();
      this.ctx = ctx;

      // Master chain: dry/wet -> masterGain -> glue DynamicsCompressor -> destination
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.5;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.14;
      compressor.connect(ctx.destination);

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.enabled ? this.volume : 0;
      masterGain.connect(compressor);
      this.masterGain = masterGain;

      const dryBus = ctx.createGain();
      dryBus.gain.value = 0.92;
      dryBus.connect(masterGain);
      this.dryBus = dryBus;

      // Procedural 0.85s stereo diffuse impulse response for natural acoustic space
      const irLen = Math.floor(ctx.sampleRate * 0.85);
      const irBuffer = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const data = irBuffer.getChannelData(ch);
        for (let i = 0; i < irLen; i += 1) {
          const decay = Math.pow(1 - i / irLen, 2.8);
          data[i] = (Math.random() * 2 - 1) * decay;
        }
      }
      const reverb = ctx.createConvolver();
      reverb.buffer = irBuffer;
      const wetBus = ctx.createGain();
      wetBus.gain.value = 0.24;
      wetBus.connect(reverb);
      reverb.connect(masterGain);
      this.wetBus = wetBus;

      // Subtle looping filtered golden-hour breeze ambience
      const ambLen = Math.floor(ctx.sampleRate * 2.0);
      const ambBuf = ctx.createBuffer(1, ambLen, ctx.sampleRate);
      const ambData = ambBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < ambLen; i += 1) {
        const white = Math.random() * 2 - 1;
        // Soft pink-ish filtered breeze noise
        ambData[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = ambData[i];
        ambData[i] *= 2.8;
      }
      const ambSource = ctx.createBufferSource();
      ambSource.buffer = ambBuf;
      ambSource.loop = true;

      const ambFilter = ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.value =
        this.ambientMood === 'snow' ? 680 : this.ambientMood === 'countryside' ? 420 : 310;

      const ambGain = ctx.createGain();
      ambGain.gain.value = this.enabled ? 0.045 : 0;

      ambSource.connect(ambFilter);
      ambFilter.connect(ambGain);
      ambGain.connect(masterGain);
      ambSource.start();

      this.ambientSource = ambSource;
      this.ambientFilter = ambFilter;
      this.ambientGain = ambGain;

      return ctx;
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
    reverbSend = 0.15,
  ): void {
    if (!this.dryBus) {
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0001, peakGain), startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.dryBus);
    if (this.wetBus && reverbSend > 0) {
      const send = ctx.createGain();
      send.gain.value = reverbSend;
      gain.connect(send);
      send.connect(this.wetBus);
    }
    osc.start(startTime);
    osc.stop(startTime + duration + 0.025);
  }

  private playNoise(
    ctx: AudioContext,
    startTime: number,
    cutoffHz: number,
    duration: number,
    peakGain: number,
    filterType: BiquadFilterType = 'lowpass',
    reverbSend = 0.15,
  ): void {
    if (!this.dryBus) {
      return;
    }
    if (!this.noiseBuffer) {
      const sampleRate = ctx.sampleRate || 44100;
      const length = Math.floor(sampleRate * 0.52);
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
    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    if (filterType === 'bandpass') {
      filter.Q.value = 1.6;
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.0001, peakGain), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.dryBus);
    if (this.wetBus && reverbSend > 0) {
      const send = ctx.createGain();
      send.gain.value = reverbSend;
      gain.connect(send);
      send.connect(this.wetBus);
    }
    source.start(startTime);
    source.stop(startTime + duration + 0.025);
  }
}
