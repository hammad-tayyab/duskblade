import type { DifficultyRules, EnemyTier, MapId, RockShooterSwarmRule } from '../data';
import type { Vec3 } from './physics';

export type WavePhase = 'wave1' | 'wave1_cleared_countdown' | 'wave2' | 'stage_waves_cleared';
export type WaveArchetypeId =
  | 'villager'
  | 'stray_dog'
  | 'thrower'
  | 'weaponized_villager'
  | 'watchman'
  | 'farmhand'
  | 'wild_boar'
  | 'poacher'
  | 'hunter'
  | 'scarecrow'
  | 'mountaineer'
  | 'snow_wolf'
  | 'ice_scout'
  | 'frost_knight'
  | 'avalanche_bomber'
  | 'crow'
  | 'bandit_rider';

export interface StageEnemyCounts {
  total: number;
  wave1: number;
  wave2: number;
}

export interface StageComposition {
  total: number;
  wave1: number;
  wave2: number;
  wave1Basic: number;
  wave1Elite: number;
  wave2Basic: number;
  wave2Elite: number;
  totalBasic: number;
  totalElite: number;
  eliteScheduleWave1: WaveArchetypeId[];
  eliteScheduleWave2: WaveArchetypeId[];
}

export function computeStageEnemyCounts(stage: number, difficulty: DifficultyRules): StageEnemyCounts {
  const safeStage = Math.max(1, Math.floor(stage));
  const total = Math.max(2, Math.round(difficulty.enemyCountBase + difficulty.enemyCountPerStage * safeStage));
  const wave1 = Math.ceil(total / 2);
  const wave2 = total - wave1;
  return { total, wave1, wave2 };
}

export function computeStageComposition(
  stage: number,
  difficulty: DifficultyRules,
  mapIdOverride?: MapId,
): StageComposition {
  const safeStage = Math.max(1, Math.floor(stage));
  const counts = computeStageEnemyCounts(safeStage, difficulty);

  const eliteScheduleWave1: WaveArchetypeId[] = [];
  const eliteScheduleWave2: WaveArchetypeId[] = [];

  const resolvedMap: MapId =
    mapIdOverride ??
    (safeStage >= 36 ? 'swamp' : safeStage >= 25 ? 'snow' : safeStage >= 13 ? 'countryside' : 'urban');

  const elitePair: [WaveArchetypeId, WaveArchetypeId] =
    resolvedMap === 'snow'
      ? ['frost_knight', 'avalanche_bomber']
      : resolvedMap === 'countryside'
        ? ['hunter', 'scarecrow']
        : resolvedMap === 'swamp'
          ? ['scarecrow', 'frost_knight']
          : ['weaponized_villager', 'watchman'];

  if (safeStage === 1 && resolvedMap === 'urban') {
    // Stage 1 exception from PLAN.md: one weaponized villager with a stick in Wave 2
    eliteScheduleWave2.push('weaponized_villager');
  } else {
    const eliteTotal = Math.min(4, Math.max(2, Math.floor((safeStage + 1) / 2)));
    const clampedEliteTotal = Math.min(eliteTotal, counts.total - 2);
    for (let i = 0; i < clampedEliteTotal; i += 1) {
      const id: WaveArchetypeId = elitePair[i % 2];
      if (i % 2 === 0) {
        if (eliteScheduleWave2.length < counts.wave2) {
          eliteScheduleWave2.push(id);
        } else {
          eliteScheduleWave1.push(id);
        }
      } else if (eliteScheduleWave1.length < counts.wave1) {
        eliteScheduleWave1.push(id);
      } else {
        eliteScheduleWave2.push(id);
      }
    }
  }

  const wave1Elite = eliteScheduleWave1.length;
  const wave2Elite = eliteScheduleWave2.length;
  const wave1Basic = Math.max(0, counts.wave1 - wave1Elite);
  const wave2Basic = Math.max(0, counts.wave2 - wave2Elite);

  return {
    total: counts.total,
    wave1: counts.wave1,
    wave2: counts.wave2,
    wave1Basic,
    wave1Elite,
    wave2Basic,
    wave2Elite,
    totalBasic: wave1Basic + wave2Basic,
    totalElite: wave1Elite + wave2Elite,
    eliteScheduleWave1,
    eliteScheduleWave2,
  };
}

