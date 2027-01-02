import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, EnemyTier } from '../data';
import {
  applyDamage,
  computeKnockback,
  createHealth,
  isBlockedByFrontShield,
  tickHealthTimers,
  type DamageResult,
  type HealthState,
} from '../systems/combat';
import type { PhysicsWorld, Vec3 } from '../systems/physics';
import {
  applyCartoonOutlines,
  createCartoonOutlineMaterial,
  createFacetedRockGeometry,
  createKiteShieldGeometry,
  createSculptedHeadGeometry,
  createTaperedLimbGeometry,
  createTaperedTorsoGeometry,
  toFlatFaceted,
} from '../render/lowpoly';
import { applySkinSSS } from '../render/pbr-materials';
import {
  attachPropToBone,
  ProceduralRigAnimator,
  setMaterialsEmissive,
  type QuaterniusAssetRegistry,
  type QuaterniusModelId,
} from '../render/quaternius-assets';

export type EnemyArchetypeId =
  | 'villager'
  | 'stray_dog'
  | 'thrower'
  | 'weaponized_villager'
  | 'watchman'
  | 'farmhand'
  | 'wild_boar'
  | 'poacher'
  | 'hunter'
  | 'scarecrow'
  | 'mountaineer'
  | 'snow_wolf'
  | 'ice_scout'
  | 'frost_knight'
  | 'avalanche_bomber'
  | 'crow'
  | 'bandit_rider';

export type UrbanEnemyArchetypeId = EnemyArchetypeId;

export interface VillagerStats {
  maxHp: number;
  moveSpeed: number;
  damage: number;
  attackRange: number;
  attackWindupSeconds: number;
  attackCooldownSeconds: number;
  knockback: number;
  colliderRadius: number;
  colliderHalfHeight: number;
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
  chillSlowMultiplier?: number;
  chillDurationSeconds?: number;
  bombRadius?: number;
  bombFuseSeconds?: number;
}

export type VillagerAiState = 'chase' | 'windup' | 'recover' | 'dead';

export interface VillagerStrikeEvent {
  damage: number;
  knockbackX: number;
  knockbackZ: number;
  projectile?: {
    origin: Vec3;
    velocity: Vec3;
    gravity: number;
    colorHex?: number;
    chillSlowMultiplier?: number;
    chillDurationSeconds?: number;
  };
  spawnTrap?: {
    position: Vec3;
    radius: number;
    damage: number;
    slowMultiplier: number;
    slowDuration: number;
  };
  spawnBomb?: {
    position: Vec3;
    radius: number;
    fuseSeconds: number;
    damage: number;
  };
}

const CHARACTER_OFFSET = 0.02;
const KNOCKBACK_DAMPING = 9;
const SEPARATION_RADIUS = 1.15;
const SEPARATION_WEIGHT = 1.6;
const TURN_RATE = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function wrapAngleDelta(delta: number): number {
  let result = delta;
  while (result > Math.PI) {
    result -= Math.PI * 2;
  }
  while (result < -Math.PI) {
    result += Math.PI * 2;
  }
  return result;
}

export class VillagerController {
  private readonly physics: PhysicsWorld;
  private readonly stats: VillagerStats;
  private readonly archetypeId: UrbanEnemyArchetypeId;
  private readonly tier: Extract<EnemyTier, 'basic' | 'elite'>;
  private readonly centerY: number;
  private readonly maxBoundX: number;
  private readonly maxBoundZ: number;

  private body: RAPIER.RigidBody | null;
  private collider: RAPIER.Collider | null;
  private controller: RAPIER.KinematicCharacterController | null;

  private posX: number;
  private posZ: number;
  private facingYaw = 0;
  private health: HealthState;
  private state: VillagerAiState = 'chase';
  private windupRemaining = 0;
  private attackCooldownRemaining = 0;
  private knockbackVx = 0;
  private knockbackVz = 0;
  private hitFlashRemaining = 0;
  private moving = false;
  private deathTimer = 0;
  private disposed = false;
  private trapCooldownRemaining = 3.5;
  private chargeCooldownRemaining = 2.0;
  private chargeRemaining = 0;
  private chargeDirX = 0;
  private chargeDirZ = 1;
  private ambushIdle = false;

  public constructor(
    physics: PhysicsWorld,
    stats: VillagerStats,
    arenaBounds: ArenaBounds,
    spawn: { x: number; z: number },
    archetypeId: UrbanEnemyArchetypeId = 'villager',
    tier: Extract<EnemyTier, 'basic' | 'elite'> = 'basic',
  ) {
    this.physics = physics;
    this.stats = stats;
    this.archetypeId = archetypeId;
    this.tier = tier;
    this.ambushIdle = Boolean(stats.ambushTriggerRadius && stats.ambushTriggerRadius > 0);
    this.centerY = stats.colliderHalfHeight + stats.colliderRadius;
    this.maxBoundX = arenaBounds.halfWidth - stats.colliderRadius;
    this.maxBoundZ = arenaBounds.halfDepth - stats.colliderRadius;

    this.posX = clamp(spawn.x, -this.maxBoundX, this.maxBoundX);
    this.posZ = clamp(spawn.z, -this.maxBoundZ, this.maxBoundZ);
    this.health = createHealth(stats.maxHp);

    const handle = this.physics.addKinematicCapsule(
      stats.colliderHalfHeight,
      stats.colliderRadius,
      { x: this.posX, y: this.centerY + CHARACTER_OFFSET, z: this.posZ },
    );
    this.body = handle.body;
    this.collider = handle.collider;
    this.controller = this.physics.createCharacterController(CHARACTER_OFFSET);
  }

