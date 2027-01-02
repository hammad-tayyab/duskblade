import type {
  ChestItemEntry,
  ChestOdds,
  ItemRarity,
  ItemsData,
  TimedChestRules,
} from '../data';
import type { Rng } from './loot';

export type ChestKind = 'wave' | 'timed' | 'boss';

const TIME_EPSILON = 1e-9;
const ALL_RARITIES: readonly ItemRarity[] = ['common', 'rare', 'epic'];

export class ChestRuleError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = 'ChestRuleError';
    this.code = code;
  }
}

export function getTimedChestCost(stage: number, rules: TimedChestRules): number {
  const safeStage = Math.max(1, Math.floor(stage));
  return rules.costBase + rules.costPerStage * safeStage;
}

export class TimedChestTimer {
  private readonly intervalSeconds: number;
  private elapsedSeconds = 0;

  public constructor(intervalSeconds: number) {
    if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
      throw new ChestRuleError(
        'INVALID_TIMED_CHEST_INTERVAL',
        `intervalSeconds must be a finite number > 0, got ${intervalSeconds}.`,
      );
    }
    this.intervalSeconds = intervalSeconds;
  }

  public tick(dt: number, paused = false): boolean {
    if (paused) {
      return false;
    }
    this.elapsedSeconds += Math.max(0, dt);
    if (this.elapsedSeconds + TIME_EPSILON >= this.intervalSeconds) {
      this.elapsedSeconds = Math.max(0, this.elapsedSeconds - this.intervalSeconds);
      return true;
    }
    return false;
  }

  public getRemainingSeconds(): number {
    return Math.max(0, this.intervalSeconds - this.elapsedSeconds);
  }

  public getElapsedSeconds(): number {
    return this.elapsedSeconds;
  }

  public reset(): void {
    this.elapsedSeconds = 0;
  }
}

export function rollChestRarity(
  odds: ChestOdds,
  allowedRarities: readonly ItemRarity[],
  rng: Rng,
): ItemRarity {
  if (allowedRarities.length === 0) {
    throw new ChestRuleError('EMPTY_RARITY_POOL', 'allowedRarities must contain at least one rarity.');
  }

  let totalWeight = 0;
  for (const rarity of allowedRarities) {
    totalWeight += odds[rarity];
  }
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new ChestRuleError(
      'INVALID_RARITY_WEIGHTS',
      `Total weight for allowed rarities must be > 0, got ${totalWeight}.`,
    );
  }

  const roll = rng() * totalWeight;
  let cumulative = 0;
  for (const rarity of allowedRarities) {
    cumulative += odds[rarity];
    if (roll < cumulative) {
      return rarity;
    }
  }
  return allowedRarities[allowedRarities.length - 1];
}

export function rollChestItem(
  itemsData: ItemsData,
  kind: ChestKind,
  rng: Rng,
): ChestItemEntry {
  const allowed =
    kind === 'boss' ? itemsData.bossChest.allowedRarities : ALL_RARITIES;
  const rarity = rollChestRarity(itemsData.chestOdds, allowed, rng);
  const candidates = itemsData.items.filter((item) => item.rarity === rarity);
  if (candidates.length === 0) {
    throw new ChestRuleError(
      'MISSING_RARITY_ITEMS',
      `No items configured for rarity "${rarity}" in items.json.`,
    );
  }
  const index = Math.min(candidates.length - 1, Math.floor(rng() * candidates.length));
  return candidates[index];
}

export interface PlayerItemModifiers {
  moveSpeedMultiplier: number;
  ammoCapacityMultiplier: number;
  magnetRadiusMultiplier: number;
  pickupRadiusMultiplier: number;
  damageTakenReduction: number;
  weaponDamageMultiplier: number;
  attackSpeedMultiplier: number;
  reviveCharges: number;
  reviveHpFraction: number;
  maxHpBonus: number;
  dashCooldownMultiplier: number;
  lifestealOnKill: number;
  critChance: number;
  chainLightningDamage: number;
  lowHpDamageBonus: number;
  medkitCharges: number;
}

