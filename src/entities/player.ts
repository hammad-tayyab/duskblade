import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, PlayerRules } from '../data';
import {
  applyDamage,
  createHealth,
  healHealth,
  tickHealthTimers,
  type DamageResult,
  type HealthState,
} from '../systems/combat';
import type { PhysicsWorld, Vec3 } from '../systems/physics';

export interface PlayerInputFrame {
  forwardInput: number;
  strafeInput: number;
  cameraYaw: number;
  jumpRequested: boolean;
  dashRequested: boolean;
  speedMultiplier?: number;
  dashCooldownMultiplier?: number;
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
const GROUND_EPSILON = 0.005;
const GROUND_PROBE_EXTRA = 0.1;
const KNOCKBACK_DAMPING = 10;
const ATTACK_ANIM_DURATION = 0.22;

export interface FistsAttackResult {
  triggered: boolean;
  hand: 'left' | 'right';
  dirX: number;
  dirZ: number;
}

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
  private arenaBounds: ArenaBounds;
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly centerY: number;
  private maxBoundX: number;
  private maxBoundZ: number;
  private slowMultiplier = 1;
  private slowRemaining = 0;

  private posX: number;
  private posY = 0;
  private posZ: number;
  private verticalVelocity = 0;
  private grounded = true;
  private coyoteTimeRemaining = 0;
  private jumpBufferRemaining = 0;

  private facingYaw = Math.PI;
  private dashDirX = 0;
  private dashDirZ = -1;
  private dashTimeRemaining = 0;
  private invulnerabilityRemaining = 0;
  private dashCooldownRemaining = 0;
  private activeDashCooldownDuration: number;
  private moving = false;

  private health: HealthState;
  private knockbackVx = 0;
  private knockbackVz = 0;
  private hitFlashRemaining = 0;
  private attackCooldownRemaining = 0;
  private attackAnimRemaining = 0;
  private punchHand: 'left' | 'right' = 'right';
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
    this.posY = CHARACTER_OFFSET;
    this.posZ = spawnZ;

