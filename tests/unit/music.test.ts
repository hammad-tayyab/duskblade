import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AudioHandle } from '../../src/systems/meme-audio';
import {
  BackgroundMusicSystem,
  buildShuffledTrackBag,
  computeMusicDuckMultiplier,
  GAMEPLAY_MUSIC_TRACKS,
  MENU_MUSIC_TRACKS,
  MUSIC_MIN_DUCK_MULTIPLIER,
  type MusicTrackSpec,
} from '../../src/systems/music';

class FakeMusicAudioHandle implements AudioHandle {
  public readonly url: string;
  public loop = false;
  public volume = 1;
  public currentTime = 0;
  public preload = 'metadata';
  public paused = true;
  public ended = false;
  public playCalls = 0;
  public pauseCalls = 0;
  public rejectNextPlay = false;

  private readonly listeners: Record<'ended' | 'error', Set<() => void>> = {
    ended: new Set(),
    error: new Set(),
  };

  public constructor(url: string) {
    this.url = url;
  }

  public play(): Promise<void> {
    this.playCalls += 1;
    if (this.rejectNextPlay) {
      this.rejectNextPlay = false;
      this.paused = true;
      return Promise.reject(new Error('Autoplay blocked'));
    }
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

  public emitError(): void {
    this.paused = true;
    for (const fn of [...this.listeners.error]) {
      fn();
    }
  }
}

const SAMPLE_GAMEPLAY_TRACKS: readonly MusicTrackSpec[] = [
  {
    id: 'play-quetta',
    title: 'Quetta Ka Pathan (Instrumental)',
    path: 'audio/music/gameplay/quetta-ka-pathan-instrumental.mp3',
  },
  {
    id: 'play-bhaag-dk-bose',
    title: 'Bhaag D.K. Bose (Instrumental)',
    path: 'audio/music/gameplay/bhaag-dk-bose-instrumental.mp3',
  },
  {
    id: 'play-monster-peacemaker',
    title: 'Reckless Love — Monster (Instrumental)',
    path: 'audio/music/gameplay/monster-peacemaker-instrumental.mp3',
  },
  {
    id: 'play-monster-skillet',
    title: 'Skillet — Monster (Instrumental)',
    path: 'audio/music/gameplay/monster-skillet-instrumental.mp3',
  },
];

describe('BackgroundMusicSystem (menu RDR2/KCD & gameplay loops)', () => {
  it('has every configured menu and gameplay music file present on disk and non-empty', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    expect(MENU_MUSIC_TRACKS.length).toBeGreaterThanOrEqual(4);

    for (const track of [...MENU_MUSIC_TRACKS, ...GAMEPLAY_MUSIC_TRACKS]) {
      const fullPath = path.join(publicDir, track.path);
      expect(fs.existsSync(fullPath), `Missing music file: ${track.path}`).toBe(true);
      expect(fs.statSync(fullPath).size, `Music file too small: ${track.path}`).toBeGreaterThan(
        100_000,
      );
    }
  });

  it('cycles through every menu track equally once before repeating and loops continuously', () => {
    const byUrl = new Map<string, FakeMusicAudioHandle>();
    let seed = 42;
    const rng = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const music = new BackgroundMusicSystem({
      enabled: true,
      volume: 1.0,
      rng,
      createAudio: (url) => {
        const h = new FakeMusicAudioHandle(url);
        byUrl.set(url, h);
        return h;
      },
    });

    music.setMode('menu');
    expect(music.getMode()).toBe('menu');

    const cycle1: string[] = [];
    for (let i = 0; i < MENU_MUSIC_TRACKS.length; i += 1) {
      const currentId = music.getCurrentTrackId();
      expect(currentId).not.toBeNull();
      cycle1.push(currentId!);
      const activeHandle = [...byUrl.values()].find((h) => !h.paused);
      expect(activeHandle).toBeDefined();
      activeHandle?.emitEnded();
    }

    expect(new Set(cycle1).size).toBe(MENU_MUSIC_TRACKS.length);

    // First track of cycle 2 should never immediately repeat the last track of cycle 1
    const firstOfCycle2 = music.getCurrentTrackId();
    expect(firstOfCycle2).not.toBeNull();
    expect(firstOfCycle2).not.toBe(cycle1[cycle1.length - 1]);

    // Verify boundary avoidance directly in buildShuffledTrackBag
    const bag = buildShuffledTrackBag(MENU_MUSIC_TRACKS, MENU_MUSIC_TRACKS[0].id, () => 0.99);
    expect(bag[bag.length - 1].id).not.toBe(MENU_MUSIC_TRACKS[0].id);

    music.dispose();
  });

  it('handles mode switching, pause/resume, settings mute/volume, and empty gameplay playlist gracefully', () => {
    const handles: FakeMusicAudioHandle[] = [];
    const music = new BackgroundMusicSystem({
      enabled: true,
      volume: 0.8,
      gameplayTracks: [],
      createAudio: (url) => {
        const h = new FakeMusicAudioHandle(url);
        handles.push(h);
        return h;
      },
    });

    // Menu starts playing a verified RDR2/KCD track
    music.setMode('menu');
    expect(music.isPlaying()).toBe(true);
    const menuHandle = handles[0];
    expect(menuHandle?.paused).toBe(false);

    // Smooth fade-in increases volume over update ticks
    const volStart = menuHandle.volume;
    for (let i = 0; i < 60; i += 1) {
      music.update(0.05);
    }
    expect(menuHandle.volume).toBeGreaterThan(volStart);

    // Pause preserves track & pauses audio; resume restarts it
    music.setPaused(true);
    expect(menuHandle.paused).toBe(true);
    expect(music.isPlaying()).toBe(false);

    music.setPaused(false);
    expect(menuHandle.paused).toBe(false);
    expect(music.isPlaying()).toBe(true);

    // Muting pauses audio; unmuting resumes
    music.setEnabled(false);
    expect(menuHandle.paused).toBe(true);
    music.setEnabled(true);
    expect(menuHandle.paused).toBe(false);

    // Switching to empty gameplay playlist stops menu cleanly without errors
    music.setMode('gameplay');
    expect(menuHandle.paused).toBe(true);
    expect(music.getMode()).toBe('gameplay');
    expect(music.getCurrentTrackId()).toBeNull();
    expect(music.isPlaying()).toBe(false);

    // Switching to 'none' (death / victory) stays silent
    music.setMode('none');
    expect(music.getCurrentTrackId()).toBeNull();

    music.dispose();
  });

  it('loops gameplay tracks continuously and ducks smoothly as Coffin Dance rises at low HP', () => {
    const byUrl = new Map<string, FakeMusicAudioHandle>();
    const music = new BackgroundMusicSystem({
      enabled: true,
      volume: 1.0,
      gameplayTracks: SAMPLE_GAMEPLAY_TRACKS,
      rng: () => 0.25,
      createAudio: (url) => {
        const h = new FakeMusicAudioHandle(url);
        byUrl.set(url, h);
        return h;
      },
    });

    music.setMode('gameplay');
    expect(music.isPlaying()).toBe(true);
    const firstId = music.getCurrentTrackId();
    expect(firstId).not.toBeNull();

    // Reach full fade-in volume
    for (let i = 0; i < 60; i += 1) {
      music.update(0.05);
    }
    const normalVol = music.getEffectiveVolume();
    expect(normalVol).toBeGreaterThan(0.25);

    // Low HP Coffin Dance ducks gameplay BGM volume down smoothly
    expect(computeMusicDuckMultiplier(0)).toBe(1.0);
    expect(computeMusicDuckMultiplier(0.4)).toBeCloseTo(0.2, 3);
    expect(computeMusicDuckMultiplier(0.9)).toBe(MUSIC_MIN_DUCK_MULTIPLIER);
    expect(computeMusicDuckMultiplier(1.0)).toBe(0);

    music.setCoffinDuck(0.4);
    for (let i = 0; i < 60; i += 1) {
      music.update(0.05);
    }
    const duckedVol = music.getEffectiveVolume();
    expect(duckedVol).toBeLessThan(normalVol * 0.3);
    expect(duckedVol).toBeGreaterThan(0);

    // Healing above 15 restores full BGM volume
    music.setCoffinDuck(0);
    for (let i = 0; i < 60; i += 1) {
      music.update(0.05);
    }
    expect(music.getEffectiveVolume()).toBeCloseTo(normalVol, 2);

    // Track ending advances to next track in gameplay loop
    const currentHandle = [...byUrl.values()].find((h) => !h.paused);
    currentHandle?.emitEnded();
    expect(music.getCurrentTrackId()).not.toBe(firstId);
    expect(music.isPlaying()).toBe(true);

    music.dispose();
  });

  it('recovers seamlessly on unlock() when browser blocks initial autoplay and avoids infinite error loops', async () => {
    const handles: FakeMusicAudioHandle[] = [];
    const music = new BackgroundMusicSystem({
      enabled: true,
      volume: 1.0,
      gameplayTracks: SAMPLE_GAMEPLAY_TRACKS.slice(0, 2),
      createAudio: (url) => {
        const h = new FakeMusicAudioHandle(url);
        if (handles.length === 0) {
          h.rejectNextPlay = true;
        }
        handles.push(h);
        return h;
      },
    });

    music.setMode('menu');
    // Let rejected autoplay promise settle
    await Promise.resolve();
    await Promise.resolve();
    expect(music.isPlaying()).toBe(false);

    // User gesture calls unlock() -> resumes same track cleanly
    music.unlock();
    await Promise.resolve();
    expect(music.isPlaying()).toBe(true);
    expect(handles[0].playCalls).toBe(2);

    // Consecutive errors across all tracks in gameplay stop retrying cleanly
    music.setMode('gameplay');
    const gpHandle1 = handles[handles.length - 1];
    gpHandle1.emitError();
    const gpHandle2 = handles[handles.length - 1];
    expect(gpHandle2).not.toBe(gpHandle1);
    gpHandle2.emitError();
    // Should not spawn a 3rd handle after all 2 tracks errored
    expect(music.getCurrentTrackId()).toBeNull();
    expect(music.isPlaying()).toBe(false);

    music.dispose();
  });
});
