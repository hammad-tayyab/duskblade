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
import {
  applyCartoonOutlines,
  createFacetedPauldronGeometry,
  createFacetedRockGeometry,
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
} from '../render/quaternius-assets';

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

  private readonly glbMixer: THREE.AnimationMixer | null = null;
  private readonly glbActions = new Map<string, THREE.AnimationAction>();
  private readonly glbMaterials: THREE.MeshStandardMaterial[] = [];
  private activeGlbAction: string | null = null;

  private stridePhase = 0;
  private deathFall = 0;
  private shockwaveAge = -1;
  private readonly shockwaveLife = 0.45;
  private readonly slamRadius: number;

  public constructor(slamRadius: number, quaternius?: QuaterniusAssetRegistry | null) {
    this.slamRadius = slamRadius;
    this.root.name = 'iron-golem-root';
    this.root.add(this.bodyGroup);

    this.armorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b525c,
        metalness: 0.84,
        roughness: 0.28,
        envMapIntensity: 1.85,
        emissive: 0x000000,
        emissiveIntensity: 0,
      }),
    );
    const darkJointMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x26292e,
        metalness: 0.62,
        roughness: 0.48,
      }),
    );
    // Luminous molten core catches bloom softly
    this.coreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffc05e,
        emissive: 0xff8224,
        emissiveIntensity: 1.55,
        roughness: 0.2,
      }),
    );

    const golemInst = quaternius?.instantiateCharacter('q-boss-iron-golem', 3.4) ?? null;
    if (golemInst) {
      this.bodyGroup.add(golemInst.group);
      this.glbMaterials.push(...golemInst.materials);
      for (const m of golemInst.materials) {
        this.trackMat(m);
      }
      const mixer = new THREE.AnimationMixer(golemInst.model);
      this.glbMixer = mixer;
      for (const clip of golemInst.animations) {
        this.glbActions.set(clip.name, mixer.clipAction(clip));
      }
      this.playGlbAction('Idle', { loop: true, fade: 0 });
    } else {
      const legGeo = this.trackGeo(createTaperedLimbGeometry(0.25, 0.19, 1.06, 16));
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

      const pelvis = new THREE.Mesh(
        this.trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.56, 0.48, 0.42, 7))),
        darkJointMat,
      );
      pelvis.position.set(0, 1.16, 0);
      pelvis.scale.set(1.08, 1, 0.72);
      pelvis.castShadow = true;

      const torso = new THREE.Mesh(
        this.trackGeo(createTaperedTorsoGeometry(0.88, 0.56, 1.22, 0.76, 7)),
        this.armorMat,
      );
      torso.position.set(0, 1.88, 0);
      torso.castShadow = true;
      torso.receiveShadow = true;

      const core = new THREE.Mesh(
        this.trackGeo(toFlatFaceted(new THREE.OctahedronGeometry(0.3, 0))),
        this.coreMat,
      );
      core.position.set(0, 1.92, 0.54);

      const head = new THREE.Mesh(
        this.trackGeo(createSculptedHeadGeometry(0.36)),
        this.armorMat,
      );
      head.position.set(0, 2.74, 0.08);
      head.castShadow = true;

      const visor = new THREE.Mesh(
        this.trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.29, 0.29, 0.12, 7))),
        this.coreMat,
      );
      visor.position.set(0, 2.78, 0.16);
      visor.scale.set(1.0, 1.0, 0.85);
      const browRidge = new THREE.Mesh(
        this.trackGeo(createFacetedPauldronGeometry(0.32)),
        darkJointMat,
      );
      browRidge.position.set(0, 2.94, 0.14);
      browRidge.scale.set(1.1, 0.45, 0.9);
      this.bodyGroup.add(browRidge);

      const pauldronGeo = this.trackGeo(createFacetedPauldronGeometry(0.44));
      const lPauldron = new THREE.Mesh(pauldronGeo, darkJointMat);
      lPauldron.position.set(-1.02, 2.36, 0);
      lPauldron.rotation.z = 0.2;
      lPauldron.castShadow = true;
      const rPauldron = new THREE.Mesh(pauldronGeo, darkJointMat);
      rPauldron.position.set(1.02, 2.36, 0);
      rPauldron.rotation.z = -0.2;
      rPauldron.castShadow = true;

      const armGeo = this.trackGeo(createTaperedLimbGeometry(0.24, 0.19, 1.32, 6));
      const fistGeo = this.trackGeo(createFacetedRockGeometry(0.32, 0, 12, 0.95));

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
      const golemOutline = applyCartoonOutlines(this.bodyGroup, {
        thickness: 0.036,
        colorHex: 0x140f0c,
        minRadius: 0.14,
      });
      if (golemOutline) {
        this.trackMat(golemOutline);
      }
    }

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
      if (this.glbMixer && this.glbActions.has('Death')) {
        this.playGlbAction('Death', { loop: false, timeScale: 1.1, fade: 0.12 });
        this.glbMixer.update(deltaSeconds);
        this.bodyGroup.rotation.x = 0;
        this.bodyGroup.position.y = 0;
      } else {
        this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-7 * deltaSeconds));
        this.bodyGroup.rotation.x = this.deathFall;
        this.bodyGroup.position.y = Math.max(0.28, 0.45 * (1 - this.deathFall / (Math.PI / 2)));
      }
      const fadeScale = Math.max(0, 1 - Math.max(0, controller.getDeathTimer() - 0.9) / 0.6);
      this.root.scale.setScalar(Math.max(0.01, fadeScale));
      this.root.visible = controller.getDeathTimer() < 1.5;
    } else {
      this.root.visible = true;
      this.root.scale.setScalar(1);
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = 0;

      if (this.glbMixer) {
        if (state === 'slam_windup') {
          const p = controller.getSlamWindupProgress();
          this.telegraphGroup.visible = true;
          this.telegraphFillMesh.scale.setScalar(Math.max(0.05, p));
          this.telegraphOuterMat.opacity = 0.55 + Math.sin(p * Math.PI * 6) * 0.25;
          this.bodyGroup.position.y = Math.sin(p * Math.PI) * 0.45;
          this.playGlbAction('Jump', { loop: true, timeScale: 1.15, fade: 0.1 });
        } else {
          this.telegraphGroup.visible = false;
          if (state === 'swipe_windup') {
            this.playGlbAction('Punch', { loop: true, timeScale: 1.4, fade: 0.08 });
          } else if (state === 'recover') {
            this.playGlbAction('Idle', { loop: true, timeScale: 0.85, fade: 0.14 });
          } else if (controller.isMoving()) {
            this.playGlbAction('Walk', { loop: true, timeScale: 1.25, fade: 0.12 });
          } else {
            this.playGlbAction('Idle', { loop: true, timeScale: 1.0, fade: 0.14 });
          }
        }
        this.glbMixer.update(deltaSeconds);
      } else if (state === 'slam_windup') {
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

    if (this.glbMaterials.length > 0) {
      if (controller.isHitFlashing()) {
        setMaterialsEmissive(this.glbMaterials, 0xffffff, 0.85);
      } else if (state === 'slam_windup') {
        setMaterialsEmissive(this.glbMaterials, 0xff5a2e, 0.48);
      } else {
        setMaterialsEmissive(this.glbMaterials, 0x000000, 0);
      }
    } else if (controller.isHitFlashing()) {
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

export interface ButcherStats {
  maxHp: number;
  moveSpeed: number;
  damage: number;
  attackRange: number;
  attackWindupSeconds: number;
  attackCooldownSeconds: number;
  knockback: number;
  colliderRadius: number;
  colliderHalfHeight: number;
  chargeDamage: number;
  chargeSpeed: number;
  chargeWindupSeconds: number;
  chargeDurationSeconds: number;
  chargeCooldownSeconds: number;
  chargeRecoverSeconds: number;
  spinRadius: number;
  spinTickDamage: number;
  spinTickIntervalSeconds: number;
  spinWindupSeconds: number;
  spinDurationSeconds: number;
  spinCooldownSeconds: number;
  spinRecoverSeconds: number;
}

export type ButcherState =
  | 'chase'
  | 'swipe_windup'
  | 'charge_windup'
  | 'charging'
  | 'spin_windup'
  | 'spinning'
  | 'recover'
  | 'dead';

export interface ButcherAttackEvent {
  type: 'swipe' | 'charge' | 'spin';
  origin: Vec3;
  radius: number;
  damage: number;
  hitPlayer: boolean;
  knockbackX: number;
  knockbackZ: number;
}

export class ButcherController {
  private readonly physics: PhysicsWorld;
  private readonly stats: ButcherStats;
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
  private state: ButcherState = 'chase';
  private phaseRemaining = 0;
  private attackCooldownRemaining = 0;
  private chargeCooldownRemaining = 2.0;
  private spinCooldownRemaining = 3.5;
  private chargeDirX = 0;
  private chargeDirZ = 1;
  private chargeHitDealt = false;
  private spinTickRemaining = 0;
  private knockbackVx = 0;
  private knockbackVz = 0;
  private hitFlashRemaining = 0;
  private moving = false;
  private deathTimer = 0;
  private disposed = false;

  public constructor(
    physics: PhysicsWorld,
    stats: ButcherStats,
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
  ): ButcherAttackEvent | null {
    if (this.disposed) {
      return null;
    }

    tickHealthTimers(this.health, fixedDt);
    this.hitFlashRemaining = Math.max(0, this.hitFlashRemaining - fixedDt);
    this.attackCooldownRemaining = Math.max(0, this.attackCooldownRemaining - fixedDt);
    this.chargeCooldownRemaining = Math.max(0, this.chargeCooldownRemaining - fixedDt);
    this.spinCooldownRemaining = Math.max(0, this.spinCooldownRemaining - fixedDt);

    if (!this.health.alive) {
      this.deathTimer += fixedDt;
      this.moving = false;
      return null;
    }

    const kbDecay = Math.exp(-KNOCKBACK_DAMPING * fixedDt);
    this.knockbackVx *= kbDecay;
    this.knockbackVz *= kbDecay;

    const dxToPlayer = playerPos.x - this.posX;
    const dzToPlayer = playerPos.z - this.posZ;
    const distToPlayer = Math.hypot(dxToPlayer, dzToPlayer);
    const dirX = distToPlayer > 1e-4 ? dxToPlayer / distToPlayer : 0;
    const dirZ = distToPlayer > 1e-4 ? dzToPlayer / distToPlayer : 1;

    let moveX = 0;
    let moveZ = 0;
    let speed = this.stats.moveSpeed;
    let event: ButcherAttackEvent | null = null;

    if (this.state === 'charge_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      this.facingYaw = Math.atan2(this.chargeDirX, this.chargeDirZ);
      if (this.phaseRemaining <= 0) {
        this.state = 'charging';
        this.phaseRemaining = this.stats.chargeDurationSeconds;
        this.chargeHitDealt = false;
      }
    } else if (this.state === 'charging') {
      this.phaseRemaining -= fixedDt;
      moveX = this.chargeDirX;
      moveZ = this.chargeDirZ;
      speed = this.stats.chargeSpeed;
      this.moving = true;
      if (playerAlive && !this.chargeHitDealt && distToPlayer <= this.stats.colliderRadius + 1.05) {
        this.chargeHitDealt = true;
        const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback * 1.4);
        event = {
          type: 'charge',
          origin: this.getPosition(),
          radius: 1.65,
          damage: this.stats.chargeDamage,
          hitPlayer: true,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
      if (this.phaseRemaining <= 0) {
        this.state = 'recover';
        this.phaseRemaining = this.stats.chargeRecoverSeconds;
        this.chargeCooldownRemaining = this.stats.chargeCooldownSeconds;
      }
    } else if (this.state === 'spin_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      if (this.phaseRemaining <= 0) {
        this.state = 'spinning';
        this.phaseRemaining = this.stats.spinDurationSeconds;
        this.spinTickRemaining = 0;
      }
    } else if (this.state === 'spinning') {
      this.phaseRemaining -= fixedDt;
      this.spinTickRemaining -= fixedDt;
      this.facingYaw += fixedDt * 18;
      moveX = dirX;
      moveZ = dirZ;
      speed = this.stats.moveSpeed * 0.72;
      this.moving = true;
      if (this.spinTickRemaining <= 0) {
        this.spinTickRemaining = this.stats.spinTickIntervalSeconds;
        const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback * 0.85);
        event = {
          type: 'spin',
          origin: this.getPosition(),
          radius: this.stats.spinRadius,
          damage: this.stats.spinTickDamage,
          hitPlayer: playerAlive && distToPlayer <= this.stats.spinRadius,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
      if (this.phaseRemaining <= 0) {
        this.state = 'recover';
        this.phaseRemaining = this.stats.spinRecoverSeconds;
        this.spinCooldownRemaining = this.stats.spinCooldownSeconds;
      }
    } else if (this.state === 'swipe_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      if (this.phaseRemaining <= 0) {
        this.state = 'recover';
        this.phaseRemaining = 0.5;
        this.attackCooldownRemaining = this.stats.attackCooldownSeconds;
        const kb = computeKnockback(this.getPosition(), playerPos, this.stats.knockback);
        event = {
          type: 'swipe',
          origin: this.getPosition(),
          radius: this.stats.attackRange,
          damage: this.stats.damage,
          hitPlayer: playerAlive && distToPlayer <= this.stats.attackRange + 0.6,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
    } else if (this.state === 'recover') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      if (this.phaseRemaining <= 0) {
        this.state = 'chase';
      }
    } else if (playerAlive) {
      if (distToPlayer <= this.stats.spinRadius * 1.1 && this.spinCooldownRemaining <= 0) {
        this.state = 'spin_windup';
        this.phaseRemaining = this.stats.spinWindupSeconds;
      } else if (
        distToPlayer >= 4.5 &&
        distToPlayer <= 16.5 &&
        this.chargeCooldownRemaining <= 0
      ) {
        this.state = 'charge_windup';
        this.phaseRemaining = this.stats.chargeWindupSeconds;
        this.chargeDirX = dirX;
        this.chargeDirZ = dirZ;
      } else if (distToPlayer <= this.stats.attackRange && this.attackCooldownRemaining <= 0) {
        this.state = 'swipe_windup';
        this.phaseRemaining = this.stats.attackWindupSeconds;
      } else if (distToPlayer > this.stats.attackRange * 0.85) {
        moveX = dirX;
        moveZ = dirZ;
        this.moving = true;
      }
    }

    const desiredDx = moveX * speed * fixedDt + this.knockbackVx * fixedDt;
    const desiredDz = moveZ * speed * fixedDt + this.knockbackVz * fixedDt;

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

    if (
      playerAlive &&
      distToPlayer > 0.05 &&
      this.state !== 'charge_windup' &&
      this.state !== 'charging' &&
      this.state !== 'spinning'
    ) {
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
      this.knockbackVx = knockbackX * 0.28;
      this.knockbackVz = knockbackZ * 0.28;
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

  public getState(): ButcherState {
    return this.state;
  }

  public getChargeDirection(): { x: number; z: number } {
    return { x: this.chargeDirX, z: this.chargeDirZ };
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

export class ButcherVisual {
  public readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly apronMat: THREE.MeshStandardMaterial;
  private readonly chargeLaneMesh: THREE.Mesh;
  private readonly spinRingMesh: THREE.Mesh;
  private readonly spinRingMat: THREE.MeshBasicMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly rigAnimator: ProceduralRigAnimator | null = null;
  private readonly glbMaterials: THREE.MeshStandardMaterial[] = [];

  private stridePhase = 0;
  private deathFall = 0;

  public constructor(spinRadius: number, quaternius?: QuaterniusAssetRegistry | null) {
    this.root.name = 'butcher-root';
    this.root.add(this.bodyGroup);

    const skinMat = this.trackMat(
      applySkinSSS(new THREE.MeshStandardMaterial({ color: 0xd9a78b, roughness: 0.6 })),
    );
    const pantsMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2b2626, roughness: 0.84 }),
    );
    this.apronMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x912925,
        roughness: 0.72,
        emissive: 0x000000,
        emissiveIntensity: 0,
      }),
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd0d7e0,
        metalness: 0.9,
        roughness: 0.2,
      }),
    );

    const butcherInst = quaternius?.instantiateCharacter('q-boss-butcher', 2.8) ?? null;
    if (butcherInst && quaternius) {
      butcherInst.group.scale.set(1.2, 1.0, 1.15);
      this.bodyGroup.add(butcherInst.group);
      this.glbMaterials.push(...butcherInst.materials);
      for (const m of butcherInst.materials) {
        this.trackMat(m);
      }
      this.rigAnimator = new ProceduralRigAnimator(butcherInst.group, butcherInst.model);
      const axe = quaternius.instantiateStatic('q-butcher-axe', { targetHeight: 1.75 });
      if (axe) {
        attachPropToBone(butcherInst.group, butcherInst.model, 'Hand.R', axe, {
          offsetMeters: [0, -0.06, 0.1],
          eulerRad: [Math.PI / 2, 0, 0],
        });
      }
    } else {
      const legGeo = this.trackGeo(createTaperedLimbGeometry(0.2, 0.14, 0.92, 16));
      this.leftLegPivot.position.set(-0.3, 0.92, 0);
      const lLeg = new THREE.Mesh(legGeo, pantsMat);
      lLeg.position.y = -0.46;
      lLeg.castShadow = true;
      this.leftLegPivot.add(lLeg);

      this.rightLegPivot.position.set(0.3, 0.92, 0);
      const rLeg = new THREE.Mesh(legGeo, pantsMat);
      rLeg.position.y = -0.46;
      rLeg.castShadow = true;
      this.rightLegPivot.add(rLeg);

      const torso = new THREE.Mesh(
        this.trackGeo(createTaperedTorsoGeometry(0.66, 0.5, 1.16, 0.78, 7)),
        this.apronMat,
      );
      torso.position.set(0, 1.54, 0);
      torso.castShadow = true;

      const head = new THREE.Mesh(
        this.trackGeo(createSculptedHeadGeometry(0.31)),
        skinMat,
      );
      head.position.set(0, 2.38, 0);
      head.castShadow = true;

      const mask = new THREE.Mesh(
        this.trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.31, 0.28, 0.24, 7))),
        pantsMat,
      );
      mask.position.set(0, 2.26, 0.02);

      // Glaring Butcher eyes & angry brow ridge
      const bEyeMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xffd275 }));
      const bEyeGeo = this.trackGeo(toFlatFaceted(new THREE.OctahedronGeometry(0.055, 0)));
      const bBrowGeo = this.trackGeo(createTaperedLimbGeometry(0.024, 0.018, 0.16, 4));
      for (const ex of [-0.12, 0.12]) {
        const bEye = new THREE.Mesh(bEyeGeo, bEyeMat);
        bEye.position.set(ex, 2.45, 0.27);
        bEye.scale.set(1.1, 0.75, 0.5);
        const bBrow = new THREE.Mesh(bBrowGeo, pantsMat);
        bBrow.position.set(ex, 2.52, 0.28);
        bBrow.rotation.z = Math.PI / 2 + (ex < 0 ? -0.3 : 0.3);
        this.bodyGroup.add(bEye, bBrow);
      }

      const armGeo = this.trackGeo(createTaperedLimbGeometry(0.18, 0.13, 0.96, 6));
      this.leftArmPivot.position.set(-0.76, 1.94, 0);
      const lArm = new THREE.Mesh(armGeo, skinMat);
      lArm.position.y = -0.42;
      lArm.castShadow = true;
      this.leftArmPivot.add(lArm);

      this.rightArmPivot.position.set(0.76, 1.94, 0);
      const rArm = new THREE.Mesh(armGeo, skinMat);
      rArm.position.y = -0.42;
      rArm.castShadow = true;

      // Oversized faceted meat cleaver
      const cleaverHandle = new THREE.Mesh(
        this.trackGeo(createTaperedLimbGeometry(0.055, 0.065, 0.44, 6)),
        pantsMat,
      );
      cleaverHandle.rotation.x = Math.PI / 2;
      cleaverHandle.position.set(0, -0.78, 0.32);
      const cleaverBlade = new THREE.Mesh(
        this.trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.16, 0.26, 1.25, 4))),
        steelMat,
      );
      cleaverBlade.scale.set(0.24, 1, 1.2);
      cleaverBlade.rotation.x = Math.PI / 2;
      cleaverBlade.position.set(0, -0.72, 1.05);
      cleaverBlade.castShadow = true;
      this.rightArmPivot.add(rArm, cleaverHandle, cleaverBlade);

      this.bodyGroup.add(
        this.leftLegPivot,
        this.rightLegPivot,
        torso,
        head,
        mask,
        this.leftArmPivot,
        this.rightArmPivot,
      );
      const butcherOutline = applyCartoonOutlines(this.bodyGroup, {
        thickness: 0.034,
        colorHex: 0x140f0c,
        minRadius: 0.13,
      });
      if (butcherOutline) {
        this.trackMat(butcherOutline);
      }
    }

    // Charge lane telegraph along local +Z
    const laneGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 11.5));
    laneGeo.rotateX(-Math.PI / 2);
    laneGeo.translate(0, 0, 5.75);
    const laneMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff4f3d,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.chargeLaneMesh = new THREE.Mesh(laneGeo, laneMat);
    this.chargeLaneMesh.position.y = 0.06;
    this.chargeLaneMesh.visible = false;
    this.root.add(this.chargeLaneMesh);

    // Cleaver spin ring / slash disc
    const ringGeo = this.trackGeo(new THREE.RingGeometry(spinRadius - 0.55, spinRadius, 36));
    ringGeo.rotateX(-Math.PI / 2);
    this.spinRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff6b4a,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.spinRingMesh = new THREE.Mesh(ringGeo, this.spinRingMat);
    this.spinRingMesh.position.y = 0.12;
    this.spinRingMesh.visible = false;
    this.root.add(this.spinRingMesh);
  }

  public sync(controller: ButcherController, deltaSeconds: number): void {
    const pos = controller.getPosition();
    this.root.position.set(pos.x, pos.y, pos.z);
    this.bodyGroup.rotation.y = controller.getFacingYaw();

    const state = controller.getState();
    const blend = 1 - Math.exp(-10 * deltaSeconds);

    if (state === 'dead') {
      this.chargeLaneMesh.visible = false;
      this.spinRingMesh.visible = false;
      this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-8 * deltaSeconds));
      this.bodyGroup.rotation.x = this.deathFall;
      this.bodyGroup.position.y = Math.max(0.24, 0.42 * (1 - this.deathFall / (Math.PI / 2)));
      const fadeScale = Math.max(0, 1 - Math.max(0, controller.getDeathTimer() - 0.9) / 0.6);
      this.root.scale.setScalar(Math.max(0.01, fadeScale));
      this.root.visible = controller.getDeathTimer() < 1.5;
    } else {
      this.root.visible = true;
      this.root.scale.setScalar(1);
      this.bodyGroup.rotation.x = state === 'charging' ? 0.25 : 0;
      this.bodyGroup.position.y = 0;

      if (state === 'charge_windup') {
        const dir = controller.getChargeDirection();
        this.chargeLaneMesh.visible = true;
        this.chargeLaneMesh.rotation.y = Math.atan2(dir.x, dir.z);
      } else {
        this.chargeLaneMesh.visible = false;
      }

      if (state === 'spin_windup') {
        this.spinRingMesh.visible = true;
        this.spinRingMat.color.setHex(0xff5a3d);
        this.spinRingMat.opacity = 0.42;
        if (this.rigAnimator) {
          this.rigAnimator.setBoneRootEuler('UpperArm.R', -1.55, 0, 0.35);
          this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.4, 0, -1.1);
          this.rigAnimator.setBoneRootEuler('UpperLeg.L', 0, 0, 0);
          this.rigAnimator.setBoneRootEuler('UpperLeg.R', 0, 0, 0);
        } else {
          this.rightArmPivot.rotation.x += (-1.5 - this.rightArmPivot.rotation.x) * blend;
        }
      } else if (state === 'spinning') {
        this.spinRingMesh.visible = true;
        this.spinRingMat.color.setHex(0xffd27a);
        this.spinRingMat.opacity = 0.72;
        if (this.rigAnimator) {
          this.rigAnimator.setBoneRootEuler('UpperArm.R', -1.55, 0, 0.1);
          this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.5, 0, -0.9);
        } else {
          this.rightArmPivot.rotation.x = -1.55;
        }
      } else {
        this.spinRingMesh.visible = false;
        if (this.rigAnimator) {
          if (state === 'swipe_windup') {
            this.rigAnimator.setBoneRootEuler('UpperArm.R', -2.35, 0, 0.3);
            this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.5, 0, -1.0);
          } else if (controller.isMoving()) {
            this.stridePhase += deltaSeconds * (state === 'charging' ? 14 : 7.2);
            const swing = Math.sin(this.stridePhase) * 0.56;
            this.rigAnimator.setBoneRootEuler('UpperLeg.L', swing, 0, 0);
            this.rigAnimator.setBoneRootEuler('UpperLeg.R', -swing, 0, 0);
            this.rigAnimator.setBoneRootEuler('UpperArm.L', -swing * 0.65 - 0.15, 0, -1.15);
            this.rigAnimator.setBoneRootEuler('UpperArm.R', swing * 0.55 - 0.3, 0, 1.15);
          } else {
            this.rigAnimator.setBoneRootEuler('UpperLeg.L', 0, 0, 0);
            this.rigAnimator.setBoneRootEuler('UpperLeg.R', 0, 0, 0);
            this.rigAnimator.setBoneRootEuler('UpperArm.L', -0.15, 0, -1.15);
            this.rigAnimator.setBoneRootEuler('UpperArm.R', -0.35, 0, 1.15);
          }
        } else if (state === 'swipe_windup') {
          this.rightArmPivot.rotation.x += (-2.3 - this.rightArmPivot.rotation.x) * blend;
        } else if (controller.isMoving()) {
          this.stridePhase += deltaSeconds * (state === 'charging' ? 14 : 7.2);
          const swing = Math.sin(this.stridePhase) * 0.52;
          this.leftLegPivot.rotation.x += (swing - this.leftLegPivot.rotation.x) * blend;
          this.rightLegPivot.rotation.x += (-swing - this.rightLegPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (-swing * 0.65 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (swing * 0.55 - this.rightArmPivot.rotation.x) * blend;
        } else {
          this.leftLegPivot.rotation.x += (0 - this.leftLegPivot.rotation.x) * blend;
          this.rightLegPivot.rotation.x += (0 - this.rightLegPivot.rotation.x) * blend;
          this.leftArmPivot.rotation.x += (0 - this.leftArmPivot.rotation.x) * blend;
          this.rightArmPivot.rotation.x += (0 - this.rightArmPivot.rotation.x) * blend;
        }
      }
    }

    if (this.glbMaterials.length > 0) {
      if (controller.isHitFlashing()) {
        setMaterialsEmissive(this.glbMaterials, 0xffffff, 0.85);
      } else if (state === 'charge_windup' || state === 'spin_windup') {
        setMaterialsEmissive(this.glbMaterials, 0xff4a33, 0.48);
      } else {
        setMaterialsEmissive(this.glbMaterials, 0x000000, 0);
      }
    } else if (controller.isHitFlashing()) {
      this.apronMat.emissive.setHex(0xffffff);
      this.apronMat.emissiveIntensity = 0.85;
    } else if (state === 'charge_windup' || state === 'spin_windup') {
      this.apronMat.emissive.setHex(0xff4a33);
      this.apronMat.emissiveIntensity = 0.45;
    } else {
      this.apronMat.emissive.setHex(0x000000);
      this.apronMat.emissiveIntensity = 0;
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
