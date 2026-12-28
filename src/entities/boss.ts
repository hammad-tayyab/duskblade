import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds } from '../data';
import {
  applyDamage,
  computeKnockback,
  createHealth,
  tickHealthTimers,
  type DamageResult,
  type HealthState,
} from '../systems/combat';
import type { PhysicsWorld, Vec3 } from '../systems/physics';

export interface IronGolemStats {
  maxHp: number;
  moveSpeed: number;
  damage: number;
  attackRange: number;
  attackWindupSeconds: number;
  attackCooldownSeconds: number;
  knockback: number;
  colliderRadius: number;
  colliderHalfHeight: number;
  slamDamage: number;
  slamRadius: number;
  slamWindupSeconds: number;
  slamRecoverSeconds: number;
  slamCooldownSeconds: number;
  slamJumpClearanceY: number;
}

export type IronGolemState = 'chase' | 'swipe_windup' | 'slam_windup' | 'recover' | 'dead';

export interface IronGolemAttackEvent {
  type: 'swipe' | 'slam';
  origin: Vec3;
  radius: number;
  damage: number;
  hitPlayer: boolean;
  knockbackX: number;
  knockbackZ: number;
}

const CHARACTER_OFFSET = 0.02;
const KNOCKBACK_DAMPING = 10;
const TURN_RATE = 5.5;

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

export class IronGolemController {
  private readonly physics: PhysicsWorld;
  private readonly stats: IronGolemStats;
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
  private state: IronGolemState = 'chase';
  private windupRemaining = 0;
  private recoverRemaining = 0;
  private attackCooldownRemaining = 0;
  private slamCooldownRemaining = 2.2;
  private knockbackVx = 0;
  private knockbackVz = 0;
  private hitFlashRemaining = 0;
  private moving = false;
  private deathTimer = 0;
  private disposed = false;

