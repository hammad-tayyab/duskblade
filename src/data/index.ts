import enemiesRaw from './enemies.json';
import itemsRaw from './items.json';
import stagesRaw from './stages.json';
import urbanStreetRaw from './urban-street.json';
import weaponsRaw from './weapons.json';

export type AmmoType = 'arrows' | 'bullets' | 'shells' | 'rifle_rounds' | 'rockets' | 'hatchets';
export type MapId = 'urban' | 'countryside' | 'snow' | 'swamp';
export type ItemRarity = 'common' | 'rare' | 'epic';
export type EnemyTier = 'basic' | 'elite' | 'boss';

export interface WeaponEntry {
  id: string;
  name: string;
  stageStart: number;
  stageEnd: number;
  fireMode?: 'melee' | 'projectile';
  ammoDrop: AmmoType | null;
  enemyTopWeapon: string;
  enemyTopWeaponNote?: string;
  healDropMultiplier: number;
  damage?: number;
  range?: number;
  arcDeg?: number;
  cooldownSeconds?: number;
  knockback?: number;
  projectileSpeed?: number;
  pellets?: number;
  spreadDeg?: number;
  pierce?: number;
  blastRadius?: number;
  baseMaxAmmo?: number;
  ammoDropAmount?: number;
}

export interface ThrowableConfig {
  id: string;
  name: string;
  unlockStage: number;
  damage: number;
  range: number;
  speed: number;
  pierce: number;
  knockback: number;
  cooldownSeconds: number;
  baseMaxAmmo: number;
  crateRefillAmount: number;
  chestRefillAmount: number;
}

export interface WeaponData {
  emptyAmmoFallback: string;
  throwable: ThrowableConfig;
  weapons: WeaponEntry[];
}

export interface DropTableEntry {
  goldMin: number;
  goldMax: number;
  xp: number;
  ammoChance: number;
}

export interface EnemyArchetype {
  id: string;
  name: string;
  behaviour: string;
  maxHp?: number;
  moveSpeed?: number;
  damage?: number;
  attackRange?: number;
  attackWindupSeconds?: number;
  attackCooldownSeconds?: number;
  knockback?: number;
  colliderRadius?: number;
  colliderHalfHeight?: number;
  preferredRange?: number;
  projectileSpeed?: number;
  projectileGravity?: number;
  frontBlockArcDeg?: number;
  frontBlockDamageMultiplier?: number;
  chargeSpeed?: number;
  chargeWindupSeconds?: number;
  chargeDurationSeconds?: number;
  chargeCooldownSeconds?: number;
  trapCooldownSeconds?: number;
  trapRadius?: number;
  trapSlowMultiplier?: number;
  trapSlowDurationSeconds?: number;
  ambushTriggerRadius?: number;
  packSize?: number;
  chillSlowMultiplier?: number;
  chillDurationSeconds?: number;
  bombRadius?: number;
  bombFuseSeconds?: number;
}

export interface BossArchetype extends EnemyArchetype {
  bossStage: number;
  slamDamage?: number;
  slamRadius?: number;
  slamWindupSeconds?: number;
  slamRecoverSeconds?: number;
  slamCooldownSeconds?: number;
  slamJumpClearanceY?: number;
  chargeDamage?: number;
  chargeSpeed?: number;
  chargeWindupSeconds?: number;
  chargeDurationSeconds?: number;
  chargeCooldownSeconds?: number;
  chargeRecoverSeconds?: number;
  spinRadius?: number;
  spinTickDamage?: number;
  spinTickIntervalSeconds?: number;
  spinWindupSeconds?: number;
  spinDurationSeconds?: number;
  spinCooldownSeconds?: number;
  spinRecoverSeconds?: number;
  summonCooldownSeconds?: number;
  summonCount?: number;
  freezeZoneRadius?: number;
  freezeZoneDurationSeconds?: number;
  freezeZoneCooldownSeconds?: number;
}

export interface MapEnemyRoster {
  stageStart: number;
  stageEnd: number;
  revivesAllBosses?: boolean;
  basic: EnemyArchetype[];
  elite: EnemyArchetype[];
  bosses: BossArchetype[];
}

export interface EnemyData {
  drops: Record<EnemyTier, DropTableEntry>;
  maps: Record<MapId, MapEnemyRoster>;
}

export interface ChestOdds {
  common: number;
  rare: number;
  epic: number;
}

export interface WaveChestRules {
  free: boolean;
  perClearedWave: number;
}

export interface TimedChestRules {
  intervalSeconds: number;
  costBase: number;
  costPerStage: number;
  vanishesOnStageEnd: boolean;
}

export interface BossChestRules {
  free: boolean;
  allowedRarities: ItemRarity[];
}

export interface ChestItemEntry {
  id: string;
  name: string;
  rarity: ItemRarity;
  effect: string;
  value: number | null;
  maxTotal?: number;
}

