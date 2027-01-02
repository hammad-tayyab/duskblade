import { afterEach, describe, expect, it } from 'vitest';
import { getMapForStage, loadGameData } from '../../src/data';
import { DynamicBossController } from '../../src/entities/dynamic-boss';
import { PlayerController } from '../../src/entities/player';
import { ProjectileManager } from '../../src/entities/projectile';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';
import { WeaponProgression } from '../../src/systems/progression';
import { WaveManager } from '../../src/systems/waves';
import { XpTracker } from '../../src/systems/xp';

const SPAWNS: Array<[number, number]> = [
  [0, -20],
  [20, 0],
  [0, 20],
  [-20, 0],
];

describe('Countryside (Sprint 9), Snow, Warlord 3 phases, and Victory (Sprint 10)', () => {
  const data = loadGameData();
  const bounds = { halfWidth: 46, halfDepth: 46 };

  let world: PhysicsWorld | null = null;
  let warlord: DynamicBossController | null = null;
  let player: PlayerController | null = null;

  afterEach(() => {
    warlord?.dispose();
    warlord = null;
    player?.dispose();
    player = null;
    world?.dispose();
    world = null;
  });

  it('Stage 13 loads Countryside and spawns all 5 Countryside enemy archetypes', () => {
    expect(getMapForStage(12, data.stages).id).toBe('urban');
    expect(getMapForStage(13, data.stages).id).toBe('countryside');
    expect(getMapForStage(24, data.stages).id).toBe('countryside');

    const manager = new WaveManager({
      spawnPoints: SPAWNS,
      spawnIntervalSeconds: 0.1,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: 5,
      wave2ForcedStartSeconds: 60,
      difficulty: data.stages.difficulty,
    });
    manager.startStage(13);
    const tick = manager.update(65, { x: 0, y: 0, z: 0 });
    const seen = new Set(tick.spawned.map((s) => s.archetypeId));
    expect(seen.has('farmhand')).toBe(true);
    expect(seen.has('wild_boar')).toBe(true);
    expect(seen.has('poacher')).toBe(true);
    expect(seen.has('hunter')).toBe(true);
    expect(seen.has('scarecrow')).toBe(true);
  });

  it('Stage 25 loads Snow, spawns all 5 Snow archetypes, and deploys Snow Wolves in packs of 3', () => {
    expect(getMapForStage(25, data.stages).id).toBe('snow');
    expect(getMapForStage(35, data.stages).id).toBe('snow');

    const manager = new WaveManager({
      spawnPoints: SPAWNS,
      spawnIntervalSeconds: 10.0,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: 5,
      wave2ForcedStartSeconds: 60,
      difficulty: data.stages.difficulty,
    });
    manager.startStage(25);
    // Single spawn tick immediately pops the pack of 3 snow wolves together
    const firstPack = manager.update(0.1, { x: 0, y: 0, z: 0 });
    const packWolves = firstPack.spawned.filter((s) => s.archetypeId === 'snow_wolf');
    expect(packWolves).toHaveLength(3);

    // Run full wave manager with fast interval to verify all 5 Snow archetypes appear
    const fast = new WaveManager({
      spawnPoints: SPAWNS,
      spawnIntervalSeconds: 0.1,
      minSpawnDistance: 14,
      wave2DelayAfterClearSeconds: 5,
      wave2ForcedStartSeconds: 60,
      difficulty: data.stages.difficulty,
    });
    fast.startStage(25);
    const seen = new Set<string>();
    const all = fast.update(65, { x: 0, y: 0, z: 0 });
    for (const s of all.spawned) seen.add(s.archetypeId);
    // Stage 25 has 54 enemies (> maxAliveEnemies 40); drain 16 kills so all tail elites spawn
    for (let k = 0; k < 8; k += 1) {
      fast.notifyEnemyKilled(1);
      fast.notifyEnemyKilled(2);
    }
    const rest = fast.update(2.0, { x: 0, y: 0, z: 0 });
    for (const s of rest.spawned) seen.add(s.archetypeId);
    expect(seen.has('mountaineer')).toBe(true);
    expect(seen.has('snow_wolf')).toBe(true);
    expect(seen.has('ice_scout')).toBe(true);
    expect(seen.has('frost_knight')).toBe(true);
    expect(seen.has('avalanche_bomber')).toBe(true);
  });

  it('Warlord transitions cleanly through Phases 1 -> 2 -> 3 -> dead and announces each once', async () => {
    const cfg = data.enemies.maps.snow.bosses.find((b) => b.id === 'warlord')!;
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 46, y: 0.5, z: 46 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    warlord = new DynamicBossController(world, 'warlord', cfg, bounds, { x: 0, z: -12 });
    world.syncQueries();
    expect(warlord.getPhase()).toBe(1);

    // Drop to 60% -> Phase 2
    warlord.takeDamage(Math.round(cfg.maxHp! * 0.4), 0, 0, 0.12);
    expect(warlord.getPhase()).toBe(2);
    const ev2 = warlord.updateFixed(FIXED_TIMESTEP_SECONDS, { x: 0, y: 0, z: 0 }, true);
    expect(ev2?.phaseChanged).toBe(2);

    // Drop to 25% -> Phase 3
    warlord.takeDamage(Math.round(cfg.maxHp! * 0.35), 0, 0, 0.12);
    expect(warlord.getPhase()).toBe(3);
    const ev3 = warlord.updateFixed(FIXED_TIMESTEP_SECONDS, { x: 0, y: 0, z: 0 }, true);
    expect(ev3?.phaseChanged).toBe(3);

    // Defeat
    const lethal = warlord.takeDamage(cfg.maxHp!, 0, 0, 0.12);
    expect(lethal.died).toBe(true);
    expect(warlord.isAlive()).toBe(false);
  });

  it('completes a full 36-stage run through Swamp, unlocking all 9 weapons (including Slot 9 AR)', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 46, y: 0.5, z: 46 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    player = new PlayerController({
      physics: world,
      rules: data.stages.player,
      arenaBounds: bounds,
      spawn: { x: 0, z: 0 },
    });
    const xp = new XpTracker(100, data.stages.totalStages);
    const prog = new WeaponProgression();
    const visitedMaps = new Set<string>();
    const unlockedWeapons: string[] = [];

    for (let stage = 1; stage <= data.stages.totalStages; stage += 1) {
      visitedMaps.add(getMapForStage(stage, data.stages).id);

      // God Mode blocks lethal hits across the whole run
      const hit = player.takeDamage(999, 0, 0, 0.5, 0.1, { godMode: true });
      expect(hit.applied).toBe(0);
      expect(player.isAlive()).toBe(true);

      if (data.stages.bossStages.includes(stage)) {
        const res = prog.unlockAfterBossStage(stage, data.weapons.weapons);
        if (res.unlocked) {
          unlockedWeapons.push(...res.unlockedWeaponIds);
        }
        // Duplicate boss call must never unlock twice
        expect(prog.unlockAfterBossStage(stage, data.weapons.weapons).unlocked).toBe(false);
      }

      if (stage < data.stages.totalStages) {
        xp.commitStageClear(() => 100, true);
      }
    }

    expect(Array.from(visitedMaps)).toEqual(['urban', 'countryside', 'snow', 'swamp']);
    expect(unlockedWeapons).toEqual([
      'melee',
      'bow',
      'battle_axe',
      'halberd',
      'greatsword',
      'frost_glaive',
      'sunblade',
      'ar',
    ]);
    expect(xp.getSnapshot().stage).toBe(36);
    expect(xp.getSnapshot().playerLevel).toBe(36);
  });

  it('allows spinning Throwing Hatchet projectiles to pierce across multiple Swamp bosses', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 52, y: 0.5, z: 52 }, { x: 0, y: -0.5, z: 0 });
    world.syncQueries();

    const pm = new ProjectileManager();
    pm.spawnPlayerProjectile({
      origin: { x: 0, y: 1.35, z: 0 },
      dir: { x: 0, y: 0, z: -1 },
      speed: 36,
      maxRange: 36,
      damage: 96,
      knockback: 9.5,
      pierce: 3,
      blastRadius: 0,
      kind: 'hatchet',
    });

    const bosses = [
      { id: 1, position: { x: 0, y: 0, z: -4 }, radius: 1.2, height: 2.8 },
      { id: 2, position: { x: 0, y: 0, z: -9 }, radius: 1.2, height: 2.8 },
    ];
    const hitBossIds = new Set<number>();
    for (let step = 0; step < 30; step += 1) {
      const res = pm.update(
        FIXED_TIMESTEP_SECONDS,
        world,
        [],
        bosses,
        { x: 0, y: 0, z: 10 },
        0.45,
        true,
      );
      for (const h of res.bossHits) {
        hitBossIds.add(h.targetId);
      }
    }
    expect(hitBossIds.has(1)).toBe(true);
    expect(hitBossIds.has(2)).toBe(true);
    pm.dispose();
  });
});
