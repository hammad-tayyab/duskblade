import type { PlayerRules, WeaponEntry } from '../data';

export interface CharacterMilestoneBonuses {
  tier: number;
  maxHpBonus: number;
  damageMultiplier: number;
}

export function computeCharacterMilestoneBonuses(
  stage: number,
  rules: PlayerRules,
): CharacterMilestoneBonuses {
  const interval = Math.max(1, Math.floor(rules.milestoneIntervalStages ?? 5));
  const safeStage = Math.max(1, Math.floor(stage));
  const tier = Math.floor((safeStage - 1) / interval);
  return {
    tier,
    maxHpBonus: tier * (rules.milestoneMaxHpBonus ?? 25),
    damageMultiplier: 1 + tier * (rules.milestoneDamageBonusPct ?? 0.15),
  };
}

export interface WeaponUnlockResult {
  unlocked: boolean;
  weaponId: string | null;
  weaponName: string | null;
  unlockedWeaponIds: string[];
  unlockedWeaponNames: string[];
}

export class WeaponProgression {
  private readonly unlockedIds = new Set<string>(['fists']);
  private readonly triggeredBossStages = new Set<number>();
  private activeWeaponId = 'fists';

  public unlockAfterBossStage(
    bossStage: number,
    weapons: readonly WeaponEntry[],
  ): WeaponUnlockResult {
    const safeBossStage = Math.floor(bossStage);
    if (this.triggeredBossStages.has(safeBossStage)) {
      return {
        unlocked: false,
        weaponId: null,
        weaponName: null,
        unlockedWeaponIds: [],
        unlockedWeaponNames: [],
      };
    }

    const matching = weapons.filter((w) => w.stageStart === safeBossStage + 1);
    if (matching.length === 0) {
      return {
        unlocked: false,
        weaponId: null,
        weaponName: null,
        unlockedWeaponIds: [],
        unlockedWeaponNames: [],
      };
    }

    this.triggeredBossStages.add(safeBossStage);
    const unlockedWeaponIds: string[] = [];
    const unlockedWeaponNames: string[] = [];
    let primaryMelee: WeaponEntry | null = null;
    let firstUnlocked: WeaponEntry | null = null;

    for (const w of matching) {
      if (this.unlockedIds.has(w.id)) {
        continue;
      }
      this.unlockedIds.add(w.id);
      unlockedWeaponIds.push(w.id);
      unlockedWeaponNames.push(w.name);
      if (!firstUnlocked) {
        firstUnlocked = w;
      }
      if (w.fireMode !== 'projectile' && !primaryMelee) {
        primaryMelee = w;
      }
    }

    const equipTarget = primaryMelee ?? firstUnlocked;
    if (!equipTarget) {
      return {
        unlocked: false,
        weaponId: null,
        weaponName: null,
        unlockedWeaponIds: [],
        unlockedWeaponNames: [],
      };
    }

    this.activeWeaponId = equipTarget.id;
    return {
      unlocked: true,
      weaponId: equipTarget.id,
      weaponName: equipTarget.name,
      unlockedWeaponIds,
      unlockedWeaponNames,
    };
  }

  public getBestUnlockedMeleeId(weapons: readonly WeaponEntry[]): string {
    const bestMelee = [...weapons]
      .filter((w) => this.unlockedIds.has(w.id) && w.fireMode !== 'projectile')
      .sort((a, b) => b.stageStart - a.stageStart || (b.damage ?? 0) - (a.damage ?? 0))[0];
    return bestMelee?.id ?? 'fists';
  }

  public grantNextAvailableWeapon(
    weapons: readonly WeaponEntry[],
    playableWeaponIds: readonly string[],
  ): WeaponUnlockResult {
    const locked = playableWeaponIds.find((id) => !this.unlockedIds.has(id));
    if (locked) {
      const entry = weapons.find((w) => w.id === locked);
      if (entry) {
        this.unlockedIds.add(entry.id);
        this.activeWeaponId = entry.id;
        return {
          unlocked: true,
          weaponId: entry.id,
          weaponName: entry.name,
          unlockedWeaponIds: [entry.id],
          unlockedWeaponNames: [entry.name],
        };
      }
    }

    if (playableWeaponIds.length === 0) {
      return {
        unlocked: false,
        weaponId: null,
        weaponName: null,
        unlockedWeaponIds: [],
        unlockedWeaponNames: [],
      };
    }
    const currentIndex = playableWeaponIds.indexOf(this.activeWeaponId);
    const nextId = playableWeaponIds[(currentIndex + 1) % playableWeaponIds.length];
    this.activeWeaponId = nextId;
    const entry = weapons.find((w) => w.id === nextId);
    return {
      unlocked: false,
      weaponId: nextId,
      weaponName: entry?.name ?? nextId,
      unlockedWeaponIds: [],
      unlockedWeaponNames: [],
    };
  }

  public selectWeapon(weaponId: string): boolean {
    if (!this.unlockedIds.has(weaponId)) {
      return false;
    }
    this.activeWeaponId = weaponId;
    return true;
  }

  public forceFallbackWeapon(fallbackId: string): void {
    this.unlockedIds.add(fallbackId);
    this.activeWeaponId = fallbackId;
  }

  public getActiveWeaponId(): string {
    return this.activeWeaponId;
  }

  public isUnlocked(weaponId: string): boolean {
    return this.unlockedIds.has(weaponId);
  }

  public getUnlockedIds(): string[] {
    return Array.from(this.unlockedIds);
  }

  public reset(): void {
    this.unlockedIds.clear();
    this.unlockedIds.add('fists');
    this.triggeredBossStages.clear();
    this.activeWeaponId = 'fists';
  }

  public unlockForStartingStage(
    stage: number,
    weapons: readonly WeaponEntry[],
  ): string[] {
    const safeStage = Math.max(1, Math.floor(stage));
    const newlyUnlocked: string[] = [];
    for (const w of weapons) {
      if (w.stageStart <= safeStage) {
        if (!this.unlockedIds.has(w.id)) {
          this.unlockedIds.add(w.id);
          newlyUnlocked.push(w.id);
        }
        if (w.stageStart > 1) {
          this.triggeredBossStages.add(w.stageStart - 1);
        }
      }
    }
    // Equip highest-tier unlocked melee weapon at the chosen starting stage
    this.activeWeaponId = this.getBestUnlockedMeleeId(weapons);
    return newlyUnlocked;
  }
}