export interface ItemsData {
  shopEnabled: boolean;
  medkitStartCount?: number;
  medkitHealAmount?: number;
  chestOdds: ChestOdds;
  waveChest: WaveChestRules;
  timedChest: TimedChestRules;
  bossChest: BossChestRules;
  items: ChestItemEntry[];
}

export interface ArenaBounds {
  halfWidth: number;
  halfDepth: number;
}

export interface PlayerRules {
  maxHp: number;
  baseHealDropChance: number;
  healDropEveryNKills?: number;
  dashCooldownSeconds: number;
  moveSpeed: number;
  dashSpeed: number;
  dashDurationSeconds: number;
  dashInvulnerabilitySeconds: number;
  jumpSpeed: number;
  gravity: number;
  coyoteTimeSeconds: number;
  jumpBufferSeconds: number;
  colliderRadius: number;
  colliderHalfHeight: number;
  milestoneIntervalStages?: number;
  milestoneMaxHpBonus?: number;
  milestoneDamageBonusPct?: number;
}

export interface CameraRules {
  distance: number;
  initialHeight: number;
  pivotHeight: number;
  fov: number;
  minPitchDeg: number;
  maxPitchDeg: number;
  mouseSensitivity: number;
  followDamping: number;
  minGroundClearance: number;
  collisionPadding: number;
  minDistance: number;
}

export interface CombatRules {
  playerHitInvulnerabilitySeconds: number;
  hitFlashSeconds: number;
  villagerRespawnDelaySeconds: number;
  spawnIntervalSeconds: number;
  minSpawnDistance: number;
}

export interface PickupRules {
  healRestoreHp: number;
  pickupRadius: number;
  magnetRadius: number;
  magnetSpeed: number;
  scatterRadius: number;
}

export interface ChestInteractionRules {
  interactRadius: number;
}

export interface RockShooterSwarmRule {
  maxStage: number;
  count: number;
}

export interface DifficultyRules {
  enemyHpMultiplierPerStage: number;
  enemyDamageMultiplierPerStage: number;
  enemyCountBase: number;
  enemyCountPerStage: number;
  maxAliveEnemies: number;
  rockShooterPerSwarm?: RockShooterSwarmRule[];
}

export interface MapStageRange {
  id: MapId;
  name: string;
  stageStart: number;
  stageEnd: number;
  arenaBounds: ArenaBounds;
}

export interface StagesData {
  totalStages: number;
  wavesPerStage: number;
  wave2DelayAfterClearSeconds: number;
  wave2ForcedStartSeconds: number;
  bossStages: number[];
  player: PlayerRules;
  camera: CameraRules;
  combat: CombatRules;
  pickups: PickupRules;
  chests: ChestInteractionRules;
  difficulty: DifficultyRules;
  maps: MapStageRange[];
}

export interface GameData {
  weapons: WeaponData;
  enemies: EnemyData;
  items: ItemsData;
  stages: StagesData;
}

export interface ModelManifestEntry {
  id: string;
  path: string;
}

export interface StreetColliderSpec {
  mode?: 'box' | 'mesh' | 'fountain' | 'tree_grove';
  halfExtents?: [number, number, number];
  offsetY?: number;
  insetXZ?: number;
}

export interface StreetModelPlacement {
  id: string;
  modelId: string;
  position: [number, number, number];
  rotationYDeg: number;
  scale: number;
  collider?: StreetColliderSpec;
}

export interface StreetLampSpec {
  position: [number, number];
}

export interface StreetFurnitureSpec {
  id: string;
  position: [number, number];
  size: [number, number, number];
  color: string;
  collider: boolean;
}

export interface UrbanStreetLayout {
  models: ModelManifestEntry[];
  placements: StreetModelPlacement[];
  streetLamps: StreetLampSpec[];
  streetFurniture: StreetFurnitureSpec[];
  sprint3VillagerSpawns: Array<[number, number]>;
}

export class DataValidationError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = 'DataValidationError';
    this.code = code;
  }
}

const EPSILON = 1e-9;

