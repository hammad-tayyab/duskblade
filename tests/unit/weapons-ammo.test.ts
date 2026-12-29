import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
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

  it('defines 7 progressive melee tiers (+10% range / +15% damage) plus Warbow', () => {
    expect(data.weapons.weapons).toHaveLength(8);
    const bow = byId('bow');
    expect(bow.stageStart).toBe(6);
    expect(bow.pierce).toBeGreaterThanOrEqual(3);
    expect(bow.damage!).toBeGreaterThan(byId('melee').damage!);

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
