import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { ButcherController, type ButcherStats } from '../../src/entities/boss';
import { VillagerController, type VillagerStats } from '../../src/entities/enemy';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';
import { WeaponProgression } from '../../src/systems/progression';
import { WaveManager } from '../../src/systems/waves';

const SPAWNS: Array<[number, number]> = [
  [0, -18],
  [18, 0],
  [0, 18],
  [-18, 0],
];

describe('Urban complete enemies & Butcher boss (Sprint 8)', () => {
  const data = loadGameData();
  const bounds = { halfWidth: 30, halfDepth: 30 };

  let world: PhysicsWorld | null = null;
  let thrower: VillagerController | null = null;
  let butcher: ButcherController | null = null;

  afterEach(() => {
    thrower?.dispose();
    thrower = null;
    butcher?.dispose();
    butcher = null;
    world?.dispose();
    world = null;
  });

  it('spawns all 5 Urban enemy archetypes across Stages 1–12', () => {
    const manager = new WaveManager({
      spawnPoints: SPAWNS,
      spawnIntervalSeconds: 0.1,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: 5,
      wave2ForcedStartSeconds: 60,
      difficulty: data.stages.difficulty,
    });

    const seen = new Set<string>();
    for (const stage of [1, 2, 4, 8, 12]) {
      manager.startStage(stage);
      const tick = manager.update(65, { x: 0, y: 0, z: 0 });
      for (const s of tick.spawned) {
        seen.add(s.archetypeId);
      }
    }

    expect(seen.has('villager')).toBe(true);
    expect(seen.has('stray_dog')).toBe(true);
    expect(seen.has('thrower')).toBe(true);
    expect(seen.has('weaponized_villager')).toBe(true);
    expect(seen.has('watchman')).toBe(true);
  });

  it('Thrower lobs a ballistic rock projectile at midrange', async () => {
    const t = data.enemies.maps.urban.basic.find((e) => e.id === 'thrower')!;
    const stats: VillagerStats = {
      maxHp: t.maxHp!,
      moveSpeed: t.moveSpeed!,
      damage: t.damage!,
      attackRange: t.attackRange!,
      attackWindupSeconds: t.attackWindupSeconds!,
      attackCooldownSeconds: t.attackCooldownSeconds!,
      knockback: t.knockback!,
      colliderRadius: t.colliderRadius!,
      colliderHalfHeight: t.colliderHalfHeight!,
      preferredRange: t.preferredRange,
      projectileSpeed: t.projectileSpeed,
      projectileGravity: t.projectileGravity,
    };

    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 30, y: 0.5, z: 30 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    thrower = new VillagerController(world, stats, bounds, { x: 0, z: -11 }, 'thrower', 'basic');
    world.syncQueries();

    let firedProjectile = false;
    for (let i = 0; i < 120 && !firedProjectile; i += 1) {
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        const strike = thrower?.updateFixed(dt, { x: 0, y: 0, z: 0 }, true, []);
        if (strike?.projectile) {
          firedProjectile = true;
          expect(strike.projectile.velocity.z).toBeGreaterThan(0);
          expect(strike.projectile.velocity.y).toBeGreaterThan(0);
          expect(strike.projectile.gravity).toBeGreaterThan(0);
        }
      });
    }
    expect(firedProjectile).toBe(true);
  });

  it('Butcher executes charge and cleaver spin and unlocks Bow strictly once at Stage 10', async () => {
    const b = data.enemies.maps.urban.bosses.find((boss) => boss.id === 'butcher')!;
    const stats: ButcherStats = {
      maxHp: b.maxHp!,
      moveSpeed: b.moveSpeed!,
      damage: b.damage!,
      attackRange: b.attackRange!,
      attackWindupSeconds: b.attackWindupSeconds!,
      attackCooldownSeconds: b.attackCooldownSeconds!,
      knockback: b.knockback!,
      colliderRadius: b.colliderRadius!,
      colliderHalfHeight: b.colliderHalfHeight!,
      chargeDamage: b.chargeDamage!,
      chargeSpeed: b.chargeSpeed!,
      chargeWindupSeconds: b.chargeWindupSeconds!,
      chargeDurationSeconds: b.chargeDurationSeconds!,
      chargeCooldownSeconds: b.chargeCooldownSeconds!,
      chargeRecoverSeconds: b.chargeRecoverSeconds!,
      spinRadius: b.spinRadius!,
      spinTickDamage: b.spinTickDamage!,
      spinTickIntervalSeconds: b.spinTickIntervalSeconds!,
      spinWindupSeconds: b.spinWindupSeconds!,
      spinDurationSeconds: b.spinDurationSeconds!,
      spinCooldownSeconds: b.spinCooldownSeconds!,
      spinRecoverSeconds: b.spinRecoverSeconds!,
    };

    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 30, y: 0.5, z: 30 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    butcher = new ButcherController(world, stats, bounds, { x: 0, z: -10 });
    world.syncQueries();

    let sawCharge = false;
    let sawSpin = false;
    for (let i = 0; i < 650 && (!sawCharge || !sawSpin); i += 1) {
      const targetPos = sawCharge
        ? { x: 0, y: 0, z: butcher.getPosition().z + 2.5 }
        : { x: 0, y: 0, z: butcher.getPosition().z + 10.0 };
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        const ev = butcher?.updateFixed(dt, targetPos, true);
        if (butcher?.getState() === 'charging' || ev?.type === 'charge') {
          sawCharge = true;
        }
        if (butcher?.getState() === 'spinning' || ev?.type === 'spin') {
          sawSpin = true;
        }
      });
    }

    expect(sawCharge).toBe(true);
    expect(sawSpin).toBe(true);

    const lethal = butcher.takeDamage(butcher.getMaxHp() + 50, 0, 0, 0.12);
    expect(lethal.died).toBe(true);
    expect(butcher.isAlive()).toBe(false);

    const prog = new WeaponProgression();
    expect(prog.unlockAfterBossStage(10, data.weapons.weapons)).toEqual({
      unlocked: true,
      weaponId: 'battle_axe',
      weaponName: 'Twin War Axe',
      unlockedWeaponIds: ['battle_axe'],
      unlockedWeaponNames: ['Twin War Axe'],
    });
    expect(prog.unlockAfterBossStage(10, data.weapons.weapons)).toEqual({
      unlocked: false,
      weaponId: null,
      weaponName: null,
      unlockedWeaponIds: [],
      unlockedWeaponNames: [],
    });
  });
});
