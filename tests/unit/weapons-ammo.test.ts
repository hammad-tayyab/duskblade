import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import {
  isThrowingEnemyArchetype,
  selectClosestAutoTarget,
  selectHatchetTarget,
  type AutoTargetCandidate,
} from '../../src/systems/combat';
import { createSeededRng, rollEnemyDrops } from '../../src/systems/loot';
import { WeaponProgression } from '../../src/systems/progression';
import { WeaponLoadout } from '../../src/systems/weapons';

describe('Melee tiers + Warbow roster, ammo consumption, fallback, and drops', () => {
  const data = loadGameData();
  const byId = (id: string) => {
    const found = data.weapons.weapons.find((w) => w.id === id);
    if (!found) {
      throw new Error(`Missing weapon ${id}`);
    }
    return found;
  };

  it('defines 7 progressive melee tiers (+10% range / +15% damage) plus Warbow and Slot 9 AR', () => {
    expect(data.weapons.weapons).toHaveLength(9);
    const bow = byId('bow');
    expect(bow.stageStart).toBe(6);
    expect(bow.pierce).toBeGreaterThanOrEqual(3);
    expect(bow.damage!).toBeGreaterThan(byId('melee').damage!);

    const ar = byId('ar');
    expect(ar.stageStart).toBe(31);
    expect(ar.fireMode).toBe('projectile');
    expect(ar.ammoDrop).toBe('rifle_rounds');
    expect(ar.damage!).toBeGreaterThanOrEqual(75);
    expect(ar.baseMaxAmmo).toBeGreaterThanOrEqual(100);
    expect(ar.cooldownSeconds!).toBeLessThanOrEqual(0.15);

    // Boss Stage 30 unlocks both Duskblade (Slot 8) and Assault Rifle (Slot 9) together
    const prog = new WeaponProgression();
    const unlock30 = prog.unlockAfterBossStage(30, data.weapons.weapons);
    expect(unlock30.unlocked).toBe(true);
    expect(unlock30.unlockedWeaponIds).toEqual(['sunblade', 'ar']);

    const meleeOrder = [
      'fists',
      'melee',
      'battle_axe',
      'halberd',
      'greatsword',
      'frost_glaive',
      'sunblade',
    ].map(byId);

    for (let i = 1; i < meleeOrder.length; i += 1) {
      expect(meleeOrder[i].range!).toBeGreaterThanOrEqual(meleeOrder[i - 1].range! * 1.09);
      expect(meleeOrder[i].damage!).toBeGreaterThanOrEqual(
        Math.floor(meleeOrder[i - 1].damage! * 1.14),
      );
    }
  });

  it('tracks Level 10 Q Throwing Hatchet charges and refills from ammo crates', () => {
    const loadout = new WeaponLoadout();
    const throwCfg = data.weapons.throwable;

    loadout.refillThrowable(throwCfg.baseMaxAmmo, 1.0);
    expect(loadout.getThrowableAmmo()).toBe(throwCfg.baseMaxAmmo);

    // Throw twice
    expect(loadout.consumeThrowable()).toEqual({
      thrown: true,
      remainingAmmo: throwCfg.baseMaxAmmo - 1,
    });
    expect(loadout.consumeThrowable()).toEqual({
      thrown: true,
      remainingAmmo: throwCfg.baseMaxAmmo - 2,
    });

    // Refill from ammo crate (clamped to max with Ammo Pouch multiplier)
    const refilled = loadout.addThrowableAmmo(
      throwCfg.crateRefillAmount,
      throwCfg.baseMaxAmmo,
      1.0,
    );
    expect(refilled.added).toBe(Math.min(2, throwCfg.crateRefillAmount));
    expect(loadout.getThrowableAmmo()).toBe(throwCfg.baseMaxAmmo);

    // Drain to 0 then confirm throwing is blocked until refilled
    for (let i = 0; i < throwCfg.baseMaxAmmo; i += 1) {
      expect(loadout.consumeThrowable().thrown).toBe(true);
    }
    expect(loadout.consumeThrowable()).toEqual({ thrown: false, remainingAmmo: 0 });
  });

  it('auto-targets AR at closest enemy and prioritizes Hatchet: throwing -> strongest -> closest', () => {
    expect(isThrowingEnemyArchetype('thrower')).toBe(true);
    expect(isThrowingEnemyArchetype('poacher')).toBe(true);
    expect(isThrowingEnemyArchetype('hunter')).toBe(true);
    expect(isThrowingEnemyArchetype('ice_scout')).toBe(true);
    expect(isThrowingEnemyArchetype('avalanche_bomber')).toBe(true);
    expect(isThrowingEnemyArchetype('villager')).toBe(false);

    const origin = { x: 0, y: 0, z: 0 };
    const villagerNear: AutoTargetCandidate = {
      id: 1,
      position: { x: 0, y: 0, z: -3 },
      aimY: 1,
      tier: 'basic',
      isThrowing: false,
      maxHp: 45,
    };
    const eliteMid: AutoTargetCandidate = {
      id: 2,
      position: { x: 0, y: 0, z: -8 },
      aimY: 1,
      tier: 'elite',
      isThrowing: false,
      maxHp: 120,
    };
    const bossFar: AutoTargetCandidate = {
      id: 3,
      position: { x: 0, y: 0, z: -15 },
      aimY: 1.35,
      tier: 'boss',
      isThrowing: false,
      maxHp: 3400,
    };
    const throwerFar: AutoTargetCandidate = {
      id: 4,
      position: { x: 0, y: 0, z: -20 },
      aimY: 1,
      tier: 'basic',
      isThrowing: true,
      maxHp: 38,
    };
    const throwerCloser: AutoTargetCandidate = {
      id: 5,
      position: { x: 0, y: 0, z: -12 },
      aimY: 1,
      tier: 'basic',
      isThrowing: true,
      maxHp: 38,
    };

    // AR always targets closest enemy overall
    expect(
      selectClosestAutoTarget(origin, [throwerFar, bossFar, eliteMid, villagerNear], 48)?.id,
    ).toBe(1);
    expect(selectClosestAutoTarget(origin, [throwerFar], 10)).toBeNull();

    // Hatchet Tier 1: closest throwing enemy beats closer boss/elite/basic
    expect(
      selectHatchetTarget(origin, [villagerNear, eliteMid, bossFar, throwerFar, throwerCloser])?.id,
    ).toBe(5);

    // Hatchet Tier 2a: no throwing enemies -> closest strongest (Boss beats closer Elite/Basic)
    const bossCloser: AutoTargetCandidate = {
      id: 6,
      position: { x: 0, y: 0, z: -11 },
      aimY: 1.35,
      tier: 'boss',
      isThrowing: false,
      maxHp: 2200,
    };
    expect(selectHatchetTarget(origin, [villagerNear, eliteMid, bossFar, bossCloser])?.id).toBe(6);

    // Hatchet Tier 2b: no throwing enemies or bosses -> closest Elite beats closer Basic
    const eliteFar: AutoTargetCandidate = {
      id: 7,
      position: { x: 0, y: 0, z: -14 },
      aimY: 1,
      tier: 'elite',
      isThrowing: false,
      maxHp: 155,
    };
    expect(selectHatchetTarget(origin, [villagerNear, eliteFar, eliteMid])?.id).toBe(2);

    // Hatchet Tier 3: only basic enemies -> closest enemy
    const villagerFar: AutoTargetCandidate = {
      id: 8,
      position: { x: 0, y: 0, z: -9 },
      aimY: 1,
      tier: 'basic',
      isThrowing: false,
      maxHp: 45,
    };
    expect(selectHatchetTarget(origin, [villagerFar, villagerNear])?.id).toBe(1);
  });

  it('auto-switches Bow to best unlocked melee when arrows run out and restores on pickup', () => {
    const loadout = new WeaponLoadout();
    const prog = new WeaponProgression();
    const bow = byId('bow');

    prog.unlockAfterBossStage(5, data.weapons.weapons);
    prog.unlockAfterBossStage(10, data.weapons.weapons);
    loadout.refillWeaponAmmo(bow, 1.0);
    expect(loadout.getAmmo('arrows')).toBe(bow.baseMaxAmmo);

    // Fire until empty (36 arrows)
    for (let i = 0; i < (bow.baseMaxAmmo ?? 36) - 1; i += 1) {
      const shot = loadout.consumeShot(bow, data.weapons.emptyAmmoFallback);
      expect(shot.fired).toBe(true);
      expect(shot.fellBackToMelee).toBe(false);
    }

    const lastShot = loadout.consumeShot(bow, data.weapons.emptyAmmoFallback);
    expect(lastShot.fired).toBe(true);
    expect(lastShot.remainingAmmo).toBe(0);
    expect(lastShot.fellBackToMelee).toBe(true);

    // Fallback selects highest-tier unlocked melee (Twin War Axe)
    const bestMelee = prog.getBestUnlockedMeleeId(data.weapons.weapons);
    expect(bestMelee).toBe('battle_axe');
    prog.forceFallbackWeapon('melee');
    expect(prog.getActiveWeaponId()).toBe('melee');

    // Picking up arrows with Ammo Pouch (+30%) respects enlarged max capacity
    const expandedMax = loadout.getMaxAmmo(bow, 1.3);
    expect(expandedMax).toBe(Math.round((bow.baseMaxAmmo ?? 36) * 1.3));

    const picked = loadout.addAmmo('arrows', 10, data.weapons.weapons, 1.3, prog.getActiveWeaponId());
    expect(picked.added).toBe(10);
    expect(picked.currentAmmo).toBe(10);
    expect(picked.maxAmmo).toBe(expandedMax);
    expect(picked.restoredWeaponId).toBe('bow');
  });

  it('rolls ammo drops at 30% basic, 70% elite, and 100% boss for Warbow with fixed seed', () => {
    const trials = 2000;
    const rng = createSeededRng(314159);
    const bow = byId('bow');

    let basicDrops = 0;
    let eliteDrops = 0;
    let bossDrops = 0;

    for (let i = 0; i < trials; i += 1) {
      if (
        rollEnemyDrops({
          tier: 'basic',
          dropsTable: data.enemies.drops,
          baseHealDropChance: data.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: bow.healDropMultiplier,
          rng,
          weaponAmmoDrop: bow.ammoDrop,
          weaponAmmoDropAmount: bow.ammoDropAmount,
        }).ammo
      ) {
        basicDrops += 1;
      }
      if (
        rollEnemyDrops({
          tier: 'elite',
          dropsTable: data.enemies.drops,
          baseHealDropChance: data.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: bow.healDropMultiplier,
          rng,
          weaponAmmoDrop: bow.ammoDrop,
          weaponAmmoDropAmount: bow.ammoDropAmount,
        }).ammo
      ) {
        eliteDrops += 1;
      }
      if (
        rollEnemyDrops({
          tier: 'boss',
          dropsTable: data.enemies.drops,
          baseHealDropChance: data.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: bow.healDropMultiplier,
          rng,
          weaponAmmoDrop: bow.ammoDrop,
          weaponAmmoDropAmount: bow.ammoDropAmount,
        }).ammo
      ) {
        bossDrops += 1;
      }
    }

    expect(basicDrops / trials).toBeGreaterThanOrEqual(0.26);
    expect(basicDrops / trials).toBeLessThanOrEqual(0.34);
    expect(eliteDrops / trials).toBeGreaterThanOrEqual(0.66);
    expect(eliteDrops / trials).toBeLessThanOrEqual(0.74);
    expect(bossDrops).toBe(trials);
  });
});
