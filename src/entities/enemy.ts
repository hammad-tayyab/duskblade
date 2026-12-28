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

export type UrbanEnemyArchetypeId =
  | 'villager'
  | 'stray_dog'
  | 'thrower'
  | 'weaponized_villager'
  | 'watchman';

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

    let moveX = 0;
    let moveZ = 0;
    let strikeEvent: VillagerStrikeEvent | null = null;

    if (this.state === 'windup') {
      this.windupRemaining -= fixedDt;
      this.moving = false;
      if (this.windupRemaining <= 0) {
        this.state = 'recover';
        this.attackCooldownRemaining = this.stats.attackCooldownSeconds;
        if (this.stats.projectileSpeed && this.stats.projectileGravity) {
          if (playerAlive && distToPlayer <= this.stats.attackRange + 3.0) {
            const origin: Vec3 = { x: this.posX, y: 1.35, z: this.posZ };
            const targetY = playerPos.y + 0.9;
            const horizDist = Math.max(0.5, distToPlayer);
            const flightTime = Math.max(0.25, Math.min(1.6, horizDist / this.stats.projectileSpeed));
            const vx = dxToPlayer / flightTime;
            const vz = dzToPlayer / flightTime;
            const vy = (targetY - origin.y + 0.5 * this.stats.projectileGravity * flightTime * flightTime) / flightTime;
            const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback);
            strikeEvent = {
              damage: this.stats.damage,
              knockbackX: kb.x,
              knockbackZ: kb.z,
              projectile: {
                origin,
                velocity: { x: vx, y: vy, z: vz },
                gravity: this.stats.projectileGravity,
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
      const isRanged = Boolean(this.stats.projectileSpeed && this.stats.projectileGravity);
      const preferredRange = this.stats.preferredRange ?? this.stats.attackRange * 0.8;
      if (distToPlayer <= this.stats.attackRange && this.attackCooldownRemaining <= 0) {
        this.state = 'windup';
        this.windupRemaining = this.stats.attackWindupSeconds;
        this.moving = false;
      } else if (isRanged && distToPlayer < preferredRange * 0.65) {
        // Thrower backs up slightly to keep midrange spacing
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
    } else {
      this.moving = false;
    }

    const desiredDx = moveX * this.stats.moveSpeed * fixedDt + this.knockbackVx * fixedDt;
    const desiredDz = moveZ * this.stats.moveSpeed * fixedDt + this.knockbackVz * fixedDt;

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
  skinMat: THREE.MeshStandardMaterial;
  pantsMat: THREE.MeshStandardMaterial;
  hairMat: THREE.MeshStandardMaterial;
  woodMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  shieldMat: THREE.MeshStandardMaterial;
  rockMat: THREE.MeshStandardMaterial;
  hpBgMat: THREE.MeshBasicMaterial;
  hpFillMat: THREE.MeshBasicMaterial;
  hpEliteFillMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export function createVillagerSharedAssets(): VillagerSharedAssets {
  const legGeo = new THREE.BoxGeometry(0.2, 0.62, 0.2);
  const torsoGeo = new THREE.BoxGeometry(0.56, 0.64, 0.34);
  const armGeo = new THREE.BoxGeometry(0.16, 0.5, 0.16);
  const headGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
  const hairGeo = new THREE.BoxGeometry(0.45, 0.14, 0.45);
  const hpBgGeo = new THREE.PlaneGeometry(0.95, 0.12);
  const hpFillGeo = new THREE.PlaneGeometry(0.89, 0.08);
  const stickGeo = new THREE.BoxGeometry(0.1, 0.1, 0.85);
  const bladeGeo = new THREE.BoxGeometry(0.06, 0.12, 0.92);
  const shieldGeo = new THREE.BoxGeometry(0.66, 0.84, 0.1);
  const helmetGeo = new THREE.BoxGeometry(0.48, 0.18, 0.48);
  const dogBodyGeo = new THREE.BoxGeometry(0.4, 0.34, 0.78);
  const dogHeadGeo = new THREE.BoxGeometry(0.32, 0.28, 0.32);
  const dogSnoutGeo = new THREE.BoxGeometry(0.18, 0.14, 0.2);
  const dogLegGeo = new THREE.BoxGeometry(0.12, 0.34, 0.12);
  const dogTailGeo = new THREE.BoxGeometry(0.09, 0.09, 0.3);
  const rockGeo = new THREE.IcosahedronGeometry(0.18, 0);

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xdfb190,
    roughness: 0.82,
    flatShading: true,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: 0x3b3632,
    roughness: 0.88,
    flatShading: true,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x4d3423,
    roughness: 0.88,
    flatShading: true,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x7c502b,
    roughness: 0.84,
    flatShading: true,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xbac3ce,
    metalness: 0.82,
    roughness: 0.28,
    flatShading: true,
  });
  const shieldMat = new THREE.MeshStandardMaterial({
    color: 0x2f4359,
    metalness: 0.52,
    roughness: 0.45,
    flatShading: true,
  });
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x7a7672,
    roughness: 0.9,
    flatShading: true,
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
    skinMat,
    pantsMat,
    hairMat,
    woodMat,
    metalMat,
    shieldMat,
    rockMat,
    hpBgMat,
    hpFillMat,
    hpEliteFillMat,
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
      skinMat.dispose();
      pantsMat.dispose();
      hairMat.dispose();
      woodMat.dispose();
      metalMat.dispose();
      shieldMat.dispose();
      rockMat.dispose();
      hpBgMat.dispose();
      hpFillMat.dispose();
      hpEliteFillMat.dispose();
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
  private readonly tunicMaterial: THREE.MeshStandardMaterial;

  private stridePhase = Math.random() * Math.PI * 2;
  private deathFall = 0;

  private readonly baseScale: number;

  public constructor(
    shared: VillagerSharedAssets,
    tunicHex: number,
    archetypeId: UrbanEnemyArchetypeId = 'villager',
    stage = 1,
  ) {
    this.root.name = `enemy-${archetypeId}`;
    this.root.add(this.bodyGroup);

    const isElite = archetypeId === 'weaponized_villager' || archetypeId === 'watchman';
    this.baseScale =
      archetypeId === 'watchman' ? 1.15 : archetypeId === 'weaponized_villager' ? 1.12 : 1.0;

    this.tunicMaterial = new THREE.MeshStandardMaterial({
      color:
        archetypeId === 'watchman'
          ? 0x33475c
          : archetypeId === 'weaponized_villager'
            ? 0x8f342c
            : archetypeId === 'stray_dog'
              ? 0x705239
              : archetypeId === 'thrower'
                ? 0x5c694a
                : tunicHex,
      roughness: archetypeId === 'watchman' ? 0.58 : 0.84,
      metalness: archetypeId === 'watchman' ? 0.35 : 0.04,
      emissive: 0x000000,
      emissiveIntensity: 0,
      flatShading: true,
    });

    if (archetypeId === 'stray_dog') {
      const body = new THREE.Mesh(shared.dogBodyGeo, this.tunicMaterial);
      body.position.set(0, 0.44, 0);
      body.castShadow = true;
      const head = new THREE.Mesh(shared.dogHeadGeo, this.tunicMaterial);
      head.position.set(0, 0.62, 0.42);
      head.castShadow = true;
      const snout = new THREE.Mesh(shared.dogSnoutGeo, shared.pantsMat);
      snout.position.set(0, 0.56, 0.64);
      const tail = new THREE.Mesh(shared.dogTailGeo, this.tunicMaterial);
      tail.position.set(0, 0.54, -0.46);
      tail.rotation.x = 0.4;

      this.leftLegPivot.position.set(-0.14, 0.32, 0.24);
      const fl = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      fl.position.y = -0.17;
      this.leftLegPivot.add(fl);
      this.rightLegPivot.position.set(0.14, 0.32, 0.24);
      const fr = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      fr.position.y = -0.17;
      this.rightLegPivot.add(fr);
      this.leftArmPivot.position.set(-0.14, 0.32, -0.24);
      const bl = new THREE.Mesh(shared.dogLegGeo, this.tunicMaterial);
      bl.position.y = -0.17;
      this.leftArmPivot.add(bl);
      this.rightArmPivot.position.set(0.14, 0.32, -0.24);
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
      this.hpBarGroup.position.set(0, 1.25, 0);
      this.hpBarGroup.visible = false;
      const hpBg = new THREE.Mesh(shared.hpBgGeo, shared.hpBgMat);
      this.hpFillMesh = new THREE.Mesh(shared.hpFillGeo, shared.hpFillMat);
      this.hpFillMesh.position.z = 0.005;
      this.hpBarGroup.add(hpBg, this.hpFillMesh);
      this.root.add(this.hpBarGroup);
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

    const head = new THREE.Mesh(shared.headGeo, shared.skinMat);
    head.position.set(0, 1.48, 0);
    head.castShadow = true;
    head.receiveShadow = true;

    const hair = new THREE.Mesh(
      archetypeId === 'watchman' ? shared.helmetGeo : shared.hairGeo,
      archetypeId === 'watchman' ? shared.metalMat : shared.hairMat,
    );
    hair.position.set(0, 1.69, 0);
    hair.castShadow = true;

    if (archetypeId === 'weaponized_villager') {
      const useBlade = stage >= 6;
      const weaponMesh = new THREE.Mesh(
        useBlade ? shared.bladeGeo : shared.stickGeo,
        useBlade ? shared.metalMat : shared.woodMat,
      );
      weaponMesh.position.set(0, -0.38, 0.42);
      weaponMesh.castShadow = true;
      this.rightArmPivot.add(weaponMesh);
    } else if (archetypeId === 'watchman') {
      const shield = new THREE.Mesh(shared.shieldGeo, shared.shieldMat);
      shield.position.set(0.24, -0.18, 0.36);
      shield.castShadow = true;
      this.leftArmPivot.add(shield);
    } else if (archetypeId === 'thrower') {
      const heldRock = new THREE.Mesh(shared.rockGeo, shared.rockMat);
      heldRock.position.set(0, -0.4, 0.16);
      heldRock.castShadow = true;
      this.rightArmPivot.add(heldRock);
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
      this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-10 * deltaSeconds));
      this.bodyGroup.rotation.x = this.deathFall;
      this.bodyGroup.position.y = Math.max(0.18, 0.28 * (1 - this.deathFall / (Math.PI / 2)));
      const fadeScale = Math.max(0, 1 - Math.max(0, controller.getDeathTimer() - 0.8) / 0.5);
      this.root.scale.setScalar(Math.max(0.01, fadeScale));
      this.root.visible = controller.getDeathTimer() < 1.3;
    } else {
      this.root.visible = true;
      this.root.scale.setScalar(1);
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = 0;

      if (state === 'windup') {
        this.leftArmPivot.rotation.x += (-2.2 - this.leftArmPivot.rotation.x) * blend;
        this.rightArmPivot.rotation.x += (-2.2 - this.rightArmPivot.rotation.x) * blend;
      } else if (state === 'recover') {
        this.leftArmPivot.rotation.x += (-0.8 - this.leftArmPivot.rotation.x) * blend;
        this.rightArmPivot.rotation.x += (-0.8 - this.rightArmPivot.rotation.x) * blend;
      } else if (controller.isMoving()) {
        this.stridePhase += deltaSeconds * 9.5;
        const swing = Math.sin(this.stridePhase) * 0.55;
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
      this.tunicMaterial.emissive.setHex(0xffffff);
      this.tunicMaterial.emissiveIntensity = 0.9;
    } else if (state === 'windup') {
      this.tunicMaterial.emissive.setHex(0xff5a3d);
      this.tunicMaterial.emissiveIntensity = 0.55;
    } else {
      this.tunicMaterial.emissive.setHex(0x000000);
      this.tunicMaterial.emissiveIntensity = 0;
    }
  }

  public dispose(): void {
    this.tunicMaterial.dispose();
  }
}
