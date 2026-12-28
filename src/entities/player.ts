import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, PlayerRules } from '../data';
import type { PhysicsWorld, Vec3 } from '../systems/physics';

export interface PlayerInputFrame {
  moveX: number;
  moveZ: number;
  dashRequested: boolean;
  aimWorldX?: number;
  aimWorldZ?: number;
}

export interface PlayerControllerOptions {
  physics: PhysicsWorld;
  rules: PlayerRules;
  arenaBounds: ArenaBounds;
  spawn?: { x: number; z: number };
}

const BOUNDS_EPSILON = 1e-4;
const CHARACTER_OFFSET = 0.02;
const TURN_SMOOTH_RATE = 18;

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

export class PlayerController {
  private readonly physics: PhysicsWorld;
  private readonly rules: PlayerRules;
  private readonly arenaBounds: ArenaBounds;
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly centerY: number;
  private readonly maxBoundX: number;
  private readonly maxBoundZ: number;

  private posX: number;
  private posZ: number;
  private facingYaw = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  private dashTimeRemaining = 0;
  private invulnerabilityRemaining = 0;
  private dashCooldownRemaining = 0;
  private moving = false;
  private disposed = false;

  public constructor(options: PlayerControllerOptions) {
    this.physics = options.physics;
    this.rules = options.rules;
    this.arenaBounds = options.arenaBounds;
    this.centerY = options.rules.colliderHalfHeight + options.rules.colliderRadius;
    this.maxBoundX = options.arenaBounds.halfWidth - options.rules.colliderRadius;
    this.maxBoundZ = options.arenaBounds.halfDepth - options.rules.colliderRadius;

    const spawnX = clamp(options.spawn?.x ?? 0, -this.maxBoundX, this.maxBoundX);
    const spawnZ = clamp(options.spawn?.z ?? 0, -this.maxBoundZ, this.maxBoundZ);
    this.posX = spawnX;
    this.posZ = spawnZ;

    const handle = this.physics.addKinematicCapsule(
      options.rules.colliderHalfHeight,
      options.rules.colliderRadius,
      { x: spawnX, y: this.centerY, z: spawnZ },
    );
    this.body = handle.body;
    this.collider = handle.collider;
    this.controller = this.physics.createCharacterController(CHARACTER_OFFSET);
  }

  public updateFixed(fixedDt: number, input: PlayerInputFrame): void {
    if (this.disposed) {
      return;
    }

    this.dashCooldownRemaining = Math.max(0, this.dashCooldownRemaining - fixedDt);
    this.dashTimeRemaining = Math.max(0, this.dashTimeRemaining - fixedDt);
    this.invulnerabilityRemaining = Math.max(0, this.invulnerabilityRemaining - fixedDt);

    const rawLen = Math.hypot(input.moveX, input.moveZ);
    const moveX = rawLen > 1e-6 ? input.moveX / rawLen : 0;
    const moveZ = rawLen > 1e-6 ? input.moveZ / rawLen : 0;
    this.moving = rawLen > 1e-6;

    if (
      input.dashRequested &&
      this.dashCooldownRemaining <= 0 &&
      this.dashTimeRemaining <= 0
    ) {
      if (this.moving) {
        this.dashDirX = moveX;
        this.dashDirZ = moveZ;
      } else {
        this.dashDirX = Math.sin(this.facingYaw);
        this.dashDirZ = Math.cos(this.facingYaw);
      }
      this.dashTimeRemaining = this.rules.dashDurationSeconds;
      this.invulnerabilityRemaining = this.rules.dashInvulnerabilitySeconds;
      this.dashCooldownRemaining = this.rules.dashCooldownSeconds;
    }

    const isDashingNow = this.dashTimeRemaining > 0;
    const desiredDx = isDashingNow
      ? this.dashDirX * this.rules.dashSpeed * fixedDt
      : moveX * this.rules.moveSpeed * fixedDt;
    const desiredDz = isDashingNow
      ? this.dashDirZ * this.rules.dashSpeed * fixedDt
      : moveZ * this.rules.moveSpeed * fixedDt;

    this.controller.computeColliderMovement(this.collider, {
      x: desiredDx,
      y: 0,
      z: desiredDz,
    });
    const corrected = this.controller.computedMovement();

    const current = this.body.translation();
    const nextX = clamp(current.x + corrected.x, -this.maxBoundX, this.maxBoundX);
    const nextZ = clamp(current.z + corrected.z, -this.maxBoundZ, this.maxBoundZ);

    this.posX = nextX;
    this.posZ = nextZ;
    this.body.setNextKinematicTranslation({
      x: nextX,
      y: this.centerY,
      z: nextZ,
    });

    let targetYaw: number | null = null;
    if (input.aimWorldX !== undefined && input.aimWorldZ !== undefined) {
      const aimDx = input.aimWorldX - nextX;
      const aimDz = input.aimWorldZ - nextZ;
      if (Math.hypot(aimDx, aimDz) > 0.05) {
        targetYaw = Math.atan2(aimDx, aimDz);
      }
    }
    if (targetYaw === null && (isDashingNow || this.moving)) {
      targetYaw = isDashingNow
        ? Math.atan2(this.dashDirX, this.dashDirZ)
        : Math.atan2(moveX, moveZ);
    }
    if (targetYaw !== null) {
      const blend = 1 - Math.exp(-TURN_SMOOTH_RATE * fixedDt);
      this.facingYaw += wrapAngleDelta(targetYaw - this.facingYaw) * blend;
    }
  }

