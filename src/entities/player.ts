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
import {
  applyCartoonOutlines,
  createFacetedBootGeometry,
  createFacetedPauldronGeometry,
  createSculptedHeadGeometry,
  createTaperedLimbGeometry,
  createTaperedTorsoGeometry,
  toFlatFaceted,
  toSmoothHighPoly,
} from '../render/lowpoly';
import {
  applySkinSSS,
  createPbrTextureSet,
  type PbrTextureSet,
} from '../render/pbr-materials';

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
    // Add to total max health only; available (current) health is restored via medkits/heals
    this.health.max += bonus;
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

  /** Moves the player cleanly (e.g. on biome change) without resetting HP, max HP, or buffs. */
  public teleportTo(spawn: { x: number; z: number } = { x: 0, z: 0 }): void {
    const spawnX = clamp(spawn.x, -this.maxBoundX, this.maxBoundX);
    const spawnZ = clamp(spawn.z, -this.maxBoundZ, this.maxBoundZ);
    this.posX = spawnX;
    this.posY = CHARACTER_OFFSET;
    this.posZ = spawnZ;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.coyoteTimeRemaining = 0;
    this.jumpBufferRemaining = 0;
    this.dashTimeRemaining = 0;
    this.knockbackVx = 0;
    this.knockbackVz = 0;
    this.moving = false;
    this.body.setTranslation({ x: spawnX, y: this.centerY + CHARACTER_OFFSET, z: spawnZ }, true);
    this.body.setNextKinematicTranslation({
      x: spawnX,
      y: this.centerY + CHARACTER_OFFSET,
      z: spawnZ,
    });
  }

  public reset(spawn: { x: number; z: number } = { x: 0, z: 0 }, initialMaxHp?: number): void {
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
    const resolvedMaxHp =
      initialMaxHp !== undefined && Number.isFinite(initialMaxHp) && initialMaxHp > 0
        ? initialMaxHp
        : this.rules.maxHp;
    this.health = createHealth(resolvedMaxHp);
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
  private readonly shadowBlobMesh: THREE.Mesh;
  private readonly shadowBlobMat: THREE.MeshBasicMaterial;
  private readonly torsoMaterial: THREE.MeshStandardMaterial;
  private readonly visorMaterial: THREE.MeshStandardMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly pbrSets: PbrTextureSet[] = [];
  private readonly cloakMesh: THREE.Mesh;
  private readonly cloakBasePositions: Float32Array;
  private cloakPhase = 0;

  private stridePhase = 0;
  private dashLean = 0;
  private deathFall = 0;
  private squashY = 1;
  private wasGrounded = true;

  public constructor() {
    this.root = new THREE.Group();
    this.root.name = 'player-root';

    this.visualRoot = new THREE.Group();
    this.visualRoot.name = 'player-visual-root';
    this.root.add(this.visualRoot);

    const fabricPbr = createPbrTextureSet('fabric', 2, 2);
    const leatherPbr = createPbrTextureSet('wood', 2, 2);
    const metalPbr = createPbrTextureSet('metal', 1, 1);
    const skinPbr = createPbrTextureSet('skin', 1, 1);
    for (const set of [fabricPbr, leatherPbr, metalPbr, skinPbr]) {
      if (set) {
        this.pbrSets.push(set);
      }
    }

    const skinMat = this.trackMaterial(
      applySkinSSS(
        new THREE.MeshStandardMaterial({
          color: 0xebb78d,
          roughness: 0.56,
          metalness: 0.02,
          roughnessMap: skinPbr?.roughnessMap,
          bumpMap: skinPbr?.bumpMap,
          bumpScale: 0.008,
        }),
      ),
    );
    // Forest-green adventurer tunic (smooth high-poly woven fabric PBR)
    this.torsoMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x3b7b37,
        roughness: 0.78,
        metalness: 0.04,
        roughnessMap: fabricPbr?.roughnessMap,
        aoMap: fabricPbr?.aoMap,
        aoMapIntensity: 0.55,
        bumpMap: fabricPbr?.bumpMap,
        bumpScale: 0.015,
        emissive: 0x000000,
        emissiveIntensity: 0,
      }),
    );
    const pantsMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x2f3845,
        roughness: 0.84,
        metalness: 0.04,
        roughnessMap: fabricPbr?.roughnessMap,
        aoMap: fabricPbr?.aoMap,
        aoMapIntensity: 0.5,
      }),
    );
    const leatherMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x62391c,
        roughness: 0.58,
        metalness: 0.08,
        roughnessMap: leatherPbr?.roughnessMap,
        aoMap: leatherPbr?.aoMap,
        aoMapIntensity: 0.55,
        bumpMap: leatherPbr?.bumpMap,
        bumpScale: 0.018,
      }),
    );
    // Warm oiled tanned-brown leather vest & armor material
    this.visorMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x874e26,
        roughness: 0.52,
        metalness: 0.1,
        roughnessMap: leatherPbr?.roughnessMap,
        aoMap: leatherPbr?.aoMap,
        aoMapIntensity: 0.5,
        bumpMap: leatherPbr?.bumpMap,
        bumpScale: 0.016,
        emissive: 0x000000,
        emissiveIntensity: 0,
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

    // Ranger portrait materials: silver steel buckles, navy waist sash, chestnut hair & russet beard
    const navySashMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x24527a, roughness: 0.82, flatShading: true }),
    );
    const vNeckMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x1e2c36, roughness: 0.88, flatShading: true }),
    );
    const silverBuckleMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd0d9e3,
        metalness: 0.88,
        roughness: 0.22,
        roughnessMap: metalPbr?.roughnessMap,
        bumpMap: metalPbr?.bumpMap,
        bumpScale: 0.01,
      }),
    );
    const hairBaseMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x5d3419, roughness: 0.84, flatShading: true }),
    );
    const hairLightMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7a4623, roughness: 0.82, flatShading: true }),
    );
    const browHairMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x452512, roughness: 0.88, flatShading: true }),
    );
    const beardMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xa84618, roughness: 0.84, flatShading: true }),
    );
    const beardLightMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xc45820, roughness: 0.82, flatShading: true }),
    );
    const eyeWhiteMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.35, flatShading: true }),
    );
    const eyeBlueMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x2d7ec4, roughness: 0.35, flatShading: true }),
    );
    const eyeDarkMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x14181e, roughness: 0.35, flatShading: true }),
    );
    const teethMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xf8f3eb, roughness: 0.4, flatShading: true }),
    );
    const noseSkinMat = this.trackMaterial(
      applySkinSSS(
        new THREE.MeshStandardMaterial({
          color: 0xe0a278,
          roughness: 0.56,
          roughnessMap: skinPbr?.roughnessMap,
        }),
      ),
    );
    const bedrollMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4c6e44, roughness: 0.88, flatShading: true }),
    );
    const canteenMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9aa6b5, metalness: 0.52, roughness: 0.38, flatShading: true }),
    );

    // 1. Forest-green tapered athletic tunic torso + dark V-neck notch + navy hip sash
    const torsoGeo = this.trackGeometry(createTaperedTorsoGeometry(0.32, 0.22, 0.68, 0.68, 7));
    const torso = new THREE.Mesh(torsoGeo, this.torsoMaterial);
    torso.position.set(0, 1.0, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.visualRoot.add(torso);

    const vNeck = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.085, 0.16, 4))),
      vNeckMat,
    );
    vNeck.rotation.x = Math.PI;
    vNeck.position.set(0, 1.24, 0.175);
    vNeck.scale.set(1.1, 1, 0.45);
    const hipSash = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.242, 0.275, 0.14, 7))),
      navySashMat,
    );
    hipSash.position.set(0, 0.76, 0);
    hipSash.scale.set(1.06, 1, 0.76);
    const hipTunic = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.255, 0.295, 0.16, 7))),
      this.torsoMaterial,
    );
    hipTunic.position.set(0, 0.62, 0);
    hipTunic.scale.set(1.04, 1, 0.72);
    hipTunic.castShadow = true;
    this.visualRoot.add(vNeck, hipSash, hipTunic);

    // 2. Open tanned-brown leather vest panels + raised collar lapels
    const vestPanelGeo = this.trackGeometry(createTaperedLimbGeometry(0.115, 0.095, 0.52, 5));
    for (const sx of [-0.155, 0.155]) {
      const panel = new THREE.Mesh(vestPanelGeo, this.visorMaterial);
      panel.position.set(sx, 1.03, 0.13);
      panel.scale.set(1.22, 1.0, 0.52);
      panel.rotation.y = sx < 0 ? 0.24 : -0.24;
      panel.castShadow = true;
      this.visualRoot.add(panel);

      // Vertical leather shoulder harness strap + silver square buckle (signature portrait detail!)
      const vStrap = new THREE.Mesh(
        this.trackGeometry(createTaperedLimbGeometry(0.044, 0.042, 0.42, 4)),
        leatherMat,
      );
      vStrap.position.set(sx * 1.12, 1.16, 0.165);
      vStrap.scale.set(1.05, 1.0, 0.42);
      const sBuckle = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(0.095, 0.082, 0.045)),
        silverBuckleMat,
      );
      sBuckle.position.set(sx * 1.15, 1.18, 0.188);
      this.visualRoot.add(vStrap, sBuckle);
    }

    // Back leather vest panel & raised collar wrap
    const vestBack = new THREE.Mesh(
      this.trackGeometry(createTaperedTorsoGeometry(0.325, 0.235, 0.54, 0.42, 6)),
      this.visorMaterial,
    );
    vestBack.position.set(0, 1.04, -0.075);
    vestBack.castShadow = true;
    const leatherCollar = new THREE.Mesh(
      this.trackGeometry(
        toFlatFaceted(new THREE.CylinderGeometry(0.22, 0.27, 0.14, 7, 1, true, Math.PI * 0.28, Math.PI * 1.44)),
      ),
      this.visorMaterial,
    );
    leatherCollar.position.set(0, 1.33, -0.01);
    leatherCollar.rotation.y = Math.PI;
    leatherCollar.scale.set(1.06, 1, 0.88);
    this.visualRoot.add(vestBack, leatherCollar);

    // Diagonal leather bandolier strap crossing from left shoulder to right hip
    const bandolier = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.046, 0.046, 0.72, 4)),
      leatherMat,
    );
    bandolier.position.set(0.0, 1.01, 0.195);
    bandolier.scale.set(1.15, 1.0, 0.36);
    bandolier.rotation.z = 0.64;
    this.visualRoot.add(bandolier);

    // Two horizontal front leather clasp tabs with small silver rivets
    for (const cy of [1.08, 0.88]) {
      const claspTab = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(0.15, 0.055, 0.04)),
        this.visorMaterial,
      );
      claspTab.position.set(0, cy, 0.185);
      const rivet = new THREE.Mesh(
        this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.022, 0))),
        silverBuckleMat,
      );
      rivet.position.set(0.045, cy, 0.205);
      this.visualRoot.add(claspTab, rivet);
    }

    // Thick brown leather belt, rectangular silver buckle & side pouch
    const beltGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.252, 0.268, 0.115, 7)));
    const belt = new THREE.Mesh(beltGeo, leatherMat);
    belt.position.set(0, 0.7, 0);
    belt.scale.set(1.08, 1, 0.78);
    belt.castShadow = true;
    const buckle = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.145, 0.115, 0.055)),
      silverBuckleMat,
    );
    buckle.position.set(0, 0.7, 0.208);
    const pouch = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.105, 0))),
      leatherMat,
    );
    pouch.position.set(0.27, 0.7, -0.04);
    pouch.scale.set(0.85, 1.05, 0.95);
    this.visualRoot.add(belt, buckle, pouch);

    // Angled leather shoulder pauldrons flaring over short forest-green sleeves
    const padGeo = this.trackGeometry(createFacetedPauldronGeometry(0.165));
    const lPad = new THREE.Mesh(padGeo, this.visorMaterial);
    lPad.position.set(-0.35, 1.27, 0);
    lPad.rotation.z = 0.28;
    lPad.castShadow = true;
    const rPad = new THREE.Mesh(padGeo, this.visorMaterial);
    rPad.position.set(0.35, 1.27, 0);
    rPad.rotation.z = -0.28;
    rPad.castShadow = true;
    this.visualRoot.add(lPad, rPad);

    // Contoured leather knee guards
    const kneeGeo = this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.085, 0)));
    const lKnee = new THREE.Mesh(kneeGeo, leatherMat);
    lKnee.position.set(0, -0.34, 0.085);
    lKnee.scale.set(1.1, 0.85, 0.6);
    const rKnee = new THREE.Mesh(kneeGeo, leatherMat);
    rKnee.position.set(0, -0.34, 0.085);
    rKnee.scale.set(1.1, 0.85, 0.6);
    this.leftLegPivot.add(lKnee);
    this.rightLegPivot.add(rKnee);

    // Compact sculpted leather ranger pack on -Z with silver clasps, bedroll & canteen
    const packGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.18, 0.21, 0.4, 6)));
    const pack = new THREE.Mesh(packGeo, leatherMat);
    pack.position.set(0, 0.99, -0.24);
    pack.scale.set(1.12, 1, 0.62);
    pack.castShadow = true;
    pack.receiveShadow = true;
    const packFlap = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.2, 0))),
      this.visorMaterial,
    );
    packFlap.position.set(0, 1.15, -0.24);
    packFlap.scale.set(1.12, 0.44, 0.68);
    const claspGeo = this.trackGeometry(new THREE.BoxGeometry(0.055, 0.065, 0.035));
    const cL = new THREE.Mesh(claspGeo, silverBuckleMat);
    cL.position.set(-0.1, 1.07, -0.37);
    const cR = new THREE.Mesh(claspGeo, silverBuckleMat);
    cR.position.set(0.1, 1.07, -0.37);
    const bedroll = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.085, 0.085, 0.44, 7))),
      bedrollMat,
    );
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, 1.25, -0.24);
    const canteen = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.088, 0))),
      canteenMat,
    );
    canteen.position.set(0.23, 0.94, -0.25);
    canteen.scale.set(0.82, 1.05, 0.78);
    this.visualRoot.add(pack, packFlap, cL, cR, bedroll, canteen);

    // Arms pivoted at shoulder (y = 1.24): short green sleeves, bare forearms & leather vambraces
    this.leftArmPivot = this.createArm(-0.37, 1.24, this.torsoMaterial, skinMat, this.visorMaterial, leatherMat);
    this.rightArmPivot = this.createArm(0.37, 1.24, this.torsoMaterial, skinMat, this.visorMaterial, leatherMat);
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

    // 2. Steel Blade (faceted beveled sword with fuller, winged crossguard & diamond pommel)
    const meleeG = new THREE.Group();
    const hilt = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.044, 0.04, 0.25, 6)),
      hiltMat,
    );
    hilt.rotation.x = Math.PI / 2;
    const pommel = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.078, 0))),
      goldMat,
    );
    pommel.position.set(0, 0, -0.14);
    const guard = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.048, 0.036, 0.36, 5)),
      goldMat,
    );
    guard.rotation.z = Math.PI / 2;
    guard.position.set(0, 0, 0.13);
    const blade = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.055, 0.072, 0.96, 4))),
      steelMat,
    );
    blade.scale.set(0.45, 1, 1.25);
    blade.rotation.x = Math.PI / 2;
    blade.position.set(0, 0, 0.62);
    blade.castShadow = true;
    const tip = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.08, 0.24, 4))),
      steelMat,
    );
    tip.scale.set(0.45, 1, 1.2);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(0, 0, 1.21);
    meleeG.add(hilt, pommel, guard, blade, tip);
    mountProp('melee', meleeG);

    // 3. Warbow (tapered recurve bow with wrapped grip & nocked arrow)
    const bowG = new THREE.Group();
    const bGrip = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.05, 0.05, 0.28, 6)),
      hiltMat,
    );
    bGrip.position.set(0, 0.06, 0.22);
    const bUpper = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.028, 0.045, 0.58, 6)),
      woodMat,
    );
    bUpper.position.set(0, 0.42, 0.17);
    bUpper.rotation.x = 0.24;
    const bLower = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.045, 0.028, 0.58, 6)),
      woodMat,
    );
    bLower.position.set(0, -0.3, 0.17);
    bLower.rotation.x = -0.24;
    const bowString = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.01, 0.01, 1.18, 4)),
      steelMat,
    );
    bowString.position.set(0, 0.06, 0.06);
    const arrowShaft = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.018, 0.018, 0.78, 5)),
      woodMat,
    );
    arrowShaft.rotation.x = Math.PI / 2;
    arrowShaft.position.set(0, 0.06, 0.42);
    const arrowHead = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.055, 0.15, 4))),
      steelMat,
    );
    arrowHead.rotation.x = Math.PI / 2;
    arrowHead.position.set(0, 0.06, 0.85);
    bowG.add(bGrip, bUpper, bLower, bowString, arrowShaft, arrowHead);
    mountProp('bow', bowG);

    // 4. Twin War Axe (tapered shaft + double-bearded faceted steel axe heads + brass collar)
    const axeG = new THREE.Group();
    const axeHaft = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.048, 0.042, 1.48, 6)),
      woodMat,
    );
    axeHaft.rotation.x = Math.PI / 2;
    axeHaft.position.set(0, 0, 0.62);
    axeHaft.castShadow = true;
    const axeCollar = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 6))),
      goldMat,
    );
    axeCollar.rotation.x = Math.PI / 2;
    axeCollar.position.set(0, 0, 1.1);
    const axeHeadGeo = this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.24, 0.42, 4)));
    axeHeadGeo.scale(0.22, 1, 1.15);
    const axeHeadL = new THREE.Mesh(axeHeadGeo, steelMat);
    axeHeadL.position.set(0, 0.22, 1.1);
    axeHeadL.rotation.z = Math.PI;
    axeHeadL.castShadow = true;
    const axeHeadR = new THREE.Mesh(axeHeadGeo, steelMat);
    axeHeadR.position.set(0, -0.22, 1.1);
    axeHeadR.castShadow = true;
    axeG.add(axeHaft, axeCollar, axeHeadL, axeHeadR);
    mountProp('battle_axe', axeG);

    // 5. Vanguard Halberd (long polearm, spear tip, crescent blade & crimson tassel)
    const halbG = new THREE.Group();
    const hShaft = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.046, 0.042, 1.95, 6)),
      darkIronMat,
    );
    hShaft.rotation.x = Math.PI / 2;
    hShaft.position.set(0, 0, 0.82);
    const hTassel = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.09, 0.24, 5))),
      crimsonMat,
    );
    hTassel.position.set(0, -0.1, 1.38);
    const hBlade = new THREE.Mesh(axeHeadGeo, steelMat);
    hBlade.scale.set(1, 1.15, 1.15);
    hBlade.position.set(0, 0.24, 1.48);
    hBlade.rotation.z = Math.PI;
    hBlade.castShadow = true;
    const hSpear = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.088, 0.48, 4))),
      goldMat,
    );
    hSpear.rotation.x = Math.PI / 2;
    hSpear.position.set(0, 0, 1.98);
    halbG.add(hShaft, hTassel, hBlade, hSpear);
    mountProp('halberd', halbG);

    // 6. Runed Greatsword (faceted broad claymore, winged gold guard & glowing cyan rune spine)
    const gsG = new THREE.Group();
    const gsHilt = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.05, 0.045, 0.42, 6)),
      hiltMat,
    );
    gsHilt.rotation.x = Math.PI / 2;
    gsHilt.position.set(0, 0, 0.05);
    const gsGuard = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.065, 0.048, 0.62, 5)),
      goldMat,
    );
    gsGuard.rotation.z = Math.PI / 2;
    gsGuard.position.set(0, 0, 0.28);
    const gsBlade = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.085, 0.125, 1.56, 4))),
      steelMat,
    );
    gsBlade.scale.set(1.1, 1, 0.42);
    gsBlade.rotation.x = Math.PI / 2;
    gsBlade.position.set(0, 0, 1.1);
    gsBlade.castShadow = true;
    const gsRune = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.04, 0.055, 1.26, 4))),
      runeMat,
    );
    gsRune.scale.set(1.0, 1, 0.68);
    gsRune.rotation.x = Math.PI / 2;
    gsRune.position.set(0, 0, 1.08);
    const gsTip = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.13, 0.36, 4))),
      steelMat,
    );
    gsTip.scale.set(1.0, 1, 0.45);
    gsTip.rotation.x = Math.PI / 2;
    gsTip.position.set(0, 0, 2.02);
    gsG.add(gsHilt, gsGuard, gsBlade, gsRune, gsTip);
    mountProp('greatsword', gsG);

    // 7. Glacier Glaive (sweeping crystal blade on tapered silver pole)
    const fgG = new THREE.Group();
    const fgShaft = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.05, 0.046, 1.85, 6)),
      steelMat,
    );
    fgShaft.rotation.x = Math.PI / 2;
    fgShaft.position.set(0, 0, 0.78);
    const fgCollar = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.13, 0))),
      goldMat,
    );
    fgCollar.position.set(0, 0, 1.48);
    const fgBlade = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.11, 0.16, 1.06, 4))),
      runeMat,
    );
    fgBlade.scale.set(0.32, 1, 1.25);
    fgBlade.rotation.x = Math.PI / 2;
    fgBlade.position.set(0, 0.12, 1.98);
    fgBlade.castShadow = true;
    const fgPoint = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.15, 0.44, 4))),
      runeMat,
    );
    fgPoint.scale.set(0.4, 1, 1.25);
    fgPoint.rotation.x = Math.PI / 2;
    fgPoint.position.set(0, 0.12, 2.66);
    fgG.add(fgShaft, fgCollar, fgBlade, fgPoint);
    mountProp('frost_glaive', fgG);

    // 8. The Duskblade (colossal obsidian & gold solar claymore with ember core)
    const sbG = new THREE.Group();
    const sbHilt = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.055, 0.048, 0.48, 6)),
      hiltMat,
    );
    sbHilt.rotation.x = Math.PI / 2;
    sbHilt.position.set(0, 0, 0.05);
    const sbPommel = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.11, 0))),
      goldMat,
    );
    sbPommel.position.set(0, 0, -0.2);
    const sbGuard = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.085, 0.06, 0.78, 5)),
      goldMat,
    );
    sbGuard.rotation.z = Math.PI / 2;
    sbGuard.position.set(0, 0, 0.3);
    const sbBlade = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.13, 0.19, 1.92, 4))),
      darkIronMat,
    );
    sbBlade.scale.set(1.15, 1, 0.38);
    sbBlade.rotation.x = Math.PI / 2;
    sbBlade.position.set(0, 0, 1.32);
    sbBlade.castShadow = true;
    const sbCore = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.055, 0.085, 1.72, 4))),
      sunEmberMat,
    );
    sbCore.scale.set(1.0, 1, 0.65);
    sbCore.rotation.x = Math.PI / 2;
    sbCore.position.set(0, 0, 1.3);
    const sbTip = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.2, 0.5, 4))),
      goldMat,
    );
    sbTip.scale.set(1.1, 1, 0.42);
    sbTip.rotation.x = Math.PI / 2;
    sbTip.position.set(0, 0, 2.48);
    sbG.add(sbHilt, sbPommel, sbGuard, sbBlade, sbCore, sbTip);
    mountProp('sunblade', sbG);

    // 3. Sculpted Rugged Ranger Head, Ears, Blue Eyes, Full Auburn Beard & Spiky Tousled Hair (NO CAP!)
    const headGeo = this.trackGeometry(createSculptedHeadGeometry(0.245));
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.set(0, 1.61, 0);
    head.castShadow = true;
    head.receiveShadow = true;
    this.visualRoot.add(head);

    // Sculpted ears on left & right sides
    const earGeo = this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.058, 0)));
    for (const ex of [-0.235, 0.235]) {
      const ear = new THREE.Mesh(earGeo, noseSkinMat);
      ear.position.set(ex, 1.59, -0.01);
      ear.scale.set(0.55, 1.15, 0.85);
      this.visualRoot.add(ear);
    }

    // Thick dark-brown brows & expressive sky-blue eyes on +Z
    const eyeBgGeo = this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.048, 0)));
    const irisGeo = this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.032, 0)));
    const pupilGeo = this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.018, 0)));
    const browGeo = this.trackGeometry(createTaperedLimbGeometry(0.025, 0.02, 0.125, 4));
    for (const ex of [-0.09, 0.09]) {
      const eWhite = new THREE.Mesh(eyeBgGeo, eyeWhiteMat);
      eWhite.position.set(ex, 1.635, 0.22);
      eWhite.scale.set(1.12, 0.92, 0.42);
      const iris = new THREE.Mesh(irisGeo, eyeBlueMat);
      iris.position.set(ex, 1.632, 0.234);
      iris.scale.set(1.0, 1.0, 0.42);
      const pupil = new THREE.Mesh(pupilGeo, eyeDarkMat);
      pupil.position.set(ex, 1.632, 0.242);
      pupil.scale.set(1.0, 1.0, 0.42);
      const brow = new THREE.Mesh(browGeo, browHairMat);
      brow.position.set(ex, 1.702, 0.232);
      brow.rotation.z = Math.PI / 2 + (ex < 0 ? -0.14 : 0.14);
      this.visualRoot.add(eWhite, iris, pupil, brow);
    }

    // Prominent sculpted low-poly nose
    const nose = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.042, 0.095, 4))),
      noseSkinMat,
    );
    nose.position.set(0, 1.575, 0.255);
    nose.rotation.x = Math.PI / 2;
    nose.scale.set(0.95, 1.0, 1.15);
    this.visualRoot.add(nose);

    // Signature full russet-ginger beard, cheek side-beard, mustache & confident white grin
    const chinBeard = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.215, 0))),
      beardMat,
    );
    chinBeard.position.set(0, 1.44, 0.09);
    chinBeard.scale.set(1.1, 0.82, 0.92);
    chinBeard.castShadow = true;

    const beardPoint = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.14, 0.18, 5))),
      beardLightMat,
    );
    beardPoint.rotation.x = Math.PI;
    beardPoint.position.set(0, 1.355, 0.14);
    beardPoint.scale.set(1.15, 1.0, 0.85);

    const cheekBeardGeo = this.trackGeometry(createTaperedLimbGeometry(0.055, 0.075, 0.19, 5));
    for (const bx of [-0.185, 0.185]) {
      const cb = new THREE.Mesh(cheekBeardGeo, beardMat);
      cb.position.set(bx, 1.49, 0.08);
      cb.rotation.z = bx < 0 ? 0.24 : -0.24;
      this.visualRoot.add(cb);
    }

    const mustache = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.036, 0.036, 0.23, 5)),
      beardLightMat,
    );
    mustache.rotation.z = Math.PI / 2;
    mustache.position.set(0, 1.52, 0.235);
    mustache.scale.set(1.0, 1.0, 0.72);

    const smile = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.14, 0.038, 0.035)),
      teethMat,
    );
    smile.position.set(0, 1.482, 0.238);
    this.visualRoot.add(chinBeard, beardPoint, mustache, smile);

    // Rich chestnut-brown sculpted tousled spiky hair (smooth rear dome + 7 spiky crown tufts!)
    const hairBack = new THREE.Mesh(
      this.trackGeometry(
        toFlatFaceted(new THREE.SphereGeometry(0.262, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.64)),
      ),
      hairBaseMat,
    );
    hairBack.position.set(0, 1.655, -0.025);
    hairBack.rotation.x = -0.28;
    hairBack.castShadow = true;
    this.visualRoot.add(hairBack);

    const hairNape = new THREE.Mesh(
      this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.235, 0))),
      hairBaseMat,
    );
    hairNape.position.set(0, 1.56, -0.085);
    hairNape.scale.set(1.06, 0.85, 0.82);
    hairNape.castShadow = true;
    this.visualRoot.add(hairNape);

    // Layered spiky swept hair tufts rising across the crown (matches Leonardo portrait silhouette)
    const tuftGeo = this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.1, 0.24, 5)));
    const tuftSpecs: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      scale: [number, number, number];
      light: boolean;
    }> = [
      { pos: [-0.04, 1.91, 0.06], rot: [0.22, 0.2, -0.34], scale: [1.15, 1.2, 1.0], light: true },
      { pos: [0.09, 1.89, 0.1], rot: [0.35, -0.15, -0.52], scale: [1.05, 1.15, 0.95], light: true },
      { pos: [-0.15, 1.85, 0.02], rot: [0.1, 0.3, 0.38], scale: [1.0, 1.05, 0.95], light: false },
      { pos: [0.18, 1.81, 0.02], rot: [0.18, -0.3, -0.78], scale: [0.95, 1.0, 0.9], light: true },
      { pos: [0.0, 1.87, -0.1], rot: [-0.36, 0.1, -0.22], scale: [1.15, 1.1, 1.05], light: false },
      { pos: [-0.13, 1.81, -0.14], rot: [-0.45, 0.4, 0.3], scale: [1.0, 0.98, 0.95], light: false },
      { pos: [0.14, 1.81, -0.12], rot: [-0.42, -0.35, -0.42], scale: [1.0, 0.98, 0.95], light: true },
    ];
    for (const t of tuftSpecs) {
      const tuft = new THREE.Mesh(tuftGeo, t.light ? hairLightMat : hairBaseMat);
      tuft.position.set(...t.pos);
      tuft.rotation.set(...t.rot);
      tuft.scale.set(...t.scale);
      tuft.castShadow = true;
      this.visualRoot.add(tuft);
    }

    // Sculpted high-poly flowing crimson ranger cloak (Everpath reference centerpiece)
    const cloakGeo = this.trackGeometry(new THREE.PlaneGeometry(0.68, 1.08, 14, 18));
    // Anchor top edge at y=0, drape downward and flare gracefully toward hem
    const cPos = cloakGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i += 1) {
      const x = cPos.getX(i);
      const y = cPos.getY(i) - 0.54; // 0 at shoulders down to -1.08 at hem
      const t = Math.min(1, Math.max(0, -y / 1.08));
      const flare = 1 + t * 0.42;
      const drapeZ = -0.05 - t * t * 0.22 + Math.cos(x * 8.0) * 0.02 * t;
      cPos.setXYZ(i, x * flare, y, drapeZ);
    }
    cPos.needsUpdate = true;
    toSmoothHighPoly(cloakGeo);
    this.cloakBasePositions = new Float32Array(cPos.array);

    const cloakMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x8f2424,
        roughness: 0.76,
        metalness: 0.04,
        roughnessMap: fabricPbr?.roughnessMap,
        aoMap: fabricPbr?.aoMap,
        aoMapIntensity: 0.6,
        bumpMap: fabricPbr?.bumpMap,
        bumpScale: 0.018,
        side: THREE.DoubleSide,
      }),
    );
    this.cloakMesh = new THREE.Mesh(cloakGeo, cloakMat);
    this.cloakMesh.name = 'hero-cloak';
    this.cloakMesh.position.set(0, 1.32, -0.14);
    this.cloakMesh.castShadow = true;
    this.cloakMesh.receiveShadow = true;
    this.cloakMesh.userData.skipOutline = true;
    this.visualRoot.add(this.cloakMesh);

    // Subtle high-poly silhouette outline preserving smooth PBR shading & SSS
    const outlineMat = applyCartoonOutlines(this.visualRoot, {
      thickness: 0.01,
      colorHex: 0x16110e,
      minRadius: 0.085,
    });
    if (outlineMat) {
      this.trackMaterial(outlineMat);
    }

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

    // Crisp grounded contact shadow disc (scales dynamically with jump height for platforming clarity)
    const blobGeo = this.trackGeometry(new THREE.CircleGeometry(0.48, 16));
    blobGeo.rotateX(-Math.PI / 2);
    this.shadowBlobMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0x0b0807,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      }),
    );
    this.shadowBlobMesh = new THREE.Mesh(blobGeo, this.shadowBlobMat);
    this.shadowBlobMesh.position.y = 0.022;
    this.root.add(this.shadowBlobMesh);
  }

  public setMenuShowcasePose(elapsedSeconds: number, weaponId = 'melee'): void {
    this.activeWeaponId = weaponId;
    for (const [id, group] of this.weaponProps.entries()) {
      group.visible = id === weaponId;
    }
    this.root.position.set(0, 0, 0);
    // Everpath-inspired heroic 3/4 rear silhouette facing outward toward the golden-hour vista
    this.visualRoot.rotation.set(0, Math.PI - 0.36 + Math.sin(elapsedSeconds * 0.45) * 0.04, 0);
    const breathe = 1 + Math.sin(elapsedSeconds * 1.9) * 0.015;
    this.visualRoot.scale.set(1 / Math.sqrt(breathe), breathe, 1 / Math.sqrt(breathe));
    this.visualRoot.position.y = Math.sin(elapsedSeconds * 1.9) * 0.012;
    this.leftLegPivot.rotation.x = 0.08;
    this.rightLegPivot.rotation.x = -0.08;
    this.leftArmPivot.rotation.x = -0.1 + Math.sin(elapsedSeconds * 1.4) * 0.03;
    this.rightArmPivot.rotation.x = -0.32 + Math.sin(elapsedSeconds * 1.4 + 0.8) * 0.04;
    this.leftArmPivot.position.z = 0;
    this.rightArmPivot.position.z = 0;
    this.animateCloak(elapsedSeconds, 0.35);
    this.dashRingMesh.visible = false;
    this.shadowBlobMesh.position.y = 0.022;
    this.shadowBlobMesh.scale.setScalar(1);
    this.shadowBlobMat.opacity = 0.36;
  }

  private animateCloak(elapsedSeconds: number, speedFactor: number): void {
    const pos = this.cloakMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const base = this.cloakBasePositions;
    const wind = 0.065 + speedFactor * 0.14;
    const lift = speedFactor * 0.32;
    for (let i = 0; i < pos.count; i += 1) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const bz = base[i * 3 + 2];
      const t = Math.min(1, Math.max(0, -by / 1.08));
      const wave =
        Math.sin(elapsedSeconds * (3.2 + speedFactor * 4.5) - t * 4.2 + bx * 3.0) * wind * t * t;
      const swayX = Math.sin(elapsedSeconds * 2.1 - t * 2.5) * 0.04 * t;
      pos.setXYZ(i, bx + swayX, by + Math.abs(wave) * 0.18 * t, bz - lift * t * t + wave);
    }
    pos.needsUpdate = true;
    this.cloakMesh.geometry.computeVertexNormals();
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
    this.shadowBlobMesh.position.y = groundY + 0.022 - pos.y;
    const airHeight = Math.max(0, pos.y - groundY);
    const blobScale = Math.max(0.42, 1 - airHeight * 0.14);
    this.shadowBlobMesh.scale.setScalar(blobScale);
    this.shadowBlobMat.opacity = Math.max(0.12, 0.36 - airHeight * 0.06);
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
      this.visualRoot.scale.set(1, 1, 1);
      this.leftArmPivot.rotation.x += (0.2 - this.leftArmPivot.rotation.x) * swingBlend;
      this.rightArmPivot.rotation.x += (0.2 - this.rightArmPivot.rotation.x) * swingBlend;
    } else {
      this.deathFall = 0;
      this.visualRoot.rotation.z = 0;

      // Megabonk squash-and-stretch on jump takeoff, landing impact & dash burst
      if (this.wasGrounded && !isGrounded) {
        this.squashY = 1.24;
      } else if (!this.wasGrounded && isGrounded) {
        this.squashY = 0.76;
      } else if (isDashing) {
        this.squashY = Math.min(this.squashY, 0.92);
      }
      this.wasGrounded = isGrounded;
      this.squashY += (1 - this.squashY) * (1 - Math.exp(-15 * deltaSeconds));
      const invSqrt = 1 / Math.sqrt(Math.max(0.55, this.squashY));
      this.visualRoot.scale.set(invSqrt, this.squashY, invSqrt);

      let runHop = 0;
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
        this.stridePhase += deltaSeconds * 14;
        const swing = Math.sin(this.stridePhase) * 0.64;
        runHop = Math.abs(Math.sin(this.stridePhase)) * 0.085;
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
      this.visualRoot.position.y = runHop;

      // Crisp alternating fists/melee cleave with dynamic torso twist or bow recoil
      const isRanged = this.activeWeaponId === 'bow';
      if (isRanged) {
        const recoil = attackProgress > 0 ? Math.sin(attackProgress * Math.PI) * 0.28 : 0;
        this.rightArmPivot.rotation.x = -Math.PI / 2 - recoil;
        this.rightArmPivot.position.z = -recoil * 0.45;
        this.leftArmPivot.position.z = 0;
      } else if (attackProgress > 0) {
        const punchArc = Math.sin(attackProgress * Math.PI);
        const punchAngle = -1.75 * punchArc;
        const twistDir = punchHand === 'right' || this.activeWeaponId !== 'fists' ? -1 : 1;
        this.visualRoot.rotation.y += twistDir * punchArc * 0.34;
        if (punchHand === 'right' || this.activeWeaponId !== 'fists') {
          this.rightArmPivot.rotation.x = punchAngle;
          this.rightArmPivot.position.z = punchArc * 0.36;
          this.leftArmPivot.position.z = 0;
        } else {
          this.leftArmPivot.rotation.x = punchAngle;
          this.leftArmPivot.position.z = punchArc * 0.36;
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

    this.cloakPhase += deltaSeconds;
    const cloakSpeed = !isAlive ? 0 : isDashing ? 1.8 : isMoving ? 0.95 : 0.25;
    this.animateCloak(this.cloakPhase, cloakSpeed);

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

    for (const set of this.pbrSets) {
      set.dispose();
    }
    this.pbrSets.length = 0;
  }

  private createLimb(
    offsetX: number,
    hipY: number,
    upperMat: THREE.Material,
    bootMat: THREE.Material,
    upperW: number,
    upperH: number,
    _upperD: number,
    bootW: number,
    bootH: number,
    bootD: number,
  ): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(offsetX, hipY, 0);

    const legGeo = this.trackGeometry(
      createTaperedLimbGeometry(upperW * 0.54, upperW * 0.39, upperH, 6),
    );
    const leg = new THREE.Mesh(legGeo, upperMat);
    leg.position.y = -upperH / 2;
    leg.castShadow = true;
    leg.receiveShadow = true;
    pivot.add(leg);

    const bootGeo = this.trackGeometry(createFacetedBootGeometry(bootW * 0.48, bootH, bootD));
    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -upperH - bootH / 2 + 0.02, 0.03);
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
    vambraceMat: THREE.Material,
    cuffMat: THREE.Material,
  ): THREE.Group {
    const pivot = new THREE.Group();
    pivot.position.set(offsetX, shoulderY, 0);

    // Short forest-green tunic sleeve on upper arm
    const sleeveGeo = this.trackGeometry(createTaperedLimbGeometry(0.098, 0.082, 0.18, 6));
    const sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
    sleeve.position.y = -0.09;
    sleeve.castShadow = true;
    sleeve.receiveShadow = true;
    pivot.add(sleeve);

    // Bare muscular forearm below short sleeve
    const forearmGeo = this.trackGeometry(createTaperedLimbGeometry(0.078, 0.068, 0.14, 6));
    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.position.y = -0.23;
    forearm.castShadow = true;
    pivot.add(forearm);

    // Chunky brown leather wrist vambrace / gauntlet with dark cuff trim (matches portrait!)
    const bracerGeo = this.trackGeometry(createTaperedLimbGeometry(0.084, 0.076, 0.15, 6));
    const bracer = new THREE.Mesh(bracerGeo, vambraceMat);
    bracer.position.y = -0.34;
    bracer.castShadow = true;
    const bracerRim = new THREE.Mesh(
      this.trackGeometry(createTaperedLimbGeometry(0.09, 0.088, 0.04, 6)),
      cuffMat,
    );
    bracerRim.position.y = -0.275;
    pivot.add(bracer, bracerRim);

    // Sculpted faceted hand
    const handGeo = this.trackGeometry(toFlatFaceted(new THREE.DodecahedronGeometry(0.078, 0)));
    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.y = -0.44;
    hand.scale.set(0.92, 1.05, 0.92);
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