export interface WaveEnemySpawn {
  wave: 1 | 2;
  spawnPoint: [number, number];
  archetypeId: WaveArchetypeId;
  tier: Extract<EnemyTier, 'basic' | 'elite'>;
}

export interface WaveTickResult {
  spawned: WaveEnemySpawn[];
  wave2StartedNow: boolean;
  wave2StartReason: 'cleared_delay' | 'forced_overlap' | null;
  wave1ClearedNow: boolean;
  wave2ClearedNow: boolean;
  allWavesCleared: boolean;
}

export interface WaveStatusSnapshot {
  stage: number;
  currentWave: 1 | 2;
  totalWaves: number;
  phase: WavePhase;
  stageElapsedSeconds: number;
  wave2CountdownSeconds: number | null;
  wave2ForcedInSeconds: number | null;
  wave1Alive: number;
  wave1RemainingToSpawn: number;
  wave2Alive: number;
  wave2RemainingToSpawn: number;
  totalAlive: number;
  totalQueued: number;
  totalEnemiesInStage: number;
  enemiesKilledInStage: number;
  wave2OverlappedWave1: boolean;
}

export interface WaveManagerOptions {
  spawnPoints: ReadonlyArray<[number, number]>;
  spawnIntervalSeconds: number;
  minSpawnDistance: number;
  wave2DelayAfterClearSeconds: number;
  wave2ForcedStartSeconds: number;
  difficulty: DifficultyRules;
  burstWaveSpawn?: boolean;
}

interface QueuedSpawn {
  archetypeId: WaveArchetypeId;
  tier: Extract<EnemyTier, 'basic' | 'elite'>;
}

const TIME_EPSILON = 1e-9;

const DEFAULT_ROCK_SHOOTER_SWARM_RULES: readonly RockShooterSwarmRule[] = [
  { maxStage: 5, count: 1 },
  { maxStage: 15, count: 2 },
  { maxStage: 25, count: 3 },
  { maxStage: 30, count: 4 },
  { maxStage: 35, count: 6 },
];

export function isRangedShooterArchetype(archetypeId: WaveArchetypeId | undefined): boolean {
  return (
    archetypeId === 'thrower' ||
    archetypeId === 'poacher' ||
    archetypeId === 'ice_scout'
  );
}

/**
 * Returns the exact number of rock/ranged shooters per swarm for a stage:
 * Levels 1–5: 1 | Levels 6–15: 2 | Levels 16–25: 3 | Levels 26–30: 4 | Levels 31–35: 6.
 */
export function getRockShooterCountForStage(
  stage: number,
  rules?: readonly RockShooterSwarmRule[],
): number {
  const safeStage = Math.max(1, Math.floor(stage));
  const table = rules && rules.length > 0 ? rules : DEFAULT_ROCK_SHOOTER_SWARM_RULES;
  for (const rule of table) {
    if (safeStage <= rule.maxStage) {
      return Math.max(0, Math.floor(rule.count));
    }
  }
  return Math.max(0, Math.floor(table[table.length - 1].count));
}

function buildSpreadIndices(slotCount: number, pickCount: number): Set<number> {
  const indices = new Set<number>();
  if (slotCount <= 0 || pickCount <= 0) {
    return indices;
  }
  const clamped = Math.min(slotCount, pickCount);
  for (let i = 0; i < clamped; i += 1) {
    const idx = Math.min(
      slotCount - 1,
      Math.floor(((i + 1) * slotCount) / (clamped + 1)),
    );
    let cursor = idx;
    while (indices.has(cursor) && cursor < slotCount - 1) {
      cursor += 1;
    }
    while (indices.has(cursor) && cursor > 0) {
      cursor -= 1;
    }
    indices.add(cursor);
  }
  return indices;
}