  public updateFixed(
    fixedDt: number,
    playerPos: Vec3,
    playerAlive: boolean,
    neighbors: readonly Vec3[],
  ): VillagerStrikeEvent | null {
    if (this.disposed) {
      return null;
    }

    tickHealthTimers(this.health, fixedDt);
    this.hitFlashRemaining = Math.max(0, this.hitFlashRemaining - fixedDt);
    this.attackCooldownRemaining = Math.max(0, this.attackCooldownRemaining - fixedDt);
    this.trapCooldownRemaining = Math.max(0, this.trapCooldownRemaining - fixedDt);
    this.chargeCooldownRemaining = Math.max(0, this.chargeCooldownRemaining - fixedDt);

    if (!this.health.alive) {
      this.deathTimer += fixedDt;
      this.moving = false;
      return null;
    }

    const kbDecay = Math.exp(-KNOCKBACK_DAMPING * fixedDt);
    this.knockbackVx *= kbDecay;
    this.knockbackVz *= kbDecay;
    if (Math.hypot(this.knockbackVx, this.knockbackVz) < 0.05) {
      this.knockbackVx = 0;
      this.knockbackVz = 0;
    }

    const dxToPlayer = playerPos.x - this.posX;
    const dzToPlayer = playerPos.z - this.posZ;
    const distToPlayer = Math.hypot(dxToPlayer, dzToPlayer);
    const dirX = distToPlayer > 1e-4 ? dxToPlayer / distToPlayer : 0;
    const dirZ = distToPlayer > 1e-4 ? dzToPlayer / distToPlayer : -1;

    // Scarecrow plays dead until player approaches within ambushTriggerRadius or hits it
    if (this.ambushIdle) {
      if (playerAlive && distToPlayer <= (this.stats.ambushTriggerRadius ?? 9.5)) {
        this.ambushIdle = false;
      } else {
        this.moving = false;
        return null;
      }
    }

    let moveX = 0;
    let moveZ = 0;
    let effectiveSpeed = this.stats.moveSpeed;
    let strikeEvent: VillagerStrikeEvent | null = null;

    if (this.chargeRemaining > 0) {
      this.chargeRemaining -= fixedDt;
      moveX = this.chargeDirX;
      moveZ = this.chargeDirZ;
      effectiveSpeed = this.stats.chargeSpeed ?? this.stats.moveSpeed * 2.5;
      this.moving = true;
      if (playerAlive && distToPlayer <= this.stats.attackRange + 0.45) {
        this.chargeRemaining = 0;
        const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback * 1.2);
        strikeEvent = {
          damage: this.stats.damage,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
    } else if (this.state === 'windup') {
      this.windupRemaining -= fixedDt;
      this.moving = false;
      if (this.windupRemaining <= 0) {
        this.state = 'recover';
        this.attackCooldownRemaining = this.stats.attackCooldownSeconds;
        if (this.stats.bombRadius && this.stats.bombFuseSeconds) {
          if (playerAlive && distToPlayer <= this.stats.attackRange + 3.0) {
            strikeEvent = {
              damage: this.stats.damage,
              knockbackX: 0,
              knockbackZ: 0,
              spawnBomb: {
                position: { x: playerPos.x, y: 0, z: playerPos.z },
                radius: this.stats.bombRadius,
                fuseSeconds: this.stats.bombFuseSeconds,
                damage: this.stats.damage,
              },
            };
          }
        } else if (this.stats.projectileSpeed && this.stats.projectileGravity) {
          if (playerAlive && distToPlayer <= this.stats.attackRange + 3.0) {
            const launchOffset = this.stats.colliderRadius + 0.55;
            const origin: Vec3 = {
              x: this.posX + dirX * launchOffset,
              y: 1.4,
              z: this.posZ + dirZ * launchOffset,
            };
            const targetY = playerPos.y + 0.9;
            const dxLaunch = playerPos.x - origin.x;
            const dzLaunch = playerPos.z - origin.z;
            const horizDist = Math.max(0.5, Math.hypot(dxLaunch, dzLaunch));
            const flightTime = Math.max(0.25, Math.min(1.6, horizDist / this.stats.projectileSpeed));
            const vx = dxLaunch / flightTime;
            const vz = dzLaunch / flightTime;
            const vy =
              (targetY - origin.y + 0.5 * this.stats.projectileGravity * flightTime * flightTime) /
              flightTime;
            const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback);
            strikeEvent = {
              damage: this.stats.damage,
              knockbackX: kb.x,
              knockbackZ: kb.z,
              projectile: {
                origin,
                velocity: { x: vx, y: vy, z: vz },
                gravity: this.stats.projectileGravity,
                colorHex: this.archetypeId === 'ice_scout' ? 0x80d8ff : undefined,
                chillSlowMultiplier: this.stats.chillSlowMultiplier,
                chillDurationSeconds: this.stats.chillDurationSeconds,
              },
            };
          }
        } else if (playerAlive && distToPlayer <= this.stats.attackRange + 0.45) {
          const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback);
          strikeEvent = {
            damage: this.stats.damage,
            knockbackX: kb.x,
            knockbackZ: kb.z,
          };
        }
      }
    } else if (this.state === 'recover') {
      this.moving = false;
      if (this.attackCooldownRemaining <= this.stats.attackCooldownSeconds * 0.65) {
        this.state = 'chase';
      }
    } else if (playerAlive) {
      // Hunter lays slow traps periodically while skirmishing
      if (
        this.stats.trapCooldownSeconds &&
        this.stats.trapRadius &&
        this.trapCooldownRemaining <= 0 &&
        distToPlayer <= 15
      ) {
        this.trapCooldownRemaining = this.stats.trapCooldownSeconds;
        strikeEvent = {
          damage: Math.round(this.stats.damage * 0.65),
          knockbackX: 0,
          knockbackZ: 0,
          spawnTrap: {
            position: { x: this.posX, y: 0, z: this.posZ },
            radius: this.stats.trapRadius,
            damage: Math.round(this.stats.damage * 0.65),
            slowMultiplier: this.stats.trapSlowMultiplier ?? 0.55,
            slowDuration: this.stats.trapSlowDurationSeconds ?? 2.5,
          },
        };
      }
      // Wild boar straight charge
      if (
        this.stats.chargeSpeed &&
        this.stats.chargeDurationSeconds &&
        this.chargeCooldownRemaining <= 0 &&
        distToPlayer >= 4.0 &&
        distToPlayer <= 13.0
      ) {
        this.chargeCooldownRemaining = this.stats.chargeCooldownSeconds ?? 4.5;
        this.chargeRemaining = this.stats.chargeDurationSeconds;
        this.chargeDirX = dirX;
        this.chargeDirZ = dirZ;
        moveX = dirX;
        moveZ = dirZ;
        effectiveSpeed = this.stats.chargeSpeed;
        this.moving = true;
      } else {
        const isRanged = Boolean(
          (this.stats.projectileSpeed && this.stats.projectileGravity) ||
            (this.stats.bombRadius && this.stats.bombFuseSeconds),
        );
        const preferredRange = this.stats.preferredRange ?? this.stats.attackRange * 0.8;
        if (distToPlayer <= this.stats.attackRange && this.attackCooldownRemaining <= 0) {
          this.state = 'windup';
          this.windupRemaining = this.stats.attackWindupSeconds;
          this.moving = false;
        } else if (isRanged && distToPlayer < preferredRange * 0.65) {
          moveX = -dirX;
          moveZ = -dirZ;
          this.moving = true;
        } else if (distToPlayer > (isRanged ? preferredRange : this.stats.attackRange * 0.8)) {
          let sepX = 0;
          let sepZ = 0;
          for (const n of neighbors) {
            const nx = this.posX - n.x;
            const nz = this.posZ - n.z;
            const nd = Math.hypot(nx, nz);
            if (nd > 1e-3 && nd < SEPARATION_RADIUS) {
              const weight = (SEPARATION_RADIUS - nd) / SEPARATION_RADIUS;
              sepX += (nx / nd) * weight;
              sepZ += (nz / nd) * weight;
            }
          }
          const rawX = dirX + sepX * SEPARATION_WEIGHT;
          const rawZ = dirZ + sepZ * SEPARATION_WEIGHT;
          const rawLen = Math.hypot(rawX, rawZ);
          if (rawLen > 1e-4) {
            moveX = rawX / rawLen;
            moveZ = rawZ / rawLen;
          }
          this.moving = true;
        } else {
          this.moving = false;
        }
      }
    } else {
      this.moving = false;
    }

    const desiredDx = moveX * effectiveSpeed * fixedDt + this.knockbackVx * fixedDt;
    const desiredDz = moveZ * effectiveSpeed * fixedDt + this.knockbackVz * fixedDt;

    if (this.controller && this.collider && this.body) {
      this.controller.computeColliderMovement(this.collider, {
        x: desiredDx,
        y: 0,
        z: desiredDz,
      });
      const corrected = this.controller.computedMovement();
      const current = this.body.translation();
      this.posX = clamp(current.x + corrected.x, -this.maxBoundX, this.maxBoundX);
      this.posZ = clamp(current.z + corrected.z, -this.maxBoundZ, this.maxBoundZ);
      this.body.setNextKinematicTranslation({
        x: this.posX,
        y: this.centerY + CHARACTER_OFFSET,
        z: this.posZ,
      });
    }

    if (playerAlive && distToPlayer > 0.05) {
      const targetYaw = Math.atan2(dirX, dirZ);
      const blend = 1 - Math.exp(-TURN_RATE * fixedDt);
      this.facingYaw += wrapAngleDelta(targetYaw - this.facingYaw) * blend;
    }

