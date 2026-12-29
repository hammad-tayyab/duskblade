import type { AmmoType, DropTableEntry, EnemyTier } from '../data';

export type Rng = () => number;

export class LootRuleError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = 'LootRuleError';
    this.code = code;
  }
}

/**
 * Deterministic Mulberry32 PRNG returning floats in [0, 1).
 */
export function createSeededRng(seed: number): Rng {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RolledDrops {
  gold: number;
  xp: number;
  heal: boolean;
  ammo: { type: AmmoType; amount: number } | null;
}

export interface RollEnemyDropsInput {
  tier: EnemyTier;
  dropsTable: Record<EnemyTier, DropTableEntry>;
  baseHealDropChance: number;
  weaponHealDropMultiplier: number;
  rng: Rng;
  weaponAmmoDrop?: AmmoType | null;
  weaponAmmoDropAmount?: number;
  killNumber?: number;
  healDropEveryNKills?: number;
}

export function rollEnemyDrops(input: RollEnemyDropsInput): RolledDrops {
  if (
    !Number.isFinite(input.baseHealDropChance) ||
    input.baseHealDropChance < 0 ||
    input.baseHealDropChance > 1
  ) {
    throw new LootRuleError(
      'INVALID_HEAL_CHANCE',
      `baseHealDropChance must be a finite number in [0, 1], got ${input.baseHealDropChance}.`,
    );
  }
  if (!Number.isFinite(input.weaponHealDropMultiplier) || input.weaponHealDropMultiplier < 0) {
    throw new LootRuleError(
      'INVALID_HEAL_MULTIPLIER',
      `weaponHealDropMultiplier must be a finite number >= 0, got ${input.weaponHealDropMultiplier}.`,
    );
  }

  const entry = input.dropsTable[input.tier];
  if (!entry) {
    throw new LootRuleError(
      'UNKNOWN_ENEMY_TIER',
      `Missing drop table entry for enemy tier "${String(input.tier)}".`,
    );
  }

  const goldSpan = Math.max(1, entry.goldMax - entry.goldMin + 1);
  const gold = entry.goldMin + Math.floor(input.rng() * goldSpan);
  const xp = entry.xp;
  let heal = false;
  if (
    input.healDropEveryNKills !== undefined &&
    input.healDropEveryNKills > 0 &&
    input.killNumber !== undefined &&
    input.killNumber > 0
  ) {
    // Exact 1-of-N drop cadence (e.g. 1 of every 5 enemies drops a health pack)
    heal = Math.floor(input.killNumber) % Math.floor(input.healDropEveryNKills) === 0;
  } else {
    const effectiveHealChance = Math.min(1, input.baseHealDropChance * input.weaponHealDropMultiplier);
    heal = input.rng() < effectiveHealChance;
  }

  let ammo: { type: AmmoType; amount: number } | null = null;
  if (input.weaponAmmoDrop) {
    if (input.rng() < entry.ammoChance) {
      ammo = {
        type: input.weaponAmmoDrop,
        amount: Math.max(1, Math.floor(input.weaponAmmoDropAmount ?? 1)),
      };
    }
  }

  return { gold, xp, heal, ammo };
}
