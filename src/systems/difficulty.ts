import type { DifficultyRules } from '../data';

export interface ScaledEnemyStats {
  maxHp: number;
  damage: number;
  hpMultiplier: number;
  damageMultiplier: number;
}

export function getEnemyHpMultiplier(stage: number, rules: DifficultyRules): number {
  const safeStage = Math.max(1, Math.floor(stage));
  return Math.pow(rules.enemyHpMultiplierPerStage, safeStage - 1);
}

export function getEnemyDamageMultiplier(stage: number, rules: DifficultyRules): number {
  const safeStage = Math.max(1, Math.floor(stage));
  return Math.pow(rules.enemyDamageMultiplierPerStage, safeStage - 1);
}

export function scaleEnemyStats(
  baseMaxHp: number,
  baseDamage: number,
  stage: number,
  rules: DifficultyRules,
): ScaledEnemyStats {
  const hpMultiplier = getEnemyHpMultiplier(stage, rules);
  const damageMultiplier = getEnemyDamageMultiplier(stage, rules);
  return {
    maxHp: Math.max(1, Math.round(baseMaxHp * hpMultiplier)),
    damage: Math.max(1, Math.round(baseDamage * damageMultiplier)),
    hpMultiplier,
    damageMultiplier,
  };
}