export interface InventoryItemSummary {
  id: string;
  name: string;
  rarity: ItemRarity;
  count: number;
}

export interface AddItemResult {
  immediateHeal: number;
  maxHpBonus: number;
  medkitAdded: boolean;
  stacks: number;
}

export class ItemInventory {
  private readonly counts = new Map<string, number>();
  private readonly metadata = new Map<string, { name: string; rarity: ItemRarity }>();
  private reviveCharges = 0;
  private reviveHpFraction = 0.3;
  private medkitCharges = 2;
  private medkitHealAmount = 45;
  private version = 1;
  private cachedModsVersion = -1;
  private cachedModsItemsRef: ItemsData | null = null;
  private cachedMods: PlayerItemModifiers | null = null;
  private cachedCountsVersion = -1;
  private cachedCounts: InventoryItemSummary[] = [];

  public addItem(item: ChestItemEntry): AddItemResult {
    this.version += 1;
    if (item.effect === 'heal_flat') {
      this.medkitHealAmount = item.value ?? this.medkitHealAmount;
      this.medkitCharges += 1;
      const totalMedkits = (this.counts.get(item.id) ?? 0) + 1;
      this.counts.set(item.id, totalMedkits);
      this.metadata.set(item.id, { name: item.name, rarity: item.rarity });
      return {
        immediateHeal: 0,
        maxHpBonus: 0,
        medkitAdded: true,
        stacks: totalMedkits,
      };
    }

    const nextStacks = (this.counts.get(item.id) ?? 0) + 1;
    this.counts.set(item.id, nextStacks);
    this.metadata.set(item.id, { name: item.name, rarity: item.rarity });

    if (item.effect === 'max_hp_flat') {
      return {
        immediateHeal: 0,
        maxHpBonus: item.value ?? 25,
        medkitAdded: false,
        stacks: nextStacks,
      };
    }
    if (item.effect === 'revive_hp_pct') {
      this.reviveCharges += 1;
      this.reviveHpFraction = item.value ?? 0.3;
    }
    return { immediateHeal: 0, maxHpBonus: 0, medkitAdded: false, stacks: nextStacks };
  }

  public addMedkit(count = 1): void {
    const safe = Math.max(0, Math.floor(count));
    if (safe > 0) {
      this.medkitCharges += safe;
      this.version += 1;
    }
  }

  public consumeMedkit(): number | null {
    if (this.medkitCharges <= 0) {
      return null;
    }
    this.medkitCharges -= 1;
    this.version += 1;
    return this.medkitHealAmount;
  }

  public getMedkitCharges(): number {
    return this.medkitCharges;
  }

  public getMedkitHealAmount(): number {
    return this.medkitHealAmount;
  }

  public setStartingMedkits(count: number, healAmount = 45): void {
    this.medkitCharges = Math.max(0, Math.floor(count));
    if (Number.isFinite(healAmount) && healAmount > 0) {
      this.medkitHealAmount = healAmount;
    }
    this.version += 1;
  }

  public consumeRevive(): number | null {
    if (this.reviveCharges <= 0) {
      return null;
    }
    this.reviveCharges -= 1;
    this.version += 1;
    return this.reviveHpFraction;
  }

  public getReviveCharges(): number {
    return this.reviveCharges;
  }

  public getTotalItemsCollected(): number {
    let total = 0;
    for (const count of this.counts.values()) {
      total += count;
    }
    return total;
  }

