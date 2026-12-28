import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { createSeededRng, rollEnemyDrops } from '../../src/systems/loot';
import { WeaponProgression } from '../../src/systems/progression';
import { WeaponLoadout } from '../../src/systems/weapons';

describe('All 7 weapons, ammo consumption, fallback, and drops (Sprint 7)', () => {
  const data = loadGameData();
  const byId = (id: string) => {
    const found = data.weapons.weapons.find((w) => w.id === id);
    if (!found) {
      throw new Error(`Missing weapon ${id}`);
    }
    return found;
  };

  it('defines distinct combat and ammo profiles for all 7 weapons', () => {
    expect(data.weapons.weapons).toHaveLength(7);
    const bow = byId('bow');
    const pistol = byId('pistol');
    const shotgun = byId('shotgun');
    const ar = byId('ar');
    const rpg = byId('rpg');

    expect(bow.pierce).toBeGreaterThanOrEqual(2);
    expect(shotgun.pellets).toBeGreaterThanOrEqual(5);
    expect(ar.cooldownSeconds!).toBeLessThan(pistol.cooldownSeconds!);
    expect(rpg.blastRadius).toBeGreaterThan(0);
    expect(rpg.damage!).toBeGreaterThan(bow.damage!);
  });

  it('auto-switches to melee when ammo runs out and restores weapon when ammo is picked up', () => {
    const loadout = new WeaponLoadout();
    const prog = new WeaponProgression();
    const rpg = byId('rpg');

    loadout.refillWeaponAmmo(rpg, 1.0);
    expect(loadout.getAmmo('rockets')).toBe(rpg.baseMaxAmmo);

    // Fire until empty (8 rockets)
    for (let i = 0; i < (rpg.baseMaxAmmo ?? 8) - 1; i += 1) {
      const shot = loadout.consumeShot(rpg, data.weapons.emptyAmmoFallback);
      expect(shot.fired).toBe(true);
      expect(shot.fellBackToMelee).toBe(false);
    }

    const lastShot = loadout.consumeShot(rpg, data.weapons.emptyAmmoFallback);
    expect(lastShot.fired).toBe(true);
    expect(lastShot.remainingAmmo).toBe(0);
    expect(lastShot.fellBackToMelee).toBe(true);
    expect(lastShot.nextWeaponId).toBe('melee');

    prog.forceFallbackWeapon('melee');
    expect(prog.getActiveWeaponId()).toBe('melee');

    // Picking up rockets with Ammo Pouch (+30%) respects enlarged max capacity
    const expandedMax = loadout.getMaxAmmo(rpg, 1.3);
    expect(expandedMax).toBe(Math.round((rpg.baseMaxAmmo ?? 8) * 1.3));

    const picked = loadout.addAmmo('rockets', 2, data.weapons.weapons, 1.3, prog.getActiveWeaponId());
    expect(picked.added).toBe(2);
    expect(picked.currentAmmo).toBe(2);
    expect(picked.maxAmmo).toBe(expandedMax);
    expect(picked.restoredWeaponId).toBe('rpg');
  });

  it('rolls ammo drops at 30% basic, 70% elite, and 100% boss for ranged weapons with fixed seed', () => {
    const trials = 2000;
    const rng = createSeededRng(314159);
    const pistol = byId('pistol');

    let basicDrops = 0;
    let eliteDrops = 0;
    let bossDrops = 0;

    for (let i = 0; i < trials; i += 1) {
      if (
        rollEnemyDrops({
          tier: 'basic',
          dropsTable: data.enemies.drops,
          baseHealDropChance: data.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: pistol.healDropMultiplier,
          rng,
          weaponAmmoDrop: pistol.ammoDrop,
          weaponAmmoDropAmount: pistol.ammoDropAmount,
        }).ammo
      ) {
        basicDrops += 1;
      }
      if (
        rollEnemyDrops({
          tier: 'elite',
          dropsTable: data.enemies.drops,
          baseHealDropChance: data.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: pistol.healDropMultiplier,
          rng,
          weaponAmmoDrop: pistol.ammoDrop,
          weaponAmmoDropAmount: pistol.ammoDropAmount,
        }).ammo
      ) {
        eliteDrops += 1;
      }
      if (
        rollEnemyDrops({
          tier: 'boss',
          dropsTable: data.enemies.drops,
          baseHealDropChance: data.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: pistol.healDropMultiplier,
          rng,
          weaponAmmoDrop: pistol.ammoDrop,
          weaponAmmoDropAmount: pistol.ammoDropAmount,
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
