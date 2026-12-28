import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { VillagerController, type VillagerStats } from '../../src/entities/enemy';
import { SoundEngine, type SoundEffect } from '../../src/systems/audio';
import { OrbitCameraRig } from '../../src/systems/camera';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';
import {
  DEFAULT_SETTINGS,
  loadSaveData,
  recordRunProgress,
  saveSettings,
  STORAGE_KEY,
  type StorageLike,
} from '../../src/systems/storage';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key: string): string | null => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    },
  };
}

describe('Sprint 11 polish — saving, screen shake, audio, and 40-enemy performance', () => {
  const data = loadGameData();
  let world: PhysicsWorld | null = null;
  let enemies: VillagerController[] = [];

  afterEach(() => {
    for (const e of enemies) {
      e.dispose();
    }
    enemies = [];
    world?.dispose();
    world = null;
  });

  it('persists settings and bestStage in storage, handles corrupt JSON, and never downgrades bestStage', () => {
    const store = createMemoryStorage();
    expect(loadSaveData(null).settings).toEqual(DEFAULT_SETTINGS);

    store.setItem(STORAGE_KEY, '{corrupt json!!!');
    expect(loadSaveData(store).bestStage).toBe(0);

    saveSettings(
      { shadows: false, bloom: false, screenShake: false, sound: true, volume: 1.5 },
      store,
    );
    const loaded = loadSaveData(store);
    expect(loaded.settings).toEqual({
      shadows: false,
      bloom: false,
      screenShake: false,
      sound: true,
      volume: 1.0,
    });

    recordRunProgress(14, 120, false, store);
    recordRunProgress(6, 40, false, store);
    const afterLower = loadSaveData(store);
    expect(afterLower.bestStage).toBe(14);
    expect(afterLower.bestKills).toBe(120);
    expect(afterLower.victories).toBe(0);

    const afterWin = recordRunProgress(35, 310, true, store);
    expect(afterWin.bestStage).toBe(35);
    expect(afterWin.bestKills).toBe(310);
    expect(afterWin.victories).toBe(1);
  });

  it('applies screen shake when enabled, decays to zero, and stays zero when disabled', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 30, y: 0.5, z: 30 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    const rig = new OrbitCameraRig({
      rules: data.stages.camera,
      initialYaw: 0,
      initialFocus: { x: 0, y: data.stages.camera.pivotHeight, z: 0 },
    });

    const base = rig.update(1 / 60, { x: 0, y: 0, z: 0 }, world, undefined, true);
    rig.addShake(0.8);
    const shaken = rig.update(1 / 60, { x: 0, y: 0, z: 0 }, world, undefined, false);
    expect(shaken.position.y).toBeGreaterThanOrEqual(data.stages.camera.minGroundClearance);
    expect(
      Math.hypot(
        shaken.position.x - base.position.x,
        shaken.position.y - base.position.y,
        shaken.position.z - base.position.z,
      ),
    ).toBeGreaterThan(0);

    // Decay over 1.0 s should restore rest position
    const settled = rig.update(1.0, { x: 0, y: 0, z: 0 }, world, undefined, false);
    expect(settled.position.x).toBeCloseTo(base.position.x, 3);
    expect(settled.position.y).toBeCloseTo(base.position.y, 3);

    // Disabled shake produces zero offset
    rig.setScreenShakeEnabled(false);
    rig.addShake(1.0);
    const unshaken = rig.update(1 / 60, { x: 0, y: 0, z: 0 }, world, undefined, false);
    expect(unshaken.position.x).toBeCloseTo(base.position.x, 5);
    expect(unshaken.position.y).toBeCloseTo(base.position.y, 5);
  });

  it('safely plays all 22 procedural SFX in headless environments and clamps volume', () => {
    const engine = new SoundEngine(true, 0.5);
    engine.setVolume(2.0);
    expect(engine.getVolume()).toBe(1);
    engine.setVolume(-0.5);
    expect(engine.getVolume()).toBe(0);
    engine.setVolume(0.7);
    engine.setEnabled(false);
    expect(engine.isEnabled()).toBe(false);
    engine.setEnabled(true);

    const allEffects: SoundEffect[] = [
      'punch',
      'melee',
      'bow',
      'pistol',
      'shotgun',
      'ar',
      'rpg',
      'explosion',
      'hit',
      'block',
      'player_hurt',
      'dash',
      'jump',
      'pickup_coin',
      'pickup_xp',
      'pickup_heal',
      'pickup_ammo',
      'chest_open',
      'stage_clear',
      'boss_spawn',
      'victory',
      'death',
    ];
    for (const fx of allEffects) {
      expect(() => engine.play(fx)).not.toThrow();
    }
    engine.dispose();
  });

  it('simulates 40 simultaneous enemies within a 60 fps frame budget', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 60, y: 0.5, z: 60 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    const vEntry = data.enemies.maps.urban.basic[0]!;
    const stats: VillagerStats = {
      maxHp: vEntry.maxHp!,
      moveSpeed: vEntry.moveSpeed!,
      damage: vEntry.damage!,
      attackRange: vEntry.attackRange!,
      attackWindupSeconds: vEntry.attackWindupSeconds!,
      attackCooldownSeconds: vEntry.attackCooldownSeconds!,
      knockback: vEntry.knockback!,
      colliderRadius: vEntry.colliderRadius!,
      colliderHalfHeight: vEntry.colliderHalfHeight!,
    };
    const bounds = { halfWidth: 60, halfDepth: 60 };

    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * Math.PI * 2;
      const r = 14 + (i % 4) * 3;
      enemies.push(
        new VillagerController(world, stats, bounds, {
          x: Math.cos(a) * r,
          z: Math.sin(a) * r,
        }),
      );
    }
    world.syncQueries();

    const positions: Array<{ x: number; y: number; z: number }> = [];
    const start = performance.now();
    for (let tick = 0; tick < 60; tick += 1) {
      positions.length = 0;
      for (const e of enemies) {
        positions.push(e.getPosition());
      }
      world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
        for (const e of enemies) {
          e.updateFixed(dt, { x: 0, y: 0, z: 0 }, true, positions);
        }
      });
    }
    const elapsedMs = performance.now() - start;
    const avgMsPerFrame = elapsedMs / 60;
    expect(avgMsPerFrame).toBeLessThan(12.0);
  });
});
