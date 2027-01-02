import type { AmmoType, WeaponEntry } from '../data';

export const AMMO_DISPLAY_NAMES: Record<AmmoType, string> = {
  arrows: 'Arrows',
  bullets: 'Bullets',
  shells: 'Shells',
  rifle_rounds: 'Rifle rounds',
  rockets: 'Rockets',
  hatchets: 'Hatchets',
};

const MELEE_FALLBACK_IDS = new Set([
  'fists',
  'melee',
  'battle_axe',
  'halberd',
  'greatsword',
  'frost_glaive',
  'sunblade',
]);

export interface ShotConsumptionResult {
  fired: boolean;
  remainingAmmo: number | null;
  fellBackToMelee: boolean;
  nextWeaponId: string;
}

export interface AmmoPickupResult {
  added: number;
  currentAmmo: number;
  maxAmmo: number;
  restoredWeaponId: string | null;
}

export class WeaponLoadout {
  private readonly ammoByType = new Map<AmmoType, number>();
  private depletedFallbackWeaponId: string | null = null;
  private throwableAmmo = 0;

  public getMaxAmmo(weapon: WeaponEntry, ammoCapacityMultiplier = 1): number {
    if (weapon.ammoDrop === null) {
      return 0;
    }
    const mult = Math.max(1, ammoCapacityMultiplier);
    return Math.max(1, Math.round((weapon.baseMaxAmmo ?? 0) * mult));
  }

  public refillWeaponAmmo(weapon: WeaponEntry, ammoCapacityMultiplier = 1): void {
    if (weapon.ammoDrop === null) {
      return;
    }
    this.ammoByType.set(weapon.ammoDrop, this.getMaxAmmo(weapon, ammoCapacityMultiplier));
    if (this.depletedFallbackWeaponId === weapon.id) {
      this.depletedFallbackWeaponId = null;
    }
  }

  public getAmmo(ammoType: AmmoType | null): number | null {
    if (ammoType === null) {
      return null;
    }
    return this.ammoByType.get(ammoType) ?? 0;
  }

  public consumeShot(
    activeWeapon: WeaponEntry,
    fallbackWeaponId: string,
  ): ShotConsumptionResult {
    if (activeWeapon.ammoDrop === null) {
      return {
        fired: true,
        remainingAmmo: null,
        fellBackToMelee: false,
        nextWeaponId: activeWeapon.id,
      };
    }

    const current = this.ammoByType.get(activeWeapon.ammoDrop) ?? 0;
    if (current <= 0) {
      this.depletedFallbackWeaponId = activeWeapon.id;
      return {
        fired: false,
        remainingAmmo: 0,
        fellBackToMelee: true,
        nextWeaponId: fallbackWeaponId,
      };
    }

    const next = current - 1;
    this.ammoByType.set(activeWeapon.ammoDrop, next);
    if (next === 0) {
      this.depletedFallbackWeaponId = activeWeapon.id;
      return {
        fired: true,
        remainingAmmo: 0,
        fellBackToMelee: true,
        nextWeaponId: fallbackWeaponId,
      };
    }

    return {
      fired: true,
      remainingAmmo: next,
      fellBackToMelee: false,
      nextWeaponId: activeWeapon.id,
    };
  }

  public addAmmo(
    ammoType: AmmoType,
    amount: number,
    weapons: readonly WeaponEntry[],
    ammoCapacityMultiplier = 1,
    activeWeaponId?: string,
  ): AmmoPickupResult {
    const weapon = weapons.find((w) => w.ammoDrop === ammoType);
    if (!weapon) {
      return { added: 0, currentAmmo: 0, maxAmmo: 0, restoredWeaponId: null };
    }
    const maxAmmo = this.getMaxAmmo(weapon, ammoCapacityMultiplier);
    const current = this.ammoByType.get(ammoType) ?? 0;
    const next = Math.min(maxAmmo, current + Math.max(0, Math.floor(amount)));
    const added = next - current;
    this.ammoByType.set(ammoType, next);

    let restoredWeaponId: string | null = null;
    if (
      added > 0 &&
      this.depletedFallbackWeaponId === weapon.id &&
      activeWeaponId !== undefined &&
      MELEE_FALLBACK_IDS.has(activeWeaponId)
    ) {
      this.depletedFallbackWeaponId = null;
      restoredWeaponId = weapon.id;
    }

    return {
      added,
      currentAmmo: next,
      maxAmmo,
      restoredWeaponId,
    };
  }

  public getThrowableMaxAmmo(baseMaxAmmo: number, ammoCapacityMultiplier = 1): number {
    const mult = Math.max(1, ammoCapacityMultiplier);
    return Math.max(1, Math.round(Math.max(1, baseMaxAmmo) * mult));
  }

  public refillThrowable(baseMaxAmmo: number, ammoCapacityMultiplier = 1): void {
    this.throwableAmmo = this.getThrowableMaxAmmo(baseMaxAmmo, ammoCapacityMultiplier);
  }

  public getThrowableAmmo(): number {
    return this.throwableAmmo;
  }

  public addThrowableAmmo(
    amount: number,
    baseMaxAmmo: number,
    ammoCapacityMultiplier = 1,
  ): { added: number; currentAmmo: number; maxAmmo: number } {
    const maxAmmo = this.getThrowableMaxAmmo(baseMaxAmmo, ammoCapacityMultiplier);
    const current = this.throwableAmmo;
    const next = Math.min(maxAmmo, current + Math.max(0, Math.floor(amount)));
    this.throwableAmmo = next;
    return { added: next - current, currentAmmo: next, maxAmmo };
  }

  public consumeThrowable(): { thrown: boolean; remainingAmmo: number } {
    if (this.throwableAmmo <= 0) {
      return { thrown: false, remainingAmmo: 0 };
    }
    this.throwableAmmo -= 1;
    return { thrown: true, remainingAmmo: this.throwableAmmo };
  }

  public clearDepletedFallback(): void {
    this.depletedFallbackWeaponId = null;
  }

  public reset(): void {
    this.ammoByType.clear();
    this.depletedFallbackWeaponId = null;
    this.throwableAmmo = 0;
  }
}
