import type { Vec3 } from './physics';

export interface HealthState {
  current: number;
  max: number;
  alive: boolean;
  invulnerableRemaining: number;
}

export interface DamageOptions {
  invulnerable?: boolean;
  grantPostHitIframesSeconds?: number;
}

export interface DamageResult {
  applied: number;
  blockedByInvulnerability: boolean;
  died: boolean;
  remainingHp: number;
}

export class CombatRuleError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = 'CombatRuleError';
    this.code = code;
  }
}

export function createHealth(maxHp: number): HealthState {
  if (!Number.isFinite(maxHp) || maxHp <= 0) {
    throw new CombatRuleError('INVALID_MAX_HP', `maxHp must be > 0, got ${maxHp}.`);
  }
  return {
    current: maxHp,
    max: maxHp,
    alive: true,
    invulnerableRemaining: 0,
  };
}

export function tickHealthTimers(health: HealthState, dt: number): void {
  if (health.invulnerableRemaining > 0) {
    health.invulnerableRemaining = Math.max(0, health.invulnerableRemaining - Math.max(0, dt));
  }
}

export function applyDamage(
  health: HealthState,
  amount: number,
  options?: DamageOptions,
): DamageResult {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new CombatRuleError(
      'INVALID_DAMAGE_AMOUNT',
      `Damage amount must be a finite number >= 0, got ${amount}.`,
    );
  }

  if (!health.alive) {
    return {
      applied: 0,
      blockedByInvulnerability: false,
      died: false,
      remainingHp: health.current,
    };
  }

  const isInvulnerable = Boolean(options?.invulnerable) || health.invulnerableRemaining > 0;
  if (isInvulnerable) {
    return {
      applied: 0,
      blockedByInvulnerability: true,
      died: false,
      remainingHp: health.current,
    };
  }

  const applied = Math.min(health.current, amount);
  health.current = Math.max(0, health.current - applied);

  if (health.current <= 0) {
    health.current = 0;
    health.alive = false;
    health.invulnerableRemaining = 0;
    return {
      applied,
      blockedByInvulnerability: false,
      died: true,
      remainingHp: 0,
    };
  }

  if (options?.grantPostHitIframesSeconds && options.grantPostHitIframesSeconds > 0) {
    health.invulnerableRemaining = Math.max(
      health.invulnerableRemaining,
      options.grantPostHitIframesSeconds,
    );
  }

  return {
    applied,
    blockedByInvulnerability: false,
    died: false,
    remainingHp: health.current,
  };
}

export function healHealth(health: HealthState, amount: number): number {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new CombatRuleError(
      'INVALID_HEAL_AMOUNT',
      `Heal amount must be a finite number >= 0, got ${amount}.`,
    );
  }
  if (!health.alive || amount === 0) {
    return 0;
  }
  const restored = Math.min(health.max - health.current, amount);
  health.current += restored;
  return restored;
}

export function isBlockedByFrontShield(
  attackerPos: Vec3,
  defenderPos: Vec3,
  defenderFacingYaw: number,
  shieldArcDeg: number,
): boolean {
  const dx = attackerPos.x - defenderPos.x;
  const dz = attackerPos.z - defenderPos.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 1e-5) {
    return false;
  }
  const fwdX = Math.sin(defenderFacingYaw);
  const fwdZ = Math.cos(defenderFacingYaw);
  const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
  const cosHalfArc = Math.cos(((shieldArcDeg / 2) * Math.PI) / 180);
  return dot >= cosHalfArc;
}

export function isTargetInMeleeArc(
  attackerPos: Vec3,
  aimDirXZ: { x: number; z: number },
  targetPos: Vec3,
  targetRadius: number,
  range: number,
  arcDeg: number,
): boolean {
  if (Math.abs(targetPos.y - attackerPos.y) > 1.8) {
    return false;
  }

  const dx = targetPos.x - attackerPos.x;
  const dz = targetPos.z - attackerPos.z;
  const dist = Math.hypot(dx, dz);

  if (dist > range + targetRadius) {
    return false;
  }
  if (arcDeg >= 360) {
    return true;
  }
  if (dist < 0.75) {
    return true;
  }

  const aimLen = Math.hypot(aimDirXZ.x, aimDirXZ.z);
  if (aimLen <= 1e-6) {
    return true;
  }

  const ndx = dx / dist;
  const ndz = dz / dist;
  const dot = ndx * (aimDirXZ.x / aimLen) + ndz * (aimDirXZ.z / aimLen);
  const cosHalfArc = Math.cos(((arcDeg / 2) * Math.PI) / 180);
  return dot >= cosHalfArc;
}

export function computeKnockback(
  fromPos: Vec3,
  toPos: Vec3,
  strength: number,
): { x: number; z: number } {
  const dx = toPos.x - fromPos.x;
  const dz = toPos.z - fromPos.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 1e-5) {
    return { x: 0, z: -strength };
  }
  return {
    x: (dx / dist) * strength,
    z: (dz / dist) * strength,
  };
}

export const THROWING_ENEMY_ARCHETYPES: ReadonlySet<string> = new Set([
  'thrower',
  'poacher',
  'hunter',
  'ice_scout',
  'avalanche_bomber',
]);

export function isThrowingEnemyArchetype(archetypeId: string): boolean {
  return THROWING_ENEMY_ARCHETYPES.has(archetypeId);
}

export interface AutoTargetCandidate {
  id: number;
  position: Vec3;
  aimY: number;
  tier: 'basic' | 'elite' | 'boss';
  isThrowing: boolean;
  maxHp: number;
}

