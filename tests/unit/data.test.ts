import { describe, expect, it } from 'vitest';
import { getMapForStage, loadGameData } from '../../src/data';

describe('Balance data JSON (src/data)', () => {
  it('loads and validates all PLAN.md invariants', () => {
    const data = loadGameData();

    // Weapons (7 progressive melee tiers + Warbow at Stage 6 + Assault Rifle at Stage 31)
    expect(data.weapons.weapons).toHaveLength(9);
    expect(data.weapons.throwable.id).toBe('throwing_hatchet');
    expect(data.weapons.throwable.unlockStage).toBe(10);
    expect(data.weapons.throwable.baseMaxAmmo).toBeGreaterThan(0);
    expect(data.weapons.throwable.crateRefillAmount).toBeGreaterThan(0);
    expect(data.weapons.emptyAmmoFallback).toBe('melee');
    expect(data.weapons.weapons[0]?.id).toBe('fists');
    expect(data.weapons.weapons[0]?.ammoDrop).toBeNull();
    expect(data.weapons.weapons[0]?.healDropMultiplier).toBe(1);
    expect(data.weapons.weapons[0]?.damage).toBe(25);
    expect(data.weapons.weapons[0]?.range).toBeGreaterThanOrEqual(3.5);
    expect(data.weapons.weapons[0]?.cooldownSeconds).toBeGreaterThan(0);
    expect(data.stages.combat.spawnIntervalSeconds).toBeGreaterThanOrEqual(0.5);
    expect(data.stages.combat.spawnIntervalSeconds).toBeLessThanOrEqual(0.8);
    expect(data.stages.combat.minSpawnDistance).toBeGreaterThanOrEqual(14);
    expect(data.stages.pickups.healRestoreHp).toBeGreaterThan(0);
    expect(data.stages.pickups.magnetRadius).toBeGreaterThanOrEqual(
      data.stages.pickups.pickupRadius,
    );
    expect(data.stages.chests.interactRadius).toBeGreaterThan(0);
    expect(data.weapons.weapons[1]?.damage).toBeGreaterThan(data.weapons.weapons[0]!.damage!);
    expect(data.enemies.maps.urban.elite[0]?.maxHp).toBeGreaterThan(0);
    expect(data.enemies.maps.urban.elite[1]?.frontBlockArcDeg).toBeGreaterThan(0);
    expect(data.enemies.maps.urban.bosses[0]?.slamRadius).toBeGreaterThan(0);
    expect(data.enemies.maps.urban.bosses[1]?.spinRadius).toBeGreaterThan(0);
    expect(data.enemies.maps.urban.basic[1]?.moveSpeed).toBeGreaterThan(
      data.enemies.maps.urban.basic[0]!.moveSpeed!,
    );
    expect(data.enemies.maps.urban.basic[2]?.projectileSpeed).toBeGreaterThan(0);
    for (const w of data.weapons.weapons) {
      expect(w.damage).toBeGreaterThan(0);
      if (w.ammoDrop !== null) {
        expect(w.baseMaxAmmo).toBeGreaterThan(0);
        expect(w.ammoDropAmount).toBeGreaterThan(0);
      }
    }
    // Map resolution across all 36 stages (including Stage 36 Swamp)
    expect(getMapForStage(1, data.stages).id).toBe('urban');
    expect(getMapForStage(12, data.stages).id).toBe('urban');
    expect(getMapForStage(13, data.stages).id).toBe('countryside');
    expect(getMapForStage(24, data.stages).id).toBe('countryside');
    expect(getMapForStage(25, data.stages).id).toBe('snow');
    expect(getMapForStage(35, data.stages).id).toBe('snow');
    expect(getMapForStage(36, data.stages).id).toBe('swamp');
    expect(data.enemies.maps.swamp.revivesAllBosses).toBe(true);
    // All 3 maps have fully populated enemy & boss stats
    for (const mapId of ['urban', 'countryside', 'snow'] as const) {
      const roster = data.enemies.maps[mapId];
      for (const e of [...roster.basic, ...roster.elite, ...roster.bosses]) {
        expect(e.maxHp).toBeGreaterThan(0);
        expect(e.damage).toBeGreaterThan(0);
      }
    }
    expect(data.weapons.weapons[1]?.id).toBe('melee');
    expect(data.weapons.weapons[1]?.ammoDrop).toBeNull();
    expect(data.weapons.weapons[1]?.healDropMultiplier).toBe(1);
    expect(data.stages.player.milestoneIntervalStages).toBe(5);
    expect(data.stages.player.milestoneMaxHpBonus).toBe(25);
    expect(data.stages.player.milestoneDamageBonusPct).toBeCloseTo(0.15, 5);

    // Stages & difficulty
    expect(data.stages.totalStages).toBe(36);
    expect(data.stages.wavesPerStage).toBe(2);
    expect(data.stages.wave2DelayAfterClearSeconds).toBe(4);
    expect(data.stages.wave2ForcedStartSeconds).toBe(35);
    expect(data.stages.bossStages).toEqual([5, 10, 15, 20, 25, 30, 35, 36]);
    expect(data.stages.player.maxHp).toBe(100);
    expect(data.stages.player.baseHealDropChance).toBe(0.2);
    expect(data.stages.player.healDropEveryNKills).toBe(5);
    expect(data.stages.player.dashCooldownSeconds).toBe(1.5);
    expect(data.stages.player.moveSpeed).toBeGreaterThan(0);
    expect(data.stages.player.dashSpeed).toBeGreaterThan(data.stages.player.moveSpeed);
    expect(data.stages.player.dashDurationSeconds).toBeGreaterThan(0);
    expect(data.stages.player.dashInvulnerabilitySeconds).toBeGreaterThanOrEqual(
      data.stages.player.dashDurationSeconds,
    );
    expect(data.stages.player.jumpSpeed).toBeGreaterThan(0);
    expect(data.stages.player.gravity).toBeGreaterThan(0);
    expect(data.stages.player.colliderRadius).toBeGreaterThan(0);
    expect(data.stages.player.colliderHalfHeight).toBeGreaterThan(0);
    expect(data.stages.camera.distance).toBe(6);
    expect(data.stages.camera.initialHeight).toBe(2.5);
    expect(data.stages.camera.fov).toBe(70);
    expect(data.stages.camera.minPitchDeg).toBe(-20);
    expect(data.stages.camera.maxPitchDeg).toBe(50);
    expect(data.stages.maps).toHaveLength(4);
    for (const map of data.stages.maps) {
      expect(map.arenaBounds.halfWidth).toBeGreaterThan(data.stages.player.colliderRadius * 2);
      expect(map.arenaBounds.halfDepth).toBeGreaterThan(data.stages.player.colliderRadius * 2);
    }
    expect(data.stages.difficulty.enemyHpMultiplierPerStage).toBe(1.08);
    expect(data.stages.difficulty.enemyDamageMultiplierPerStage).toBe(1.05);
    expect(data.stages.difficulty.enemyCountBase).toBe(4);
    expect(data.stages.difficulty.enemyCountPerStage).toBe(2);
    expect(data.stages.difficulty.maxAliveEnemies).toBe(40);

    // No shop & chest rules
    expect(data.items.shopEnabled).toBe(false);
    expect(data.items.medkitStartCount).toBe(2);
    expect(data.items.medkitHealAmount).toBe(45);
    expect(data.items.items).toHaveLength(14);
    const oddsSum =
      data.items.chestOdds.common +
      data.items.chestOdds.rare +
      data.items.chestOdds.epic;
    expect(oddsSum).toBeCloseTo(1.0, 9);
    expect(data.items.timedChest.intervalSeconds).toBe(90);
    expect(data.items.timedChest.costBase).toBe(30);
    expect(data.items.timedChest.costPerStage).toBe(2);
    expect(data.items.bossChest.free).toBe(true);
    expect(data.items.bossChest.allowedRarities).toEqual(['rare', 'epic']);

    // Enemies & drop table
    expect(data.enemies.drops.basic).toEqual({
      goldMin: 1,
      goldMax: 3,
      xp: 10,
      ammoChance: 0.3,
    });
    expect(data.enemies.drops.elite).toEqual({
      goldMin: 8,
      goldMax: 12,
      xp: 35,
      ammoChance: 0.7,
    });
    expect(data.enemies.drops.boss).toEqual({
      goldMin: 60,
      goldMax: 60,
      xp: 150,
      ammoChance: 1.0,
    });
  });
});