function buildWaveQueue(
  basicCount: number,
  elites: readonly WaveArchetypeId[],
  stage: number,
  wave: 1 | 2,
  difficulty: DifficultyRules,
  mapIdOverride?: MapId,
): QueuedSpawn[] {
  const queue: QueuedSpawn[] = [];
  const resolvedMap: MapId =
    mapIdOverride ??
    (stage >= 36 ? 'swamp' : stage >= 25 ? 'snow' : stage >= 13 ? 'countryside' : 'urban');
  const shooterCap = getRockShooterCountForStage(stage, difficulty.rockShooterPerSwarm);

  if (resolvedMap === 'snow') {
    // Snow: schedule Snow Wolves in packs of 3 alongside Mountaineers & capped Ice Scouts
    let remaining = basicCount;
    if (remaining >= 3) {
      queue.push(
        { archetypeId: 'snow_wolf', tier: 'basic' },
        { archetypeId: 'snow_wolf', tier: 'basic' },
        { archetypeId: 'snow_wolf', tier: 'basic' },
      );
      remaining -= 3;
    }
    const shooterCount = remaining <= 1 ? remaining : Math.min(shooterCap, remaining - 1);
    const shooterSlots = buildSpreadIndices(remaining, shooterCount);
    for (let i = 0; i < remaining; i += 1) {
      const archetypeId: WaveArchetypeId = shooterSlots.has(i) ? 'ice_scout' : 'mountaineer';
      queue.push({ archetypeId, tier: 'basic' });
    }
  } else if (resolvedMap === 'countryside') {
    const shooterCount = basicCount <= 1 ? 0 : Math.min(shooterCap, basicCount - 1);
    const shooterSlots = buildSpreadIndices(basicCount, shooterCount);
    let meleeIdx = wave === 2 ? 1 : 0;
    for (let i = 0; i < basicCount; i += 1) {
      if (shooterSlots.has(i)) {
        queue.push({ archetypeId: 'poacher', tier: 'basic' });
      } else {
        const archetypeId: WaveArchetypeId = meleeIdx % 2 === 0 ? 'farmhand' : 'wild_boar';
        meleeIdx += 1;
        queue.push({ archetypeId, tier: 'basic' });
      }
    }
  } else {
    // Urban: exact rock-shooter count per swarm (1 / 2 / 3 / 4 / 6 by stage band)
    const shooterCount = basicCount <= 1 ? 0 : Math.min(shooterCap, basicCount - 1);
    const shooterSlots = buildSpreadIndices(basicCount, shooterCount);
    let meleeIdx = wave === 2 ? 1 : 0;
    for (let i = 0; i < basicCount; i += 1) {
      if (shooterSlots.has(i)) {
        queue.push({ archetypeId: 'thrower', tier: 'basic' });
      } else {
        const archetypeId: WaveArchetypeId = meleeIdx % 3 === 1 ? 'stray_dog' : 'villager';
        meleeIdx += 1;
        queue.push({ archetypeId, tier: 'basic' });
      }
    }
  }

  for (const eliteId of elites) {
    queue.push({ archetypeId: eliteId, tier: 'elite' });
  }
  return queue;
}

export class WaveManager {
  private spawnPoints: ReadonlyArray<[number, number]>;
  private readonly spawnIntervalSeconds: number;
  private readonly minSpawnDistance: number;
  private readonly wave2DelayAfterClearSeconds: number;
  private readonly wave2ForcedStartSeconds: number;
  private readonly difficulty: DifficultyRules;
  private readonly burstWaveSpawn: boolean;