function pickClosestCandidate(
  origin: Vec3,
  candidates: readonly AutoTargetCandidate[],
): AutoTargetCandidate | null {
  let best: AutoTargetCandidate | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const c of candidates) {
    const dx = c.position.x - origin.x;
    const dz = c.position.z - origin.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = c;
    }
  }
  return best;
}

/**
 * Selects the closest living enemy/boss for AR auto-aim (optionally constrained to maxRange).
 */
export function selectClosestAutoTarget(
  origin: Vec3,
  candidates: readonly AutoTargetCandidate[],
  maxRange?: number,
): AutoTargetCandidate | null {
  if (candidates.length === 0) {
    return null;
  }
  if (maxRange !== undefined && Number.isFinite(maxRange) && maxRange > 0) {
    const maxSq = maxRange * maxRange;
    const inRange = candidates.filter((c) => {
      const dx = c.position.x - origin.x;
      const dz = c.position.z - origin.z;
      return dx * dx + dz * dz <= maxSq;
    });
    return pickClosestCandidate(origin, inRange);
  }
  return pickClosestCandidate(origin, candidates);
}

/**
 * 3-tier priority selector for Q Throwing Hatchet:
 * 1. Closest throwing / ranged enemy (thrower, poacher, hunter, ice_scout, avalanche_bomber)
 * 2. Closest strongest enemy (Bosses > Elites; closest within the strongest present tier)
 * 3. Closest remaining enemy
 */
export function selectHatchetTarget(
  origin: Vec3,
  candidates: readonly AutoTargetCandidate[],
): AutoTargetCandidate | null {
  if (candidates.length === 0) {
    return null;
  }

  // Tier 1: Closest throwing / projectile enemy
  const throwers = candidates.filter((c) => c.isThrowing);
  if (throwers.length > 0) {
    return pickClosestCandidate(origin, throwers);
  }

  // Tier 2: Closest strongest enemy (Bosses outrank Elites; both outrank basic enemies)
  const bosses = candidates.filter((c) => c.tier === 'boss');
  if (bosses.length > 0) {
    return pickClosestCandidate(origin, bosses);
  }
  const elites = candidates.filter((c) => c.tier === 'elite');
  if (elites.length > 0) {
    return pickClosestCandidate(origin, elites);
  }

  // Tier 3: Closest remaining enemy
  return pickClosestCandidate(origin, candidates);
}

export interface StaggeredSpawnerOptions {
  spawnPoints: ReadonlyArray<[number, number]>;
  intervalSeconds: number;
  minDistanceFromPlayer: number;
}

export class StaggeredSpawner {
  private readonly spawnPoints: ReadonlyArray<[number, number]>;
  private readonly intervalSeconds: number;
  private readonly minDistanceFromPlayer: number;

  private spawnedCount = 0;
  private timer = 0;
  private usedIndices = new Set<number>();
  private nextIndex = 0;

  public constructor(options: StaggeredSpawnerOptions) {
    this.spawnPoints = options.spawnPoints;
    this.intervalSeconds = options.intervalSeconds;
    this.minDistanceFromPlayer = options.minDistanceFromPlayer;
  }

  public popInitialSpawn(playerPos: Vec3): [number, number] | null {
    if (this.spawnedCount >= this.spawnPoints.length) {
      return null;
    }
    this.timer = 0;
    return this.pickNextSpawnPoint(playerPos);
  }

  public update(dt: number, playerPos: Vec3): [number, number] | null {
    if (this.spawnedCount >= this.spawnPoints.length) {
      return null;
    }
    this.timer += Math.max(0, dt);
    if (this.timer < this.intervalSeconds) {
      return null;
    }
    this.timer -= this.intervalSeconds;
    return this.pickNextSpawnPoint(playerPos);
  }

  public isComplete(): boolean {
    return this.spawnedCount >= this.spawnPoints.length;
  }

  public getSpawnedCount(): number {
    return this.spawnedCount;
  }

  public getTotalCount(): number {
    return this.spawnPoints.length;
  }

  public reset(): void {
    this.spawnedCount = 0;
    this.timer = 0;
    this.usedIndices.clear();
    this.nextIndex = 0;
  }

  private pickNextSpawnPoint(playerPos: Vec3): [number, number] | null {
    if (this.spawnPoints.length === 0 || this.spawnedCount >= this.spawnPoints.length) {
      return null;
    }

    let chosenIndex = -1;
    let farthestIndex = -1;
    let farthestDist = -1;

    for (let offset = 0; offset < this.spawnPoints.length; offset += 1) {
      const idx = (this.nextIndex + offset) % this.spawnPoints.length;
      if (this.usedIndices.has(idx)) {
        continue;
      }
      const [sx, sz] = this.spawnPoints[idx];
      const dist = Math.hypot(sx - playerPos.x, sz - playerPos.z);
      if (dist > farthestDist) {
        farthestDist = dist;
        farthestIndex = idx;
      }
      if (dist >= this.minDistanceFromPlayer) {
        chosenIndex = idx;
        break;
      }
    }

    const finalIdx = chosenIndex >= 0 ? chosenIndex : farthestIndex;
    if (finalIdx < 0) {
      return null;
    }

    this.usedIndices.add(finalIdx);
    this.nextIndex = (finalIdx + 1) % this.spawnPoints.length;
    this.spawnedCount += 1;
    return this.spawnPoints[finalIdx];
  }
}
