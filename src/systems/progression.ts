import type { WeaponEntry } from '../data';

export interface WeaponUnlockResult {
  unlocked: boolean;
  weaponId: string | null;
  weaponName: string | null;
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
      return { unlocked: false, weaponId: null, weaponName: null };
    }

    const nextWeapon = weapons.find((w) => w.stageStart === safeBossStage + 1);
    if (!nextWeapon) {
      return { unlocked: false, weaponId: null, weaponName: null };
    }

    this.triggeredBossStages.add(safeBossStage);
    if (this.unlockedIds.has(nextWeapon.id)) {
      return { unlocked: false, weaponId: null, weaponName: null };
    }

    this.unlockedIds.add(nextWeapon.id);
    this.activeWeaponId = nextWeapon.id;
    return {
      unlocked: true,
      weaponId: nextWeapon.id,
      weaponName: nextWeapon.name,
    };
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
        return { unlocked: true, weaponId: entry.id, weaponName: entry.name };
      }
    }

    if (playableWeaponIds.length === 0) {
      return { unlocked: false, weaponId: null, weaponName: null };
    }
    const currentIndex = playableWeaponIds.indexOf(this.activeWeaponId);
    const nextId = playableWeaponIds[(currentIndex + 1) % playableWeaponIds.length];
    this.activeWeaponId = nextId;
    const entry = weapons.find((w) => w.id === nextId);
    return {
      unlocked: false,
      weaponId: nextId,
      weaponName: entry?.name ?? nextId,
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
    // Equip highest-tier weapon unlocked at the chosen starting stage
    const best = [...weapons]
      .filter((w) => w.stageStart <= safeStage)
      .sort((a, b) => b.stageStart - a.stageStart)[0];
    if (best) {
      this.activeWeaponId = best.id;
    }
    return newlyUnlocked;
  }
}