  private stage = 1;
  private mapIdOverride: MapId | undefined;
  private wave1BurstPending = true;
  private wave2BurstPending = false;
  private phase: WavePhase = 'wave1';
  private stageElapsedSeconds = 0;
  private wave1ClearedElapsed = 0;
  private wave2Started = false;
  private wave2OverlappedWave1 = false;
  private wave1ClearedEmitted = false;
  private wave2ClearedEmitted = false;
  private spawnCooldown = 0;
  private nextSpawnPointIndex = 0;

  private wave1Queue: QueuedSpawn[] = [];
  private wave2Queue: QueuedSpawn[] = [];
  private wave1Alive = 0;
  private wave2Alive = 0;
  private aliveShooters = 0;
  private totalEnemiesInStage = 0;
  private enemiesKilledInStage = 0;

  public constructor(options: WaveManagerOptions) {
    this.spawnPoints = options.spawnPoints;
    this.spawnIntervalSeconds = options.spawnIntervalSeconds;
    this.minSpawnDistance = options.minSpawnDistance;
    this.wave2DelayAfterClearSeconds = options.wave2DelayAfterClearSeconds;
    this.wave2ForcedStartSeconds = options.wave2ForcedStartSeconds;
    this.difficulty = options.difficulty;
    this.burstWaveSpawn = options.burstWaveSpawn ?? true;
    this.startStage(1);
  }

  public setSpawnPoints(spawnPoints: ReadonlyArray<[number, number]>): void {
    this.spawnPoints = spawnPoints;
    this.nextSpawnPointIndex = 0;
  }

  public startStage(stage: number, mapIdOverride?: MapId): void {
    this.mapIdOverride = mapIdOverride;
    const comp = computeStageComposition(stage, this.difficulty, mapIdOverride);
    this.stage = Math.max(1, Math.floor(stage));
    this.phase = 'wave1';
    this.stageElapsedSeconds = 0;
    this.wave1ClearedElapsed = 0;
    this.wave2Started = false;
    this.wave2OverlappedWave1 = false;
    this.wave1ClearedEmitted = false;
    this.wave2ClearedEmitted = false;
    this.wave1BurstPending = this.burstWaveSpawn;
    this.wave2BurstPending = false;
    this.spawnCooldown = 0;
    this.wave1Queue = buildWaveQueue(
      comp.wave1Basic,
      comp.eliteScheduleWave1,
      this.stage,
      1,
      this.difficulty,
      this.mapIdOverride,
    );
    this.wave2Queue = buildWaveQueue(
      comp.wave2Basic,
      comp.eliteScheduleWave2,
      this.stage,
      2,
      this.difficulty,
      this.mapIdOverride,
    );
    this.wave1Alive = 0;
    this.wave2Alive = 0;
    this.aliveShooters = 0;
    this.totalEnemiesInStage = comp.total;
    this.enemiesKilledInStage = 0;
  }

  public notifyEnemyKilled(wave: 1 | 2, archetypeId?: WaveArchetypeId): void {
    if (wave === 1) {
      this.wave1Alive = Math.max(0, this.wave1Alive - 1);
    } else {
      this.wave2Alive = Math.max(0, this.wave2Alive - 1);
    }
    if (isRangedShooterArchetype(archetypeId)) {
      this.aliveShooters = Math.max(0, this.aliveShooters - 1);
    }
    this.enemiesKilledInStage += 1;
  }