  public getModifiers(itemsData: ItemsData): PlayerItemModifiers {
    if (
      this.cachedMods !== null &&
      this.cachedModsVersion === this.version &&
      this.cachedModsItemsRef === itemsData
    ) {
      return this.cachedMods;
    }
    let moveSpeedBonus = 0;
    let ammoCapacityBonus = 0;
    let magnetRadiusBonus = 0;
    let pickupRadiusBonus = 0;
    let damageReduction = 0;
    let weaponDamageBonus = 0;
    let attackSpeedBonus = 0;
    let maxHpBonus = 0;
    let dashCdReduction = 0;
    let lifestealOnKill = 0;
    let critChance = 0;
    let chainLightningDamage = 0;
    let lowHpDamageBonus = 0;

    for (const item of itemsData.items) {
      const stacks = this.counts.get(item.id) ?? 0;
      if (stacks <= 0) {
        continue;
      }
      const value = item.value ?? 0;
      switch (item.effect) {
        case 'move_speed_pct':
          moveSpeedBonus += stacks * value;
          break;
        case 'ammo_capacity_pct':
          ammoCapacityBonus += stacks * value;
          break;
        case 'pickup_radius':
          magnetRadiusBonus += stacks * (value > 0 ? value : 0.35);
          pickupRadiusBonus += stacks * 0.15;
          break;
        case 'damage_taken_reduction_pct': {
          const cap = item.maxTotal ?? 0.5;
          damageReduction = Math.min(cap, damageReduction + stacks * value);
          break;
        }
        case 'weapon_damage_pct':
          weaponDamageBonus += stacks * value;
          break;
        case 'attack_or_reload_speed_pct':
          attackSpeedBonus += stacks * value;
          break;
        case 'max_hp_flat':
          maxHpBonus += stacks * value;
          break;
        case 'dash_cooldown_reduction_pct': {
          const cap = item.maxTotal ?? 0.6;
          dashCdReduction = Math.min(cap, dashCdReduction + stacks * value);
          break;
        }
        case 'lifesteal_on_kill':
          lifestealOnKill += stacks * value;
          break;
        case 'crit_chance_pct': {
          const cap = item.maxTotal ?? 0.75;
          critChance = Math.min(cap, critChance + stacks * value);
          break;
        }
        case 'chain_lightning_damage':
          chainLightningDamage += stacks * value;
          break;
        case 'low_hp_damage_pct':
          lowHpDamageBonus += stacks * value;
          break;
        default:
          break;
      }
    }

    const computed: PlayerItemModifiers = {
      moveSpeedMultiplier: 1 + moveSpeedBonus,
      ammoCapacityMultiplier: 1 + ammoCapacityBonus,
      magnetRadiusMultiplier: 1 + magnetRadiusBonus,
      pickupRadiusMultiplier: 1 + pickupRadiusBonus,
      damageTakenReduction: damageReduction,
      weaponDamageMultiplier: 1 + weaponDamageBonus,
      attackSpeedMultiplier: 1 + attackSpeedBonus,
      reviveCharges: this.reviveCharges,
      reviveHpFraction: this.reviveHpFraction,
      maxHpBonus,
      dashCooldownMultiplier: Math.max(0.25, 1 - dashCdReduction),
      lifestealOnKill,
      critChance,
      chainLightningDamage,
      lowHpDamageBonus,
      medkitCharges: this.medkitCharges,
    };
    this.cachedMods = computed;
    this.cachedModsVersion = this.version;
    this.cachedModsItemsRef = itemsData;
    return computed;
  }

  public getCounts(): InventoryItemSummary[] {
    if (this.cachedCountsVersion === this.version) {
      return this.cachedCounts;
    }
    const out: InventoryItemSummary[] = [];
    for (const [id, count] of this.counts.entries()) {
      // Pocket Medkits have their own dedicated [M] slot in the HUD
      if (id === 'medkit') {
        continue;
      }
      const meta = this.metadata.get(id);
      if (!meta || count <= 0) {
        continue;
      }
      out.push({ id, name: meta.name, rarity: meta.rarity, count });
    }
    this.cachedCounts = out;
    this.cachedCountsVersion = this.version;
    return out;
  }

  public reset(startMedkits = 2, medkitHealAmount = 45): void {
    this.counts.clear();
    this.metadata.clear();
    this.reviveCharges = 0;
    this.reviveHpFraction = 0.3;
    this.medkitCharges = Math.max(0, Math.floor(startMedkits));
    if (Number.isFinite(medkitHealAmount) && medkitHealAmount > 0) {
      this.medkitHealAmount = medkitHealAmount;
    }
    this.version += 1;
  }
}
