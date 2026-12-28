import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { VillagerController } from '../../src/entities/enemy';
import { PlayerController } from '../../src/entities/player';
import { ProjectileManager } from '../../src/entities/projectile';
import { PunchArcEffect } from '../../src/render/combat-fx';
import { initPhysics, PhysicsWorld } from '../../src/systems/physics';
import { computeStageEnemyCounts, WaveManager } from '../../src/systems/waves';

const BOUNDS = { halfWidth: 40, halfDepth: 40 };

describe('Post-Sprint-11 Polish & Bug Fixes', () => {
  it('orients PunchArcEffect slash geometry in front of the player (+Z)', () => {
    const arc = new PunchArcEffect(135);
    arc.mesh.geometry.computeBoundingBox();
    const box = arc.mesh.geometry.boundingBox;
    expect(box).not.toBeNull();
    expect(box!.max.z).toBeGreaterThan(0.9);
    expect(box!.min.z).toBeGreaterThanOrEqual(-0.05);
    arc.dispose();
  });

  it('allows Thrower rocks to clear the thrower capsule and damage the player', async () => {
    const rapier = await initPhysics();
    const physics = new PhysicsWorld(rapier);
    physics.addStaticCuboid({ x: 40, y: 0.5, z: 40 }, { x: 0, y: -0.5, z: 0 });
    physics.syncQueries();

    const data = loadGameData();
    const throwerEntry = data.enemies.maps.urban.basic.find((e) => e.id === 'thrower')!;
    const player = new PlayerController({
      physics,
      rules: data.stages.player,
      arenaBounds: BOUNDS,
      spawn: { x: 0, z: 0 },
    });
    const thrower = new VillagerController(
      physics,
      {
        maxHp: throwerEntry.maxHp!,
        moveSpeed: throwerEntry.moveSpeed!,
        damage: throwerEntry.damage!,
        attackRange: throwerEntry.attackRange!,
        attackWindupSeconds: throwerEntry.attackWindupSeconds!,
        attackCooldownSeconds: throwerEntry.attackCooldownSeconds!,
        knockback: throwerEntry.knockback!,
        colliderRadius: throwerEntry.colliderRadius!,
        colliderHalfHeight: throwerEntry.colliderHalfHeight!,
        preferredRange: throwerEntry.preferredRange,
        projectileSpeed: throwerEntry.projectileSpeed,
        projectileGravity: throwerEntry.projectileGravity,
      },
      BOUNDS,
      { x: 0, z: -10 },
      'thrower',
      'basic',
    );
    const projectiles = new ProjectileManager();

    let spawnedRock = false;
    let totalDamageDealt = 0;

    for (let i = 0; i < 240; i += 1) {
      physics.syncQueries();
      const ev = thrower.updateFixed(1 / 60, player.getPosition(), player.isAlive(), []);
      if (ev?.projectile) {
        spawnedRock = true;
        // Origin must spawn outside thrower's capsule
        const distFromThrower = Math.hypot(
          ev.projectile.origin.x - thrower.getPosition().x,
          ev.projectile.origin.z - thrower.getPosition().z,
        );
        expect(distFromThrower).toBeGreaterThan(throwerEntry.colliderRadius!);
        projectiles.spawnEnemyRock({
          origin: ev.projectile.origin,
          velocity: ev.projectile.velocity,
          gravity: ev.projectile.gravity,
          damage: ev.damage,
          knockback: 4.2,
        });
      }
      const res = projectiles.update(
        1 / 60,
        physics,
        [],
        null,
        player.getPosition(),
        data.stages.player.colliderRadius,
        player.isAlive(),
      );
      for (const hit of res.playerHits) {
        const applied = player.takeDamage(hit.damage, hit.knockbackX, hit.knockbackZ, 0.2, 0.12);
        totalDamageDealt += applied.applied;
      }
      if (totalDamageDealt > 0) {
        break;
      }
    }

    expect(spawnedRock).toBe(true);
    expect(totalDamageDealt).toBeGreaterThan(0);
    expect(player.getHp()).toBeLessThan(data.stages.player.maxHp);

    projectiles.dispose();
    thrower.dispose();
    player.dispose();
    physics.dispose();
  });

  it('spawns stage + 2 enemies simultaneously (level 5 = 7, level 15 = 17)', () => {
    const data = loadGameData();
    const s5 = computeStageEnemyCounts(5, data.stages.difficulty);
    const s15 = computeStageEnemyCounts(15, data.stages.difficulty);
    expect(s5.wave1).toBe(7);
    expect(s15.wave1).toBe(17);

    const manager = new WaveManager({
      spawnPoints: [
        [0, -24],
        [24, 0],
        [0, 24],
        [-24, 0],
      ],
      spawnIntervalSeconds: data.stages.combat.spawnIntervalSeconds,
      minSpawnDistance: 16,
      wave2DelayAfterClearSeconds: data.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: data.stages.wave2ForcedStartSeconds,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: true,
    });

    manager.startStage(5);
    const tick5 = manager.update(1 / 60, { x: 0, y: 0, z: 0 });
    expect(tick5.spawned).toHaveLength(7);

    manager.startStage(15);
    const tick15 = manager.update(1 / 60, { x: 0, y: 0, z: 0 });
    expect(tick15.spawned).toHaveLength(17);

    // With burstWaveSpawn disabled (live game default), enemies stagger by spawnIntervalSeconds (0.6 s)
    const staggered = new WaveManager({
      spawnPoints: [
        [0, -24],
        [24, 0],
        [0, 24],
        [-24, 0],
      ],
      spawnIntervalSeconds: data.stages.combat.spawnIntervalSeconds,
      minSpawnDistance: 16,
      wave2DelayAfterClearSeconds: data.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: data.stages.wave2ForcedStartSeconds,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: false,
    });
    staggered.startStage(5);
    expect(staggered.update(1 / 60, { x: 0, y: 0, z: 0 }).spawned).toHaveLength(1);
    expect(staggered.update(0.4, { x: 0, y: 0, z: 0 }).spawned).toHaveLength(0);
    expect(staggered.update(0.25, { x: 0, y: 0, z: 0 }).spawned).toHaveLength(1);
  });

  it('supports playing any map roster at any stage via mapIdOverride', () => {
    const data = loadGameData();
    const manager = new WaveManager({
      spawnPoints: [[0, -24], [24, 0], [0, 24], [-24, 0]],
      spawnIntervalSeconds: 0.08,
      minSpawnDistance: 16,
      wave2DelayAfterClearSeconds: 3,
      wave2ForcedStartSeconds: 35,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: true,
    });

    manager.startStage(1, 'snow');
    const snowTick = manager.update(1 / 60, { x: 0, y: 0, z: 0 });
    expect(snowTick.spawned.every((s) => ['mountaineer', 'snow_wolf', 'ice_scout', 'frost_knight', 'avalanche_bomber'].includes(s.archetypeId))).toBe(true);

    manager.startStage(5, 'countryside');
    const farmTick = manager.update(1 / 60, { x: 0, y: 0, z: 0 });
    expect(farmTick.spawned.every((s) => ['farmhand', 'wild_boar', 'poacher', 'hunter', 'scarecrow'].includes(s.archetypeId))).toBe(true);

    manager.startStage(25, 'urban');
    const urbanTick = manager.update(1 / 60, { x: 0, y: 0, z: 0 });
    expect(urbanTick.spawned.every((s) => ['villager', 'stray_dog', 'thrower', 'weaponized_villager', 'watchman'].includes(s.archetypeId))).toBe(true);
  });

  it('keeps enemy speeds just below player speed and raises boss HP for 30-60s fights', () => {
    const data = loadGameData();
    const playerSpeed = data.stages.player.moveSpeed;
    for (const mapId of ['urban', 'countryside', 'snow'] as const) {
      const roster = data.enemies.maps[mapId];
      for (const e of [...roster.basic, ...roster.elite]) {
        expect(e.moveSpeed!).toBeGreaterThanOrEqual(5.7);
        expect(e.moveSpeed!).toBeLessThan(playerSpeed);
      }
      for (const b of roster.bosses) {
        expect(b.maxHp!).toBeGreaterThanOrEqual(2200);
        expect(b.moveSpeed!).toBeGreaterThanOrEqual(5.6);
        expect(b.moveSpeed!).toBeLessThan(playerSpeed);
      }
    }
  });

  it('spawns rock-throwers at half frequency (1 in 8 basic Urban enemies)', () => {
    const data = loadGameData();
    const manager = new WaveManager({
      spawnPoints: [[0, -24], [24, 0], [0, 24], [-24, 0]],
      spawnIntervalSeconds: 0.01,
      minSpawnDistance: 16,
      wave2DelayAfterClearSeconds: data.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: data.stages.wave2ForcedStartSeconds,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: true,
    });
    // Stage 10 Urban: total 24 enemies (4 elites, 20 basic -> 10 basic per wave)
    manager.startStage(10, 'urban');
    const allSpawned = manager.update(40, { x: 0, y: 0, z: 0 }).spawned;
    const basicCount = allSpawned.filter((s) => s.tier === 'basic').length;
    const throwerCount = allSpawned.filter((s) => s.archetypeId === 'thrower').length;
    expect(basicCount).toBe(20);
    // Previously 25% (~5 throwers); now 12.5% (2–3 throwers)
    expect(throwerCount).toBeLessThanOrEqual(3);
    expect(throwerCount).toBeGreaterThanOrEqual(1);
  });
});