  public update(dt: number, playerPos: Vec3): WaveTickResult {
    const safeDt = Math.max(0, dt);
    this.stageElapsedSeconds += safeDt;

    let wave2StartedNow = false;
    let wave2StartReason: 'cleared_delay' | 'forced_overlap' | null = null;
    let wave1ClearedNow = false;
    let wave2ClearedNow = false;

    if (!this.wave1ClearedEmitted && this.wave1Queue.length === 0 && this.wave1Alive === 0) {
      this.wave1ClearedEmitted = true;
      wave1ClearedNow = true;
    }

    if (!this.wave2Started) {
      if (this.stageElapsedSeconds + TIME_EPSILON >= this.wave2ForcedStartSeconds) {
        const wave1StillActive = this.wave1Queue.length > 0 || this.wave1Alive > 0;
        this.wave2Started = true;
        this.phase = 'wave2';
        this.wave2OverlappedWave1 = wave1StillActive;
        this.wave2BurstPending = this.burstWaveSpawn;
        this.spawnCooldown = 0;
        wave2StartedNow = true;
        wave2StartReason = 'forced_overlap';
      } else if (this.wave1Queue.length === 0 && this.wave1Alive === 0) {
        this.phase = 'wave1_cleared_countdown';
        this.wave1ClearedElapsed += safeDt;
        if (this.wave1ClearedElapsed + TIME_EPSILON >= this.wave2DelayAfterClearSeconds) {
          this.wave2Started = true;
          this.phase = 'wave2';
          this.wave2OverlappedWave1 = false;
          this.wave2BurstPending = this.burstWaveSpawn;
          this.spawnCooldown = 0;
          wave2StartedNow = true;
          wave2StartReason = 'cleared_delay';
        }
      }
    }

    const spawned: WaveEnemySpawn[] = [];
    let activeQueued = this.wave1Queue.length + (this.wave2Started ? this.wave2Queue.length : 0);
    let totalAlive = this.wave1Alive + this.wave2Alive;

    if (activeQueued > 0 && totalAlive < this.difficulty.maxAliveEnemies && this.spawnPoints.length > 0) {
      const burstNow = this.wave1BurstPending || this.wave2BurstPending;
      this.wave1BurstPending = false;
      this.wave2BurstPending = false;
      this.spawnCooldown -= safeDt;
      while (
        (burstNow || this.spawnCooldown <= 0) &&
        activeQueued > 0 &&
        totalAlive < this.difficulty.maxAliveEnemies
      ) {
        const waveToSpawn: 1 | 2 =
          wave2StartedNow && this.wave2Queue.length > 0
            ? 2
            : this.wave1Queue.length > 0
              ? 1
              : 2;
        const queue = waveToSpawn === 1 ? this.wave1Queue : this.wave2Queue;
        const shooterCap = getRockShooterCountForStage(
          this.stage,
          this.difficulty.rockShooterPerSwarm,
        );
        let pickIdx = 0;
        if (this.aliveShooters >= shooterCap) {
          const nonShooterIdx = queue.findIndex((entry) => !isRangedShooterArchetype(entry.archetypeId));
          if (nonShooterIdx >= 0) {
            pickIdx = nonShooterIdx;
          }
        }
        const [nextEntry] = queue.splice(pickIdx, 1);
        if (!nextEntry) {
          break;
        }
        if (isRangedShooterArchetype(nextEntry.archetypeId)) {
          this.aliveShooters += 1;
        }
        const spawnPoint = this.pickNextSpawnPoint(playerPos);
        if (waveToSpawn === 1) {
          this.wave1Alive += 1;
        } else {
          this.wave2Alive += 1;
        }
        spawned.push({
          wave: waveToSpawn,
          spawnPoint,
          archetypeId: nextEntry.archetypeId,
          tier: nextEntry.tier,
        });
        totalAlive = this.wave1Alive + this.wave2Alive;

        // Snow wolves hunt in packs of 3: deploy queued packmates immediately nearby
        if (nextEntry.archetypeId === 'snow_wolf') {
          let packmatesSpawned = 0;
          while (
            packmatesSpawned < 2 &&
            queue.length > 0 &&
            queue[0].archetypeId === 'snow_wolf' &&
            totalAlive < this.difficulty.maxAliveEnemies
          ) {
            const mate = queue.shift()!;
            packmatesSpawned += 1;
            const offsetX = packmatesSpawned === 1 ? -1.8 : 1.8;
            if (waveToSpawn === 1) {
              this.wave1Alive += 1;
            } else {
              this.wave2Alive += 1;
            }
            spawned.push({
              wave: waveToSpawn,
              spawnPoint: [spawnPoint[0] + offsetX, spawnPoint[1] + 1.2],
              archetypeId: mate.archetypeId,
              tier: mate.tier,
            });
            totalAlive = this.wave1Alive + this.wave2Alive;
          }
        }

        activeQueued = this.wave1Queue.length + (this.wave2Started ? this.wave2Queue.length : 0);

        if (burstNow) {
          this.spawnCooldown = this.spawnIntervalSeconds;
          continue;
        }
        if (this.spawnIntervalSeconds <= 0) {
          this.spawnCooldown = 0;
          break;
        }
        this.spawnCooldown += this.spawnIntervalSeconds;
      }
    } else if (activeQueued === 0) {
      this.wave1BurstPending = false;
      this.wave2BurstPending = false;
      this.spawnCooldown = 0;
    }

    if (
      this.wave2Started &&
      !this.wave2ClearedEmitted &&
      this.wave2Queue.length === 0 &&
      this.wave2Alive === 0
    ) {
      this.wave2ClearedEmitted = true;
      wave2ClearedNow = true;
    }

    const allWavesCleared =
      this.wave2Started &&
      this.wave1Queue.length === 0 &&
      this.wave2Queue.length === 0 &&
      this.wave1Alive === 0 &&
      this.wave2Alive === 0;
    if (allWavesCleared) {
      this.phase = 'stage_waves_cleared';
    }

    return {
      spawned,
      wave2StartedNow,
      wave2StartReason,
      wave1ClearedNow,
      wave2ClearedNow,
      allWavesCleared,
    };
  }