    return strikeEvent;
  }

  public takeDamage(
    amount: number,
    knockbackX: number,
    knockbackZ: number,
    hitFlashSeconds: number,
  ): DamageResult {
    const result = applyDamage(this.health, amount);
    if (result.applied > 0) {
      this.ambushIdle = false;
      this.hitFlashRemaining = hitFlashSeconds;
      this.knockbackVx = knockbackX;
      this.knockbackVz = knockbackZ;
    }
    if (result.died) {
      this.state = 'dead';
      this.moving = false;
      this.releasePhysics();
    }
    return result;
  }

  public takeDirectionalDamage(
    amount: number,
    attackerPos: Vec3,
    knockbackX: number,
    knockbackZ: number,
    hitFlashSeconds: number,
  ): DamageResult & { blockedByShield: boolean } {
    const blocked =
      this.stats.frontBlockArcDeg !== undefined &&
      this.stats.frontBlockArcDeg > 0 &&
      isBlockedByFrontShield(
        attackerPos,
        this.getPosition(),
        this.facingYaw,
        this.stats.frontBlockArcDeg,
      );
    const effectiveAmount = blocked
      ? Math.max(1, Math.round(amount * (this.stats.frontBlockDamageMultiplier ?? 0.25)))
      : amount;
    const kbFactor = blocked ? 0.35 : 1;
    const result = this.takeDamage(
      effectiveAmount,
      knockbackX * kbFactor,
      knockbackZ * kbFactor,
      hitFlashSeconds,
    );
    return { ...result, blockedByShield: blocked };
  }

  public getArchetypeId(): UrbanEnemyArchetypeId {
    return this.archetypeId;
  }

  public getTier(): Extract<EnemyTier, 'basic' | 'elite'> {
    return this.tier;
  }

  public isAmbushIdle(): boolean {
    return this.ambushIdle;
  }

  public getPosition(): Vec3 {
    return { x: this.posX, y: 0, z: this.posZ };
  }

  public getFacingYaw(): number {
    return this.facingYaw;
  }

  public getHp(): number {
    return this.health.current;
  }

  public getMaxHp(): number {
    return this.health.max;
  }

  public isAlive(): boolean {
    return this.health.alive;
  }

  public getState(): VillagerAiState {
    return this.state;
  }

  public getRadius(): number {
    return this.stats.colliderRadius;
  }

  public isHitFlashing(): boolean {
    return this.hitFlashRemaining > 0;
  }

  public isMoving(): boolean {
    return this.moving;
  }

  public getDeathTimer(): number {
    return this.deathTimer;
  }

  public getCollider(): RAPIER.Collider | null {
    return this.collider;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.releasePhysics();
  }

  private releasePhysics(): void {
    if (this.controller) {
      this.physics.removeCharacterController(this.controller);
      this.controller = null;
    }
    if (this.body) {
      this.physics.removeRigidBody(this.body);
      this.body = null;
      this.collider = null;
    }
  }
}

export interface VillagerSharedAssets {
  legGeo: THREE.BufferGeometry;
  torsoGeo: THREE.BufferGeometry;
  armGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  hairGeo: THREE.BufferGeometry;
  hpBgGeo: THREE.BufferGeometry;
  hpFillGeo: THREE.BufferGeometry;
  stickGeo: THREE.BufferGeometry;
  bladeGeo: THREE.BufferGeometry;
  shieldGeo: THREE.BufferGeometry;
  helmetGeo: THREE.BufferGeometry;
  dogBodyGeo: THREE.BufferGeometry;
  dogHeadGeo: THREE.BufferGeometry;
  dogSnoutGeo: THREE.BufferGeometry;
  dogLegGeo: THREE.BufferGeometry;
  dogTailGeo: THREE.BufferGeometry;
  rockGeo: THREE.BufferGeometry;
  eyeGeo: THREE.BufferGeometry;
  browGeo: THREE.BufferGeometry;
  mouthGeo: THREE.BufferGeometry;
  earGeo: THREE.BufferGeometry;
  tuskGeo: THREE.BufferGeometry;
  hatBrimGeo: THREE.BufferGeometry;
  beardGeo: THREE.BufferGeometry;
  skinMat: THREE.MeshStandardMaterial;
  pantsMat: THREE.MeshStandardMaterial;
  hairMat: THREE.MeshStandardMaterial;
  woodMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  shieldMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  eyeDarkMat: THREE.MeshBasicMaterial;
  eyeGlowAmberMat: THREE.MeshBasicMaterial;
  eyeGlowCyanMat: THREE.MeshBasicMaterial;
  strawMat: THREE.MeshStandardMaterial;
  bandanaMat: THREE.MeshStandardMaterial;
  boneMat: THREE.MeshStandardMaterial;
  hpBgMat: THREE.MeshBasicMaterial;
  hpFillMat: THREE.MeshBasicMaterial;
  hpEliteFillMat: THREE.MeshBasicMaterial;
  shadowGeo: THREE.BufferGeometry;
  shadowMat: THREE.MeshBasicMaterial;
  outlineMat: THREE.ShaderMaterial;
  alertGeo: THREE.BufferGeometry;
  alertMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createVillagerSharedAssets(): VillagerSharedAssets {
  // Sculpted faceted low-poly enemy limbs, torsos, heads, headgear, shields & quadruped parts
  const legGeo = createTaperedLimbGeometry(0.105, 0.07, 0.62, 6);
  const torsoGeo = createTaperedTorsoGeometry(0.3, 0.205, 0.64, 0.68, 7);
  const armGeo = createTaperedLimbGeometry(0.082, 0.058, 0.5, 6);
  const headGeo = createSculptedHeadGeometry(0.22);
  const hairGeo = toFlatFaceted(
    new THREE.SphereGeometry(0.235, 7, 4, 0, Math.PI * 2, 0, Math.PI * 0.54),
  );
  const hpBgGeo = new THREE.PlaneGeometry(0.95, 0.12);
  const hpFillGeo = new THREE.PlaneGeometry(0.89, 0.08);
  const stickGeo = createTaperedLimbGeometry(0.048, 0.036, 0.88, 6);
  stickGeo.rotateX(Math.PI / 2);
  const bladeGeo = toFlatFaceted(new THREE.CylinderGeometry(0.035, 0.068, 0.94, 4));
  bladeGeo.scale(0.55, 1, 1.35);
  bladeGeo.rotateX(Math.PI / 2);
  const shieldGeo = createKiteShieldGeometry(0.64, 0.88);
  const helmetGeo = toFlatFaceted(
    new THREE.SphereGeometry(0.255, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.62),
  );
  const dogBodyGeo = createTaperedTorsoGeometry(0.22, 0.16, 0.78, 0.86, 7);
  dogBodyGeo.rotateX(Math.PI / 2);
  const dogHeadGeo = toFlatFaceted(new THREE.IcosahedronGeometry(0.185, 0));
  dogHeadGeo.scale(0.95, 0.86, 1.15);
  const dogSnoutGeo = toFlatFaceted(new THREE.CylinderGeometry(0.062, 0.105, 0.24, 6));
  dogSnoutGeo.rotateX(Math.PI / 2);
  const dogLegGeo = createTaperedLimbGeometry(0.062, 0.042, 0.36, 6);
  const dogTailGeo = toFlatFaceted(new THREE.ConeGeometry(0.058, 0.34, 5));
  dogTailGeo.rotateX(-Math.PI / 2);
  const rockGeo = createFacetedRockGeometry(0.19, 0, 9, 0.9);
  const eyeGeo = toFlatFaceted(new THREE.OctahedronGeometry(0.038, 0));
  eyeGeo.scale(1.0, 0.9, 0.45);
  const browGeo = createTaperedLimbGeometry(0.017, 0.013, 0.105, 4);
  browGeo.rotateZ(Math.PI / 2);
  const mouthGeo = createTaperedLimbGeometry(0.015, 0.015, 0.12, 4);
  mouthGeo.rotateZ(Math.PI / 2);
  const earGeo = toFlatFaceted(new THREE.ConeGeometry(0.062, 0.15, 4));
  const tuskGeo = toFlatFaceted(new THREE.ConeGeometry(0.035, 0.17, 4));
  const hatBrimGeo = toFlatFaceted(new THREE.CylinderGeometry(0.35, 0.4, 0.055, 8));
  const beardGeo = toFlatFaceted(new THREE.ConeGeometry(0.16, 0.24, 5));
  beardGeo.rotateX(Math.PI);

  const skinMat = applySkinSSS(
    new THREE.MeshStandardMaterial({
      color: 0xdfb190,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x3b3632,
    roughness: 0.85,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x4d3423,
    roughness: 0.82,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c502b,
    roughness: 0.78,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xbac3ce,
    metalness: 0.86,
    roughness: 0.24,
  });
  const shieldMat = new THREE.MeshStandardMaterial({
    color: 0x2f4359,
    metalness: 0.62,
    roughness: 0.36,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x7a7672,
    roughness: 0.88,
  });
  const eyeDarkMat = new THREE.MeshBasicMaterial({ color: 0x181414 });
  const eyeGlowAmberMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  const eyeGlowCyanMat = new THREE.MeshBasicMaterial({ color: 0x80e5ff });
  const strawMat = new THREE.MeshStandardMaterial({
    color: 0xd4b252,
    roughness: 0.88,
  });
  const bandanaMat = new THREE.MeshStandardMaterial({
    color: 0x9c2f2c,
    roughness: 0.82,
  });
  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xebe4d5,
    roughness: 0.56,
  });
  const hpBgMat = new THREE.MeshBasicMaterial({
    color: 0x1a1412,
    side: THREE.DoubleSide,
  });
  const hpFillMat = new THREE.MeshBasicMaterial({
    color: 0xd94f43,
    side: THREE.DoubleSide,
  });
  const hpEliteFillMat = new THREE.MeshBasicMaterial({
    color: 0xf0a43b,
    side: THREE.DoubleSide,
  });
  const shadowGeo = new THREE.CircleGeometry(0.46, 12);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x0b0807,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const outlineMat = createCartoonOutlineMaterial(0.011, 0x16110e);
  const alertGeo = toFlatFaceted(new THREE.OctahedronGeometry(0.16, 0));
  alertGeo.scale(0.65, 1.45, 0.65);
  const alertMat = new THREE.MeshBasicMaterial({ color: 0xffd24a });