    const handle = this.physics.addKinematicCapsule(
      options.rules.colliderHalfHeight,
      options.rules.colliderRadius,
      { x: spawnX, y: this.centerY + CHARACTER_OFFSET, z: spawnZ },
    );
    this.body = handle.body;
    this.collider = handle.collider;
    this.controller = this.physics.createCharacterController(CHARACTER_OFFSET);
    this.activeDashCooldownDuration = options.rules.dashCooldownSeconds;
    this.health = createHealth(options.rules.maxHp);
  }

  public updateFixed(fixedDt: number, input: PlayerInputFrame): void {
    if (this.disposed) {
      return;
    }

    tickHealthTimers(this.health, fixedDt);
    this.hitFlashRemaining = Math.max(0, this.hitFlashRemaining - fixedDt);
    this.attackCooldownRemaining = Math.max(0, this.attackCooldownRemaining - fixedDt);
    this.attackAnimRemaining = Math.max(0, this.attackAnimRemaining - fixedDt);
    if (this.slowRemaining > 0) {
      this.slowRemaining = Math.max(0, this.slowRemaining - fixedDt);
      if (this.slowRemaining <= 0) {
        this.slowMultiplier = 1;
      }
    }

    const kbDecay = Math.exp(-KNOCKBACK_DAMPING * fixedDt);
    this.knockbackVx *= kbDecay;
    this.knockbackVz *= kbDecay;
    if (Math.hypot(this.knockbackVx, this.knockbackVz) < 0.05) {
      this.knockbackVx = 0;
      this.knockbackVz = 0;
    }

    if (!this.health.alive) {
      this.moving = false;
      this.dashTimeRemaining = 0;
      this.invulnerabilityRemaining = 0;
      return;
    }

    this.dashCooldownRemaining = Math.max(0, this.dashCooldownRemaining - fixedDt);
    this.dashTimeRemaining = Math.max(0, this.dashTimeRemaining - fixedDt);
    this.invulnerabilityRemaining = Math.max(0, this.invulnerabilityRemaining - fixedDt);
    this.jumpBufferRemaining = Math.max(0, this.jumpBufferRemaining - fixedDt);

    if (input.jumpRequested) {
      this.jumpBufferRemaining = this.rules.jumpBufferSeconds;
    }

    this.coyoteTimeRemaining = this.grounded
      ? this.rules.coyoteTimeSeconds
      : Math.max(0, this.coyoteTimeRemaining - fixedDt);

    // Camera-relative horizontal movement axes
    const forwardX = -Math.sin(input.cameraYaw);
    const forwardZ = -Math.cos(input.cameraYaw);
    const rightX = Math.cos(input.cameraYaw);
    const rightZ = -Math.sin(input.cameraYaw);

    const rawMoveX = forwardX * input.forwardInput + rightX * input.strafeInput;
    const rawMoveZ = forwardZ * input.forwardInput + rightZ * input.strafeInput;
    const rawLen = Math.hypot(rawMoveX, rawMoveZ);
    const moveX = rawLen > 1e-6 ? rawMoveX / rawLen : 0;
    const moveZ = rawLen > 1e-6 ? rawMoveZ / rawLen : 0;
    this.moving = rawLen > 1e-6;

    // Trigger Jump (Space) with coyote time & buffer
    if (this.jumpBufferRemaining > 0 && this.coyoteTimeRemaining > 0) {
      this.verticalVelocity = this.rules.jumpSpeed;
      this.grounded = false;
      this.coyoteTimeRemaining = 0;
      this.jumpBufferRemaining = 0;
    }

    // Trigger Dash (Shift) with 1.5s cooldown & brief invulnerability
    if (
      input.dashRequested &&
      this.dashCooldownRemaining <= 0 &&
      this.dashTimeRemaining <= 0
    ) {
      if (this.moving) {
        this.dashDirX = moveX;
        this.dashDirZ = moveZ;
      } else {
        this.dashDirX = forwardX;
        this.dashDirZ = forwardZ;
      }
      this.dashTimeRemaining = this.rules.dashDurationSeconds;
      this.invulnerabilityRemaining = this.rules.dashInvulnerabilitySeconds;
      const cdMult = clamp(input.dashCooldownMultiplier ?? 1, 0.25, 2.0);
      this.activeDashCooldownDuration = this.rules.dashCooldownSeconds * cdMult;
      this.dashCooldownRemaining = this.activeDashCooldownDuration;
    }

    const isDashingNow = this.dashTimeRemaining > 0;
    const effectiveMoveSpeed =
      this.rules.moveSpeed * (input.speedMultiplier ?? 1) * this.slowMultiplier;
    const baseDx = isDashingNow
      ? this.dashDirX * this.rules.dashSpeed * fixedDt
      : moveX * effectiveMoveSpeed * fixedDt;
    const baseDz = isDashingNow
      ? this.dashDirZ * this.rules.dashSpeed * fixedDt
      : moveZ * effectiveMoveSpeed * fixedDt;
    const desiredDx = baseDx + this.knockbackVx * fixedDt;
    const desiredDz = baseDz + this.knockbackVz * fixedDt;

    if (this.grounded) {
      // Horizontal pass only while grounded so floor normals never steal movement speed
      this.controller.computeColliderMovement(this.collider, {
        x: desiredDx,
        y: 0,
        z: desiredDz,
      });
      const corrected = this.controller.computedMovement();
      const current = this.body.translation();
      const nextX = clamp(current.x + corrected.x, -this.maxBoundX, this.maxBoundX);
      const nextZ = clamp(current.z + corrected.z, -this.maxBoundZ, this.maxBoundZ);
      let nextY = Math.max(CHARACTER_OFFSET, this.posY);

      // Probe directly beneath feet to stay snapped on ledges and fall smoothly when stepping off
      const probeOriginY = nextY + this.rules.colliderRadius;
      const maxProbe = this.rules.colliderRadius + CHARACTER_OFFSET + GROUND_PROBE_EXTRA;
      const groundHit = this.physics.castRay(
        { x: nextX, y: probeOriginY, z: nextZ },
        { x: 0, y: -1, z: 0 },
        maxProbe,
        this.collider,
      );

      if (groundHit !== null) {
        const surfaceY = probeOriginY - groundHit.timeOfImpact;
        nextY = Math.max(CHARACTER_OFFSET, surfaceY + CHARACTER_OFFSET);
        this.grounded = true;
        this.verticalVelocity = 0;
      } else {
        // Also check capsule rim via short vertical probe at edge of benches/crates
        const rimOffsets: Array<[number, number]> = [
          [this.rules.colliderRadius * 0.65, 0],
          [-this.rules.colliderRadius * 0.65, 0],
          [0, this.rules.colliderRadius * 0.65],
          [0, -this.rules.colliderRadius * 0.65],
        ];
        let supportedSurfaceY: number | null = null;
        for (const [ox, oz] of rimOffsets) {
          const rimHit = this.physics.castRay(
            { x: nextX + ox, y: probeOriginY, z: nextZ + oz },
            { x: 0, y: -1, z: 0 },
            maxProbe,
            this.collider,
          );
          if (rimHit !== null) {
            const sy = probeOriginY - rimHit.timeOfImpact;
            if (supportedSurfaceY === null || sy > supportedSurfaceY) {
              supportedSurfaceY = sy;
            }
          }
        }
        if (supportedSurfaceY !== null) {
          nextY = Math.max(CHARACTER_OFFSET, supportedSurfaceY + CHARACTER_OFFSET);
          this.grounded = true;
          this.verticalVelocity = 0;
        } else {
          this.grounded = false;
          this.verticalVelocity = -0.5;
        }
      }

      this.posX = nextX;
      this.posY = nextY;
      this.posZ = nextZ;
      this.body.setNextKinematicTranslation({
        x: nextX,
        y: nextY + this.centerY,
        z: nextZ,
      });
    } else {
      // Airborne pass with full gravity, wall slide, head-bonk, and landing on elevated props
      this.verticalVelocity -= this.rules.gravity * fixedDt;
      const desiredDy = this.verticalVelocity * fixedDt;

      this.controller.computeColliderMovement(this.collider, {
        x: desiredDx,
        y: desiredDy,
        z: desiredDz,
      });
      const corrected = this.controller.computedMovement();

      const current = this.body.translation();
      const nextX = clamp(current.x + corrected.x, -this.maxBoundX, this.maxBoundX);
      const nextZ = clamp(current.z + corrected.z, -this.maxBoundZ, this.maxBoundZ);
      const rawFeetY = current.y - this.centerY + corrected.y;
      let nextY = Math.max(CHARACTER_OFFSET, rawFeetY);

      if (this.verticalVelocity > 0 && corrected.y < desiredDy - 0.001) {
        this.verticalVelocity = 0;
      }

      if (
        this.verticalVelocity <= 0 &&
        (this.controller.computedGrounded() || nextY <= CHARACTER_OFFSET + GROUND_EPSILON)
      ) {
        this.grounded = true;
        this.verticalVelocity = 0;
        if (nextY <= CHARACTER_OFFSET + GROUND_EPSILON) {
          nextY = CHARACTER_OFFSET;
        }
      } else {
        this.grounded = false;
      }

      this.posX = nextX;
      this.posY = nextY;
      this.posZ = nextZ;
      this.body.setNextKinematicTranslation({
        x: nextX,
        y: nextY + this.centerY,
        z: nextZ,
      });
    }

    // Character turns smoothly toward movement / dash direction
    if (isDashingNow || this.moving) {
      const targetYaw = isDashingNow
        ? Math.atan2(this.dashDirX, this.dashDirZ)
        : Math.atan2(moveX, moveZ);
      const blend = 1 - Math.exp(-TURN_SMOOTH_RATE * fixedDt);
      this.facingYaw += wrapAngleDelta(targetYaw - this.facingYaw) * blend;
    }
  }

  public getCollider(): RAPIER.Collider {
    return this.collider;
  }

  public tryTriggerFistsAttack(
    cameraYaw: number,
    fists: { cooldownSeconds: number },
  ): FistsAttackResult {
    const dirX = -Math.sin(cameraYaw);
    const dirZ = -Math.cos(cameraYaw);
    if (!this.health.alive || this.attackCooldownRemaining > 0) {
      return { triggered: false, hand: this.punchHand, dirX, dirZ };
    }
    this.punchHand = this.punchHand === 'right' ? 'left' : 'right';
    this.attackCooldownRemaining = fists.cooldownSeconds;
    this.attackAnimRemaining = ATTACK_ANIM_DURATION;
    this.facingYaw = Math.atan2(dirX, dirZ);
    return { triggered: true, hand: this.punchHand, dirX, dirZ };
  }

  public takeDamage(
    amount: number,
    knockbackX: number,
    knockbackZ: number,
    postHitIframesSeconds: number,
    hitFlashSeconds: number,
    options?: {
      damageReduction?: number;
      godMode?: boolean;
      reviveCallback?: () => number | null;
    },
  ): DamageResult & { revived: boolean } {
    if (options?.godMode) {
      return {
        applied: 0,
        blockedByInvulnerability: true,
        died: false,
        remainingHp: this.health.current,
        revived: false,
      };
    }

    const reduction = clamp(options?.damageReduction ?? 0, 0, 0.9);
    const scaledAmount =
      amount > 0 ? Math.max(1, Math.round(amount * (1 - reduction))) : 0;

    const result = applyDamage(this.health, scaledAmount, {
      invulnerable: this.invulnerabilityRemaining > 0,
      grantPostHitIframesSeconds: postHitIframesSeconds,
    });
    if (result.applied > 0) {
      this.hitFlashRemaining = hitFlashSeconds;
      this.knockbackVx = knockbackX;
      this.knockbackVz = knockbackZ;
    }
    if (result.died && options?.reviveCallback) {
      const reviveFraction = options.reviveCallback();
      if (reviveFraction !== null && reviveFraction > 0) {
        this.health.alive = true;
        this.health.current = Math.max(1, Math.round(this.health.max * reviveFraction));
        this.health.invulnerableRemaining = Math.max(this.health.invulnerableRemaining, 1.5);
        return {
          ...result,
          died: false,
          remainingHp: this.health.current,
          revived: true,
        };
      }
    }
    return { ...result, revived: false };
  }

  public heal(amount: number): number {
    return healHealth(this.health, amount);
  }

  public increaseMaxHp(bonus: number): void {
    if (!Number.isFinite(bonus) || bonus <= 0) {
      return;
    }
    this.health.max += bonus;
    if (this.health.alive) {
      this.health.current = Math.min(this.health.max, this.health.current + bonus);
    }
  }

  public setArenaBounds(bounds: ArenaBounds): void {
    this.arenaBounds = bounds;
    this.maxBoundX = bounds.halfWidth - this.rules.colliderRadius;
    this.maxBoundZ = bounds.halfDepth - this.rules.colliderRadius;
  }

  public applySlow(multiplier: number, durationSeconds: number): void {
    const safeMult = clamp(multiplier, 0.25, 1.0);
    if (safeMult <= this.slowMultiplier || this.slowRemaining <= 0) {
      this.slowMultiplier = safeMult;
    }
    this.slowRemaining = Math.max(this.slowRemaining, Math.max(0, durationSeconds));
  }

  public getSlowMultiplier(): number {
    return this.slowMultiplier;
  }

  public reset(spawn: { x: number; z: number } = { x: 0, z: 0 }): void {
    const spawnX = clamp(spawn.x, -this.maxBoundX, this.maxBoundX);
    const spawnZ = clamp(spawn.z, -this.maxBoundZ, this.maxBoundZ);
    this.posX = spawnX;
    this.posY = CHARACTER_OFFSET;
    this.posZ = spawnZ;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.coyoteTimeRemaining = 0;
    this.jumpBufferRemaining = 0;
    this.facingYaw = Math.PI;
    this.dashDirX = 0;
    this.dashDirZ = -1;
    this.dashTimeRemaining = 0;
    this.invulnerabilityRemaining = 0;
    this.dashCooldownRemaining = 0;
    this.activeDashCooldownDuration = this.rules.dashCooldownSeconds;
    this.moving = false;
    this.health = createHealth(this.rules.maxHp);
    this.knockbackVx = 0;
    this.knockbackVz = 0;
    this.hitFlashRemaining = 0;
    this.attackCooldownRemaining = 0;
    this.attackAnimRemaining = 0;
    this.punchHand = 'right';
    this.slowMultiplier = 1;
    this.slowRemaining = 0;
    this.body.setTranslation({ x: spawnX, y: this.centerY + CHARACTER_OFFSET, z: spawnZ }, true);
    this.body.setNextKinematicTranslation({
      x: spawnX,
      y: this.centerY + CHARACTER_OFFSET,
      z: spawnZ,
    });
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

  public isHitFlashing(): boolean {
    return this.hitFlashRemaining > 0;
  }

  public getAttackAnimProgress(): number {
    if (this.attackAnimRemaining <= 0) {
      return 0;
    }
    return 1 - this.attackAnimRemaining / ATTACK_ANIM_DURATION;
  }

  public getPunchHand(): 'left' | 'right' {
    return this.punchHand;
  }

  public getPosition(): Vec3 {
    return {
      x: this.posX,
      y: Math.max(0, this.posY - CHARACTER_OFFSET),
      z: this.posZ,
    };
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

  public isGrounded(): boolean {
    return this.grounded;
  }

  public getVerticalVelocity(): number {
    return this.verticalVelocity;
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
    const denom = Math.max(0.05, this.activeDashCooldownDuration);
    return clamp(1 - this.dashCooldownRemaining / denom, 0, 1);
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
  private readonly weaponProps = new Map<string, THREE.Group>();
  private readonly dashRingMaterial: THREE.MeshBasicMaterial;
  private activeWeaponId = 'fists';
  private readonly dashRingMesh: THREE.Mesh;
  private readonly torsoMaterial: THREE.MeshStandardMaterial;
  private readonly visorMaterial: THREE.MeshStandardMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private stridePhase = 0;
  private dashLean = 0;
  private deathFall = 0;

  public constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player-root';

    this.visualRoot = new THREE.Group();
    this.visualRoot.name = 'player-visual-root';
    this.root.add(this.visualRoot);

    const skinMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xe8b68e,
        roughness: 0.78,
        metalness: 0.02,
        flatShading: true,
      }),
    );
    this.torsoMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x2a668a,
        roughness: 0.7,
        metalness: 0.06,
        emissive: 0x000000,
        emissiveIntensity: 0,
        flatShading: true,
      }),
    );
    const pantsMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x353c47,
        roughness: 0.85,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const leatherMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x633f24,
        roughness: 0.82,
        metalness: 0.05,
        flatShading: true,
      }),
    );
    this.visorMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd97d42,
        roughness: 0.62,
        metalness: 0.08,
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

    // Torso & layered explorer jacket details
    const scarfMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xc84b3c, roughness: 0.85, flatShading: true }),
    );
    const brassMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xe6b84c, metalness: 0.78, roughness: 0.3, flatShading: true }),
    );
    const darkHairMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.88, flatShading: true }),
    );
    const eyeWhiteMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.4, flatShading: true }),
    );
    const eyeDarkMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.4, flatShading: true }),
    );
    const bedrollMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x627a52, roughness: 0.88, flatShading: true }),
    );
    const canteenMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9aa6b5, metalness: 0.52, roughness: 0.38, flatShading: true }),
    );

    const torsoGeo = this.trackGeometry(new THREE.BoxGeometry(0.6, 0.68, 0.36));
    const torso = new THREE.Mesh(torsoGeo, this.torsoMaterial);
    torso.position.set(0, 1.0, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.visualRoot.add(torso);

    // Jacket front placket strip & collar trim
    const placket = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.1, 0.66, 0.04)), leatherMat);
    placket.position.set(0, 1.0, 0.185);
    this.visualRoot.add(placket);

    // Warm crimson adventurer scarf + trailing scarf tail on -Z
    const scarfRing = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.56, 0.13, 0.48)), scarfMat);
    scarfRing.position.set(0, 1.32, 0.01);
    scarfRing.castShadow = true;
    const scarfTail = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.18, 0.42, 0.07)), scarfMat);
    scarfTail.position.set(-0.14, 1.15, -0.24);
    scarfTail.rotation.x = 0.28;
    scarfTail.rotation.z = 0.12;
    this.visualRoot.add(scarfRing, scarfTail);

    // Leather belt, brass buckle & side utility pouch
    const beltGeo = this.trackGeometry(new THREE.BoxGeometry(0.64, 0.12, 0.4));
    const belt = new THREE.Mesh(beltGeo, leatherMat);
    belt.position.set(0, 0.72, 0);
    belt.castShadow = true;
    const buckle = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.18, 0.14, 0.06)), brassMat);
    buckle.position.set(0, 0.72, 0.2);
    const pouch = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.16, 0.2, 0.18)), leatherMat);
    pouch.position.set(0.32, 0.72, -0.05);
    this.visualRoot.add(belt, buckle, pouch);

    // Shoulder pads
    const padGeo = this.trackGeometry(new THREE.BoxGeometry(0.24, 0.14, 0.3));
    const lPad = new THREE.Mesh(padGeo, leatherMat);
    lPad.position.set(-0.4, 1.32, 0);
    const rPad = new THREE.Mesh(padGeo, leatherMat);
    rPad.position.set(0.4, 1.32, 0);
    this.visualRoot.add(lPad, rPad);

    // Knee guards
    const kneeGeo = this.trackGeometry(new THREE.BoxGeometry(0.22, 0.12, 0.06));
    const lKnee = new THREE.Mesh(kneeGeo, leatherMat);
    lKnee.position.set(0, -0.34, 0.11);
    const rKnee = new THREE.Mesh(kneeGeo, leatherMat);
    rKnee.position.set(0, -0.34, 0.11);
    this.leftLegPivot.add(lKnee);
    this.rightLegPivot.add(rKnee);

    // Detailed adventurer backpack on -Z with top flap, brass clasps, canteen & bedroll
    const packGeo = this.trackGeometry(new THREE.BoxGeometry(0.44, 0.46, 0.24));
    const pack = new THREE.Mesh(packGeo, leatherMat);
    pack.position.set(0, 1.01, -0.28);
    pack.castShadow = true;
    pack.receiveShadow = true;
    const packFlap = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.46, 0.16, 0.26)), this.visorMaterial);
    packFlap.position.set(0, 1.18, -0.28);
    const claspGeo = this.trackGeometry(new THREE.BoxGeometry(0.06, 0.1, 0.04));
    const cL = new THREE.Mesh(claspGeo, brassMat);
    cL.position.set(-0.12, 1.08, -0.41);
    const cR = new THREE.Mesh(claspGeo, brassMat);
    cR.position.set(0.12, 1.08, -0.41);
    const bedroll = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.1, 0.1, 0.48, 8)),
      bedrollMat,
    );
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 1.3, -0.28);
    const canteen = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.08, 0.08, 0.18, 7)),
      canteenMat,
    );
    canteen.position.set(0.28, 0.96, -0.28);
    this.visualRoot.add(pack, packFlap, cL, cR, bedroll, canteen);

    // Arms pivoted at shoulder (y = 1.24)
    this.leftArmPivot = this.createArm(-0.41, 1.24, this.torsoMaterial, skinMat);
    this.rightArmPivot = this.createArm(0.41, 1.24, this.torsoMaterial, skinMat);
    this.visualRoot.add(this.leftArmPivot, this.rightArmPivot);

    // Low-poly 3D weapon props for all 7 non-fists melee + bow weapons mounted on right hand
    const hiltMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b2c20, roughness: 0.85, flatShading: true }),
    );
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x8a5b32, roughness: 0.82, flatShading: true }),
    );
    const steelMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd0d8e2,
        metalness: 0.85,
        roughness: 0.25,
        flatShading: true,
      }),
    );
    const darkIronMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x383e48,
        metalness: 0.78,
        roughness: 0.34,
        flatShading: true,
      }),
    );
    const goldMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xebc052,
        metalness: 0.82,
        roughness: 0.26,
        flatShading: true,
      }),
    );
    const crimsonMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xb83834, roughness: 0.72, flatShading: true }),
    );
    const runeMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x7fd8ff,
        emissive: 0x3ca8e0,
        emissiveIntensity: 0.9,
        roughness: 0.22,
        metalness: 0.35,
        flatShading: true,
      }),
    );
    const sunEmberMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffb347,
        emissive: 0xe66a28,
        emissiveIntensity: 1.0,
        roughness: 0.24,
        metalness: 0.35,
        flatShading: true,
      }),
    );

    const mountProp = (id: string, group: THREE.Group): void => {
      group.position.set(0, -0.44, 0.08);
      group.visible = false;
      this.rightArmPivot.add(group);
      this.weaponProps.set(id, group);
    };

    // 2. Steel Blade (refined sword with fuller, crossguard & brass pommel)
    const meleeG = new THREE.Group();
    const hilt = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.08, 0.24, 0.08)), hiltMat);
    hilt.rotation.x = Math.PI / 2;
    const pommel = new THREE.Mesh(this.trackGeometry(new THREE.OctahedronGeometry(0.075, 0)), goldMat);
    pommel.position.set(0, 0, -0.14);
    const guard = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.32, 0.08, 0.09)), goldMat);
    guard.position.set(0, 0, 0.13);
    const blade = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.07, 0.14, 0.96)), steelMat);
    blade.position.set(0, 0, 0.62);
    blade.castShadow = true;
    const tip = new THREE.Mesh(this.trackGeometry(new THREE.ConeGeometry(0.08, 0.22, 4)), steelMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, 1.2);
    meleeG.add(hilt, pommel, guard, blade, tip);
    mountProp('melee', meleeG);

    // 3. Warbow (curved recurve bow with wrapped grip & nocked arrow)
    const bowG = new THREE.Group();
    const bGrip = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.09, 0.26, 0.1)), hiltMat);
    bGrip.position.set(0, 0.06, 0.22);
    const bUpper = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.07, 0.56, 0.08)), woodMat);
    bUpper.position.set(0, 0.42, 0.18);
    bUpper.rotation.x = 0.2;
    const bLower = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.07, 0.56, 0.08)), woodMat);
    bLower.position.set(0, -0.3, 0.18);
    bLower.rotation.x = -0.2;
    const bowString = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.02, 1.18, 0.02)), steelMat);
    bowString.position.set(0, 0.06, 0.06);
    const arrowShaft = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.035, 0.035, 0.78)), woodMat);
    arrowShaft.position.set(0, 0.06, 0.42);
    const arrowHead = new THREE.Mesh(this.trackGeometry(new THREE.ConeGeometry(0.055, 0.14, 4)), steelMat);
    arrowHead.rotation.x = Math.PI / 2;
    arrowHead.position.set(0, 0.06, 0.85);
    bowG.add(bGrip, bUpper, bLower, bowString, arrowShaft, arrowHead);
    mountProp('bow', bowG);

    // 4. Twin War Axe (double-bearded steel axe heads + brass collar)
    const axeG = new THREE.Group();
    const axeHaft = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.09, 0.09, 1.48)), woodMat);
    axeHaft.position.set(0, 0, 0.62);
    axeHaft.castShadow = true;
    const axeCollar = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.16, 0.16, 0.24)), goldMat);
    axeCollar.position.set(0, 0, 1.1);
    const axeHeadL = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.08, 0.36, 0.42)), steelMat);
    axeHeadL.position.set(0, 0.24, 1.1);
    axeHeadL.castShadow = true;
    const axeHeadR = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.08, 0.36, 0.42)), steelMat);
    axeHeadR.position.set(0, -0.24, 1.1);
    axeHeadR.castShadow = true;
    axeG.add(axeHaft, axeCollar, axeHeadL, axeHeadR);
    mountProp('battle_axe', axeG);

    // 5. Vanguard Halberd (long polearm, spear tip, crescent blade & crimson tassel)
    const halbG = new THREE.Group();
    const hShaft = new THREE.Mesh(this.trackGeometry(new THREE.CylinderGeometry(0.045, 0.05, 1.95, 6)), darkIronMat);
    hShaft.rotation.x = Math.PI / 2;
    hShaft.position.set(0, 0, 0.82);
    const hTassel = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.14, 0.16, 0.18)), crimsonMat);
    hTassel.position.set(0, -0.06, 1.38);
    const hBlade = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.07, 0.46, 0.46)), steelMat);
    hBlade.position.set(0, 0.22, 1.48);
    hBlade.castShadow = true;
    const hSpear = new THREE.Mesh(this.trackGeometry(new THREE.ConeGeometry(0.085, 0.46, 4)), goldMat);
    hSpear.rotation.x = Math.PI / 2;
    hSpear.position.set(0, 0, 1.98);
    halbG.add(hShaft, hTassel, hBlade, hSpear);
    mountProp('halberd', halbG);

    // 6. Runed Greatsword (broad claymore, winged gold guard & glowing cyan rune spine)
    const gsG = new THREE.Group();
    const gsHilt = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.09, 0.09, 0.42)), hiltMat);
    gsHilt.position.set(0, 0, 0.05);
    const gsGuard = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.56, 0.12, 0.14)), goldMat);
    gsGuard.position.set(0, 0, 0.28);
    const gsBlade = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.18, 0.11, 1.55)), steelMat);
    gsBlade.position.set(0, 0, 1.1);
    gsBlade.castShadow = true;
    const gsRune = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.08, 0.13, 1.25)), runeMat);
    gsRune.position.set(0, 0, 1.08);
    const gsTip = new THREE.Mesh(this.trackGeometry(new THREE.ConeGeometry(0.13, 0.34, 4)), steelMat);
    gsTip.rotation.x = Math.PI / 2;
    gsTip.position.set(0, 0, 2.02);
    gsG.add(gsHilt, gsGuard, gsBlade, gsRune, gsTip);
    mountProp('greatsword', gsG);

    // 7. Glacier Glaive (sweeping curved ice-cyan crystal blade on silver pole)
    const fgG = new THREE.Group();
    const fgShaft = new THREE.Mesh(this.trackGeometry(new THREE.CylinderGeometry(0.05, 0.055, 1.85, 6)), steelMat);
    fgShaft.rotation.x = Math.PI / 2;
    fgShaft.position.set(0, 0, 0.78);
    const fgCollar = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.22, 0.18, 0.22)), goldMat);
    fgCollar.position.set(0, 0, 1.48);
    const fgBlade = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.09, 0.34, 1.05)), runeMat);
    fgBlade.position.set(0, 0.12, 1.98);
    fgBlade.castShadow = true;
    const fgPoint = new THREE.Mesh(this.trackGeometry(new THREE.ConeGeometry(0.15, 0.42, 4)), runeMat);
    fgPoint.rotation.x = Math.PI / 2;
    fgPoint.position.set(0, 0.12, 2.66);
    fgG.add(fgShaft, fgCollar, fgBlade, fgPoint);
    mountProp('frost_glaive', fgG);

    // 8. Sundown Sunblade (colossal obsidian & gold solar claymore with ember core)
    const sbG = new THREE.Group();
    const sbHilt = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.1, 0.1, 0.46)), hiltMat);
    sbHilt.position.set(0, 0, 0.05);
    const sbGuard = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.72, 0.16, 0.18)), goldMat);
    sbGuard.position.set(0, 0, 0.3);
    const sbBlade = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.28, 0.12, 1.92)), darkIronMat);
    sbBlade.position.set(0, 0, 1.32);
    sbBlade.castShadow = true;
    const sbCore = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.12, 0.15, 1.72)), sunEmberMat);
    sbCore.position.set(0, 0, 1.3);
    const sbTip = new THREE.Mesh(this.trackGeometry(new THREE.ConeGeometry(0.2, 0.48, 4)), goldMat);
    sbTip.rotation.x = Math.PI / 2;
    sbTip.position.set(0, 0, 2.48);
    sbG.add(sbHilt, sbGuard, sbBlade, sbCore, sbTip);
    mountProp('sunblade', sbG);

    // Head + Expressive low-poly face on +Z + detailed cap with badge
    const headGeo = this.trackGeometry(new THREE.BoxGeometry(0.44, 0.44, 0.44));
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 1.58, 0);
    head.castShadow = true;
    head.receiveShadow = true;
    this.visualRoot.add(head);

    // Side & back hair tufts under cap
    const hairBack = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.46, 0.2, 0.22)), darkHairMat);
    hairBack.position.set(0, 1.56, -0.14);
    this.visualRoot.add(hairBack);

    // Eyes with crisp white highlights, determined brows, nose & mouth on +Z
    const eyeBgGeo = this.trackGeometry(new THREE.BoxGeometry(0.08, 0.085, 0.03));
    const pupilGeo = this.trackGeometry(new THREE.BoxGeometry(0.05, 0.06, 0.035));
    const browGeo = this.trackGeometry(new THREE.BoxGeometry(0.11, 0.035, 0.04));
    for (const ex of [-0.1, 0.1]) {
      const eWhite = new THREE.Mesh(eyeBgGeo, eyeWhiteMat);
      eWhite.position.set(ex, 1.6, 0.215);
      const pupil = new THREE.Mesh(pupilGeo, eyeDarkMat);
      pupil.position.set(ex, 1.595, 0.222);
      const brow = new THREE.Mesh(browGeo, darkHairMat);
      brow.position.set(ex, 1.665, 0.224);
      brow.rotation.z = ex < 0 ? -0.16 : 0.16;
      this.visualRoot.add(eWhite, pupil, brow);
    }
    const nose = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.06, 0.07, 0.06)), skinMat);
    nose.position.set(0, 1.545, 0.235);
    const mouth = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.14, 0.028, 0.03)), darkHairMat);
    mouth.position.set(0, 1.47, 0.218);
    this.visualRoot.add(nose, mouth);

    const capGeo = this.trackGeometry(new THREE.BoxGeometry(0.48, 0.16, 0.48));
    const cap = new THREE.Mesh(capGeo, this.visorMaterial);
    cap.position.set(0, 1.8, 0);
    cap.castShadow = true;
    this.visualRoot.add(cap);

    const capStripe = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.5, 0.055, 0.5)), leatherMat);
    capStripe.position.set(0, 1.74, 0);
    const capBadge = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(0.12, 0.1, 0.05)), brassMat);
    capBadge.position.set(0, 1.82, 0.245);
    this.visualRoot.add(capStripe, capBadge);

    const brimGeo = this.trackGeometry(new THREE.BoxGeometry(0.44, 0.06, 0.26));
    const brim = new THREE.Mesh(brimGeo, this.visorMaterial);
    brim.position.set(0, 1.73, 0.31);
    brim.castShadow = true;
    this.visualRoot.add(brim);

    // Subtle diegetic dash-readiness ring projected on the ground beneath player
    const ringGeo = this.trackGeometry(new THREE.RingGeometry(0.54, 0.66, 24));
    ringGeo.rotateX(-Math.PI / 2);
    this.dashRingMaterial = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xe6b85c,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        toneMapped: true,
      }),
    );
    this.dashRingMesh = new THREE.Mesh(ringGeo, this.dashRingMaterial);
    this.dashRingMesh.position.y = 0.028;
    this.dashRingMesh.name = 'dash-readiness-ring';
    this.root.add(this.dashRingMesh);
  }

  public sync(
    controller: PlayerController,
    deltaSeconds: number,
    groundY = 0,
    weaponId = 'fists',
  ): void {
    this.activeWeaponId = weaponId;
    for (const [id, group] of this.weaponProps.entries()) {
      group.visible = id === weaponId;
    }
    const pos = controller.getPosition();
    this.root.position.set(pos.x, pos.y, pos.z);
    this.dashRingMesh.position.y = groundY + 0.028 - pos.y;
    this.visualRoot.rotation.y = controller.getFacingYaw();

    const isMoving = controller.isMoving();
    const isDashing = controller.isDashing();
    const isGrounded = controller.isGrounded();
    const isInvulnerable = controller.isInvulnerable();
    const isAlive = controller.isAlive();
    const isHitFlashing = controller.isHitFlashing();
    const attackProgress = controller.getAttackAnimProgress();
    const punchHand = controller.getPunchHand();

    const swingBlend = 1 - Math.exp(-14 * deltaSeconds);
    if (!isAlive) {
      this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-9 * deltaSeconds));
      this.visualRoot.rotation.z = this.deathFall;
      this.visualRoot.position.y = -Math.sin(this.deathFall) * 0.28;
      this.leftArmPivot.rotation.x += (0.2 - this.leftArmPivot.rotation.x) * swingBlend;
      this.rightArmPivot.rotation.x += (0.2 - this.rightArmPivot.rotation.x) * swingBlend;
    } else {
      this.deathFall = 0;
      this.visualRoot.rotation.z = 0;
      this.visualRoot.position.y = 0;

      if (isDashing) {
        this.leftLegPivot.rotation.x += (-0.45 - this.leftLegPivot.rotation.x) * swingBlend;
        this.rightLegPivot.rotation.x += (0.5 - this.rightLegPivot.rotation.x) * swingBlend;
        this.leftArmPivot.rotation.x += (0.6 - this.leftArmPivot.rotation.x) * swingBlend;
        this.rightArmPivot.rotation.x += (0.6 - this.rightArmPivot.rotation.x) * swingBlend;
      } else if (!isGrounded) {
        this.leftLegPivot.rotation.x += (0.35 - this.leftLegPivot.rotation.x) * swingBlend;
        this.rightLegPivot.rotation.x += (-0.3 - this.rightLegPivot.rotation.x) * swingBlend;
        this.leftArmPivot.rotation.x += (-0.45 - this.leftArmPivot.rotation.x) * swingBlend;
        this.rightArmPivot.rotation.x += (-0.45 - this.rightArmPivot.rotation.x) * swingBlend;
      } else if (isMoving) {
        this.stridePhase += deltaSeconds * 13;
        const swing = Math.sin(this.stridePhase) * 0.6;
        this.leftLegPivot.rotation.x += (swing - this.leftLegPivot.rotation.x) * swingBlend;
        this.rightLegPivot.rotation.x += (-swing - this.rightLegPivot.rotation.x) * swingBlend;
        this.leftArmPivot.rotation.x += (-swing * 0.85 - this.leftArmPivot.rotation.x) * swingBlend;
        this.rightArmPivot.rotation.x += (swing * 0.85 - this.rightArmPivot.rotation.x) * swingBlend;
      } else {
        this.leftLegPivot.rotation.x += (0 - this.leftLegPivot.rotation.x) * swingBlend;
        this.rightLegPivot.rotation.x += (0 - this.rightLegPivot.rotation.x) * swingBlend;
        this.leftArmPivot.rotation.x += (0 - this.leftArmPivot.rotation.x) * swingBlend;
        this.rightArmPivot.rotation.x += (0 - this.rightArmPivot.rotation.x) * swingBlend;
      }

      // Crisp alternating fists/melee swing or bow aim-and-recoil animation
      const isRanged = this.activeWeaponId === 'bow';
      if (isRanged) {
        const recoil = attackProgress > 0 ? Math.sin(attackProgress * Math.PI) * 0.28 : 0;
        this.rightArmPivot.rotation.x = -Math.PI / 2 - recoil;
        this.rightArmPivot.position.z = -recoil * 0.45;
        this.leftArmPivot.position.z = 0;
      } else if (attackProgress > 0) {
        const punchArc = Math.sin(attackProgress * Math.PI);
        const punchAngle = -1.65 * punchArc;
        if (punchHand === 'right' || this.activeWeaponId !== 'fists') {
          this.rightArmPivot.rotation.x = punchAngle;
          this.rightArmPivot.position.z = punchArc * 0.34;
          this.leftArmPivot.position.z = 0;
        } else {
          this.leftArmPivot.rotation.x = punchAngle;
          this.leftArmPivot.position.z = punchArc * 0.34;
          this.rightArmPivot.position.z = 0;
        }
      } else {
        this.leftArmPivot.position.z = 0;
        this.rightArmPivot.position.z = 0;
      }
    }

    const targetLean = !isAlive ? 0 : isDashing ? 0.34 : isMoving ? 0.08 : 0;
    this.dashLean += (targetLean - this.dashLean) * (1 - Math.exp(-16 * deltaSeconds));
    this.visualRoot.rotation.x = this.dashLean;

    // Keep emissive below bloom threshold (1.25) so only street lamps bloom
    if (isHitFlashing) {
      this.torsoMaterial.emissive.setHex(0xff5245);
      this.torsoMaterial.emissiveIntensity = 0.95;
      this.visorMaterial.emissive.setHex(0xff5245);
      this.visorMaterial.emissiveIntensity = 0.95;
    } else if (isInvulnerable && isAlive) {
      this.torsoMaterial.emissive.setHex(0xffd27d);
      this.torsoMaterial.emissiveIntensity = 0.72;
      this.visorMaterial.emissive.setHex(0xffd27d);
      this.visorMaterial.emissiveIntensity = 0.72;
    } else {
      this.torsoMaterial.emissive.setHex(0x000000);
      this.torsoMaterial.emissiveIntensity = 0;
      this.visorMaterial.emissive.setHex(0x000000);
      this.visorMaterial.emissiveIntensity = 0;
    }

    const progress = controller.getDashCooldownProgress();
    if (!isAlive) {
      this.dashRingMesh.visible = false;
    } else if (progress >= 1) {
      this.dashRingMesh.visible = true;
      this.dashRingMaterial.color.setHex(0xe6b85c);
      this.dashRingMaterial.opacity = 0.68;
      this.dashRingMesh.scale.setScalar(1);
    } else {
      this.dashRingMesh.visible = true;
      this.dashRingMaterial.color.setHex(0x9a8c7c);
      this.dashRingMaterial.opacity = 0.22 + progress * 0.28;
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