function validateWeapons(weapons: WeaponData): void {
  if (weapons.weapons.length < 7) {
    throw new DataValidationError(
      'INVALID_WEAPON_COUNT',
      `Expected at least 7 weapons in weapons.json, found ${weapons.weapons.length}.`,
    );
  }
  const hasFallback = weapons.weapons.some((w) => w.id === weapons.emptyAmmoFallback);
  if (!hasFallback) {
    throw new DataValidationError(
      'INVALID_FALLBACK_WEAPON',
      `emptyAmmoFallback "${weapons.emptyAmmoFallback}" does not match any weapon id.`,
    );
  }
  const fists = weapons.weapons.find((w) => w.id === 'fists');
  if (
    !fists ||
    fists.damage === undefined ||
    fists.range === undefined ||
    fists.arcDeg === undefined ||
    fists.cooldownSeconds === undefined ||
    fists.knockback === undefined
  ) {
    throw new DataValidationError(
      'INVALID_FISTS_STATS',
      'Fists weapon entry in weapons.json must define damage, range, arcDeg, cooldownSeconds, and knockback.',
    );
  }
  assertPositiveFinite(fists.damage, 'INVALID_FISTS_STATS', 'weapons.fists.damage');
  assertPositiveFinite(fists.range, 'INVALID_FISTS_STATS', 'weapons.fists.range');
  assertPositiveFinite(fists.arcDeg, 'INVALID_FISTS_STATS', 'weapons.fists.arcDeg');
  assertPositiveFinite(
    fists.cooldownSeconds,
    'INVALID_FISTS_STATS',
    'weapons.fists.cooldownSeconds',
  );
  assertPositiveFinite(fists.knockback, 'INVALID_FISTS_STATS', 'weapons.fists.knockback');
  const melee = weapons.weapons.find((w) => w.id === 'melee');
  if (
    !melee ||
    melee.damage === undefined ||
    melee.range === undefined ||
    melee.arcDeg === undefined ||
    melee.cooldownSeconds === undefined ||
    melee.knockback === undefined
  ) {
    throw new DataValidationError(
      'INVALID_MELEE_STATS',
      'Melee weapon entry in weapons.json must define damage, range, arcDeg, cooldownSeconds, and knockback.',
    );
  }
  assertPositiveFinite(melee.damage, 'INVALID_MELEE_STATS', 'weapons.melee.damage');
  assertPositiveFinite(melee.range, 'INVALID_MELEE_STATS', 'weapons.melee.range');
  assertPositiveFinite(melee.arcDeg, 'INVALID_MELEE_STATS', 'weapons.melee.arcDeg');
  assertPositiveFinite(
    melee.cooldownSeconds,
    'INVALID_MELEE_STATS',
    'weapons.melee.cooldownSeconds',
  );
  assertPositiveFinite(melee.knockback, 'INVALID_MELEE_STATS', 'weapons.melee.knockback');

  for (const weapon of weapons.weapons) {
    if (
      weapon.damage === undefined ||
      weapon.range === undefined ||
      weapon.arcDeg === undefined ||
      weapon.cooldownSeconds === undefined ||
      weapon.knockback === undefined
    ) {
      throw new DataValidationError(
        'INVALID_WEAPON_STATS',
        `Weapon "${weapon.id}" must define damage, range, arcDeg, cooldownSeconds, and knockback.`,
      );
    }
    assertPositiveFinite(weapon.damage, 'INVALID_WEAPON_STATS', `weapons.${weapon.id}.damage`);
    assertPositiveFinite(weapon.range, 'INVALID_WEAPON_STATS', `weapons.${weapon.id}.range`);
    assertPositiveFinite(weapon.arcDeg, 'INVALID_WEAPON_STATS', `weapons.${weapon.id}.arcDeg`);
    assertPositiveFinite(
      weapon.cooldownSeconds,
      'INVALID_WEAPON_STATS',
      `weapons.${weapon.id}.cooldownSeconds`,
    );
    assertPositiveFinite(
      weapon.knockback,
      'INVALID_WEAPON_STATS',
      `weapons.${weapon.id}.knockback`,
    );
    if (weapon.ammoDrop !== null) {
      if (
        weapon.projectileSpeed === undefined ||
        weapon.pellets === undefined ||
        weapon.pierce === undefined ||
        weapon.baseMaxAmmo === undefined ||
        weapon.ammoDropAmount === undefined
      ) {
        throw new DataValidationError(
          'INVALID_RANGED_WEAPON_STATS',
          `Ranged weapon "${weapon.id}" must define projectileSpeed, pellets, pierce, baseMaxAmmo, and ammoDropAmount.`,
        );
      }
      assertPositiveFinite(
        weapon.projectileSpeed,
        'INVALID_RANGED_WEAPON_STATS',
        `weapons.${weapon.id}.projectileSpeed`,
      );
      assertPositiveFinite(
        weapon.pellets,
        'INVALID_RANGED_WEAPON_STATS',
        `weapons.${weapon.id}.pellets`,
      );
      assertPositiveFinite(
        weapon.pierce,
        'INVALID_RANGED_WEAPON_STATS',
        `weapons.${weapon.id}.pierce`,
      );
      assertPositiveFinite(
        weapon.baseMaxAmmo,
        'INVALID_RANGED_WEAPON_STATS',
        `weapons.${weapon.id}.baseMaxAmmo`,
      );
      assertPositiveFinite(
        weapon.ammoDropAmount,
        'INVALID_RANGED_WEAPON_STATS',
        `weapons.${weapon.id}.ammoDropAmount`,
      );
    }
  }
}

