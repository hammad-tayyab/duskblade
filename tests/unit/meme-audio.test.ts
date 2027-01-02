import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  ATTACK_MEME_CHANCE,
  ATTACK_MEME_CLIPS,
  buildShuffledBag,
  COFFIN_DEATH_VOLUME,
  COFFIN_LOW_HP_MAX_VOLUME,
  COFFIN_LOW_HP_THRESHOLD,
  COFFIN_SONG_CLIP,
  computeCoffinTargetVolume,
  DAMAGE_MEME_CHANCE,
  DAMAGE_MEME_CLIPS,
  DEATH_MEME_CLIPS,
  MemeAudioSystem,
  VICTORY_MEME_CLIPS,
  type AudioHandle,
} from '../../src/systems/meme-audio';

class FakeAudioHandle implements AudioHandle {
  public readonly url: string;
  public loop = false;
  public volume = 1;
  public currentTime = 0;
  public preload = 'auto';
  public paused = true;
  public ended = false;
  public playCalls = 0;
  public pauseCalls = 0;

  private readonly listeners: Record<'ended' | 'error', Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
  };

  public constructor(url: string) {
    this.url = url;
  }

  public play(): Promise<void> {
    this.playCalls += 1;
    this.paused = false;
    this.ended = false;
    return Promise.resolve();
  }

  public pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
  }

  public addEventListener(type: 'ended' | 'error', listener: () => void): void {
    this.listeners[type].add(listener);
  }

  public removeEventListener(type: 'ended' | 'error', listener: () => void): void {
    this.listeners[type].delete(listener);
  }

  public emitEnded(): void {
    this.paused = true;
    this.ended = true;
    for (const fn of [...this.listeners.ended]) {
      fn();
    }
  }
}

