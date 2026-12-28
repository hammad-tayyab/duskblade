import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import {
  getTimedChestCost,
  ItemInventory,
  rollChestItem,
  rollChestRarity,
  TimedChestTimer,
} from '../../src/systems/chests';
import {
  getEnemyDamageMultiplier,
  getEnemyHpMultiplier,
  scaleEnemyStats,
} from '../../src/systems/difficulty';
import { createSeededRng } from '../../src/systems/loot';
import { WaveManager } from '../../src/systems/waves';

const SPAWNS: Array<[number, number]> = [
  [0, -18],
  [18, 0],
  [0, 18],
  [-18, 0],
];
const ORIGIN = { x: 0, y: 0, z: 0 };

describe('Chests, item stacking, and difficulty scaling (Sprint 5)', () => {
  const data = loadGameData();

  it('spawns exactly one cleared-wave signal per cleared wave, including during overlap', () => {
    const manager = new WaveManager({
      spawnPoints: SPAWNS,
      spawnIntervalSeconds: 0.5,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: 5,
      wave2ForcedStartSeconds: 60,
      difficulty: data.stages.difficulty,
    });
    manager.startStage(1);

    // Spawn all 5 Wave 1 enemies
    for (let i = 0; i < 5; i += 1) {
      manager.update(0.5, ORIGIN);
    }
    // Kill all 5 Wave 1 enemies
    for (let i = 0; i < 5; i += 1) {
      manager.notifyEnemyKilled(1);
    }

    const w1Clear = manager.update(0.1, ORIGIN);
    expect(w1Clear.wave1ClearedNow).toBe(true);
    expect(w1Clear.wave2ClearedNow).toBe(false);

    // Must not emit Wave 1 cleared a second time
    const duringDelay = manager.update(2.0, ORIGIN);
    expect(duringDelay.wave1ClearedNow).toBe(false);

    // Trigger Wave 2 and spawn all 5 Wave 2 enemies
    manager.update(3.0, ORIGIN);
    for (let i = 0; i < 4; i += 1) {
      manager.update(0.5, ORIGIN);
    }
    for (let i = 0; i < 5; i += 1) {
      manager.notifyEnemyKilled(2);
    }

    const w2Clear = manager.update(0.1, ORIGIN);
    expect(w2Clear.wave2ClearedNow).toBe(true);
    expect(w2Clear.allWavesCleared).toBe(true);

    // Must not emit Wave 2 cleared again
    const afterClear = manager.update(1.0, ORIGIN);
    expect(afterClear.wave2ClearedNow).toBe(false);
  });

  it('tracks the 90 s timed chest timer across stages and freezes when paused', () => {
    const timer = new TimedChestTimer(data.items.timedChest.intervalSeconds);
    expect(timer.tick(45, false)).toBe(false);
    expect(timer.getRemainingSeconds()).toBeCloseTo(45, 5);

    // Paused ticks do not advance the timer
    expect(timer.tick(60, true)).toBe(false);
    expect(timer.getRemainingSeconds()).toBeCloseTo(45, 5);

    expect(timer.tick(44.9, false)).toBe(false);
    expect(timer.tick(0.1, false)).toBe(true);
    expect(timer.getRemainingSeconds()).toBeCloseTo(90, 5);
  });

  it('calculates timed chest cost as 30 + 2 * stage', () => {
    expect(getTimedChestCost(1, data.items.timedChest)).toBe(32);
    expect(getTimedChestCost(5, data.items.timedChest)).toBe(40);
    expect(getTimedChestCost(10, data.items.timedChest)).toBe(50);
  });

  it('matches 70/25/5 rarity odds for normal chests and forbids Common in boss chests', () => {
    const trials = 3000;
    const rng = createSeededRng(90210);
    const counts = { common: 0, rare: 0, epic: 0 };

    for (let i = 0; i < trials; i += 1) {
      const rarity = rollChestRarity(
        data.items.chestOdds,
        ['common', 'rare', 'epic'],
        rng,
      );
      counts[rarity] += 1;
    }

    expect(counts.common / trials).toBeGreaterThanOrEqual(0.67);
    expect(counts.common / trials).toBeLessThanOrEqual(0.73);
    expect(counts.rare / trials).toBeGreaterThanOrEqual(0.22);
    expect(counts.rare / trials).toBeLessThanOrEqual(0.28);
    expect(counts.epic / trials).toBeGreaterThanOrEqual(0.035);
    expect(counts.epic / trials).toBeLessThanOrEqual(0.065);

    const bossRng = createSeededRng(777);
    for (let i = 0; i < 300; i += 1) {
      const item = rollChestItem(data.items, 'boss', bossRng);
      expect(item.rarity === 'rare' || item.rarity === 'epic').toBe(true);
    }
  });

  it('stacks chest items accurately, caps Armor plate at 50%, and consumes Second wind once', () => {
    const inv = new ItemInventory();
    const byId = (id: string) => {
      const found = data.items.items.find((i) => i.id === id);
      if (!found) {
        throw new Error(`Missing item ${id}`);
      }
      return found;
    };

    expect(inv.addItem(byId('medkit')).medkitAdded).toBe(true);
    expect(inv.getMedkitCharges()).toBe(3);
    expect(inv.consumeMedkit()).toBe(45);
    expect(inv.getMedkitCharges()).toBe(2);
    inv.addItem(byId('boots'));
    inv.addItem(byId('boots'));
    inv.addItem(byId('whetstone_scope'));
    inv.addItem(byId('quick_hands'));
    inv.addItem(byId('magnet'));
    for (let i = 0; i < 7; i += 1) {
      inv.addItem(byId('armor_plate'));
    }
    inv.addItem(byId('second_wind'));

    const mods = inv.getModifiers(data.items);
    expect(mods.moveSpeedMultiplier).toBeCloseTo(1.2, 5);
    expect(mods.weaponDamageMultiplier).toBeCloseTo(1.15, 5);
    expect(mods.attackSpeedMultiplier).toBeCloseTo(1.12, 5);
    expect(mods.magnetRadiusMultiplier).toBeCloseTo(1.35, 5);
    expect(mods.damageTakenReduction).toBeCloseTo(0.5, 5);
    expect(mods.reviveCharges).toBe(1);

    expect(inv.consumeRevive()).toBeCloseTo(0.3, 5);
    expect(inv.consumeRevive()).toBeNull();
    expect(inv.getReviveCharges()).toBe(0);
  });

  it('scales enemy HP by 1.08x and damage by 1.05x per stage', () => {
    expect(getEnemyHpMultiplier(1, data.stages.difficulty)).toBeCloseTo(1.0, 5);
    expect(getEnemyDamageMultiplier(1, data.stages.difficulty)).toBeCloseTo(1.0, 5);
    expect(getEnemyHpMultiplier(5, data.stages.difficulty)).toBeCloseTo(Math.pow(1.08, 4), 5);
    expect(getEnemyDamageMultiplier(5, data.stages.difficulty)).toBeCloseTo(Math.pow(1.05, 4), 5);

    const s5 = scaleEnemyStats(45, 8, 5, data.stages.difficulty);
    expect(s5.maxHp).toBe(Math.round(45 * Math.pow(1.08, 4)));
    expect(s5.damage).toBe(Math.round(8 * Math.pow(1.05, 4)));
  });
});