function validateItems(items: ItemsData): void {
  if (items.shopEnabled) {
    throw new DataValidationError(
      'SHOP_NOT_ALLOWED',
      'PLAN.md specifies no shop; items.json must keep shopEnabled set to false.',
    );
  }
  const oddsSum = items.chestOdds.common + items.chestOdds.rare + items.chestOdds.epic;
  if (Math.abs(oddsSum - 1) > EPSILON) {
    throw new DataValidationError(
      'INVALID_CHEST_ODDS',
      `Chest odds must sum to 1.0, got ${oddsSum}.`,
    );
  }
  if (items.items.length < 8) {
    throw new DataValidationError(
      'INVALID_ITEM_COUNT',
      `Expected at least 8 chest items in items.json, found ${items.items.length}.`,
    );
  }
  if (
    items.medkitStartCount !== undefined &&
    (!Number.isFinite(items.medkitStartCount) || items.medkitStartCount < 0)
  ) {
    throw new DataValidationError(
      'INVALID_MEDKIT_RULE',
      `medkitStartCount must be a finite number >= 0, got ${items.medkitStartCount}.`,
    );
  }
  if (items.medkitHealAmount !== undefined) {
    assertPositiveFinite(items.medkitHealAmount, 'INVALID_MEDKIT_RULE', 'items.medkitHealAmount');
  }
}

function assertPositiveFinite(value: number, code: string, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new DataValidationError(code, `${label} must be a finite number greater than 0, got ${value}.`);
  }
}

