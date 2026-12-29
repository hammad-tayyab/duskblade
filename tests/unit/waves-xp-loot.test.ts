import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { createHealth, healHealth } from '../../src/systems/combat';
import { createSeededRng, rollEnemyDrops } from '../../src/systems/loot';
import { computeStageEnemyCounts, WaveManager } from '../../src/systems/waves';
import { XpTracker } from '../../src/systems/xp';

const SPAWN_POINTS: Array<[number, number]> = [
  [0, -18],
  [18, 0],
  [0, 18],
  [-18, 0],
];

const ORIGIN = { x: 0, y: 0, z: 0 };

describe('Wave manager (Sprint 4)', () => {
  const data = loadGameData();

  it('starts Wave 2 exactly wave2DelayAfterClearSeconds (4 s) after Wave 1 is cleared', () => {
    const manager = new WaveManager({
      spawnPoints: SPAWN_POINTS,
      spawnIntervalSeconds: 2.0,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: data.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: data.stages.wave2ForcedStartSeconds,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: false,
    });
    manager.startStage(1);
    const counts = computeStageEnemyCounts(1, data.stages.difficulty);
    expect(counts).toEqual({ total: 6, wave1: 3, wave2: 3 });

    // Spawn all 3 Wave 1 enemies and clear them
    for (let i = 0; i < 3; i += 1) {
      const tick = manager.update(i === 0 ? 0.1 : 2.0, ORIGIN);
      expect(tick.spawned).toHaveLength(1);
      expect(tick.spawned[0].wave).toBe(1);
    }
    expect(manager.getStatus().wave1RemainingToSpawn).toBe(0);
    expect(manager.getStatus().wave1Alive).toBe(3);

    for (let i = 0; i < 3; i += 1) {
      manager.notifyEnemyKilled(1);
    }

    // Countdown begins; Wave 2 must NOT start at 3.9 s
    const beforeDelay = manager.update(3.9, ORIGIN);
    expect(beforeDelay.wave2StartedNow).toBe(false);
    expect(manager.getStatus().phase).toBe('wave1_cleared_countdown');
    expect(manager.getStatus().currentWave).toBe(1);
    expect(manager.getStatus().wave2CountdownSeconds).toBeCloseTo(0.1, 5);

    // At 4.0 s Wave 2 starts cleanly without overlap
    const atDelay = manager.update(0.1, ORIGIN);
    expect(atDelay.wave2StartedNow).toBe(true);
    expect(atDelay.wave2StartReason).toBe('cleared_delay');
    expect(manager.getStatus().currentWave).toBe(2);
    expect(manager.getStatus().wave2OverlappedWave1).toBe(false);
    expect(atDelay.spawned).toHaveLength(1);
    expect(atDelay.spawned[0].wave).toBe(2);
  });

  it('forces Wave 2 at wave2ForcedStartSeconds (35 s) even if Wave 1 enemies are still alive (overlap)', () => {
    const manager = new WaveManager({
      spawnPoints: SPAWN_POINTS,
      spawnIntervalSeconds: 2.0,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: data.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: data.stages.wave2ForcedStartSeconds,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: false,
    });
    manager.startStage(1);

    // Leave all Wave 1 enemies alive up to 34.9 s
    const at349 = manager.update(34.9, ORIGIN);
    expect(at349.wave2StartedNow).toBe(false);
    expect(manager.getStatus().currentWave).toBe(1);
    expect(manager.getStatus().wave1Alive).toBe(3);

    // At 35.0 s Wave 2 starts overlapping surviving Wave 1 enemies
    const at350 = manager.update(0.1, ORIGIN);
    expect(at350.wave2StartedNow).toBe(true);
    expect(at350.wave2StartReason).toBe('forced_overlap');
    expect(manager.getStatus().currentWave).toBe(2);
    expect(manager.getStatus().wave2OverlappedWave1).toBe(true);
    expect(manager.getStatus().wave1Alive).toBe(3);
    expect(at350.spawned.some((s) => s.wave === 2)).toBe(true);
  });

  it('caps simultaneous living enemies at maxAliveEnemies (40) and drains queued enemies on kills', () => {
    const manager = new WaveManager({
      spawnPoints: SPAWN_POINTS,
      spawnIntervalSeconds: 0.1,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: 4,
      wave2ForcedStartSeconds: 35,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: true,
    });
    // Stage 35 -> 4 + 2 * 35 = 74 enemies (37 wave 1 + 37 wave 2)
    manager.startStage(35);
    expect(manager.getStatus().totalEnemiesInStage).toBe(74);

    // Advance past 35 s so both waves are active
    manager.update(40, ORIGIN);
    const status = manager.getStatus();
    expect(status.totalAlive).toBe(40);
    expect(status.totalQueued).toBe(34);

    // Kill 3 enemies; next update spawns 3 more up to cap 40
    manager.notifyEnemyKilled(1);
    manager.notifyEnemyKilled(1);
    manager.notifyEnemyKilled(2);
    const afterKills = manager.update(1.0, ORIGIN);
    expect(afterKills.spawned).toHaveLength(3);
    expect(manager.getStatus().totalAlive).toBe(40);
    expect(manager.getStatus().totalQueued).toBe(31);
  });
});

