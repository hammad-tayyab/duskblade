import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { VillagerController, type VillagerStats } from '../../src/entities/enemy';
import { PlayerController } from '../../src/entities/player';
import {
  applyDamage,
  computeKnockback,
  createHealth,
  isTargetInMeleeArc,
  StaggeredSpawner,
  tickHealthTimers,
} from '../../src/systems/combat';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';

describe('Combat rules (pure unit tests)', () => {
  it('applies damage, blocks while invulnerable, triggers death once, and ignores dead targets', () => {
    const hp = createHealth(100);
    expect(hp.alive).toBe(true);

    // Invulnerable block (e.g., Shift dash i-frames)
    const blocked = applyDamage(hp, 25, { invulnerable: true });
    expect(blocked).toEqual({
      applied: 0,
      blockedByInvulnerability: true,
      died: false,
      remainingHp: 100,
    });

    // Normal hit with post-hit i-frames
    const hit1 = applyDamage(hp, 30, { grantPostHitIframesSeconds: 0.35 });
    expect(hit1).toEqual({
      applied: 30,
      blockedByInvulnerability: false,
      died: false,
      remainingHp: 70,
    });

    // Immediate follow-up hit blocked by post-hit i-frames
    const duringIframes = applyDamage(hp, 30);
    expect(duringIframes.blockedByInvulnerability).toBe(true);
    expect(hp.current).toBe(70);

    // Expire i-frames
    tickHealthTimers(hp, 0.4);
    const lethal = applyDamage(hp, 200);
    expect(lethal).toEqual({
      applied: 70,
      blockedByInvulnerability: false,
      died: true,
      remainingHp: 0,
    });
    expect(hp.alive).toBe(false);

    // Dead targets ignore further damage
    const afterDeath = applyDamage(hp, 20);
    expect(afterDeath).toEqual({
      applied: 0,
      blockedByInvulnerability: false,
      died: false,
      remainingHp: 0,
    });
  });

  it('checks melee arc cone, range, and point-blank hits accurately', () => {
    const origin = { x: 0, y: 0, z: 0 };
    const forwardNorth = { x: 0, z: -1 };

    // Directly in front within range
    expect(isTargetInMeleeArc(origin, forwardNorth, { x: 0, y: 0, z: -2.0 }, 0.4, 2.4, 110)).toBe(true);
    // Out of range
    expect(isTargetInMeleeArc(origin, forwardNorth, { x: 0, y: 0, z: -4.0 }, 0.4, 2.4, 110)).toBe(false);
    // Behind player outside point-blank radius
    expect(isTargetInMeleeArc(origin, forwardNorth, { x: 0, y: 0, z: 1.5 }, 0.4, 2.4, 110)).toBe(false);
    // Point-blank hit connects even at odd angle
    expect(isTargetInMeleeArc(origin, forwardNorth, { x: 0, y: 0, z: 0.4 }, 0.4, 2.4, 110)).toBe(true);
  });

  it('hits targets in all 360° directions regardless of facing when arcDeg >= 360 and sets melee weapons to 360°', () => {
    const origin = { x: 0, y: 0, z: 0 };
    const forwardNorth = { x: 0, z: -1 };
    const directions = [
      { x: 0, z: -2.5 }, // front
      { x: 0, z: 2.5 }, // behind
      { x: -2.5, z: 0 }, // left
      { x: 2.5, z: 0 }, // right
      { x: 1.8, z: 1.8 }, // back-right diagonal
      { x: -1.8, z: 1.8 }, // back-left diagonal
      { x: 1.8, z: -1.8 }, // front-right diagonal
      { x: -1.8, z: -1.8 }, // front-left diagonal
    ];

    for (const d of directions) {
      expect(isTargetInMeleeArc(origin, forwardNorth, { x: d.x, y: 0, z: d.z }, 0.4, 3.0, 360)).toBe(
        true,
      );
    }
    // Still rejects out-of-range targets behind the player
    expect(isTargetInMeleeArc(origin, forwardNorth, { x: 0, y: 0, z: 5.0 }, 0.4, 3.0, 360)).toBe(
      false,
    );

    const meleeWeapons = loadGameData().weapons.weapons.filter((w) => w.fireMode === 'melee');
    expect(meleeWeapons.length).toBeGreaterThanOrEqual(7);
    for (const weapon of meleeWeapons) {
      expect(weapon.arcDeg).toBe(360);
    }
  });

  it('throws on negative or non-finite damage values', () => {
    const hp = createHealth(50);
    expect(() => applyDamage(hp, -5)).toThrow();
    expect(() => applyDamage(hp, Number.NaN)).toThrow();
  });

  it('spawns villagers one by one at a distance and resets cleanly', () => {
    const spawner = new StaggeredSpawner({
      spawnPoints: [
        [0, -18],
        [18, 0],
        [0, 18],
        [-18, 0],
      ],
      intervalSeconds: 2.8,
      minDistanceFromPlayer: 14,
    });

    // Initial spawn pops exactly 1 distant point (never all at once)
    const first = spawner.popInitialSpawn({ x: 0, y: 0, z: 0 });
    expect(first).not.toBeNull();
    expect(Math.hypot(first![0], first![1])).toBeGreaterThanOrEqual(14);
    expect(spawner.getSpawnedCount()).toBe(1);
    expect(spawner.isComplete()).toBe(false);

    // Before interval elapses, no spawn occurs
    expect(spawner.update(1.5, { x: 0, y: 0, z: 0 })).toBeNull();
    expect(spawner.getSpawnedCount()).toBe(1);

    // Once interval elapses, spawns 1 more villager at a distance from player
    const second = spawner.update(1.5, { x: 18, y: 0, z: 0 });
    expect(second).not.toBeNull();
    expect(Math.hypot(second![0] - 18, second![1])).toBeGreaterThanOrEqual(14);
    expect(spawner.getSpawnedCount()).toBe(2);

    // Exhaust remaining 2 spawns
    expect(spawner.update(2.8, { x: 0, y: 0, z: 0 })).not.toBeNull();
    expect(spawner.update(2.8, { x: 0, y: 0, z: 0 })).not.toBeNull();
    expect(spawner.isComplete()).toBe(true);
    expect(spawner.update(10, { x: 0, y: 0, z: 0 })).toBeNull();

    // Clean reset
    spawner.reset();
    expect(spawner.getSpawnedCount()).toBe(0);
    expect(spawner.isComplete()).toBe(false);
  });
});

