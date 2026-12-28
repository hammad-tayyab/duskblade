import type { DifficultyRules, EnemyTier } from '../data';
import type { Vec3 } from './physics';

export type WavePhase = 'wave1' | 'wave1_cleared_countdown' | 'wave2' | 'stage_waves_cleared';
export type WaveArchetypeId =
  | 'villager'
  | 'stray_dog'
  | 'thrower'
  | 'weaponized_villager'
  | 'watchman';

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

export function computeStageComposition(stage: number, difficulty: DifficultyRules): StageComposition {
  const safeStage = Math.max(1, Math.floor(stage));
  const counts = computeStageEnemyCounts(safeStage, difficulty);

  const eliteScheduleWave1: WaveArchetypeId[] = [];
  const eliteScheduleWave2: WaveArchetypeId[] = [];

  if (safeStage === 1) {
    // Stage 1 exception from PLAN.md: one weaponized villager with a stick in Wave 2
    eliteScheduleWave2.push('weaponized_villager');
  } else {
    const eliteTotal = Math.min(3, Math.floor((safeStage + 1) / 2));
    for (let i = 0; i < eliteTotal; i += 1) {
      const id: WaveArchetypeId = i % 2 === 0 ? 'weaponized_villager' : 'watchman';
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
}

interface QueuedSpawn {
  archetypeId: WaveArchetypeId;
  tier: Extract<EnemyTier, 'basic' | 'elite'>;
}

const TIME_EPSILON = 1e-9;

function buildWaveQueue(
  basicCount: number,
  elites: readonly WaveArchetypeId[],
  stage: number,
  wave: 1 | 2,
): QueuedSpawn[] {
  const queue: QueuedSpawn[] = [];
  for (let i = 0; i < basicCount; i += 1) {
    let archetypeId: WaveArchetypeId = 'villager';
    if (stage === 1) {
      archetypeId = i === basicCount - 1 ? 'stray_dog' : 'villager';
    } else {
      const slot = (i + (wave === 2 ? 1 : 0)) % 4;
      archetypeId = slot === 1 ? 'stray_dog' : slot === 3 ? 'thrower' : 'villager';
    }
    queue.push({ archetypeId, tier: 'basic' });
  }
  for (const eliteId of elites) {
    queue.push({ archetypeId: eliteId, tier: 'elite' });
  }
  return queue;
}

export class WaveManager {
  private readonly spawnPoints: ReadonlyArray<[number, number]>;
  private readonly spawnIntervalSeconds: number;
  private readonly minSpawnDistance: number;
  private readonly wave2DelayAfterClearSeconds: number;
  private readonly wave2ForcedStartSeconds: number;
  private readonly difficulty: DifficultyRules;

  private stage = 1;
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
  private totalEnemiesInStage = 0;
  private enemiesKilledInStage = 0;

  public constructor(options: WaveManagerOptions) {
    this.spawnPoints = options.spawnPoints;
    this.spawnIntervalSeconds = options.spawnIntervalSeconds;
    this.minSpawnDistance = options.minSpawnDistance;
    this.wave2DelayAfterClearSeconds = options.wave2DelayAfterClearSeconds;
    this.wave2ForcedStartSeconds = options.wave2ForcedStartSeconds;
    this.difficulty = options.difficulty;
    this.startStage(1);
  }

  public startStage(stage: number): void {
    const comp = computeStageComposition(stage, this.difficulty);
    this.stage = Math.max(1, Math.floor(stage));
    this.phase = 'wave1';
    this.stageElapsedSeconds = 0;
    this.wave1ClearedElapsed = 0;
    this.wave2Started = false;
    this.wave2OverlappedWave1 = false;
    this.wave1ClearedEmitted = false;
    this.wave2ClearedEmitted = false;
    this.spawnCooldown = 0;
    this.wave1Queue = buildWaveQueue(
      comp.wave1Basic,
      comp.eliteScheduleWave1,
      this.stage,
      1,
    );
    this.wave2Queue = buildWaveQueue(
      comp.wave2Basic,
      comp.eliteScheduleWave2,
      this.stage,
      2,
    );
    this.wave1Alive = 0;
    this.wave2Alive = 0;
    this.totalEnemiesInStage = comp.total;
    this.enemiesKilledInStage = 0;
  }

  public notifyEnemyKilled(wave: 1 | 2): void {
    if (wave === 1) {
      this.wave1Alive = Math.max(0, this.wave1Alive - 1);
    } else {
      this.wave2Alive = Math.max(0, this.wave2Alive - 1);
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
      this.spawnCooldown -= safeDt;
      while (
        this.spawnCooldown <= 0 &&
        activeQueued > 0 &&
        totalAlive < this.difficulty.maxAliveEnemies
      ) {
        const waveToSpawn: 1 | 2 =
          wave2StartedNow && this.wave2Queue.length > 0
            ? 2
            : this.wave1Queue.length > 0
              ? 1
              : 2;
        const nextEntry = waveToSpawn === 1 ? this.wave1Queue.shift() : this.wave2Queue.shift();
        if (!nextEntry) {
          break;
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

        activeQueued = this.wave1Queue.length + (this.wave2Started ? this.wave2Queue.length : 0);
        totalAlive = this.wave1Alive + this.wave2Alive;

        if (this.spawnIntervalSeconds <= 0) {
          this.spawnCooldown = 0;
          break;
        }
        this.spawnCooldown += this.spawnIntervalSeconds;
      }
    } else if (activeQueued === 0) {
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