function validateStagesAndEnemies(stages: StagesData, enemies: EnemyData): void {
  if (stages.totalStages !== 36) {
    throw new DataValidationError(
      'INVALID_STAGE_COUNT',
      `Expected totalStages to be 36, got ${stages.totalStages}.`,
    );
  }
  assertPositiveFinite(stages.player.moveSpeed, 'INVALID_PLAYER_RULE', 'player.moveSpeed');
  assertPositiveFinite(stages.player.dashSpeed, 'INVALID_PLAYER_RULE', 'player.dashSpeed');
  assertPositiveFinite(
    stages.player.dashDurationSeconds,
    'INVALID_PLAYER_RULE',
    'player.dashDurationSeconds',
  );
  assertPositiveFinite(
    stages.player.dashInvulnerabilitySeconds,
    'INVALID_PLAYER_RULE',
    'player.dashInvulnerabilitySeconds',
  );
  assertPositiveFinite(
    stages.player.dashCooldownSeconds,
    'INVALID_PLAYER_RULE',
    'player.dashCooldownSeconds',
  );
  assertPositiveFinite(stages.player.jumpSpeed, 'INVALID_PLAYER_RULE', 'player.jumpSpeed');
  assertPositiveFinite(stages.player.gravity, 'INVALID_PLAYER_RULE', 'player.gravity');
  assertPositiveFinite(
    stages.player.coyoteTimeSeconds,
    'INVALID_PLAYER_RULE',
    'player.coyoteTimeSeconds',
  );
  assertPositiveFinite(
    stages.player.jumpBufferSeconds,
    'INVALID_PLAYER_RULE',
    'player.jumpBufferSeconds',
  );
  assertPositiveFinite(
    stages.player.colliderRadius,
    'INVALID_PLAYER_RULE',
    'player.colliderRadius',
  );
  assertPositiveFinite(
    stages.player.colliderHalfHeight,
    'INVALID_PLAYER_RULE',
    'player.colliderHalfHeight',
  );
  if (stages.player.dashInvulnerabilitySeconds < stages.player.dashDurationSeconds) {
    throw new DataValidationError(
      'INVALID_PLAYER_RULE',
      'player.dashInvulnerabilitySeconds must be >= player.dashDurationSeconds.',
    );
  }
  assertPositiveFinite(stages.camera.distance, 'INVALID_CAMERA_RULE', 'camera.distance');
  assertPositiveFinite(stages.camera.initialHeight, 'INVALID_CAMERA_RULE', 'camera.initialHeight');
  assertPositiveFinite(stages.camera.pivotHeight, 'INVALID_CAMERA_RULE', 'camera.pivotHeight');
  assertPositiveFinite(stages.camera.fov, 'INVALID_CAMERA_RULE', 'camera.fov');
  assertPositiveFinite(
    stages.camera.mouseSensitivity,
    'INVALID_CAMERA_RULE',
    'camera.mouseSensitivity',
  );
  assertPositiveFinite(
    stages.camera.followDamping,
    'INVALID_CAMERA_RULE',
    'camera.followDamping',
  );
  assertPositiveFinite(
    stages.camera.minGroundClearance,
    'INVALID_CAMERA_RULE',
    'camera.minGroundClearance',
  );
  assertPositiveFinite(
    stages.camera.collisionPadding,
    'INVALID_CAMERA_RULE',
    'camera.collisionPadding',
  );
  assertPositiveFinite(stages.camera.minDistance, 'INVALID_CAMERA_RULE', 'camera.minDistance');
  if (stages.camera.distance <= stages.camera.minDistance) {
    throw new DataValidationError(
      'INVALID_CAMERA_RULE',
      'camera.distance must be greater than camera.minDistance.',
    );
  }
  if (stages.camera.minPitchDeg >= stages.camera.maxPitchDeg) {
    throw new DataValidationError(
      'INVALID_CAMERA_RULE',
      'camera.minPitchDeg must be less than camera.maxPitchDeg.',
    );
  }
  assertPositiveFinite(
    stages.combat.playerHitInvulnerabilitySeconds,
    'INVALID_COMBAT_RULE',
    'combat.playerHitInvulnerabilitySeconds',
  );
  assertPositiveFinite(
    stages.combat.hitFlashSeconds,
    'INVALID_COMBAT_RULE',
    'combat.hitFlashSeconds',
  );
  assertPositiveFinite(
    stages.combat.villagerRespawnDelaySeconds,
    'INVALID_COMBAT_RULE',
    'combat.villagerRespawnDelaySeconds',
  );
  assertPositiveFinite(
    stages.combat.spawnIntervalSeconds,
    'INVALID_COMBAT_RULE',
    'combat.spawnIntervalSeconds',
  );
  assertPositiveFinite(
    stages.combat.minSpawnDistance,
    'INVALID_COMBAT_RULE',
    'combat.minSpawnDistance',
  );
  assertPositiveFinite(
    stages.pickups.healRestoreHp,
    'INVALID_PICKUP_RULE',
    'pickups.healRestoreHp',
  );
  assertPositiveFinite(
    stages.pickups.pickupRadius,
    'INVALID_PICKUP_RULE',
    'pickups.pickupRadius',
  );
  assertPositiveFinite(
    stages.pickups.magnetRadius,
    'INVALID_PICKUP_RULE',
    'pickups.magnetRadius',
  );
  assertPositiveFinite(
    stages.pickups.magnetSpeed,
    'INVALID_PICKUP_RULE',
    'pickups.magnetSpeed',
  );
  assertPositiveFinite(
    stages.pickups.scatterRadius,
    'INVALID_PICKUP_RULE',
    'pickups.scatterRadius',
  );
  if (stages.pickups.magnetRadius < stages.pickups.pickupRadius) {
    throw new DataValidationError(
      'INVALID_PICKUP_RULE',
      'pickups.magnetRadius must be >= pickups.pickupRadius.',
    );
  }
  assertPositiveFinite(
    stages.chests.interactRadius,
    'INVALID_CHEST_RULE',
    'chests.interactRadius',
  );
  const villager = enemies.maps.urban.basic.find((e) => e.id === 'villager');
  if (
    !villager ||
    villager.maxHp === undefined ||
    villager.moveSpeed === undefined ||
    villager.damage === undefined ||
    villager.attackRange === undefined ||
    villager.attackWindupSeconds === undefined ||
    villager.attackCooldownSeconds === undefined ||
    villager.knockback === undefined ||
    villager.colliderRadius === undefined ||
    villager.colliderHalfHeight === undefined
  ) {
    throw new DataValidationError(
      'INVALID_VILLAGER_STATS',
      'Urban villager in enemies.json must define all Sprint 3 combat stats.',
    );
  }
  assertPositiveFinite(villager.maxHp, 'INVALID_VILLAGER_STATS', 'villager.maxHp');
  assertPositiveFinite(villager.moveSpeed, 'INVALID_VILLAGER_STATS', 'villager.moveSpeed');
  assertPositiveFinite(villager.damage, 'INVALID_VILLAGER_STATS', 'villager.damage');
  assertPositiveFinite(villager.attackRange, 'INVALID_VILLAGER_STATS', 'villager.attackRange');
  assertPositiveFinite(
    villager.attackWindupSeconds,
    'INVALID_VILLAGER_STATS',
    'villager.attackWindupSeconds',
  );
  assertPositiveFinite(
    villager.attackCooldownSeconds,
    'INVALID_VILLAGER_STATS',
    'villager.attackCooldownSeconds',
  );
  assertPositiveFinite(villager.knockback, 'INVALID_VILLAGER_STATS', 'villager.knockback');
  assertPositiveFinite(
    villager.colliderRadius,
    'INVALID_VILLAGER_STATS',
    'villager.colliderRadius',
  );
  assertPositiveFinite(
    villager.colliderHalfHeight,
    'INVALID_VILLAGER_STATS',
    'villager.colliderHalfHeight',
  );
  const weaponized = enemies.maps.urban.elite.find((e) => e.id === 'weaponized_villager');
  if (
    !weaponized ||
    weaponized.maxHp === undefined ||
    weaponized.moveSpeed === undefined ||
    weaponized.damage === undefined ||
    weaponized.attackRange === undefined ||
    weaponized.attackWindupSeconds === undefined ||
    weaponized.attackCooldownSeconds === undefined ||
    weaponized.knockback === undefined ||
    weaponized.colliderRadius === undefined ||
    weaponized.colliderHalfHeight === undefined
  ) {
    throw new DataValidationError(
      'INVALID_ELITE_STATS',
      'Urban weaponized_villager in enemies.json must define full combat stats.',
    );
  }
  assertPositiveFinite(weaponized.maxHp, 'INVALID_ELITE_STATS', 'weaponized_villager.maxHp');
  assertPositiveFinite(weaponized.damage, 'INVALID_ELITE_STATS', 'weaponized_villager.damage');

  const watchman = enemies.maps.urban.elite.find((e) => e.id === 'watchman');
  if (
    !watchman ||
    watchman.maxHp === undefined ||
    watchman.moveSpeed === undefined ||
    watchman.damage === undefined ||
    watchman.attackRange === undefined ||
    watchman.attackWindupSeconds === undefined ||
    watchman.attackCooldownSeconds === undefined ||
    watchman.knockback === undefined ||
    watchman.colliderRadius === undefined ||
    watchman.colliderHalfHeight === undefined ||
    watchman.frontBlockArcDeg === undefined ||
    watchman.frontBlockDamageMultiplier === undefined
  ) {
    throw new DataValidationError(
      'INVALID_ELITE_STATS',
      'Urban watchman in enemies.json must define full combat and shield stats.',
    );
  }
  assertPositiveFinite(watchman.maxHp, 'INVALID_ELITE_STATS', 'watchman.maxHp');
  assertPositiveFinite(watchman.frontBlockArcDeg, 'INVALID_ELITE_STATS', 'watchman.frontBlockArcDeg');
  assertPositiveFinite(
    watchman.frontBlockDamageMultiplier,
    'INVALID_ELITE_STATS',
    'watchman.frontBlockDamageMultiplier',
  );

  const ironGolem = enemies.maps.urban.bosses.find((b) => b.id === 'iron_golem');
  if (
    !ironGolem ||
    ironGolem.maxHp === undefined ||
    ironGolem.moveSpeed === undefined ||
    ironGolem.damage === undefined ||
    ironGolem.attackRange === undefined ||
    ironGolem.attackWindupSeconds === undefined ||
    ironGolem.attackCooldownSeconds === undefined ||
    ironGolem.knockback === undefined ||
    ironGolem.colliderRadius === undefined ||
    ironGolem.colliderHalfHeight === undefined ||
    ironGolem.slamDamage === undefined ||
    ironGolem.slamRadius === undefined ||
    ironGolem.slamWindupSeconds === undefined ||
    ironGolem.slamRecoverSeconds === undefined ||
    ironGolem.slamCooldownSeconds === undefined ||
    ironGolem.slamJumpClearanceY === undefined
  ) {
    throw new DataValidationError(
      'INVALID_BOSS_STATS',
      'Urban iron_golem in enemies.json must define full boss and slam stats.',
    );
  }
  assertPositiveFinite(ironGolem.maxHp, 'INVALID_BOSS_STATS', 'iron_golem.maxHp');
  assertPositiveFinite(ironGolem.slamDamage, 'INVALID_BOSS_STATS', 'iron_golem.slamDamage');
  assertPositiveFinite(ironGolem.slamRadius, 'INVALID_BOSS_STATS', 'iron_golem.slamRadius');
  assertPositiveFinite(
    ironGolem.slamWindupSeconds,
    'INVALID_BOSS_STATS',
    'iron_golem.slamWindupSeconds',
  );
  assertPositiveFinite(
    ironGolem.slamCooldownSeconds,
    'INVALID_BOSS_STATS',
    'iron_golem.slamCooldownSeconds',
  );
  assertPositiveFinite(
    ironGolem.slamJumpClearanceY,
    'INVALID_BOSS_STATS',
    'iron_golem.slamJumpClearanceY',
  );

  const strayDog = enemies.maps.urban.basic.find((e) => e.id === 'stray_dog');
  if (!strayDog?.maxHp || !strayDog.moveSpeed || !strayDog.damage) {
    throw new DataValidationError(
      'INVALID_ENEMY_STATS',
      'Urban stray_dog in enemies.json must define combat stats.',
    );
  }
  assertPositiveFinite(strayDog.maxHp, 'INVALID_ENEMY_STATS', 'stray_dog.maxHp');

  const thrower = enemies.maps.urban.basic.find((e) => e.id === 'thrower');
  if (
    !thrower?.maxHp ||
    !thrower.preferredRange ||
    !thrower.projectileSpeed ||
    !thrower.projectileGravity
  ) {
    throw new DataValidationError(
      'INVALID_ENEMY_STATS',
      'Urban thrower in enemies.json must define combat and projectile stats.',
    );
  }
  assertPositiveFinite(thrower.maxHp, 'INVALID_ENEMY_STATS', 'thrower.maxHp');
  assertPositiveFinite(thrower.projectileSpeed, 'INVALID_ENEMY_STATS', 'thrower.projectileSpeed');

  const butcher = enemies.maps.urban.bosses.find((b) => b.id === 'butcher');
  if (
    !butcher?.maxHp ||
    !butcher.chargeDamage ||
    !butcher.chargeSpeed ||
    !butcher.chargeWindupSeconds ||
    !butcher.chargeDurationSeconds ||
    !butcher.chargeCooldownSeconds ||
    !butcher.chargeRecoverSeconds ||
    !butcher.spinRadius ||
    !butcher.spinTickDamage ||
    !butcher.spinTickIntervalSeconds ||
    !butcher.spinWindupSeconds ||
    !butcher.spinDurationSeconds ||
    !butcher.spinCooldownSeconds ||
    !butcher.spinRecoverSeconds
  ) {
    throw new DataValidationError(
      'INVALID_BOSS_STATS',
      'Urban butcher in enemies.json must define full charge and spin stats.',
    );
  }
  assertPositiveFinite(butcher.maxHp, 'INVALID_BOSS_STATS', 'butcher.maxHp');
  assertPositiveFinite(butcher.chargeSpeed, 'INVALID_BOSS_STATS', 'butcher.chargeSpeed');
  assertPositiveFinite(butcher.spinRadius, 'INVALID_BOSS_STATS', 'butcher.spinRadius');
  const expectedBossStages = [5, 10, 15, 20, 25, 30, 35, 36];
  if (
    stages.bossStages.length !== expectedBossStages.length ||
    stages.bossStages.some((stage, index) => stage !== expectedBossStages[index])
  ) {
    throw new DataValidationError(
      'INVALID_BOSS_STAGES',
      `Expected bossStages ${expectedBossStages.join(',')}, got ${stages.bossStages.join(',')}.`,
    );
  }
  const minHalfExtent = stages.player.colliderRadius * 2;
  const covered = new Set<number>();
  for (const mapRange of stages.maps) {
    assertPositiveFinite(
      mapRange.arenaBounds.halfWidth,
      'INVALID_ARENA_BOUNDS',
      `maps.${mapRange.id}.arenaBounds.halfWidth`,
    );
    assertPositiveFinite(
      mapRange.arenaBounds.halfDepth,
      'INVALID_ARENA_BOUNDS',
      `maps.${mapRange.id}.arenaBounds.halfDepth`,
    );
    if (
      mapRange.arenaBounds.halfWidth <= minHalfExtent ||
      mapRange.arenaBounds.halfDepth <= minHalfExtent
    ) {
      throw new DataValidationError(
        'INVALID_ARENA_BOUNDS',
        `Map "${mapRange.id}" arenaBounds must exceed ${minHalfExtent} on both axes.`,
      );
    }
    for (let s = mapRange.stageStart; s <= mapRange.stageEnd; s += 1) {
      if (covered.has(s)) {
        throw new DataValidationError(
          'OVERLAPPING_MAP_STAGE',
          `Stage ${s} is covered by more than one map.`,
        );
      }
      covered.add(s);
    }
  }
  for (let s = 1; s <= stages.totalStages; s += 1) {
    if (!covered.has(s)) {
      throw new DataValidationError(
        'MISSING_MAP_STAGE',
        `Stage ${s} is not assigned to any map.`,
      );
    }
  }
  const mapIds: MapId[] = ['urban', 'countryside', 'snow'];
  const expectedStandardBossStages = [5, 10, 15, 20, 25, 30, 35];
  const bossStagesFromEnemies: number[] = [];
  for (const mapId of mapIds) {
    const roster = enemies.maps[mapId];
    if (roster.basic.length !== 3 || roster.elite.length !== 2) {
      throw new DataValidationError(
        'INVALID_ENEMY_ROSTER',
        `Map "${mapId}" must have 3 basic and 2 elite enemies.`,
      );
    }
    for (const enemy of [...roster.basic, ...roster.elite]) {
      if (enemy.maxHp === undefined || enemy.damage === undefined) {
        throw new DataValidationError(
          'INVALID_ENEMY_STATS',
          `Enemy "${enemy.id}" in map "${mapId}" must define maxHp and damage.`,
        );
      }
      assertPositiveFinite(enemy.maxHp, 'INVALID_ENEMY_STATS', `${mapId}.${enemy.id}.maxHp`);
      assertPositiveFinite(enemy.damage, 'INVALID_ENEMY_STATS', `${mapId}.${enemy.id}.damage`);
    }
    for (const boss of roster.bosses) {
      if (boss.maxHp === undefined || boss.damage === undefined) {
        throw new DataValidationError(
          'INVALID_BOSS_STATS',
          `Boss "${boss.id}" in map "${mapId}" must define maxHp and damage.`,
        );
      }
      assertPositiveFinite(boss.maxHp, 'INVALID_BOSS_STATS', `${mapId}.${boss.id}.maxHp`);
      assertPositiveFinite(boss.damage, 'INVALID_BOSS_STATS', `${mapId}.${boss.id}.damage`);
      bossStagesFromEnemies.push(boss.bossStage);
    }
  }
  bossStagesFromEnemies.sort((a, b) => a - b);
  if (
    bossStagesFromEnemies.length !== expectedStandardBossStages.length ||
    bossStagesFromEnemies.some((stage, index) => stage !== expectedStandardBossStages[index])
  ) {
    throw new DataValidationError(
      'INVALID_ENEMY_BOSS_STAGES',
      `Boss stages in enemies.json (${bossStagesFromEnemies.join(',')}) do not match ${expectedStandardBossStages.join(',')}.`,
    );
  }
  if (!enemies.maps.swamp?.revivesAllBosses) {
    throw new DataValidationError(
      'INVALID_SWAMP_CONFIG',
      'Swamp map in enemies.json must set revivesAllBosses: true.',
    );
  }
}