  return {
    legGeo,
    torsoGeo,
    armGeo,
    headGeo,
    hairGeo,
    hpBgGeo,
    hpFillGeo,
    stickGeo,
    bladeGeo,
    shieldGeo,
    helmetGeo,
    dogBodyGeo,
    dogHeadGeo,
    dogSnoutGeo,
    dogLegGeo,
    dogTailGeo,
    rockGeo,
    eyeGeo,
    browGeo,
    mouthGeo,
    earGeo,
    tuskGeo,
    hatBrimGeo,
    beardGeo,
    skinMat,
    pantsMat,
    hairMat,
    woodMat,
    metalMat,
    shieldMat,
    rockMat,
    eyeDarkMat,
    eyeGlowAmberMat,
    eyeGlowCyanMat,
    strawMat,
    bandanaMat,
    boneMat,
    hpBgMat,
    hpFillMat,
    hpEliteFillMat,
    shadowGeo,
    shadowMat,
    outlineMat,
    alertGeo,
    alertMat,
    dispose: (): void => {
      legGeo.dispose();
      torsoGeo.dispose();
      armGeo.dispose();
      headGeo.dispose();
      hairGeo.dispose();
      hpBgGeo.dispose();
      hpFillGeo.dispose();
      stickGeo.dispose();
      bladeGeo.dispose();
      shieldGeo.dispose();
      helmetGeo.dispose();
      dogBodyGeo.dispose();
      dogHeadGeo.dispose();
      dogSnoutGeo.dispose();
      dogLegGeo.dispose();
      dogTailGeo.dispose();
      rockGeo.dispose();
      eyeGeo.dispose();
      browGeo.dispose();
      mouthGeo.dispose();
      earGeo.dispose();
      tuskGeo.dispose();
      hatBrimGeo.dispose();
      beardGeo.dispose();
      skinMat.dispose();
      pantsMat.dispose();
      hairMat.dispose();
      woodMat.dispose();
      metalMat.dispose();
      shieldMat.dispose();
      rockMat.dispose();
      eyeDarkMat.dispose();
      eyeGlowAmberMat.dispose();
      eyeGlowCyanMat.dispose();
      strawMat.dispose();
      bandanaMat.dispose();
      boneMat.dispose();
      hpBgMat.dispose();
      hpFillMat.dispose();
      hpEliteFillMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      outlineMat.dispose();
      alertGeo.dispose();
      alertMat.dispose();
    },
  };
}

export class VillagerVisual {
  public readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly hpBarGroup = new THREE.Group();
  private readonly hpFillMesh: THREE.Mesh;
  private readonly windupAlertMesh: THREE.Mesh;
  private readonly tunicMaterial: THREE.MeshStandardMaterial;

  private readonly glbMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly glbMixer: THREE.AnimationMixer | null = null;
  private readonly glbActions = new Map<string, THREE.AnimationAction>();
  private activeGlbAction: string | null = null;
  private readonly rigAnimator: ProceduralRigAnimator | null = null;
  private readonly useGlb: boolean = false;
  private readonly isQuadrupedGlb: boolean = false;
  private readonly isFlyingGlb: boolean = false;
  private readonly glbHoverY: number = 0;
  private readonly holdsFrontShield: boolean = false;

  private stridePhase = Math.random() * Math.PI * 2;
  private deathFall = 0;
  private hitSquash = 1;
  private wasFlashing = false;
  private legSwing = 0;

  private readonly baseScale: number;