describe('Meme audio & Coffin Dance assets and rules', () => {
  it('has every referenced meme audio file and transparent Coffin Dancers visual on disk', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const allClips = [
      COFFIN_SONG_CLIP,
      ...DEATH_MEME_CLIPS,
      ...DAMAGE_MEME_CLIPS,
      ...ATTACK_MEME_CLIPS,
      ...VICTORY_MEME_CLIPS,
    ];

    for (const clip of allClips) {
      const fullPath = path.join(publicDir, clip.path);
      expect(fs.existsSync(fullPath), `Missing meme audio asset: ${clip.path}`).toBe(true);
      expect(fs.statSync(fullPath).size, `Empty meme audio asset: ${clip.path}`).toBeGreaterThan(
        1000,
      );
    }

    // Verify "Iss sajjan ko kya takleef hai bhai?" is in getting-hit (damage), not attack
    expect(DAMAGE_MEME_CLIPS.some((c) => c.id === 'dmg-iss-sajjan')).toBe(true);
    expect(ATTACK_MEME_CLIPS.some((c) => c.id === 'dmg-iss-sajjan')).toBe(false);

    // Verify trimmed two-ouch clip is compact (~1s)
    const ouchBytes = fs.statSync(path.join(publicDir, 'audio/memes/dmg-sparrow-ouch.mp3')).size;
    expect(ouchBytes).toBeGreaterThan(10000);
    expect(ouchBytes).toBeLessThan(35000);

    const dancersPath = path.join(publicDir, 'video/coffin-dancers.webp');
    expect(fs.existsSync(dancersPath), 'Missing public/video/coffin-dancers.webp').toBe(true);
    expect(fs.statSync(dancersPath).size).toBeGreaterThan(10000);
  });

  it('computes Coffin Dance volume accurately: off >= 15 HP, ramps up to max 40% toward 0 HP, 100% on death', () => {
    expect(computeCoffinTargetVolume(100, true)).toBe(0);
    expect(computeCoffinTargetVolume(COFFIN_LOW_HP_THRESHOLD, true)).toBe(0);

    const v14 = computeCoffinTargetVolume(14, true);
    const v10 = computeCoffinTargetVolume(10, true);
    const v5 = computeCoffinTargetVolume(5, true);
    const v1 = computeCoffinTargetVolume(1, true);
    const vTiny = computeCoffinTargetVolume(0.01, true);

    expect(v14).toBeGreaterThan(0);
    expect(v14).toBeLessThan(v10);
    expect(v10).toBeLessThan(v5);
    expect(v5).toBeLessThan(v1);
    expect(v1).toBeLessThanOrEqual(vTiny);
    expect(vTiny).toBeLessThanOrEqual(COFFIN_LOW_HP_MAX_VOLUME);

    expect(computeCoffinTargetVolume(0, false)).toBe(COFFIN_DEATH_VOLUME);
    expect(computeCoffinTargetVolume(10, false)).toBe(COFFIN_DEATH_VOLUME);
    expect(computeCoffinTargetVolume(0, true)).toBe(COFFIN_DEATH_VOLUME);
  });

  it('respects 30% trigger chance for damage and attack memes', () => {
    const handles: FakeAudioHandle[] = [];
    let nextRoll = 0.31;
    const system = new MemeAudioSystem({
      enabled: true,
      volume: 1.0,
      rng: () => nextRoll,
      createAudio: (url) => {
        const h = new FakeAudioHandle(url);
        handles.push(h);
        return h;
      },
    });

    // >= 0.30 should not trigger
    nextRoll = DAMAGE_MEME_CHANCE;
    expect(system.onPlayerDamaged()).toBe(false);
    nextRoll = ATTACK_MEME_CHANCE;
    expect(system.onPlayerHitEnemy()).toBe(false);
    expect(handles.length).toBe(0);

    // < 0.30 should trigger
    nextRoll = 0.29;
    expect(system.onPlayerDamaged()).toBe(true);
    expect(system.isChannelPlaying('damage')).toBe(true);
    system.dispose();
  });

  it('blocks multiple clips of the same type while allowing different types simultaneously', () => {
    const byUrl = new Map<string, FakeAudioHandle>();
    const system = new MemeAudioSystem({
      enabled: true,
      volume: 0.8,
      rng: () => 0.1,
      createAudio: (url) => {
        const h = new FakeAudioHandle(url);
        byUrl.set(url, h);
        return h;
      },
    });

    // 1. Start Coffin Dance at low HP (10 HP)
    system.updateHealth(10, true, 0.016, true);
    expect(system.isCoffinPlaying()).toBe(true);
    expect(system.getCoffinVolume()).toBeGreaterThan(0.05);
    expect(system.getCoffinVolume()).toBeLessThanOrEqual(0.4);

    // 2. Trigger damage meme alongside Coffin Dance -> ALLOWED (different types)
    expect(system.onPlayerDamaged()).toBe(true);
    const firstDamageId = system.getActiveClipId('damage');
    expect(firstDamageId).not.toBeNull();

    // 3. Second damage meme while first damage meme is still playing -> BLOCKED (same type)
    expect(system.onPlayerDamaged()).toBe(false);
    expect(system.getActiveClipId('damage')).toBe(firstDamageId);

    // 4. Attack meme while damage meme & Coffin Dance are playing -> ALLOWED (different types)
    expect(system.onPlayerHitEnemy()).toBe(true);
    expect(system.isChannelPlaying('attack')).toBe(true);
    expect(system.isChannelPlaying('damage')).toBe(true);
    expect(system.isCoffinPlaying()).toBe(true);

    // 5. Second attack meme while first attack meme is playing -> BLOCKED (same type)
    expect(system.onPlayerHitEnemy()).toBe(false);

    // 6. Once first damage clip ends, a new damage clip can play again
    const damageHandle = [...byUrl.values()].find((h) => h.url.includes('/dmg-'));
    expect(damageHandle).toBeDefined();
    damageHandle?.emitEnded();
    expect(system.isChannelPlaying('damage')).toBe(false);
    expect(system.onPlayerDamaged()).toBe(true);

    // 7. Healing above 15 stops Coffin Dance cleanly
    system.updateHealth(50, true, 0.016, true);
    expect(system.isCoffinPlaying()).toBe(false);
    expect(system.getCoffinVolume()).toBe(0);

    system.dispose();
  });

  it('ramps Coffin Dance to full 100% volume and plays Khatam on death, and resets on stopAll', () => {
    const handles: FakeAudioHandle[] = [];
    const system = new MemeAudioSystem({
      enabled: true,
      volume: 1.0,
      rng: () => 0.1,
      createAudio: (url) => {
        const h = new FakeAudioHandle(url);
        handles.push(h);
        return h;
      },
    });

    system.updateHealth(5, true, 0.016, true);
    const lowHpVol = system.getCoffinVolume();
    expect(lowHpVol).toBeGreaterThan(0.2);
    expect(lowHpVol).toBeLessThanOrEqual(0.4);

    system.onPlayerDeath();
    expect(system.isCoffinPlaying()).toBe(true);
    expect(system.getCoffinVolume()).toBe(1.0);
    expect(system.isChannelPlaying('death')).toBe(true);
    expect(system.getActiveClipId('death')).toBe('death-khatam');

    const coffinHandle = handles.find((h) => h.url.includes('coffin-dance.mp3'));
    expect(coffinHandle?.loop).toBe(true);
    expect(coffinHandle?.volume).toBeCloseTo(1.0, 3);

    // Calling stopAll (restart / menu) stops everything cleanly
    system.stopAll();
    expect(system.isCoffinPlaying()).toBe(false);
    expect(system.getCoffinVolume()).toBe(0);
    expect(system.isChannelPlaying('death')).toBe(false);
    expect(coffinHandle?.paused).toBe(true);
    expect(coffinHandle?.currentTime).toBe(0);

    system.dispose();
  });

  it('plays every meme in a channel equally once per shuffled cycle before repeating', () => {
    vi.useFakeTimers();
    try {
      const byUrl = new Map<string, FakeAudioHandle>();
      let seed = 1337;
      const deterministicRng = (): number => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        // Keep values < 0.29 so 30% chance always passes while still shuffling non-trivially
        return (seed / 0x100000000) * 0.28;
      };
      const system = new MemeAudioSystem({
        enabled: true,
        volume: 0.9,
        rng: deterministicRng,
        createAudio: (url) => {
          const h = new FakeAudioHandle(url);
          byUrl.set(url, h);
          return h;
        },
      });

      // Verify full cycle without duplicates for attack memes (6 unique clips)
      const atkCycle1: string[] = [];
      for (let i = 0; i < ATTACK_MEME_CLIPS.length; i += 1) {
        expect(system.onPlayerHitEnemy()).toBe(true);
        const id = system.getActiveClipId('attack');
        expect(id).not.toBeNull();
        atkCycle1.push(id!);
        const handle = [...byUrl.values()].find((h) => !h.paused);
        handle?.emitEnded();
      }
      expect(new Set(atkCycle1).size).toBe(ATTACK_MEME_CLIPS.length);

      // Next clip starts cycle 2 and must not repeat the last clip of cycle 1
      expect(system.onPlayerHitEnemy()).toBe(true);
      expect(system.getActiveClipId('attack')).not.toBe(atkCycle1[atkCycle1.length - 1]);
      [...byUrl.values()].find((h) => !h.paused)?.emitEnded();

      // Verify full cycle without duplicates for all 23 damage memes
      const dmgCycle1: string[] = [];
      for (let i = 0; i < DAMAGE_MEME_CLIPS.length; i += 1) {
        expect(system.onPlayerDamaged()).toBe(true);
        const id = system.getActiveClipId('damage');
        expect(id).not.toBeNull();
        dmgCycle1.push(id!);
        const handle = [...byUrl.values()].find((h) => !h.paused);
        handle?.emitEnded();
      }
      expect(new Set(dmgCycle1).size).toBe(DAMAGE_MEME_CLIPS.length);

      // Verify full cycle without duplicates for victory memes
      const vicCycle1: string[] = [];
      for (let i = 0; i < VICTORY_MEME_CLIPS.length; i += 1) {
        expect(system.onVictory(false)).toBe(true);
        const id = system.getActiveClipId('victory');
        expect(id).not.toBeNull();
        vicCycle1.push(id!);
        const handle = [...byUrl.values()].find((h) => !h.paused);
        handle?.emitEnded();
      }
      expect(new Set(vicCycle1).size).toBe(VICTORY_MEME_CLIPS.length);

      // Verify buildShuffledBag never places lastId at the top (next popped item)
      const bag = buildShuffledBag(VICTORY_MEME_CLIPS, 'vic-maza-aaya', () => 0.99);
      expect(bag[bag.length - 1].id).not.toBe('vic-maza-aaya');

      system.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
