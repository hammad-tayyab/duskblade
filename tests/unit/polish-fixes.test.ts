import { describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { VillagerController } from '../../src/entities/enemy';
import { PlayerController } from '../../src/entities/player';
import { ProjectileManager } from '../../src/entities/projectile';
import { PunchArcEffect } from '../../src/render/combat-fx';
import { ItemInventory } from '../../src/systems/chests';
import { DesktopInput } from '../../src/systems/input';
import { initPhysics, PhysicsWorld } from '../../src/systems/physics';
import { computeCharacterMilestoneBonuses } from '../../src/systems/progression';
import {
  computeStageEnemyCounts,
  getRockShooterCountForStage,
  WaveManager,
} from '../../src/systems/waves';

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

  it('caps rock shooters per swarm by stage tier (1-5: 1, 6-15: 2, 16-25: 3, 26-30: 4, 31-35: 6)', () => {
    const data = loadGameData();
    const rules = data.stages.difficulty.rockShooterPerSwarm;
    expect(getRockShooterCountForStage(1, rules)).toBe(1);
    expect(getRockShooterCountForStage(5, rules)).toBe(1);
    expect(getRockShooterCountForStage(6, rules)).toBe(2);
    expect(getRockShooterCountForStage(15, rules)).toBe(2);
    expect(getRockShooterCountForStage(16, rules)).toBe(3);
    expect(getRockShooterCountForStage(25, rules)).toBe(3);
    expect(getRockShooterCountForStage(26, rules)).toBe(4);
    expect(getRockShooterCountForStage(30, rules)).toBe(4);
    expect(getRockShooterCountForStage(31, rules)).toBe(6);
    expect(getRockShooterCountForStage(35, rules)).toBe(6);

    const manager = new WaveManager({
      spawnPoints: [[0, -24], [24, 0], [0, 24], [-24, 0]],
      spawnIntervalSeconds: 0.01,
      minSpawnDistance: 16,
      wave2DelayAfterClearSeconds: data.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: data.stages.wave2ForcedStartSeconds,
      difficulty: data.stages.difficulty,
      burstWaveSpawn: true,
    });

    const checkWave1Shooters = (stage: number, expected: number): void => {
      manager.startStage(stage, 'urban');
      const w1 = manager.update(1 / 60, { x: 0, y: 0, z: 0 }).spawned;
      const throwers = w1.filter((s) => s.archetypeId === 'thrower').length;
      expect(throwers).toBe(expected);
    };

    checkWave1Shooters(3, 1);
    checkWave1Shooters(10, 2);
    checkWave1Shooters(20, 3);
    checkWave1Shooters(28, 4);
    checkWave1Shooters(33, 6);
  });

  it('stores Pocket Medkits for M key and stacks all 6 new powerups accurately', () => {
    const data = loadGameData();
    const inv = new ItemInventory();
    inv.reset(data.items.medkitStartCount ?? 2, data.items.medkitHealAmount ?? 45);
    expect(inv.getMedkitCharges()).toBe(2);

    const byId = (id: string) => data.items.items.find((i) => i.id === id)!;
    expect(inv.addItem(byId('medkit')).medkitAdded).toBe(true);
    expect(inv.getMedkitCharges()).toBe(3);
    expect(inv.consumeMedkit()).toBe(45);
    expect(inv.consumeMedkit()).toBe(45);
    expect(inv.consumeMedkit()).toBe(45);
    expect(inv.consumeMedkit()).toBeNull();
    // Pocket medkits are tracked in the [M] slot, not duplicated in passive tile strip
    expect(inv.getCounts().some((c) => c.id === 'medkit')).toBe(false);

    expect(inv.addItem(byId('vitality_heart')).maxHpBonus).toBe(25);
    inv.addItem(byId('vitality_heart'));
    for (let i = 0; i < 6; i += 1) inv.addItem(byId('dash_coil'));
    inv.addItem(byId('vampire_fang'));
    inv.addItem(byId('vampire_fang'));
    for (let i = 0; i < 7; i += 1) inv.addItem(byId('crit_lens'));
    inv.addItem(byId('thunder_ring'));
    inv.addItem(byId('berserker_totem'));

    const mods = inv.getModifiers(data.items);
    expect(mods.maxHpBonus).toBe(50);
    expect(mods.dashCooldownMultiplier).toBeCloseTo(0.4, 5);
    expect(mods.lifestealOnKill).toBe(10);
    expect(mods.critChance).toBeCloseTo(0.75, 5);
    expect(mods.chainLightningDamage).toBe(28);
    expect(mods.lowHpDamageBonus).toBeCloseTo(0.45, 5);
  });

  it('increases PlayerController max HP and shortens dash cooldown with multiplier', async () => {
    const rapier = await initPhysics();
    const physics = new PhysicsWorld(rapier);
    physics.addStaticCuboid({ x: 40, y: 0.5, z: 40 }, { x: 0, y: -0.5, z: 0 });
    physics.syncQueries();
    const data = loadGameData();
    const player = new PlayerController({
      physics,
      rules: data.stages.player,
      arenaBounds: BOUNDS,
      spawn: { x: 0, z: 0 },
    });

    player.increaseMaxHp(25);
    expect(player.getMaxHp()).toBe(125);
    // Max HP increases total health only, leaving available HP unchanged
    expect(player.getHp()).toBe(100);
    // Teleporting on biome switch preserves both current HP and increased Max HP
    player.teleportTo({ x: 4, z: -4 });
    expect(player.getMaxHp()).toBe(125);
    expect(player.getHp()).toBe(100);

    player.updateFixed(1 / 60, {
      forwardInput: 1,
      strafeInput: 0,
      cameraYaw: 0,
      jumpRequested: false,
      dashRequested: true,
      dashCooldownMultiplier: 0.5,
    });
    expect(player.getDashCooldownRemaining()).toBeLessThanOrEqual(
      data.stages.player.dashCooldownSeconds * 0.51,
    );

    player.dispose();
    physics.dispose();
  });

  it('grants +25 Max HP and +15% character damage every 5 stages', () => {
    const data = loadGameData();
    expect(computeCharacterMilestoneBonuses(1, data.stages.player)).toEqual({
      tier: 0,
      maxHpBonus: 0,
      damageMultiplier: 1,
    });
    expect(computeCharacterMilestoneBonuses(5, data.stages.player).tier).toBe(0);

    const s6 = computeCharacterMilestoneBonuses(6, data.stages.player);
    expect(s6.tier).toBe(1);
    expect(s6.maxHpBonus).toBe(25);
    expect(s6.damageMultiplier).toBeCloseTo(1.15, 5);

    const s16 = computeCharacterMilestoneBonuses(16, data.stages.player);
    expect(s16.tier).toBe(3);
    expect(s16.maxHpBonus).toBe(75);
    expect(s16.damageMultiplier).toBeCloseTo(1.45, 5);

    const s31 = computeCharacterMilestoneBonuses(31, data.stages.player);
    expect(s31.tier).toBe(6);
    expect(s31.maxHpBonus).toBe(150);
    expect(s31.damageMultiplier).toBeCloseTo(1.9, 5);
  });

  it('routes mobile touch joystick, camera look, hold-to-attack, and action triggers through DesktopInput', () => {
    const fakeEl = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as HTMLElement;
    const prevWindow = globalThis.window;
    const prevDoc = globalThis.document;
    const noopTarget = {
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    Object.defineProperty(globalThis, 'window', { value: noopTarget, configurable: true });
    Object.defineProperty(globalThis, 'document', { value: noopTarget, configurable: true });

    try {
      const input = new DesktopInput(fakeEl);
      input.setTouchMode(true);
      input.setTouchMove(0.75, -0.5);
      expect(input.getRawMoveInput()).toEqual({ forward: 0.75, strafe: -0.5 });

      input.addLookDelta(24, -12);
      expect(input.consumeMouseDelta()).toEqual({ x: 24, y: -12 });

      input.setTouchAttackHeld(true);
      expect(input.consumeAttackRequest()).toBe(true);
      expect(input.isAttackHeld()).toBe(true);
      input.setTouchAttackHeld(false);
      expect(input.isAttackHeld()).toBe(false);

      input.triggerJump();
      input.triggerDash();
      input.triggerMedkit();
      input.triggerThrow();
      input.triggerInteract();
      input.triggerWeaponSlot(8);
      expect(input.consumeJumpRequest()).toBe(true);
      expect(input.consumeDashRequest()).toBe(true);
      expect(input.consumeMedkitRequest()).toBe(true);
      expect(input.consumeThrowRequest()).toBe(true);
      expect(input.consumeInteractRequest()).toBe(true);
      expect(input.consumeWeaponSlotRequest()).toBe(8);

      input.resetTouchState();
      expect(input.getRawMoveInput()).toEqual({ forward: 0, strafe: 0 });
      input.dispose();
    } finally {
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
      Object.defineProperty(globalThis, 'document', { value: prevDoc, configurable: true });
    }
  });
});