  public constructor(
    physics: PhysicsWorld,
    stats: IronGolemStats,
    arenaBounds: ArenaBounds,
    spawn: { x: number; z: number },
  ) {
    this.physics = physics;
    this.stats = stats;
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
  ): IronGolemAttackEvent | null {
    if (this.disposed) {
      return null;
    }

    tickHealthTimers(this.health, fixedDt);
    this.hitFlashRemaining = Math.max(0, this.hitFlashRemaining - fixedDt);
    this.attackCooldownRemaining = Math.max(0, this.attackCooldownRemaining - fixedDt);
    this.slamCooldownRemaining = Math.max(0, this.slamCooldownRemaining - fixedDt);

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
    let event: IronGolemAttackEvent | null = null;

    if (this.state === 'slam_windup') {
      this.windupRemaining -= fixedDt;
      this.moving = false;
      if (this.windupRemaining <= 0) {
        this.state = 'recover';
        this.recoverRemaining = this.stats.slamRecoverSeconds;
        this.slamCooldownRemaining = this.stats.slamCooldownSeconds;
        this.attackCooldownRemaining = Math.max(this.attackCooldownRemaining, 1.0);
        const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback * 1.25);
        const hitPlayer =
          playerAlive &&
          distToPlayer <= this.stats.slamRadius &&
          playerPos.y < this.stats.slamJumpClearanceY;
        event = {
          type: 'slam',
          origin: this.getPosition(),
          radius: this.stats.slamRadius,
          damage: this.stats.slamDamage,
          hitPlayer,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
    } else if (this.state === 'swipe_windup') {
      this.windupRemaining -= fixedDt;
      this.moving = false;
      if (this.windupRemaining <= 0) {
        this.state = 'recover';
        this.recoverRemaining = 0.55;
        this.attackCooldownRemaining = this.stats.attackCooldownSeconds;
        const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback);
        const hitPlayer = playerAlive && distToPlayer <= this.stats.attackRange + 0.65;
        event = {
          type: 'swipe',
          origin: this.getPosition(),
          radius: this.stats.attackRange,
          damage: this.stats.damage,
          hitPlayer,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
    } else if (this.state === 'recover') {
      this.recoverRemaining -= fixedDt;
      this.moving = false;
      if (this.recoverRemaining <= 0) {
        this.state = 'chase';
      }
    } else if (playerAlive) {
      if (distToPlayer <= this.stats.slamRadius * 0.85 && this.slamCooldownRemaining <= 0) {
        this.state = 'slam_windup';
        this.windupRemaining = this.stats.slamWindupSeconds;
        this.moving = false;
      } else if (distToPlayer <= this.stats.attackRange && this.attackCooldownRemaining <= 0) {
        this.state = 'swipe_windup';
        this.windupRemaining = this.stats.attackWindupSeconds;
        this.moving = false;
      } else if (distToPlayer > this.stats.attackRange * 0.85) {
        moveX = dirX;
        moveZ = dirZ;
        this.moving = true;
      }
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

    if (playerAlive && distToPlayer > 0.05 && this.state !== 'slam_windup') {
      const targetYaw = Math.atan2(dirX, dirZ);
      const blend = 1 - Math.exp(-TURN_RATE * fixedDt);
      this.facingYaw += wrapAngleDelta(targetYaw - this.facingYaw) * blend;
    }

    return event;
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
      // Heavy iron body resists most knockback
      this.knockbackVx = knockbackX * 0.22;
      this.knockbackVz = knockbackZ * 0.22;
    }
    if (result.died) {
      this.state = 'dead';
      this.moving = false;
      this.releasePhysics();
    }
    return result;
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

  public getState(): IronGolemState {
    return this.state;
  }

  public getSlamRadius(): number {
    return this.stats.slamRadius;
  }

  public getSlamWindupProgress(): number {
    if (this.state !== 'slam_windup' || this.stats.slamWindupSeconds <= 0) {
      return 0;
    }
    return clamp(1 - this.windupRemaining / this.stats.slamWindupSeconds, 0, 1);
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

export class IronGolemVisual {
  public readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly armorMat: THREE.MeshStandardMaterial;
  private readonly coreMat: THREE.MeshStandardMaterial;
  private readonly telegraphGroup = new THREE.Group();
  private readonly telegraphOuterMat: THREE.MeshBasicMaterial;
  private readonly telegraphFillMesh: THREE.Mesh;
  private readonly telegraphFillMat: THREE.MeshBasicMaterial;
  private readonly shockwaveMesh: THREE.Mesh;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private stridePhase = 0;
  private deathFall = 0;
  private shockwaveAge = -1;
  private readonly shockwaveLife = 0.45;
  private readonly slamRadius: number;

  public constructor(slamRadius: number) {
    this.slamRadius = slamRadius;
    this.root.name = 'iron-golem-root';
    this.root.add(this.bodyGroup);

    this.armorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b525c,
        metalness: 0.78,
        roughness: 0.34,
        envMapIntensity: 1.6,
        emissive: 0x000000,
        emissiveIntensity: 0,
        flatShading: true,
      }),
    );
    const darkJointMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x26292e,
        metalness: 0.5,
        roughness: 0.6,
        flatShading: true,
      }),
    );
    // Keep core emissive below bloom threshold (1.25) so only street lamps bloom
    this.coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffb347,
        emissive: 0xff7b1c,
        emissiveIntensity: 0.95,
        roughness: 0.25,
        flatShading: true,
      }),
    );

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 1.05, 0.46));
    this.leftLegPivot.position.set(-0.42, 1.05, 0);
    const lLeg = new THREE.Mesh(legGeo, this.armorMat);
    lLeg.position.y = -0.525;
    lLeg.castShadow = true;
    this.leftLegPivot.add(lLeg);

    this.rightLegPivot.position.set(0.42, 1.05, 0);
    const rLeg = new THREE.Mesh(legGeo, this.armorMat);
    rLeg.position.y = -0.525;
    rLeg.castShadow = true;
    this.rightLegPivot.add(rLeg);

    const pelvis = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.18, 0.42, 0.72)), darkJointMat);
    pelvis.position.set(0, 1.16, 0);
    pelvis.castShadow = true;

    const torso = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.62, 1.18, 0.94)), this.armorMat);
    torso.position.set(0, 1.88, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;

    const core = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.28, 0)), this.coreMat);
    core.position.set(0, 1.9, 0.46);

    const head = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.68, 0.56, 0.62)), this.armorMat);
    head.position.set(0, 2.74, 0.08);
    head.castShadow = true;

    const visor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.52, 0.14, 0.08)), this.coreMat);
    visor.position.set(0, 2.78, 0.39);

    const pauldronGeo = this.trackGeo(new THREE.BoxGeometry(0.66, 0.52, 0.88));
    const lPauldron = new THREE.Mesh(pauldronGeo, darkJointMat);
    lPauldron.position.set(-1.05, 2.36, 0);
    lPauldron.castShadow = true;
    const rPauldron = new THREE.Mesh(pauldronGeo, darkJointMat);
    rPauldron.position.set(1.05, 2.36, 0);
    rPauldron.castShadow = true;

    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 1.32, 0.44));
    const fistGeo = this.trackGeo(new THREE.BoxGeometry(0.54, 0.48, 0.54));

    this.leftArmPivot.position.set(-1.06, 2.22, 0);
    const lArm = new THREE.Mesh(armGeo, this.armorMat);
    lArm.position.y = -0.62;
    lArm.castShadow = true;
    const lFist = new THREE.Mesh(fistGeo, darkJointMat);
    lFist.position.y = -1.32;
    lFist.castShadow = true;
    this.leftArmPivot.add(lArm, lFist);

    this.rightArmPivot.position.set(1.06, 2.22, 0);
    const rArm = new THREE.Mesh(armGeo, this.armorMat);
    rArm.position.y = -0.62;
    rArm.castShadow = true;
    const rFist = new THREE.Mesh(fistGeo, darkJointMat);
    rFist.position.y = -1.32;
    rFist.castShadow = true;
    this.rightArmPivot.add(rArm, rFist);

    this.bodyGroup.add(
      this.leftLegPivot,
      this.rightLegPivot,
      pelvis,
      torso,
      core,
      head,
      visor,
      lPauldron,
      rPauldron,
      this.leftArmPivot,
      this.rightArmPivot,
    );

    // Slam ground telegraph (outer boundary ring + expanding progress disc)
    const outerGeo = this.trackGeo(new THREE.RingGeometry(slamRadius - 0.22, slamRadius, 40));
    outerGeo.rotateX(-Math.PI / 2);
    this.telegraphOuterMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff6b3d,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const outerRing = new THREE.Mesh(outerGeo, this.telegraphOuterMat);

    const fillGeo = this.trackGeo(new THREE.CircleGeometry(slamRadius, 40));
    fillGeo.rotateX(-Math.PI / 2);
    this.telegraphFillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff5a2e,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.telegraphFillMesh = new THREE.Mesh(fillGeo, this.telegraphFillMat);
    this.telegraphFillMesh.position.y = 0.01;
    this.telegraphGroup.add(outerRing, this.telegraphFillMesh);
    this.telegraphGroup.position.y = 0.05;
    this.telegraphGroup.visible = false;
    this.root.add(this.telegraphGroup);

    // Expanding shockwave ring triggered on slam impact
    const waveGeo = this.trackGeo(new THREE.RingGeometry(0.75, 1.0, 40));
    waveGeo.rotateX(-Math.PI / 2);
    this.shockwaveMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffb35c,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.shockwaveMesh = new THREE.Mesh(waveGeo, this.shockwaveMat);
    this.shockwaveMesh.position.y = 0.14;
    this.shockwaveMesh.visible = false;
    this.root.add(this.shockwaveMesh);
  }

  public triggerShockwave(): void {
    this.shockwaveAge = 0;
    this.shockwaveMesh.visible = true;
    this.shockwaveMesh.scale.setScalar(0.5);
    this.shockwaveMat.opacity = 0.9;
  }

  public sync(controller: IronGolemController, deltaSeconds: number): void {
    const pos = controller.getPosition();
    this.root.position.set(pos.x, pos.y, pos.z);
    this.bodyGroup.rotation.y = controller.getFacingYaw();

    const state = controller.getState();
    const blend = 1 - Math.exp(-9 * deltaSeconds);

    if (state === 'dead') {
      this.telegraphGroup.visible = false;
      this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-7 * deltaSeconds));
      this.bodyGroup.rotation.x = this.deathFall;
      this.bodyGroup.position.y = Math.max(0.28, 0.45 * (1 - this.deathFall / (Math.PI / 2)));
      const fadeScale = Math.max(0, 1 - Math.max(0, controller.getDeathTimer() - 0.9) / 0.6);
      this.root.scale.setScalar(Math.max(0.01, fadeScale));
      this.root.visible = controller.getDeathTimer() < 1.5;
    } else {
      this.root.visible = true;
      this.root.scale.setScalar(1);
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = 0;

      if (state === 'slam_windup') {
        const p = controller.getSlamWindupProgress();
        this.telegraphGroup.visible = true;
        this.telegraphFillMesh.scale.setScalar(Math.max(0.05, p));
        this.telegraphOuterMat.opacity = 0.55 + Math.sin(p * Math.PI * 6) * 0.25;
        this.leftArmPivot.rotation.x += (-2.85 - this.leftArmPivot.rotation.x) * blend;
        this.rightArmPivot.rotation.x += (-2.85 - this.rightArmPivot.rotation.x) * blend;
        this.bodyGroup.position.y = p * 0.28;
      } else {
        this.telegraphGroup.visible = false;
        if (state === 'swipe_windup') {
          this.rightArmPivot.rotation.x += (-2.3 - this.rightArmPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (-0.4 - this.leftArmPivot.rotation.x) * blend;
        } else if (state === 'recover') {
          this.leftArmPivot.rotation.x += (0.35 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (0.35 - this.rightArmPivot.rotation.x) * blend;
        } else if (controller.isMoving()) {
          this.stridePhase += deltaSeconds * 5.2;
          const swing = Math.sin(this.stridePhase) * 0.42;
          this.leftLegPivot.rotation.x += (swing - this.leftLegPivot.rotation.x) * blend;
          this.rightLegPivot.rotation.x += (-swing - this.rightLegPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (-swing * 0.65 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (swing * 0.65 - this.rightArmPivot.rotation.x) * blend;
        } else {
          this.leftLegPivot.rotation.x += (0 - this.leftLegPivot.rotation.x) * blend;
          this.rightLegPivot.rotation.x += (0 - this.rightLegPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (0 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (0 - this.rightArmPivot.rotation.x) * blend;
        }
      }
    }

    if (controller.isHitFlashing()) {
      this.armorMat.emissive.setHex(0xffffff);
      this.armorMat.emissiveIntensity = 0.85;
    } else if (state === 'slam_windup') {
      this.armorMat.emissive.setHex(0xff5a2e);
      this.armorMat.emissiveIntensity = 0.42;
    } else {
      this.armorMat.emissive.setHex(0x000000);
      this.armorMat.emissiveIntensity = 0;
    }

    if (this.shockwaveAge >= 0) {
      this.shockwaveAge += deltaSeconds;
      if (this.shockwaveAge >= this.shockwaveLife) {
        this.shockwaveAge = -1;
        this.shockwaveMesh.visible = false;
      } else {
        const t = this.shockwaveAge / this.shockwaveLife;
        const ease = 1 - (1 - t) * (1 - t);
        this.shockwaveMesh.scale.setScalar(Math.max(0.5, this.slamRadius * ease * 1.05));
        this.shockwaveMat.opacity = 0.9 * (1 - t);
      }
    }
  }

  public dispose(): void {
    for (const g of this.geometries) {
      g.dispose();
    }
    this.geometries.length = 0;
    for (const m of this.materials) {
      m.dispose();
    }
    this.materials.length = 0;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }
}
