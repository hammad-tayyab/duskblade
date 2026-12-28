import type { DifficultyRules } from '../data';
import type { Vec3 } from './physics';

export type WavePhase = 'wave1' | 'wave1_cleared_countdown' | 'wave2' | 'stage_waves_cleared';

export interface StageEnemyCounts {
  total: number;
  wave1: number;
  wave2: number;
}

export function computeStageEnemyCounts(stage: number, difficulty: DifficultyRules): StageEnemyCounts {
  const safeStage = Math.max(1, Math.floor(stage));
  const total = Math.max(2, Math.round(difficulty.enemyCountBase + difficulty.enemyCountPerStage * safeStage));
  const wave1 = Math.ceil(total / 2);
  const wave2 = total - wave1;
  return { total, wave1, wave2 };
}

export interface WaveEnemySpawn {
  wave: 1 | 2;
  spawnPoint: [number, number];
}

export interface WaveTickResult {
  spawned: WaveEnemySpawn[];
  wave2StartedNow: boolean;
  wave2StartReason: 'cleared_delay' | 'forced_overlap' | null;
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

const TIME_EPSILON = 1e-9;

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
  private spawnCooldown = 0;
  private nextSpawnPointIndex = 0;

  private wave1Queued = 0;
  private wave2Queued = 0;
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
    const counts = computeStageEnemyCounts(stage, this.difficulty);
    this.stage = Math.max(1, Math.floor(stage));
    this.phase = 'wave1';
    this.stageElapsedSeconds = 0;
    this.wave1ClearedElapsed = 0;
    this.wave2Started = false;
    this.wave2OverlappedWave1 = false;
    this.spawnCooldown = 0;
    this.wave1Queued = counts.wave1;
    this.wave2Queued = counts.wave2;
    this.wave1Alive = 0;
    this.wave2Alive = 0;
    this.totalEnemiesInStage = counts.total;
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

    if (!this.wave2Started) {
      if (this.stageElapsedSeconds + TIME_EPSILON >= this.wave2ForcedStartSeconds) {
        const wave1StillActive = this.wave1Queued > 0 || this.wave1Alive > 0;
        this.wave2Started = true;
        this.phase = 'wave2';
        this.wave2OverlappedWave1 = wave1StillActive;
        this.spawnCooldown = 0;
        wave2StartedNow = true;
        wave2StartReason = 'forced_overlap';
      } else if (this.wave1Queued === 0 && this.wave1Alive === 0) {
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
    let activeQueued = this.wave1Queued + (this.wave2Started ? this.wave2Queued : 0);
    let totalAlive = this.wave1Alive + this.wave2Alive;

    if (activeQueued > 0 && totalAlive < this.difficulty.maxAliveEnemies && this.spawnPoints.length > 0) {
      this.spawnCooldown -= safeDt;
      while (
        this.spawnCooldown <= 0 &&
        activeQueued > 0 &&
        totalAlive < this.difficulty.maxAliveEnemies
      ) {
        const waveToSpawn: 1 | 2 =
          wave2StartedNow && this.wave2Queued > 0
            ? 2
            : this.wave1Queued > 0
              ? 1
              : 2;
        const spawnPoint = this.pickNextSpawnPoint(playerPos);
        if (waveToSpawn === 1) {
          this.wave1Queued -= 1;
          this.wave1Alive += 1;
        } else {
          this.wave2Queued -= 1;
          this.wave2Alive += 1;
        }
        spawned.push({ wave: waveToSpawn, spawnPoint });

        activeQueued = this.wave1Queued + (this.wave2Started ? this.wave2Queued : 0);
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

    const allWavesCleared =
      this.wave2Started &&
      this.wave1Queued === 0 &&
      this.wave2Queued === 0 &&
      this.wave1Alive === 0 &&
      this.wave2Alive === 0;
    if (allWavesCleared) {
      this.phase = 'stage_waves_cleared';
    }

    return {
      spawned,
      wave2StartedNow,
      wave2StartReason,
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
      wave1RemainingToSpawn: this.wave1Queued,
      wave2Alive: this.wave2Alive,
      wave2RemainingToSpawn: this.wave2Queued,
      totalAlive: this.wave1Alive + this.wave2Alive,
      totalQueued: this.wave1Queued + this.wave2Queued,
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