  public constructor(
    shared: VillagerSharedAssets,
    tunicHex: number,
    archetypeId: UrbanEnemyArchetypeId = 'villager',
    stage = 1,
    quaternius?: QuaterniusAssetRegistry | null,
    variantIndex = 0,
  ) {
    this.root.name = `enemy-${archetypeId}`;
    this.root.add(this.bodyGroup);
    const contactShadow = new THREE.Mesh(shared.shadowGeo, shared.shadowMat);
    contactShadow.position.y = 0.044;
    this.root.add(contactShadow);

    const isElite =
      archetypeId === 'weaponized_villager' ||
      archetypeId === 'watchman' ||
      archetypeId === 'hunter' ||
      archetypeId === 'scarecrow' ||
      archetypeId === 'frost_knight' ||
      archetypeId === 'avalanche_bomber';
    this.baseScale =
      archetypeId === 'watchman' || archetypeId === 'frost_knight' || archetypeId === 'mountaineer'
        ? 1.15
        : isElite
          ? 1.12
          : archetypeId === 'crow'
            ? 0.85
            : 1.0;

    const colorByArchetype: Partial<Record<EnemyArchetypeId, number>> = {
      watchman: 0x325275,
      weaponized_villager: 0xb5372d,
      stray_dog: 0x825a3c,
      thrower: 0x627d47,
      farmhand: 0xa87c3e,
      wild_boar: 0x613f2b,
      poacher: 0x3e6e3c,
      hunter: 0x855029,
      scarecrow: 0xd9ad42,
      mountaineer: 0x5c4138,
      snow_wolf: 0xe6f0fa,
      ice_scout: 0x4392c7,
      frost_knight: 0x4ba2db,
      avalanche_bomber: 0x9c4052,
      crow: 0x26242a,
      bandit_rider: 0x9c322d,
    };

    this.tunicMaterial = new THREE.MeshStandardMaterial({
      color: colorByArchetype[archetypeId] ?? tunicHex,
      roughness: archetypeId === 'watchman' || archetypeId === 'frost_knight' ? 0.45 : 0.84,
      metalness: archetypeId === 'watchman' || archetypeId === 'frost_knight' ? 0.4 : 0.04,
      emissive: 0x000000,
      emissiveIntensity: 0,
      flatShading: true,
    });

    // Map urban & matching humanoid/canine archetypes to cohesive Quaternius CC0 GLB models
    const glbChoice = this.resolveQuaterniusArchetype(archetypeId, variantIndex);
    const charInst =
      glbChoice && quaternius
        ? quaternius.instantiateCharacter(glbChoice.modelId, glbChoice.height, {
            materialColorOverrides: glbChoice.materialOverrides,
            colorMultiply: glbChoice.colorMultiply,
            allMaterialColor: glbChoice.allMaterialColor,
          })
        : null;

    if (charInst && glbChoice && quaternius) {
      this.useGlb = true;
      this.isQuadrupedGlb = glbChoice.isQuadruped;
      this.isFlyingGlb = glbChoice.isFlying ?? false;
      this.glbHoverY = glbChoice.hoverY ?? 0;
      this.holdsFrontShield = archetypeId === 'watchman' || archetypeId === 'frost_knight';
      this.baseScale = 1.0;
      this.bodyGroup.add(charInst.group);
      this.glbMaterials.push(...charInst.materials);

      if (charInst.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(charInst.model);
        this.glbMixer = mixer;
        for (const clip of charInst.animations) {
          this.glbActions.set(clip.name, mixer.clipAction(clip));
        }
        const initialClip = this.glbActions.has('WaspArmature|Wasp_Flying')
          ? 'WaspArmature|Wasp_Flying'
          : this.glbActions.has('AnimalArmature|Idle')
            ? 'AnimalArmature|Idle'
            : charInst.animations[0].name;
        this.playGlbAction(initialClip, { loop: true, fade: 0 });
      } else {
        this.rigAnimator = new ProceduralRigAnimator(charInst.group, charInst.model);
        this.applyRigPose(0, 'chase', false);
      }

      // Attach archetype-specific weapons, shields, helmets, pumpkins & rocks onto real skeleton bones
      if (archetypeId === 'thrower' || archetypeId === 'avalanche_bomber') {
        const rock = quaternius.instantiateStatic('q-rock-1', { targetHeight: 0.34 });
        if (rock) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', rock, {
            offsetMeters: [0, -0.06, 0.08],
          });
        }
      } else if (archetypeId === 'weaponized_villager') {
        const useBlade = stage >= 6;
        const weapon = quaternius.instantiateStatic(useBlade ? 'q-weapon-dagger' : 'q-weapon-club', {
          targetHeight: useBlade ? 0.78 : 0.92,
        });
        if (weapon) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', weapon, {
            offsetMeters: [0, -0.05, 0.05],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
      } else if (archetypeId === 'watchman' || archetypeId === 'frost_knight') {
        const shield = quaternius.instantiateStatic('q-watchman-shield', {
          targetHeight: 0.85,
          colorMultiply: archetypeId === 'frost_knight' ? 0x9cd8ff : undefined,
        });
        if (shield) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.L', shield, {
            offsetMeters: [0.06, -0.1, 0.2],
            eulerRad: [0, 0, 0],
          });
        }
        const helm = quaternius.instantiateStatic('q-watchman-helmet', {
          targetHeight: 0.38,
          colorMultiply: archetypeId === 'frost_knight' ? 0x9cd8ff : undefined,
        });
        if (helm) {
          attachPropToBone(charInst.group, charInst.model, 'Head', helm, {
            offsetMeters: [0, 0.06, 0],
          });
        }
        const weapon = quaternius.instantiateStatic(
          archetypeId === 'frost_knight' ? 'q-sword' : 'q-weapon-club',
          { targetHeight: archetypeId === 'frost_knight' ? 1.0 : 0.78 },
        );
        if (weapon) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', weapon, {
            offsetMeters: [0, -0.04, 0.05],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
      } else if (archetypeId === 'farmhand' || archetypeId === 'scarecrow') {
        const spear = quaternius.instantiateStatic('q-spear', { targetHeight: 1.35 });
        if (spear) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', spear, {
            offsetMeters: [0, -0.04, 0.06],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
        if (archetypeId === 'scarecrow') {
          const pumpkin = quaternius.instantiateStatic('q-pumpkin', { targetHeight: 0.44 });
          if (pumpkin) {
            attachPropToBone(charInst.group, charInst.model, 'Head', pumpkin, {
              offsetMeters: [0, 0.08, 0.02],
            });
          }
        }
      } else if (archetypeId === 'poacher' || archetypeId === 'hunter' || archetypeId === 'ice_scout') {
        const bow = quaternius.instantiateStatic('q-bow-wooden', { targetHeight: 1.05 });
        if (bow) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.L', bow, {
            offsetMeters: [0.02, -0.04, 0.08],
            eulerRad: [0, Math.PI / 2, 0],
          });
        }
      } else if (archetypeId === 'mountaineer') {
        const axe = quaternius.instantiateStatic('q-axe-double', { targetHeight: 1.2 });
        if (axe) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', axe, {
            offsetMeters: [0, -0.04, 0.06],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
      } else if (archetypeId === 'bandit_rider') {
        const sword = quaternius.instantiateStatic('q-sword', { targetHeight: 1.02 });
        if (sword) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', sword, {
            offsetMeters: [0, -0.04, 0.06],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
      }

      const barHeight = this.isFlyingGlb
        ? this.glbHoverY + glbChoice.height + 0.35
        : glbChoice.isQuadruped
          ? 1.42
          : glbChoice.height + 0.34;
      this.hpBarGroup.position.set(0, barHeight, 0);
      this.hpBarGroup.visible = false;
      const hpBg = new THREE.Mesh(shared.hpBgGeo, shared.hpBgMat);
      this.hpFillMesh = new THREE.Mesh(
        shared.hpFillGeo,
        isElite ? shared.hpEliteFillMat : shared.hpFillMat,
      );
      this.hpFillMesh.position.z = 0.005;
      this.hpBarGroup.add(hpBg, this.hpFillMesh);
      this.root.add(this.hpBarGroup);

      this.windupAlertMesh = new THREE.Mesh(shared.alertGeo, shared.alertMat);
      this.windupAlertMesh.position.set(0, barHeight + 0.3, 0);
      this.windupAlertMesh.visible = false;
      this.root.add(this.windupAlertMesh);
      return;
    }

    if (archetypeId === 'stray_dog' || archetypeId === 'wild_boar' || archetypeId === 'snow_wolf') {
      const quadScale = archetypeId === 'wild_boar' ? 1.25 : 1.0;
      const body = new THREE.Mesh(shared.dogBodyGeo, this.tunicMaterial);
      body.position.set(0, 0.44 * quadScale, 0);
      body.scale.setScalar(quadScale);
      body.castShadow = true;
      const head = new THREE.Mesh(shared.dogHeadGeo, this.tunicMaterial);
      head.position.set(0, 0.62 * quadScale, 0.42 * quadScale);
      head.castShadow = true;
      const snout = new THREE.Mesh(shared.dogSnoutGeo, shared.pantsMat);
      snout.position.set(0, 0.56 * quadScale, 0.64 * quadScale);
      const tail = new THREE.Mesh(shared.dogTailGeo, this.tunicMaterial);
      tail.position.set(0, 0.54 * quadScale, -0.46 * quadScale);
      tail.rotation.x = 0.4;

      // Expressive animal face: eyes, pointed ears, nose & boar tusks
      const qEyeMat =
        archetypeId === 'snow_wolf'
          ? shared.eyeGlowCyanMat
          : archetypeId === 'wild_boar'
            ? shared.eyeGlowAmberMat
            : shared.eyeDarkMat;
      for (const ex of [-0.09 * quadScale, 0.09 * quadScale]) {
        const qEye = new THREE.Mesh(shared.eyeGeo, qEyeMat);
        qEye.position.set(ex, 0.66 * quadScale, 0.58 * quadScale);
        const ear = new THREE.Mesh(shared.earGeo, this.tunicMaterial);
        ear.position.set(ex * 1.15, 0.8 * quadScale, 0.36 * quadScale);
        this.bodyGroup.add(qEye, ear);
        if (archetypeId === 'wild_boar') {
          const tusk = new THREE.Mesh(shared.tuskGeo, shared.boneMat);
          tusk.position.set(ex * 1.1, 0.54 * quadScale, 0.72 * quadScale);
          tusk.rotation.x = Math.PI * 0.35;
          this.bodyGroup.add(tusk);
        }
      }

      this.leftLegPivot.position.set(-0.14 * quadScale, 0.32 * quadScale, 0.24 * quadScale);
      const fl = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      fl.position.y = -0.17;
      this.leftLegPivot.add(fl);
      this.rightLegPivot.position.set(0.14 * quadScale, 0.32 * quadScale, 0.24 * quadScale);
      const fr = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      fr.position.y = -0.17;
      this.rightLegPivot.add(fr);
      this.leftArmPivot.position.set(-0.14 * quadScale, 0.32 * quadScale, -0.24 * quadScale);
      const bl = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      bl.position.y = -0.17;
      this.leftArmPivot.add(bl);
      this.rightArmPivot.position.set(0.14 * quadScale, 0.32 * quadScale, -0.24 * quadScale);
      const br = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      br.position.y = -0.17;
      this.rightArmPivot.add(br);

      this.bodyGroup.add(
        body,
        head,
        snout,
        tail,
        this.leftLegPivot,
        this.rightLegPivot,
        this.leftArmPivot,
        this.rightArmPivot,
      );
      this.hpBarGroup.position.set(0, 1.35 * quadScale, 0);
      this.hpBarGroup.visible = false;
      const hpBg = new THREE.Mesh(shared.hpBgGeo, shared.hpBgMat);
      this.hpFillMesh = new THREE.Mesh(shared.hpFillGeo, shared.hpFillMat);
      this.hpFillMesh.position.z = 0.005;
      this.hpBarGroup.add(hpBg, this.hpFillMesh);
      this.root.add(this.hpBarGroup);
      this.windupAlertMesh = new THREE.Mesh(shared.alertGeo, shared.alertMat);
      this.windupAlertMesh.position.set(0, 1.65 * quadScale, 0);
      this.windupAlertMesh.visible = false;
      this.root.add(this.windupAlertMesh);
      applyCartoonOutlines(this.bodyGroup, { sharedMaterial: shared.outlineMat, minRadius: 0.085 });
      return;
    }

    if (archetypeId === 'crow') {
      const body = new THREE.Mesh(shared.dogHeadGeo, this.tunicMaterial);
      body.position.set(0, 1.6, 0);
      const wingL = new THREE.Mesh(shared.shieldGeo, this.tunicMaterial);
      wingL.scale.set(0.95, 0.14, 0.55);
      wingL.position.set(-0.45, 1.65, 0);
      const wingR = new THREE.Mesh(shared.shieldGeo, this.tunicMaterial);
      wingR.scale.set(0.95, 0.14, 0.55);
      wingR.position.set(0.45, 1.65, 0);
      this.leftArmPivot.add(wingL);
      this.rightArmPivot.add(wingR);
      this.bodyGroup.add(body, this.leftArmPivot, this.rightArmPivot);
      this.hpBarGroup.position.set(0, 2.2, 0);
      this.hpBarGroup.visible = false;
      const hpBg = new THREE.Mesh(shared.hpBgGeo, shared.hpBgMat);
      this.hpFillMesh = new THREE.Mesh(shared.hpFillGeo, shared.hpFillMat);
      this.hpFillMesh.position.z = 0.005;
      this.hpBarGroup.add(hpBg, this.hpFillMesh);
      this.root.add(this.hpBarGroup);
      this.windupAlertMesh = new THREE.Mesh(shared.alertGeo, shared.alertMat);
      this.windupAlertMesh.position.set(0, 2.5, 0);
      this.windupAlertMesh.visible = false;
      this.root.add(this.windupAlertMesh);
      applyCartoonOutlines(this.bodyGroup, { sharedMaterial: shared.outlineMat, minRadius: 0.085 });
      return;
    }

    this.leftLegPivot.position.set(-0.15, 0.62, 0);
    const leftLeg = new THREE.Mesh(shared.legGeo, shared.pantsMat);
    leftLeg.position.y = -0.31;
    leftLeg.castShadow = true;
    this.leftLegPivot.add(leftLeg);

    this.rightLegPivot.position.set(0.15, 0.62, 0);
    const rightLeg = new THREE.Mesh(shared.legGeo, shared.pantsMat);
    rightLeg.position.y = -0.31;
    rightLeg.castShadow = true;
    this.rightLegPivot.add(rightLeg);

    const torso = new THREE.Mesh(shared.torsoGeo, this.tunicMaterial);
    torso.position.set(0, 0.94, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;

    this.leftArmPivot.position.set(-0.38, 1.18, 0);
    const leftArm = new THREE.Mesh(shared.armGeo, this.tunicMaterial);
    leftArm.position.y = -0.22;
    leftArm.castShadow = true;
    this.leftArmPivot.add(leftArm);

    this.rightArmPivot.position.set(0.38, 1.18, 0);
    const rightArm = new THREE.Mesh(shared.armGeo, this.tunicMaterial);
    rightArm.position.y = -0.22;
    rightArm.castShadow = true;
    this.rightArmPivot.add(rightArm);

    const head = new THREE.Mesh(
      shared.headGeo,
      archetypeId === 'scarecrow' ? shared.strawMat : shared.skinMat,
    );
    head.position.set(0, 1.48, 0);
    head.castShadow = true;
    head.receiveShadow = true;

    const hair = new THREE.Mesh(
      archetypeId === 'watchman' || archetypeId === 'frost_knight'
        ? shared.helmetGeo
        : shared.hairGeo,
      archetypeId === 'watchman' || archetypeId === 'frost_knight'
        ? shared.metalMat
        : archetypeId === 'scarecrow' || archetypeId === 'farmhand'
          ? shared.strawMat
          : shared.hairMat,
    );
    hair.position.set(0, 1.56, 0);
    hair.castShadow = true;

    // Expressive enemy face on +Z (slanted angry brows, eyes, mouth + archetype headgear)
    const isGlowingVisor =
      archetypeId === 'watchman' ||
      archetypeId === 'frost_knight' ||
      archetypeId === 'scarecrow' ||
      archetypeId === 'ice_scout' ||
      archetypeId === 'avalanche_bomber';
    const enemyEyeMat =
      archetypeId === 'frost_knight' || archetypeId === 'ice_scout'
        ? shared.eyeGlowCyanMat
        : isGlowingVisor
          ? shared.eyeGlowAmberMat
          : shared.eyeDarkMat;
    for (const ex of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(shared.eyeGeo, enemyEyeMat);
      eye.position.set(ex, 1.5, 0.21);
      const brow = new THREE.Mesh(shared.browGeo, shared.hairMat);
      brow.position.set(ex, 1.565, 0.215);
      brow.rotation.z = ex < 0 ? -0.28 : 0.28;
      this.bodyGroup.add(eye, brow);
    }
    const mouth = new THREE.Mesh(shared.mouthGeo, shared.eyeDarkMat);
    mouth.position.set(0, 1.38, 0.21);
    this.bodyGroup.add(mouth);

    if (archetypeId === 'farmhand' || archetypeId === 'scarecrow' || archetypeId === 'poacher') {
      const brim = new THREE.Mesh(
        shared.hatBrimGeo,
        archetypeId === 'poacher' ? shared.pantsMat : shared.strawMat,
      );
      brim.position.set(0, 1.66, 0);
      this.bodyGroup.add(brim);
    }
    if (archetypeId === 'mountaineer') {
      const beard = new THREE.Mesh(shared.beardGeo, shared.hairMat);
      beard.position.set(0, 1.33, 0.18);
      this.bodyGroup.add(beard);
    }
    if (archetypeId === 'weaponized_villager' || archetypeId === 'thrower') {
      const band = new THREE.Mesh(shared.hatBrimGeo, shared.bandanaMat);
      band.scale.set(0.66, 1.15, 0.66);
      band.position.set(0, 1.58, 0);
      this.bodyGroup.add(band);
    }
    if (archetypeId === 'poacher' || archetypeId === 'bandit_rider') {
      const bandana = new THREE.Mesh(shared.beardGeo, shared.bandanaMat);
      bandana.scale.set(1.15, 0.85, 1.1);
      bandana.position.set(0, 1.38, 0.15);
      this.bodyGroup.add(bandana);
    }

    if (archetypeId === 'weaponized_villager') {
      const useBlade = stage >= 6;
      const weaponMesh = new THREE.Mesh(
        useBlade ? shared.bladeGeo : shared.stickGeo,
        useBlade ? shared.metalMat : shared.woodMat,
      );
      weaponMesh.position.set(0, -0.38, 0.42);
      weaponMesh.castShadow = true;
      this.rightArmPivot.add(weaponMesh);
    } else if (archetypeId === 'watchman' || archetypeId === 'frost_knight') {
      const shield = new THREE.Mesh(shared.shieldGeo, shared.shieldMat);
      shield.position.set(0.24, -0.18, 0.36);
      shield.castShadow = true;
      this.leftArmPivot.add(shield);
    } else if (
      archetypeId === 'thrower' ||
      archetypeId === 'avalanche_bomber'
    ) {
      const heldRock = new THREE.Mesh(shared.rockGeo, shared.rockMat);
      heldRock.position.set(0, -0.4, 0.16);
      heldRock.castShadow = true;
      this.rightArmPivot.add(heldRock);
    } else if (
      archetypeId === 'farmhand' ||
      archetypeId === 'scarecrow' ||
      archetypeId === 'mountaineer' ||
      archetypeId === 'bandit_rider'
    ) {
      const weaponMesh = new THREE.Mesh(
        archetypeId === 'mountaineer' ? shared.bladeGeo : shared.stickGeo,
        archetypeId === 'mountaineer' ? shared.metalMat : shared.woodMat,
      );
      weaponMesh.position.set(0, -0.38, 0.48);
      weaponMesh.castShadow = true;
      this.rightArmPivot.add(weaponMesh);
    }

    this.bodyGroup.scale.setScalar(this.baseScale);
    this.bodyGroup.add(
      this.leftLegPivot,
      this.rightLegPivot,
      torso,
      this.leftArmPivot,
      this.rightArmPivot,
      head,
      hair,
    );

    // Compact world-space HP bar (hidden while full HP or dead)
    this.hpBarGroup.position.set(0, 2.08 * this.baseScale, 0);
    this.hpBarGroup.visible = false;
    const hpBg = new THREE.Mesh(shared.hpBgGeo, shared.hpBgMat);
    this.hpFillMesh = new THREE.Mesh(
      shared.hpFillGeo,
      isElite ? shared.hpEliteFillMat : shared.hpFillMat,
    );
    this.hpFillMesh.position.z = 0.005;
    this.hpBarGroup.add(hpBg, this.hpFillMesh);
    this.root.add(this.hpBarGroup);

    this.windupAlertMesh = new THREE.Mesh(shared.alertGeo, shared.alertMat);
    this.windupAlertMesh.position.set(0, 2.38 * this.baseScale, 0);
    this.windupAlertMesh.visible = false;
    this.root.add(this.windupAlertMesh);

    applyCartoonOutlines(this.bodyGroup, { sharedMaterial: shared.outlineMat, minRadius: 0.085 });
  }

  private resolveQuaterniusArchetype(
    archetypeId: UrbanEnemyArchetypeId,
    variantIndex: number,
  ): {
    modelId: QuaterniusModelId;
    height: number;
    isQuadruped: boolean;
    isFlying?: boolean;
    hoverY?: number;
    materialOverrides?: Readonly<Record<string, number>>;
    colorMultiply?: number;
    allMaterialColor?: number;
  } | null {
    switch (archetypeId) {
      case 'villager': {
        const pool: QuaterniusModelId[] = ['q-villager-a', 'q-villager-b', 'q-villager-woman'];
        return { modelId: pool[Math.abs(variantIndex) % pool.length], height: 1.74, isQuadruped: false };
      }
      case 'stray_dog': {
        const pool: QuaterniusModelId[] = ['q-stray-dog-husky', 'q-stray-dog-shiba'];
        return { modelId: pool[Math.abs(variantIndex) % pool.length], height: 0.92, isQuadruped: true };
      }
      case 'thrower':
        return { modelId: 'q-thrower', height: 1.76, isQuadruped: false };
      case 'weaponized_villager':
        return { modelId: 'q-weaponized-villager', height: 1.9, isQuadruped: false };
      case 'watchman': {
        const pool: QuaterniusModelId[] = ['q-watchman', 'q-watchman-woman'];
        return { modelId: pool[Math.abs(variantIndex) % pool.length], height: 1.98, isQuadruped: false };
      }
      case 'farmhand':
        return { modelId: 'q-farmer', height: 1.78, isQuadruped: false };
      case 'wild_boar':
        return {
          modelId: 'q-wild-boar',
          height: 1.12,
          isQuadruped: true,
          materialOverrides: { Main: 0x5c3c28, Main_Light: 0x7c563c },
        };
      case 'poacher':
        return { modelId: 'q-adventurer-man', height: 1.82, isQuadruped: false };
      case 'hunter':
        return { modelId: 'q-adventurer-woman', height: 1.86, isQuadruped: false };
      case 'scarecrow':
        return {
          modelId: 'q-farmer',
          height: 1.92,
          isQuadruped: false,
          colorMultiply: 0xdfb962,
        };
      case 'crow':
        return {
          modelId: 'q-crow',
          height: 0.78,
          isQuadruped: false,
          isFlying: true,
          hoverY: 1.15,
          allMaterialColor: 0x22252e,
        };
      case 'bandit_rider':
        return {
          modelId: 'q-adventurer-man',
          height: 1.86,
          isQuadruped: false,
          materialOverrides: { Green: 0x8f2e2b, LightGreen: 0xb0453e },
        };
      case 'mountaineer':
        return { modelId: 'q-weaponized-villager', height: 1.98, isQuadruped: false };
      case 'snow_wolf':
        return {
          modelId: 'q-wolf',
          height: 1.04,
          isQuadruped: true,
          materialOverrides: { Main: 0xeaf2fa, Main_Light: 0xd4e4f2 },
        };
      case 'ice_scout':
        return {
          modelId: 'q-witch',
          height: 1.82,
          isQuadruped: false,
          materialOverrides: { Purple: 0x428ec7 },
        };
      case 'frost_knight':
        return {
          modelId: 'q-watchman',
          height: 2.04,
          isQuadruped: false,
          colorMultiply: 0xb4dcff,
        };
      case 'avalanche_bomber':
        return {
          modelId: 'q-adventurer-man',
          height: 1.9,
          isQuadruped: false,
          materialOverrides: { Green: 0x8c3c4c, LightGreen: 0xa64e5e },
        };
      default:
        return null;
    }
  }

  private playGlbAction(
    name: string,
    options?: { loop?: boolean; timeScale?: number; fade?: number },
  ): void {
    const action = this.glbActions.get(name);
    if (!action) {
      return;
    }
    const loop = options?.loop ?? true;
    const timeScale = options?.timeScale ?? 1;
    const fade = options?.fade ?? 0.12;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.timeScale = timeScale;
    if (this.activeGlbAction === name) {
      return;
    }
    const prev = this.activeGlbAction ? this.glbActions.get(this.activeGlbAction) : null;
    action.reset();
    action.play();
    if (prev && prev !== action && fade > 0) {
      prev.crossFadeTo(action, fade, false);
    } else if (prev && prev !== action) {
      prev.stop();
    }
    this.activeGlbAction = name;
  }

  private applyRigPose(strideSwing: number, state: VillagerAiState, moving: boolean): void {
    if (!this.rigAnimator) {
      return;
    }
    // Lower arms out of T-pose: left arm rotates around Z by -1.18, right arm by +1.18 in character root space
    const legA = moving ? strideSwing : 0;
    const kneeL = moving ? Math.max(0, -strideSwing) * 0.65 : 0.04;
    const kneeR = moving ? Math.max(0, strideSwing) * 0.65 : 0.04;

    this.rigAnimator.setBoneRootEuler('UpperLeg.L', legA, 0, 0);
    this.rigAnimator.setBoneRootEuler('UpperLeg.R', -legA, 0, 0);
    this.rigAnimator.setBoneRootEuler('LowerLeg.L', kneeL, 0, 0);
    this.rigAnimator.setBoneRootEuler('LowerLeg.R', kneeR, 0, 0);

    if (state === 'windup') {
      this.rigAnimator.setBoneRootEuler('UpperArm.R', -2.15, 0, 1.15);
      this.rigAnimator.setBoneRootEuler('LowerArm.R', 0, 0.5, 0);
      if (this.holdsFrontShield) {
        this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.95, 0.25, -1.05);
        this.rigAnimator.setBoneRootEuler('LowerArm.L', 0, -0.65, 0);
      } else {
        this.rigAnimator.setBoneRootEuler('UpperArm.L', -1.85, 0, -1.15);
        this.rigAnimator.setBoneRootEuler('LowerArm.L', 0, -0.45, 0);
      }
      this.rigAnimator.setBoneRootEuler('Torso', -0.14, 0, 0);
    } else if (state === 'recover') {
      this.rigAnimator.setBoneRootEuler('UpperArm.R', -0.55, 0, 1.2);
      this.rigAnimator.setBoneRootEuler('LowerArm.R', 0, 0.4, 0);
      this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.55, 0, -1.2);
      this.rigAnimator.setBoneRootEuler('LowerArm.L', 0, -0.4, 0);
      this.rigAnimator.setBoneRootEuler('Torso', 0.14, 0, 0);
    } else {
      const armSwing = moving ? strideSwing * 0.72 : 0;
      if (this.holdsFrontShield) {
        // Watchman holds round shield across front
        this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.85, 0.25, -1.05);
        this.rigAnimator.setBoneRootEuler('LowerArm.L', 0, -0.65, 0);
      } else {
        this.rigAnimator.setBoneRootEuler('UpperArm.L', -armSwing - 0.18, 0, -1.24);
        this.rigAnimator.setBoneRootEuler('LowerArm.L', 0, -0.42, 0);
      }
      this.rigAnimator.setBoneRootEuler('UpperArm.R', armSwing - 0.26, 0, 1.24);
      this.rigAnimator.setBoneRootEuler('LowerArm.R', 0, 0.48, 0);
      this.rigAnimator.setBoneRootEuler('Torso', moving ? 0.08 : 0.02, 0, 0);
    }
  }

  public sync(
    controller: VillagerController,
    deltaSeconds: number,
    camera: THREE.Camera,
  ): void {
    const pos = controller.getPosition();
    this.root.position.set(pos.x, pos.y, pos.z);
    this.bodyGroup.rotation.y = controller.getFacingYaw();

    const state = controller.getState();
    const blend = 1 - Math.exp(-12 * deltaSeconds);

    if (state === 'dead') {
      this.hpBarGroup.visible = false;
      this.windupAlertMesh.visible = false;
      const deathClip = this.glbActions.has('AnimalArmature|Death')
        ? 'AnimalArmature|Death'
        : this.glbActions.has('WaspArmature|Wasp_Death')
          ? 'WaspArmature|Wasp_Death'
          : null;
      if (this.glbMixer && deathClip) {
        this.playGlbAction(deathClip, { loop: false, timeScale: 1.2, fade: 0.1 });
        this.glbMixer.update(deltaSeconds);
        this.bodyGroup.rotation.x = 0;
        this.bodyGroup.position.y = 0;
      } else {
        this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-10 * deltaSeconds));
        this.bodyGroup.rotation.x = this.deathFall;
        this.bodyGroup.position.y = Math.max(0.18, 0.28 * (1 - this.deathFall / (Math.PI / 2)));
      }
      const fadeScale = Math.max(0, 1 - Math.max(0, controller.getDeathTimer() - 0.8) / 0.5);
      this.root.scale.setScalar(Math.max(0.01, fadeScale));
      this.root.visible = controller.getDeathTimer() < 1.3;
    } else {
      this.root.visible = true;
      this.root.scale.setScalar(1);
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = 0;

      const isFlashing = controller.isHitFlashing();
      if (isFlashing && !this.wasFlashing) {
        this.hitSquash = 0.72;
      }
      this.wasFlashing = isFlashing;
      this.hitSquash += (1 - this.hitSquash) * (1 - Math.exp(-16 * deltaSeconds));
      const invSqrt = 1 / Math.sqrt(Math.max(0.55, this.hitSquash));
      this.bodyGroup.scale.set(
        this.baseScale * invSqrt,
        this.baseScale * this.hitSquash,
        this.baseScale * invSqrt,
      );

      if (this.glbMixer && this.isFlyingGlb) {
        this.stridePhase += deltaSeconds * 6.5;
        if (state === 'windup' || state === 'recover') {
          this.playGlbAction('WaspArmature|Wasp_Attack', { loop: true, timeScale: 1.4, fade: 0.08 });
        } else {
          this.playGlbAction('WaspArmature|Wasp_Flying', { loop: true, timeScale: 1.25, fade: 0.1 });
        }
        this.glbMixer.update(deltaSeconds);
        this.bodyGroup.position.y = this.glbHoverY + Math.sin(this.stridePhase) * 0.14;
      } else if (this.glbMixer && this.isQuadrupedGlb) {
        const atkClip = this.glbActions.has('AnimalArmature|Attack')
          ? 'AnimalArmature|Attack'
          : 'AnimalArmature|Attack_Headbutt';
        if (state === 'windup' || state === 'recover') {
          this.playGlbAction(atkClip, { loop: true, timeScale: 1.4, fade: 0.08 });
        } else if (controller.isMoving()) {
          this.playGlbAction('AnimalArmature|Gallop', { loop: true, timeScale: 1.35, fade: 0.1 });
        } else {
          this.playGlbAction('AnimalArmature|Idle', { loop: true, timeScale: 1.0, fade: 0.12 });
        }
        this.glbMixer.update(deltaSeconds);
      } else if (this.rigAnimator) {
        let hopY = 0;
        if (controller.isMoving() && state !== 'windup' && state !== 'recover') {
          this.stridePhase += deltaSeconds * 10.5;
          const targetSwing = Math.sin(this.stridePhase) * 0.62;
          this.legSwing += (targetSwing - this.legSwing) * blend;
          hopY = Math.abs(Math.sin(this.stridePhase)) * 0.06;
        } else {
          this.legSwing += (0 - this.legSwing) * blend;
        }
        this.applyRigPose(this.legSwing, state, controller.isMoving());
        this.bodyGroup.position.y = hopY;
      } else {
        let hopY = 0;
        if (state === 'windup') {
          this.leftArmPivot.rotation.x += (-2.2 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (-2.2 - this.rightArmPivot.rotation.x) * blend;
        } else if (state === 'recover') {
          this.leftArmPivot.rotation.x += (-0.8 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (-0.8 - this.rightArmPivot.rotation.x) * blend;
        } else if (controller.isMoving()) {
          this.stridePhase += deltaSeconds * 10.5;
          const swing = Math.sin(this.stridePhase) * 0.58;
          hopY = Math.abs(Math.sin(this.stridePhase)) * 0.08;
          this.leftLegPivot.rotation.x += (swing - this.leftLegPivot.rotation.x) * blend;
          this.rightLegPivot.rotation.x += (-swing - this.rightLegPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (-swing * 0.7 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (swing * 0.7 - this.rightArmPivot.rotation.x) * blend;
        } else {
          this.leftLegPivot.rotation.x += (0 - this.leftLegPivot.rotation.x) * blend;
          this.rightLegPivot.rotation.x += (0 - this.rightLegPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (0 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (0 - this.rightArmPivot.rotation.x) * blend;
        }
        this.bodyGroup.position.y = hopY;
      }

      const ratio = controller.getHp() / controller.getMaxHp();
      if (ratio < 1) {
        this.hpBarGroup.visible = true;
        this.hpBarGroup.quaternion.copy(camera.quaternion);
        this.hpFillMesh.scale.x = Math.max(0.01, ratio);
        this.hpFillMesh.position.x = -(1 - ratio) * 0.445;
      } else {
        this.hpBarGroup.visible = false;
      }
    }

    if (controller.isHitFlashing()) {
      if (this.useGlb) {
        setMaterialsEmissive(this.glbMaterials, 0xffffff, 0.85);
      } else {
        this.tunicMaterial.emissive.setHex(0xffffff);
        this.tunicMaterial.emissiveIntensity = 0.9;
      }
      this.windupAlertMesh.visible = false;
    } else if (state === 'windup') {
      if (this.useGlb) {
        setMaterialsEmissive(this.glbMaterials, 0xff5a3d, 0.48);
      } else {
        this.tunicMaterial.emissive.setHex(0xff5a3d);
        this.tunicMaterial.emissiveIntensity = 0.55;
      }
      this.windupAlertMesh.visible = true;
      this.windupAlertMesh.rotation.y += deltaSeconds * 9;
      const pulse = 1 + Math.sin(this.stridePhase * 3 + deltaSeconds * 20) * 0.18;
      this.windupAlertMesh.scale.setScalar(pulse);
    } else {
      if (this.useGlb) {
        setMaterialsEmissive(this.glbMaterials, 0x000000, 0);
      } else {
        this.tunicMaterial.emissive.setHex(0x000000);
        this.tunicMaterial.emissiveIntensity = 0;
      }
      this.windupAlertMesh.visible = false;
    }
  }

  public dispose(): void {
    this.tunicMaterial.dispose();
    for (const mat of this.glbMaterials) {
      mat.dispose();
    }
    this.glbMaterials.length = 0;
  }
}