export function getMapForStage(stage: number, stages: StagesData): MapStageRange {
  const safeStage = Math.max(1, Math.min(stages.totalStages, Math.floor(stage)));
  const found = stages.maps.find(
    (m) => safeStage >= m.stageStart && safeStage <= m.stageEnd,
  );
  if (!found) {
    throw new DataValidationError(
      'MISSING_MAP_STAGE',
      `No map configured for stage ${safeStage}.`,
    );
  }
  return found;
}

export function loadGameData(): GameData {
  const weapons = weaponsRaw as WeaponData;
  const enemies = enemiesRaw as EnemyData;
  const items = itemsRaw as ItemsData;
  const stages = stagesRaw as StagesData;

  validateWeapons(weapons);
  validateItems(items);
  validateStagesAndEnemies(stages, enemies);

  return { weapons, enemies, items, stages };
}

const MIN_SPAWN_CLEARANCE = 2.5;

function distanceToAabbXZ(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  hx: number,
  hz: number,
): number {
  const dx = Math.max(Math.abs(px - cx) - hx, 0);
  const dz = Math.max(Math.abs(pz - cz) - hz, 0);
  return Math.hypot(dx, dz);
}

export function loadUrbanStreetLayout(): UrbanStreetLayout {
  const layout = urbanStreetRaw as UrbanStreetLayout;

  if (layout.models.length !== 9) {
    throw new DataValidationError(
      'INVALID_MODEL_MANIFEST',
      `Expected 9 urban street models in urban-street.json, found ${layout.models.length}.`,
    );
  }

  const modelIds = new Set<string>();
  for (const entry of layout.models) {
    if (modelIds.has(entry.id)) {
      throw new DataValidationError(
        'DUPLICATE_MODEL_ID',
        `Duplicate model id "${entry.id}" in urban-street.json.`,
      );
    }
    if (!entry.path.startsWith('/models/urban/') || !entry.path.endsWith('.glb')) {
      throw new DataValidationError(
        'INVALID_MODEL_PATH',
        `Model "${entry.id}" path "${entry.path}" must start with /models/urban/ and end with .glb.`,
      );
    }
    modelIds.add(entry.id);
  }

  for (const placement of layout.placements) {
    if (!modelIds.has(placement.modelId)) {
      throw new DataValidationError(
        'UNKNOWN_MODEL_REFERENCE',
        `Placement "${placement.id}" references unknown modelId "${placement.modelId}".`,
      );
    }
    assertPositiveFinite(
      placement.scale,
      'INVALID_PLACEMENT_SCALE',
      `placements.${placement.id}.scale`,
    );
    if (placement.collider && placement.collider.halfExtents) {
      const dist = distanceToAabbXZ(
        0,
        0,
        placement.position[0],
        placement.position[2],
        placement.collider.halfExtents[0],
        placement.collider.halfExtents[2],
      );
      if (dist < MIN_SPAWN_CLEARANCE) {
        throw new DataValidationError(
          'SPAWN_BLOCKED',
          `Placement "${placement.id}" collider is too close to spawn (distance ${dist.toFixed(2)} < ${MIN_SPAWN_CLEARANCE}).`,
        );
      }
    }
  }

  for (const furniture of layout.streetFurniture) {
    if (furniture.collider) {
      const dist = distanceToAabbXZ(
        0,
        0,
        furniture.position[0],
        furniture.position[1],
        furniture.size[0] / 2,
        furniture.size[2] / 2,
      );
      if (dist < MIN_SPAWN_CLEARANCE) {
        throw new DataValidationError(
          'SPAWN_BLOCKED',
          `Street furniture "${furniture.id}" is too close to spawn (distance ${dist.toFixed(2)} < ${MIN_SPAWN_CLEARANCE}).`,
        );
      }
    }
  }

  return layout;
}
