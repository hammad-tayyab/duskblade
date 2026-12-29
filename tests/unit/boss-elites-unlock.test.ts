import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { IronGolemController, type IronGolemStats } from '../../src/entities/boss';
import { VillagerController, type VillagerStats } from '../../src/entities/enemy';
import { isBlockedByFrontShield } from '../../src/systems/combat';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';
import { WeaponProgression } from '../../src/systems/progression';
import { computeStageComposition } from '../../src/systems/waves';

describe('Elites, Watchman shield, Iron Golem boss, and weapon unlock (Sprint 6)', () => {
  const data = loadGameData();
  const bounds = { halfWidth: 25, halfDepth: 25 };

  let world: PhysicsWorld | null = null;
  let watchman: VillagerController | null = null;
  let golem: IronGolemController | null = null;

  afterEach(() => {
    watchman?.dispose();
    watchman = null;
    golem?.dispose();
    golem = null;
    world?.dispose();
    world = null;
  });

  it('includes a weaponized villager in Stage 1 and adds watchman from Stage 2 onward', () => {
    const s1 = computeStageComposition(1, data.stages.difficulty);
    expect(s1.total).toBe(6);
    expect(s1.eliteScheduleWave2).toEqual(['weaponized_villager']);

    const s3 = computeStageComposition(3, data.stages.difficulty);
    expect(s3.totalElite).toBeGreaterThanOrEqual(2);
    expect(
      [...s3.eliteScheduleWave1, ...s3.eliteScheduleWave2].includes('watchman'),
    ).toBe(true);
    expect(
      [...s3.eliteScheduleWave1, ...s3.eliteScheduleWave2].includes('weaponized_villager'),
    ).toBe(true);
  });

  it('blocks frontal hits on Watchman and deals full damage when flanked from behind', async () => {
    const entry = data.enemies.maps.urban.elite.find((e) => e.id === 'watchman')!;
    const stats: VillagerStats = {
      maxHp: entry.maxHp!,
      moveSpeed: entry.moveSpeed!,
      damage: entry.damage!,
      attackRange: entry.attackRange!,
      attackWindupSeconds: entry.attackWindupSeconds!,
      attackCooldownSeconds: entry.attackCooldownSeconds!,
      knockback: entry.knockback!,
      colliderRadius: entry.colliderRadius!,
      colliderHalfHeight: entry.colliderHalfHeight!,
      frontBlockArcDeg: entry.frontBlockArcDeg,
      frontBlockDamageMultiplier: entry.frontBlockDamageMultiplier,
    };

    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 25, y: 0.5, z: 25 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    // Facing +Z (yaw = 0)
    expect(
      isBlockedByFrontShield({ x: 0, y: 0, z: 3 }, { x: 0, y: 0, z: 0 }, 0, 115),
    ).toBe(true);
    expect(
      isBlockedByFrontShield({ x: 0, y: 0, z: -3 }, { x: 0, y: 0, z: 0 }, 0, 115),
    ).toBe(false);

    watchman = new VillagerController(world, stats, bounds, { x: 0, z: 0 }, 'watchman', 'elite');
    world.syncQueries();

    const frontHit = watchman.takeDirectionalDamage(
      25,
      { x: 0, y: 0, z: 3 },
      0,
      0,
      0.12,
    );
    expect(frontHit.blockedByShield).toBe(true);
    expect(frontHit.applied).toBeLessThan(25);

    const backHit = watchman.takeDirectionalDamage(
      25,
      { x: 0, y: 0, z: -3 },
      0,
      0,
      0.12,
    );
    expect(backHit.blockedByShield).toBe(false);
    expect(backHit.applied).toBe(25);
  });

  it('telegraphs Iron Golem slam, hits grounded player in radius, and misses jumping players', async () => {
    const b = data.enemies.maps.urban.bosses.find((boss) => boss.id === 'iron_golem')!;
    const stats: IronGolemStats = {
      maxHp: b.maxHp!,
      moveSpeed: b.moveSpeed!,
      damage: b.damage!,
      attackRange: b.attackRange!,
      attackWindupSeconds: b.attackWindupSeconds!,
      attackCooldownSeconds: b.attackCooldownSeconds!,
      knockback: b.knockback!,
      colliderRadius: b.colliderRadius!,
      colliderHalfHeight: b.colliderHalfHeight!,
      slamDamage: b.slamDamage!,
      slamRadius: b.slamRadius!,
      slamWindupSeconds: b.slamWindupSeconds!,
      slamRecoverSeconds: b.slamRecoverSeconds!,
      slamCooldownSeconds: b.slamCooldownSeconds!,
      slamJumpClearanceY: b.slamJumpClearanceY!,
    };

    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 25, y: 0.5, z: 25 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    golem = new IronGolemController(world, stats, bounds, { x: 0, z: 0 });
    world.syncQueries();

    let slamEventHit: boolean | null = null;
    for (let i = 0; i < 400 && slamEventHit === null; i += 1) {
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        const ev = golem?.updateFixed(dt, { x: 0, y: 0, z: 4.0 }, true);
        if (ev?.type === 'slam') {
          slamEventHit = ev.hitPlayer;
        }
      });
    }
    expect(slamEventHit).toBe(true);

    // Fresh golem: player jumps above slamJumpClearanceY -> slam misses!
    golem.dispose();
    golem = new IronGolemController(world, stats, bounds, { x: 0, z: 0 });
    world.syncQueries();

    let jumpedSlamHit: boolean | null = null;
    for (let i = 0; i < 400 && jumpedSlamHit === null; i += 1) {
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        const ev = golem?.updateFixed(dt, { x: 0, y: 1.8, z: 4.0 }, true);
        if (ev?.type === 'slam') {
          jumpedSlamHit = ev.hitPlayer;
        }
      });
    }
    expect(jumpedSlamHit).toBe(false);

    // Defeat Iron Golem cleanly (current HP is 2200)
    const lethal = golem.takeDamage(golem.getMaxHp() + 50, 0, 0, 0.12);
    expect(lethal.died).toBe(true);
    expect(golem.isAlive()).toBe(false);
    expect(golem.getState()).toBe('dead');
  });

  it('unlocks Steel Blade and Warbow together after Stage 5 Iron Golem strictly once', () => {
    const prog = new WeaponProgression();
    expect(prog.getActiveWeaponId()).toBe('fists');
    expect(prog.isUnlocked('melee')).toBe(false);
    expect(prog.isUnlocked('bow')).toBe(false);

    const first = prog.unlockAfterBossStage(5, data.weapons.weapons);
    expect(first).toEqual({
      unlocked: true,
      weaponId: 'melee',
      weaponName: 'Steel Blade',
      unlockedWeaponIds: ['melee', 'bow'],
      unlockedWeaponNames: ['Steel Blade', 'Warbow'],
    });
    expect(prog.getActiveWeaponId()).toBe('melee');
    expect(prog.isUnlocked('melee')).toBe(true);
    expect(prog.isUnlocked('bow')).toBe(true);

    // Calling again for Stage 5 must not unlock or re-trigger
    const second = prog.unlockAfterBossStage(5, data.weapons.weapons);
    expect(second).toEqual({
      unlocked: false,
      weaponId: null,
      weaponName: null,
      unlockedWeaponIds: [],
      unlockedWeaponNames: [],
    });

    prog.reset();
    expect(prog.getActiveWeaponId()).toBe('fists');
    expect(prog.isUnlocked('melee')).toBe(false);
  });
});