  public getStatus(): WaveStatusSnapshot {
    const wave2CountdownSeconds =
      this.phase === 'wave1_cleared_countdown'
        ? Math.max(0, this.wave2DelayAfterClearSeconds - this.wave1ClearedElapsed)
        : null;
    const wave2ForcedInSeconds = !this.wave2Started
      ? Math.max(0, this.wave2ForcedStartSeconds - this.stageElapsedSeconds)
      : null;

    return {
      stage: this.stage,
      currentWave: this.wave2Started ? 2 : 1,
      totalWaves: 2,
      phase: this.phase,
      stageElapsedSeconds: this.stageElapsedSeconds,
      wave2CountdownSeconds,
      wave2ForcedInSeconds,
      wave1Alive: this.wave1Alive,
      wave1RemainingToSpawn: this.wave1Queue.length,
      wave2Alive: this.wave2Alive,
      wave2RemainingToSpawn: this.wave2Queue.length,
      totalAlive: this.wave1Alive + this.wave2Alive,
      totalQueued: this.wave1Queue.length + this.wave2Queue.length,
      totalEnemiesInStage: this.totalEnemiesInStage,
      enemiesKilledInStage: this.enemiesKilledInStage,
      wave2OverlappedWave1: this.wave2OverlappedWave1,
    };
  }

  private pickNextSpawnPoint(playerPos: Vec3): [number, number] {
    let chosenIndex = -1;
    let farthestIndex = 0;
    let farthestDist = -1;

    for (let offset = 0; offset < this.spawnPoints.length; offset += 1) {
      const idx = (this.nextSpawnPointIndex + offset) % this.spawnPoints.length;
      const [sx, sz] = this.spawnPoints[idx];
      const dist = Math.hypot(sx - playerPos.x, sz - playerPos.z);
      if (dist > farthestDist) {
        farthestDist = dist;
        farthestIndex = idx;
      }
      if (dist >= this.minSpawnDistance) {
        chosenIndex = idx;
        break;
      }
    }

    const finalIdx = chosenIndex >= 0 ? chosenIndex : farthestIndex;
    this.nextSpawnPointIndex = (finalIdx + 1) % this.spawnPoints.length;
    return this.spawnPoints[finalIdx];
  }
}
