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