  public getPosition(): Vec3 {
    return { x: this.posX, y: 0, z: this.posZ };
  }

  public getFacingYaw(): number {
    return this.facingYaw;
  }

  public getArenaBounds(): ArenaBounds {
    return {
      halfWidth: this.arenaBounds.halfWidth,
      halfDepth: this.arenaBounds.halfDepth,
    };
  }

  public isDashing(): boolean {
    return this.dashTimeRemaining > 0;
  }

  public isInvulnerable(): boolean {
    return this.invulnerabilityRemaining > 0;
  }

  public isMoving(): boolean {
    return this.moving;
  }

  public getDashCooldownRemaining(): number {
    return this.dashCooldownRemaining;
  }

  public getDashCooldownProgress(): number {
    if (this.dashCooldownRemaining <= 0) {
      return 1;
    }
    return clamp(1 - this.dashCooldownRemaining / this.rules.dashCooldownSeconds, 0, 1);
  }

  public isInsideBounds(): boolean {
    return (
      this.posX >= -this.maxBoundX - BOUNDS_EPSILON &&
      this.posX <= this.maxBoundX + BOUNDS_EPSILON &&
      this.posZ >= -this.maxBoundZ - BOUNDS_EPSILON &&
      this.posZ <= this.maxBoundZ + BOUNDS_EPSILON
    );
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.physics.removeCharacterController(this.controller);
  }
}

export class PlayerVisual {
  public readonly root: THREE.Group;
  public readonly visualRoot: THREE.Group;

  private readonly leftLegPivot: THREE.Group;
  private readonly rightLegPivot: THREE.Group;
  private readonly leftArmPivot: THREE.Group;
  private readonly rightArmPivot: THREE.Group;
  private readonly dashRingMaterial: THREE.MeshBasicMaterial;
  private readonly dashRingMesh: THREE.Mesh;
  private readonly torsoMaterial: THREE.MeshStandardMaterial;
  private readonly visorMaterial: THREE.MeshStandardMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private stridePhase = 0;
  private dashLean = 0;

  public constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player-root';

    this.visualRoot = new THREE.Group();
    this.visualRoot.name = 'player-visual-root';
    this.root.add(this.visualRoot);