describe('Seeded loot drop rates (Sprint 4)', () => {
  const data = loadGameData();

  it('produces identical sequences for the same fixed seed', () => {
    const rngA = createSeededRng(1337);
    const rngB = createSeededRng(1337);
    for (let i = 0; i < 25; i += 1) {
      const a = rollEnemyDrops({
        tier: 'basic',
        dropsTable: data.enemies.drops,
        baseHealDropChance: data.stages.player.baseHealDropChance,
        weaponHealDropMultiplier: 2,
        rng: rngA,
      });
      const b = rollEnemyDrops({
        tier: 'basic',
        dropsTable: data.enemies.drops,
        baseHealDropChance: data.stages.player.baseHealDropChance,
        weaponHealDropMultiplier: 2,
        rng: rngB,
      });
      expect(a).toEqual(b);
    }
  });

  it('drops a health pack on exactly 1 of every 5 kills and respects 20% base rate with fixed seed', () => {
    const trials = 2000;
    const rngBase = createSeededRng(424242);
    let baseHeals = 0;
    for (let i = 0; i < trials; i += 1) {
      const drop = rollEnemyDrops({
        tier: 'basic',
        dropsTable: data.enemies.drops,
        baseHealDropChance: data.stages.player.baseHealDropChance,
        weaponHealDropMultiplier: 1,
        rng: rngBase,
      });
      expect(drop.gold).toBeGreaterThanOrEqual(1);
      expect(drop.gold).toBeLessThanOrEqual(3);
      expect(drop.xp).toBe(10);
      if (drop.heal) {
        baseHeals += 1;
      }
    }
    const baseRate = baseHeals / trials;
    expect(baseRate).toBeGreaterThanOrEqual(0.175);
    expect(baseRate).toBeLessThanOrEqual(0.225);

    const rngExact = createSeededRng(99);
    const healKills: number[] = [];
    for (let kill = 1; kill <= 15; kill += 1) {
      const drop = rollEnemyDrops({
        tier: 'basic',
        dropsTable: data.enemies.drops,
        baseHealDropChance: data.stages.player.baseHealDropChance,
        weaponHealDropMultiplier: 1,
        rng: rngExact,
        killNumber: kill,
        healDropEveryNKills: data.stages.player.healDropEveryNKills ?? 5,
      });
      if (drop.heal) {
        healKills.push(kill);
      }
    }
    expect(healKills).toEqual([5, 10, 15]);
  });
});

describe('Stage XP tracker and healing rules (Sprint 4)', () => {
  it('clears the stage when the XP bar fills, increments stage and player level together, and resets cleanly', () => {
    const tracker = new XpTracker(100, 35);
    expect(tracker.getSnapshot()).toEqual({
      stage: 1,
      playerLevel: 1,
      currentXp: 0,
      requiredXp: 100,
      progressRatio: 0,
      stagesCleared: 0,
    });

    const mid = tracker.addXp(60, () => 110);
    expect(mid.stageCleared).toBe(false);
    expect(tracker.getSnapshot().progressRatio).toBeCloseTo(0.6, 5);

    const clear = tracker.addXp(45, () => 110);
    expect(clear).toEqual({
      stageCleared: true,
      clearedStage: 1,
      stage: 2,
      playerLevel: 2,
      currentXp: 5,
      requiredXp: 110,
    });
    expect(tracker.getSnapshot().stagesCleared).toBe(1);

    tracker.reset(100);
    expect(tracker.getSnapshot()).toEqual({
      stage: 1,
      playerLevel: 1,
      currentXp: 0,
      requiredXp: 100,
      progressRatio: 0,
      stagesCleared: 0,
    });
  });

  it('clamps healing at maxHp, ignores dead targets, and rejects invalid amounts', () => {
    const hp = createHealth(100);
    hp.current = 88;
    expect(healHealth(hp, 20)).toBe(12);
    expect(hp.current).toBe(100);

    hp.alive = false;
    hp.current = 0;
    expect(healHealth(hp, 20)).toBe(0);
    expect(hp.current).toBe(0);

    expect(() => healHealth(hp, -1)).toThrow();
    expect(() => healHealth(hp, Number.NaN)).toThrow();
  });
});