describe('Player vs Villager physics combat (Sprint 3)', () => {
  const data = loadGameData();
  const bounds = { halfWidth: 20, halfDepth: 20 };
  const villagerEntry = data.enemies.maps.urban.basic.find((e) => e.id === 'villager');
  const fistsEntry = data.weapons.weapons.find((w) => w.id === 'fists');
  if (!villagerEntry?.maxHp || !fistsEntry?.damage || !fistsEntry.range || !fistsEntry.arcDeg || !fistsEntry.cooldownSeconds || !fistsEntry.knockback) {
    throw new Error('Missing Sprint 3 combat stats');
  }
  const fistsDamage = fistsEntry.damage;
  const fistsKnockback = fistsEntry.knockback;
  const villagerStats: VillagerStats = {
    maxHp: villagerEntry.maxHp,
    moveSpeed: villagerEntry.moveSpeed!,
    damage: villagerEntry.damage!,
    attackRange: villagerEntry.attackRange!,
    attackWindupSeconds: villagerEntry.attackWindupSeconds!,
    attackCooldownSeconds: villagerEntry.attackCooldownSeconds!,
    knockback: villagerEntry.knockback!,
    colliderRadius: villagerEntry.colliderRadius!,
    colliderHalfHeight: villagerEntry.colliderHalfHeight!,
  };

  let world: PhysicsWorld | null = null;
  let player: PlayerController | null = null;
  let villager: VillagerController | null = null;

  afterEach(() => {
    villager?.dispose();
    villager = null;
    player?.dispose();
    player = null;
    world?.dispose();
    world = null;
  });

  it('kills a villager in 2 fists hits with knockback, and villager kills idle player cleanly until reset', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 20, y: 0.5, z: 20 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    player = new PlayerController({ physics: world, rules: data.stages.player, arenaBounds: bounds, spawn: { x: 0, z: 0 } });
    villager = new VillagerController(world, villagerStats, bounds, { x: 0, z: -2.8 });
    world.syncQueries();

    // Hit 1 (25 dmg on 45 HP -> 20 HP remaining)
    const startZ = villager.getPosition().z;
    const kb1 = computeKnockback(player.getPosition(), villager.getPosition(), fistsKnockback);
    const r1 = villager.takeDamage(fistsDamage, kb1.x, kb1.z, 0.12);
    expect(r1.applied).toBe(25);
    expect(r1.remainingHp).toBe(20);
    expect(r1.died).toBe(false);

    // Let knockback push villager slightly north
    for (let i = 0; i < 12; i += 1) {
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        villager?.updateFixed(dt, player!.getPosition(), false, []);
      });
    }
    expect(villager.getPosition().z).toBeLessThan(startZ);

    // Hit 2 (lethal)
    const r2 = villager.takeDamage(fistsDamage, 0, 0, 0.12);
    expect(r2.died).toBe(true);
    expect(villager.isAlive()).toBe(false);
    expect(villager.getState()).toBe('dead');

    // Fresh villager walks up and kills idle player
    villager.dispose();
    villager = new VillagerController(world, villagerStats, bounds, { x: 0, z: -3.0 });
    world.syncQueries();

    for (let i = 0; i < 2000 && player.isAlive(); i += 1) {
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        player?.updateFixed(dt, {
          forwardInput: 0,
          strafeInput: 0,
          cameraYaw: 0,
          jumpRequested: false,
          dashRequested: false,
        });
        const strike = villager?.updateFixed(dt, player!.getPosition(), player!.isAlive(), []);
        if (strike) {
          player?.takeDamage(strike.damage, strike.knockbackX, strike.knockbackZ, 0.35, 0.12);
        }
      });
    }

    expect(player.isAlive()).toBe(false);
    expect(player.getHp()).toBe(0);

    // Clean restart restores full HP, alive, and spawn position
    player.reset({ x: 0, z: 0 });
    expect(player.isAlive()).toBe(true);
    expect(player.getHp()).toBe(100);
    expect(player.getPosition().x).toBeCloseTo(0, 3);
    expect(player.getPosition().z).toBeCloseTo(0, 3);
  });

  it('blocks villager damage during Shift dash invulnerability', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 20, y: 0.5, z: 20 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    player = new PlayerController({ physics: world, rules: data.stages.player, arenaBounds: bounds, spawn: { x: 0, z: 0 } });
    world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
      player?.updateFixed(dt, {
        forwardInput: 1,
        strafeInput: 0,
        cameraYaw: 0,
        jumpRequested: false,
        dashRequested: true,
      });
    });

    expect(player.isInvulnerable()).toBe(true);
    const dmg = player.takeDamage(25, 0, -5, 0.35, 0.12);
    expect(dmg.blockedByInvulnerability).toBe(true);
    expect(dmg.applied).toBe(0);
    expect(player.getHp()).toBe(100);
  });
});