    const skinMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xf1c29b,
        roughness: 0.72,
        metalness: 0.02,
        flatShading: true,
      }),
    );
    this.torsoMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x2e6f95,
        roughness: 0.65,
        metalness: 0.08,
        emissive: 0x000000,
        emissiveIntensity: 0,
        flatShading: true,
      }),
    );
    const pantsMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x3b424d,
        roughness: 0.8,
        metalness: 0.05,
        flatShading: true,
      }),
    );
    const leatherMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x6b4428,
        roughness: 0.78,
        metalness: 0.06,
        flatShading: true,
      }),
    );
    this.visorMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xe38b4f,
        roughness: 0.55,
        metalness: 0.1,
        emissive: 0x000000,
        emissiveIntensity: 0,
        flatShading: true,
      }),
    );

    // Legs pivoted at hip (y = 0.68)
    this.leftLegPivot = this.createLimb(
      -0.16,
      0.68,
      pantsMat,
      leatherMat,
      0.2,
      0.46,
      0.2,
      0.22,
      0.16,
      0.3,
    );
    this.rightLegPivot = this.createLimb(
      0.16,
      0.68,
      pantsMat,
      leatherMat,
      0.2,
      0.46,
      0.2,
      0.22,
      0.16,
      0.3,
    );
    this.visualRoot.add(this.leftLegPivot, this.rightLegPivot);

    // Torso & belt
    const torsoGeo = this.trackGeometry(new THREE.BoxGeometry(0.6, 0.68, 0.36));
    const torso = new THREE.Mesh(torsoGeo, this.torsoMaterial);
    torso.position.set(0, 1.0, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.visualRoot.add(torso);

    const beltGeo = this.trackGeometry(new THREE.BoxGeometry(0.64, 0.12, 0.4));
    const belt = new THREE.Mesh(beltGeo, leatherMat);
    belt.position.set(0, 0.72, 0);
    belt.castShadow = true;
    this.visualRoot.add(belt);

    // Backpack on -Z so front (+Z) reads unmistakably
    const packGeo = this.trackGeometry(new THREE.BoxGeometry(0.42, 0.44, 0.22));
    const pack = new THREE.Mesh(packGeo, leatherMat);
    pack.position.set(0, 1.02, -0.27);
    pack.castShadow = true;
    pack.receiveShadow = true;
    this.visualRoot.add(pack);

    // Arms pivoted at shoulder (y = 1.24)
    this.leftArmPivot = this.createArm(-0.41, 1.24, this.torsoMaterial, skinMat);
    this.rightArmPivot = this.createArm(0.41, 1.24, this.torsoMaterial, skinMat);
    this.visualRoot.add(this.leftArmPivot, this.rightArmPivot);

    // Head + forward-pointing cap/visor on +Z
    const headGeo = this.trackGeometry(new THREE.BoxGeometry(0.44, 0.44, 0.44));
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 1.56, 0);
    head.castShadow = true;
    head.receiveShadow = true;
    this.visualRoot.add(head);

    const capGeo = this.trackGeometry(new THREE.BoxGeometry(0.48, 0.16, 0.48));
    const cap = new THREE.Mesh(capGeo, this.visorMaterial);
    cap.position.set(0, 1.78, 0);
    cap.castShadow = true;
    this.visualRoot.add(cap);

    const brimGeo = this.trackGeometry(new THREE.BoxGeometry(0.44, 0.06, 0.24));
    const brim = new THREE.Mesh(brimGeo, this.visorMaterial);
    brim.position.set(0, 1.72, 0.3);
    brim.castShadow = true;
    this.visualRoot.add(brim);

    // Subtle diegetic dash-readiness ring beneath player's feet
    const ringGeo = this.trackGeometry(new THREE.RingGeometry(0.54, 0.66, 24));
    ringGeo.rotateX(-Math.PI / 2);
    this.dashRingMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xffcf70,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.dashRingMesh = new THREE.Mesh(ringGeo, this.dashRingMaterial);
    this.dashRingMesh.position.y = 0.025;
    this.dashRingMesh.name = 'dash-readiness-ring';
    this.root.add(this.dashRingMesh);
  }

  public sync(controller: PlayerController, deltaSeconds: number): void {
    const pos = controller.getPosition();
    this.root.position.set(pos.x, 0, pos.z);
    this.visualRoot.rotation.y = controller.getFacingYaw();

    const isMoving = controller.isMoving();
    const isDashing = controller.isDashing();
    const isInvulnerable = controller.isInvulnerable();

    const swingBlend = 1 - Math.exp(-14 * deltaSeconds);
    if (isMoving && !isDashing) {
      this.stridePhase += deltaSeconds * 13;
      const swing = Math.sin(this.stridePhase) * 0.6;
      this.leftLegPivot.rotation.x += (swing - this.leftLegPivot.rotation.x) * swingBlend;
      this.rightLegPivot.rotation.x += (-swing - this.rightLegPivot.rotation.x) * swingBlend;
      this.leftArmPivot.rotation.x += (-swing * 0.85 - this.leftArmPivot.rotation.x) * swingBlend;
      this.rightArmPivot.rotation.x += (swing * 0.85 - this.rightArmPivot.rotation.x) * swingBlend;
    } else if (isDashing) {
      this.leftLegPivot.rotation.x += (-0.45 - this.leftLegPivot.rotation.x) * swingBlend;
      this.rightLegPivot.rotation.x += (0.5 - this.rightLegPivot.rotation.x) * swingBlend;
      this.leftArmPivot.rotation.x += (0.6 - this.leftArmPivot.rotation.x) * swingBlend;
      this.rightArmPivot.rotation.x += (0.6 - this.rightArmPivot.rotation.x) * swingBlend;
    } else {
      this.leftLegPivot.rotation.x += (0 - this.leftLegPivot.rotation.x) * swingBlend;
      this.rightLegPivot.rotation.x += (0 - this.rightLegPivot.rotation.x) * swingBlend;
      this.leftArmPivot.rotation.x += (0 - this.leftArmPivot.rotation.x) * swingBlend;
      this.rightArmPivot.rotation.x += (0 - this.rightArmPivot.rotation.x) * swingBlend;
    }

    const targetLean = isDashing ? 0.34 : isMoving ? 0.08 : 0;
    this.dashLean += (targetLean - this.dashLean) * (1 - Math.exp(-16 * deltaSeconds));
    this.visualRoot.rotation.x = this.dashLean;

    if (isInvulnerable) {
      this.torsoMaterial.emissive.setHex(0xffdf9e);
      this.torsoMaterial.emissiveIntensity = 1.15;
      this.visorMaterial.emissive.setHex(0xffdf9e);
      this.visorMaterial.emissiveIntensity = 1.15;
    } else {
      this.torsoMaterial.emissive.setHex(0x000000);
      this.torsoMaterial.emissiveIntensity = 0;
      this.visorMaterial.emissive.setHex(0x000000);
      this.visorMaterial.emissiveIntensity = 0;
    }

    const progress = controller.getDashCooldownProgress();
    if (progress >= 1) {
      this.dashRingMaterial.color.setHex(0xffcf70);
      this.dashRingMaterial.opacity = 0.72;
      this.dashRingMesh.scale.setScalar(1);
    } else {
      this.dashRingMaterial.color.setHex(0xb8a38d);
      this.dashRingMaterial.opacity = 0.22 + progress * 0.3;
      this.dashRingMesh.scale.setScalar(0.75 + progress * 0.25);
    }
  }

  public dispose(): void {
    for (const geometry of this.geometries) {
      geometry.dispose();
    }
    this.geometries.length = 0;

    for (const material of this.materials) {
      material.dispose();
    }
    this.materials.length = 0;
  }

  private createLimb(
    offsetX: number,
    hipY: number,
    upperMat: THREE.Material,
    bootMat: THREE.Material,
    upperW: number,
    upperH: number,
    upperD: number,
    bootW: number,
    bootH: number,
    bootD: number,
  ): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(offsetX, hipY, 0);

    const legGeo = this.trackGeometry(new THREE.BoxGeometry(upperW, upperH, upperD));
    const leg = new THREE.Mesh(legGeo, upperMat);
    leg.position.y = -upperH / 2;
    leg.castShadow = true;
    leg.receiveShadow = true;
    pivot.add(leg);

    const bootGeo = this.trackGeometry(new THREE.BoxGeometry(bootW, bootH, bootD));
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -upperH - bootH / 2 + 0.02, 0.04);
    boot.castShadow = true;
    boot.receiveShadow = true;
    pivot.add(boot);

    return pivot;
  }

  private createArm(
    offsetX: number,
    shoulderY: number,
    sleeveMat: THREE.Material,
    skinMat: THREE.Material,
  ): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(offsetX, shoulderY, 0);

    const sleeveGeo = this.trackGeometry(new THREE.BoxGeometry(0.18, 0.34, 0.18));
    const sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
    sleeve.position.y = -0.17;
    sleeve.castShadow = true;
    sleeve.receiveShadow = true;
    pivot.add(sleeve);

    const handGeo = this.trackGeometry(new THREE.BoxGeometry(0.16, 0.18, 0.16));
    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.y = -0.42;
    hand.castShadow = true;
    pivot.add(hand);

    return pivot;
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  private trackMaterial<T extends THREE.Material>(material: T): T {
    this.materials.push(material);
    return material;
  }
}
