import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, BossArchetype } from '../data';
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
import { applySnowIceSSS } from '../render/pbr-materials';
import {
  attachPropToBone,
  ProceduralRigAnimator,
  setMaterialsEmissive,
  type QuaterniusAssetRegistry,
  type QuaterniusModelId,
} from '../render/quaternius-assets';
import type { WaveArchetypeId } from '../systems/waves';

export type DynamicBossId =
  | 'harvest_golem'
  | 'bandit_chief'
  | 'yeti'
  | 'frost_golem'
  | 'warlord';

export type DynamicBossState =
  | 'chase'
  | 'swipe_windup'
  | 'slam_windup'
  | 'charge_windup'
  | 'charging'
  | 'spin_windup'
  | 'spinning'
  | 'recover'
  | 'dead';

export interface DynamicBossEvent {
  type: 'swipe' | 'slam' | 'charge' | 'spin' | 'summon' | 'freeze' | 'volley';
  origin: Vec3;
  radius: number;
  damage: number;
  hitPlayer: boolean;
  knockbackX: number;
  knockbackZ: number;
  phaseChanged?: 2 | 3;
  summon?: { archetypeId: WaveArchetypeId; count: number };
  freezeZone?: { position: Vec3; radius: number; durationSeconds: number };
  projectiles?: Array<{
    origin: Vec3;
    velocity: Vec3;
    gravity: number;
    colorHex: number;
    chillSlowMultiplier?: number;
    chillDurationSeconds?: number;
  }>;
}

const CHARACTER_OFFSET = 0.02;
const KNOCKBACK_DAMPING = 10;
const TURN_RATE = 6.0;

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

function wrapAngleDelta(delta: number): number {
  let r = delta;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export class DynamicBossController {
  public readonly bossId: DynamicBossId;
  public readonly name: string;

  private readonly physics: PhysicsWorld;
  private readonly cfg: BossArchetype;
  private readonly centerY: number;
  private maxBoundX: number;
  private maxBoundZ: number;

  private body: RAPIER.RigidBody | null;
  private collider: RAPIER.Collider | null;
  private controller: RAPIER.KinematicCharacterController | null;

  private posX: number;
  private posZ: number;
  private visualHeightY = 0;
  private facingYaw = 0;
  private health: HealthState;
  private phase: 1 | 2 | 3 = 1;
  private phase2Announced = false;
  private phase3Announced = false;

  private state: DynamicBossState = 'chase';
  private phaseRemaining = 0;
  private attackCooldown = 0;
  private slamCooldown = 2.6;
  private chargeCooldown = 3.2;
  private spinCooldown = 4.5;
  private summonCooldown = 4.8;
  private freezeCooldown = 4.2;
  private volleyCooldown = 3.0;
  private spinTickRemaining = 0;
  private chargeDirX = 0;
  private chargeDirZ = 1;
  private chargeHitDealt = false;
  private leapStartX = 0;
  private leapStartZ = 0;
  private leapTargetX = 0;
  private leapTargetZ = 0;
  private slamDuration = 0.85;
  private pendingPhaseAnnouncement: 2 | 3 | null = null;

  private knockbackVx = 0;
  private knockbackVz = 0;
  private hitFlashRemaining = 0;
  private moving = false;
  private deathTimer = 0;
  private disposed = false;

  public constructor(
    physics: PhysicsWorld,
    bossId: DynamicBossId,
    cfg: BossArchetype,
    arenaBounds: ArenaBounds,
    spawn: { x: number; z: number },
  ) {
    this.physics = physics;
    this.bossId = bossId;
    this.name = cfg.name;
    this.cfg = cfg;
    const halfH = cfg.colliderHalfHeight ?? 1.0;
    const radius = cfg.colliderRadius ?? 0.92;
    this.centerY = halfH + radius;
    this.maxBoundX = arenaBounds.halfWidth - radius;
    this.maxBoundZ = arenaBounds.halfDepth - radius;
    this.posX = clamp(spawn.x, -this.maxBoundX, this.maxBoundX);
    this.posZ = clamp(spawn.z, -this.maxBoundZ, this.maxBoundZ);
    this.health = createHealth(cfg.maxHp ?? 700);
    this.slamDuration = cfg.slamWindupSeconds ?? 0.85;

    const handle = this.physics.addKinematicCapsule(halfH, radius, {
      x: this.posX,
      y: this.centerY + CHARACTER_OFFSET,
      z: this.posZ,
    });
    this.body = handle.body;
    this.collider = handle.collider;
    this.controller = this.physics.createCharacterController(CHARACTER_OFFSET);
  }

  public updateFixed(
    fixedDt: number,
    playerPos: Vec3,
    playerAlive: boolean,
  ): DynamicBossEvent | null {
    if (this.disposed) return null;

    tickHealthTimers(this.health, fixedDt);
    this.hitFlashRemaining = Math.max(0, this.hitFlashRemaining - fixedDt);
    this.attackCooldown = Math.max(0, this.attackCooldown - fixedDt);
    this.slamCooldown = Math.max(0, this.slamCooldown - fixedDt);
    this.chargeCooldown = Math.max(0, this.chargeCooldown - fixedDt);
    this.spinCooldown = Math.max(0, this.spinCooldown - fixedDt);
    this.summonCooldown = Math.max(0, this.summonCooldown - fixedDt);
    this.freezeCooldown = Math.max(0, this.freezeCooldown - fixedDt);
    this.volleyCooldown = Math.max(0, this.volleyCooldown - fixedDt);

    if (!this.health.alive) {
      this.deathTimer += fixedDt;
      this.moving = false;
      this.visualHeightY = 0;
      return null;
    }

    const kbDecay = Math.exp(-KNOCKBACK_DAMPING * fixedDt);
    this.knockbackVx *= kbDecay;
    this.knockbackVz *= kbDecay;

    const dx = playerPos.x - this.posX;
    const dz = playerPos.z - this.posZ;
    const dist = Math.hypot(dx, dz);
    const dirX = dist > 1e-4 ? dx / dist : 0;
    const dirZ = dist > 1e-4 ? dz / dist : 1;

    const baseSpeed = this.cfg.moveSpeed ?? 3.2;
    const attackRange = this.cfg.attackRange ?? 2.8;
    const slamRadius = this.cfg.slamRadius ?? 6.0;
    const spinRadius = this.cfg.spinRadius ?? 4.5;
    const baseDamage = this.cfg.damage ?? 20;
    const kbPower = this.cfg.knockback ?? 9.0;

    let moveX = 0;
    let moveZ = 0;
    let speed = baseSpeed;
    let event: DynamicBossEvent | null = null;

    if (this.pendingPhaseAnnouncement !== null) {
      const announced = this.pendingPhaseAnnouncement;
      this.pendingPhaseAnnouncement = null;
      event = {
        type: 'swipe',
        origin: this.getPosition(),
        radius: 0,
        damage: 0,
        hitPlayer: false,
        knockbackX: 0,
        knockbackZ: 0,
        phaseChanged: announced,
      };
    }

    if (this.state === 'slam_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      const p = clamp(1 - this.phaseRemaining / Math.max(0.05, this.slamDuration), 0, 1);
      if (this.bossId === 'yeti') {
        this.posX = this.leapStartX + (this.leapTargetX - this.leapStartX) * p;
        this.posZ = this.leapStartZ + (this.leapTargetZ - this.leapStartZ) * p;
        this.visualHeightY = Math.sin(p * Math.PI) * 5.2;
      } else {
        this.visualHeightY = p * 0.35;
      }
      if (this.phaseRemaining <= 0) {
        this.visualHeightY = 0;
        this.state = 'recover';
        this.phaseRemaining = this.cfg.slamRecoverSeconds ?? 1.2;
        this.slamCooldown = this.cfg.slamCooldownSeconds ?? 5.5;
        const kb = computeKnockback(this.getPosition(), playerPos, kbPower * 1.25);
        const jumpClear = this.cfg.slamJumpClearanceY ?? 1.2;
        const hitPlayer =
          playerAlive &&
          Math.hypot(playerPos.x - this.posX, playerPos.z - this.posZ) <= slamRadius &&
          playerPos.y < jumpClear;
        const freezeZone =
          this.bossId === 'frost_golem' || (this.bossId === 'warlord' && this.phase >= 3)
            ? {
                position: this.getPosition(),
                radius: this.cfg.freezeZoneRadius ?? 5.0,
                durationSeconds: this.cfg.freezeZoneDurationSeconds ?? 7.5,
              }
            : undefined;
        event = {
          type: freezeZone ? 'freeze' : 'slam',
          origin: this.getPosition(),
          radius: slamRadius,
          damage: this.cfg.slamDamage ?? baseDamage,
          hitPlayer,
          knockbackX: kb.x,
          knockbackZ: kb.z,
          freezeZone,
        };
      }
    } else if (this.state === 'charge_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      this.facingYaw = Math.atan2(this.chargeDirX, this.chargeDirZ);
      if (this.phaseRemaining <= 0) {
        this.state = 'charging';
        this.phaseRemaining = this.cfg.chargeDurationSeconds ?? 0.65;
        this.chargeHitDealt = false;
      }
    } else if (this.state === 'charging') {
      this.phaseRemaining -= fixedDt;
      moveX = this.chargeDirX;
      moveZ = this.chargeDirZ;
      speed = this.cfg.chargeSpeed ?? 16;
      this.moving = true;
      if (playerAlive && !this.chargeHitDealt && dist <= (this.cfg.colliderRadius ?? 0.9) + 1.1) {
        this.chargeHitDealt = true;
        const kb = computeKnockback(this.getPosition(), playerPos, kbPower * 1.3);
        event = {
          type: 'charge',
          origin: this.getPosition(),
          radius: 1.8,
          damage: this.cfg.chargeDamage ?? baseDamage,
          hitPlayer: true,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
      if (this.phaseRemaining <= 0) {
        this.state = 'recover';
        this.phaseRemaining = this.cfg.chargeRecoverSeconds ?? 0.9;
        this.chargeCooldown = this.cfg.chargeCooldownSeconds ?? 5.5;
      }
    } else if (this.state === 'spin_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      if (this.phaseRemaining <= 0) {
        this.state = 'spinning';
        this.phaseRemaining = this.cfg.spinDurationSeconds ?? 1.4;
        this.spinTickRemaining = 0;
      }
    } else if (this.state === 'spinning') {
      this.phaseRemaining -= fixedDt;
      this.spinTickRemaining -= fixedDt;
      this.facingYaw += fixedDt * 18;
      moveX = dirX;
      moveZ = dirZ;
      speed = baseSpeed * 0.78;
      this.moving = true;
      if (this.spinTickRemaining <= 0) {
        this.spinTickRemaining = this.cfg.spinTickIntervalSeconds ?? 0.4;
        const kb = computeKnockback(this.getPosition(), playerPos, kbPower * 0.85);
        event = {
          type: 'spin',
          origin: this.getPosition(),
          radius: spinRadius,
          damage: this.cfg.spinTickDamage ?? Math.round(baseDamage * 0.6),
          hitPlayer: playerAlive && dist <= spinRadius,
          knockbackX: kb.x,
          knockbackZ: kb.z,
        };
      }
      if (this.phaseRemaining <= 0) {
        this.state = 'recover';
        this.phaseRemaining = this.cfg.spinRecoverSeconds ?? 0.95;
        this.spinCooldown = this.cfg.spinCooldownSeconds ?? 6.0;
      }
    } else if (this.state === 'swipe_windup') {
      this.phaseRemaining -= fixedDt;
      this.moving = false;
      if (this.phaseRemaining <= 0) {
        this.state = 'recover';
        this.phaseRemaining = 0.45;
        this.attackCooldown = this.cfg.attackCooldownSeconds ?? 1.35;
        const kb = computeKnockback(this.getPosition(), playerPos, kbPower);
        event = {
          type: 'swipe',
          origin: this.getPosition(),
          radius: attackRange,
          damage: baseDamage,
          hitPlayer: playerAlive && dist <= attackRange + 0.7,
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
      // Summon abilities (Harvest Golem crows, Bandit Chief riders, Warlord phase 3)
      if (
        !event &&
        this.summonCooldown <= 0 &&
        (this.bossId === 'harvest_golem' ||
          this.bossId === 'bandit_chief' ||
          (this.bossId === 'warlord' && this.phase >= 3))
      ) {
        this.summonCooldown = this.cfg.summonCooldownSeconds ?? 7.5;
        const archetypeId: WaveArchetypeId =
          this.bossId === 'harvest_golem'
            ? 'crow'
            : this.bossId === 'bandit_chief'
              ? 'bandit_rider'
              : 'snow_wolf';
        event = {
          type: 'summon',
          origin: this.getPosition(),
          radius: 0,
          damage: 0,
          hitPlayer: false,
          knockbackX: 0,
          knockbackZ: 0,
          summon: { archetypeId, count: this.cfg.summonCount ?? 2 },
        };
      } else if (
        !event &&
        this.volleyCooldown <= 0 &&
        dist >= 4.5 &&
        dist <= 22 &&
        (this.bossId === 'bandit_chief' ||
          this.bossId === 'frost_golem' ||
          (this.bossId === 'warlord' && this.phase >= 2))
      ) {
        this.volleyCooldown = 3.6;
        const pSpeed = this.cfg.projectileSpeed ?? 23;
        const baseYaw = Math.atan2(dirX, dirZ);
        const isFrost = this.bossId === 'frost_golem' || this.bossId === 'warlord';
        const launchOffset = (this.cfg.colliderRadius ?? 0.9) + 0.65;
        const projectiles = [-0.2, 0, 0.2].map((off) => {
          const a = baseYaw + off;
          const sx = Math.sin(a);
          const cz = Math.cos(a);
          return {
            origin: {
              x: this.posX + sx * launchOffset,
              y: 1.8,
              z: this.posZ + cz * launchOffset,
            },
            velocity: { x: sx * pSpeed, y: 0.4, z: cz * pSpeed },
            gravity: 0.35,
            colorHex: isFrost ? 0x7fd4ff : 0xf0c154,
            chillSlowMultiplier: isFrost ? 0.65 : undefined,
            chillDurationSeconds: isFrost ? 2.0 : undefined,
          };
        });
        event = {
          type: 'volley',
          origin: this.getPosition(),
          radius: 0,
          damage: Math.round(baseDamage * 0.55),
          hitPlayer: false,
          knockbackX: 0,
          knockbackZ: 0,
          projectiles,
        };
      } else if (
        this.bossId === 'warlord' &&
        this.phase >= 3 &&
        dist <= spinRadius * 1.15 &&
        this.spinCooldown <= 0
      ) {
        this.state = 'spin_windup';
        this.phaseRemaining = this.cfg.spinWindupSeconds ?? 0.55;
      } else if (
        (this.bossId === 'harvest_golem' ||
          this.bossId === 'yeti' ||
          this.bossId === 'frost_golem' ||
          (this.bossId === 'warlord' && this.phase >= 2)) &&
        this.slamCooldown <= 0 &&
        dist <= (this.bossId === 'yeti' ? 14 : slamRadius * 0.95)
      ) {
        this.state = 'slam_windup';
        this.slamDuration = this.cfg.slamWindupSeconds ?? 0.85;
        this.phaseRemaining = this.slamDuration;
        this.leapStartX = this.posX;
        this.leapStartZ = this.posZ;
        this.leapTargetX = clamp(playerPos.x, -this.maxBoundX, this.maxBoundX);
        this.leapTargetZ = clamp(playerPos.z, -this.maxBoundZ, this.maxBoundZ);
      } else if (
        (this.bossId === 'bandit_chief' ||
          this.bossId === 'yeti' ||
          this.bossId === 'warlord') &&
        dist >= 4.5 &&
        dist <= 16.5 &&
        this.chargeCooldown <= 0
      ) {
        this.state = 'charge_windup';
        this.phaseRemaining = this.cfg.chargeWindupSeconds ?? 0.65;
        this.chargeDirX = dirX;
        this.chargeDirZ = dirZ;
      } else if (dist <= attackRange && this.attackCooldown <= 0) {
        this.state = 'swipe_windup';
        this.phaseRemaining = this.cfg.attackWindupSeconds ?? 0.45;
      } else if (dist > attackRange * 0.82) {
        moveX = dirX;
        moveZ = dirZ;
        this.moving = true;
      }
    }

    if (this.state === 'slam_windup' && this.bossId === 'yeti') {
      this.body?.setNextKinematicTranslation({
        x: this.posX,
        y: this.centerY + CHARACTER_OFFSET + this.visualHeightY,
        z: this.posZ,
      });
    } else if (this.controller && this.collider && this.body) {
      this.controller.computeColliderMovement(this.collider, {
        x: moveX * speed * fixedDt + this.knockbackVx * fixedDt,
        y: 0,
        z: moveZ * speed * fixedDt + this.knockbackVz * fixedDt,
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
      dist > 0.05 &&
      this.state !== 'charge_windup' &&
      this.state !== 'charging' &&
      this.state !== 'spinning'
    ) {
      const targetYaw = Math.atan2(dirX, dirZ);
      this.facingYaw += wrapAngleDelta(targetYaw - this.facingYaw) * (1 - Math.exp(-TURN_RATE * fixedDt));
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
      this.knockbackVx = knockbackX * 0.2;
      this.knockbackVz = knockbackZ * 0.2;
      if (this.bossId === 'warlord' && this.health.alive) {
        const ratio = this.health.current / this.health.max;
        if (!this.phase2Announced && ratio <= 0.66) {
          this.phase = 2;
          this.phase2Announced = true;
          this.pendingPhaseAnnouncement = 2;
        }
        if (!this.phase3Announced && ratio <= 0.33) {
          this.phase = 3;
          this.phase3Announced = true;
          this.pendingPhaseAnnouncement = 3;
        }
      }
    }
    if (result.died) {
      this.state = 'dead';
      this.moving = false;
      this.releasePhysics();
    }
    return result;
  }

  public getPhase(): 1 | 2 | 3 {
    return this.phase;
  }

  public getPosition(): Vec3 {
    return { x: this.posX, y: this.visualHeightY, z: this.posZ };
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

  public getState(): DynamicBossState {
    return this.state;
  }

  public getRadius(): number {
    return this.cfg.colliderRadius ?? 0.92;
  }

  public getChargeDirection(): { x: number; z: number } {
    return { x: this.chargeDirX, z: this.chargeDirZ };
  }

  public getSlamWindupProgress(): number {
    if (this.state !== 'slam_windup') return 0;
    return clamp(1 - this.phaseRemaining / Math.max(0.05, this.slamDuration), 0, 1);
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
    if (this.disposed) return;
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

export class DynamicBossVisual {
  public readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly primaryMat: THREE.MeshStandardMaterial;
  private readonly telegraphRing: THREE.Mesh;
  private readonly chargeLane: THREE.Mesh;
  private readonly spinRing: THREE.Mesh;
  private readonly shockwaveMesh: THREE.Mesh;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private readonly glbMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly glbMixer: THREE.AnimationMixer | null = null;
  private readonly glbActions = new Map<string, THREE.AnimationAction>();
  private activeGlbAction: string | null = null;
  private readonly rigAnimator: ProceduralRigAnimator | null = null;
  private readonly useGlb: boolean = false;
  private stridePhase = 0;

  private readonly slamRadius: number;
  private shockwaveAge = -1;
  private deathFall = 0;

  public constructor(
    bossId: DynamicBossId,
    slamRadius = 6.2,
    spinRadius = 4.6,
    quaternius?: QuaterniusAssetRegistry | null,
  ) {
    this.slamRadius = slamRadius;
    this.root.name = `boss-${bossId}`;
    this.root.add(this.bodyGroup);

    const palette: Record<DynamicBossId, { body: number; accent: number; metal: number }> = {
      harvest_golem: { body: 0xa67c37, accent: 0xe66f1f, metal: 0.1 },
      bandit_chief: { body: 0x5c2f2c, accent: 0xd9a13b, metal: 0.35 },
      yeti: { body: 0xe6eff5, accent: 0x5ba3d9, metal: 0.05 },
      frost_golem: { body: 0x6ec2eb, accent: 0x2a5680, metal: 0.55 },
      warlord: { body: 0x2e2a38, accent: 0xe6a135, metal: 0.72 },
    };
    const p = palette[bossId];

    const basePrimaryMat = new THREE.MeshStandardMaterial({
      color: p.body,
      metalness: p.metal,
      roughness: bossId === 'frost_golem' ? 0.18 : 0.56,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    if (bossId === 'frost_golem' || bossId === 'yeti') {
      applySnowIceSSS(basePrimaryMat, bossId === 'frost_golem' ? 0x6cd2ff : 0xcde8ff);
    }
    this.primaryMat = this.trackMat(basePrimaryMat);

    // Cohesive Quaternius CC0 animated / rigged models for all 5 dynamic bosses
    const bossGlbSpecs: Record<
      DynamicBossId,
      {
        modelId: QuaterniusModelId;
        height: number;
        colorMultiply?: number;
        materialOverrides?: Readonly<Record<string, number>>;
      }
    > = {
      harvest_golem: { modelId: 'q-boss-harvest-golem', height: 3.05, colorMultiply: 0xf4ce78 },
      bandit_chief: {
        modelId: 'q-king',
        height: 2.58,
        materialOverrides: { Blue: 0x9c2c2a },
      },
      yeti: { modelId: 'q-boss-yeti', height: 3.15, colorMultiply: 0xebf4ff },
      frost_golem: { modelId: 'q-boss-iron-golem', height: 3.2, colorMultiply: 0x98deff },
      warlord: { modelId: 'q-knight-hero', height: 2.95, colorMultiply: 0x968ca8 },
    };
    const spec = bossGlbSpecs[bossId];
    const charInst =
      quaternius?.instantiateCharacter(spec.modelId, spec.height, {
        materialColorOverrides: spec.materialOverrides,
        colorMultiply: spec.colorMultiply,
      }) ?? null;

    if (charInst && quaternius) {
      this.useGlb = true;
      this.bodyGroup.add(charInst.group);
      this.glbMaterials.push(...charInst.materials);

      if (charInst.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(charInst.model);
        this.glbMixer = mixer;
        for (const clip of charInst.animations) {
          this.glbActions.set(clip.name, mixer.clipAction(clip));
        }
        const idleClip = this.glbActions.has('Idle_swordRight')
          ? 'Idle_swordRight'
          : this.glbActions.has('Idle')
            ? 'Idle'
            : charInst.animations[0].name;
        this.playGlbAction(idleClip, { loop: true, fade: 0 });
      } else {
        this.rigAnimator = new ProceduralRigAnimator(charInst.group, charInst.model);
        this.applyBossRigPose(0, 'chase', false);
      }

      // Signature Quaternius crowns, pumpkins, crystals & great-weapons on real bones
      if (bossId === 'harvest_golem') {
        const pumpkin = quaternius.instantiateStatic('q-pumpkin', { targetHeight: 0.72 });
        if (pumpkin) {
          attachPropToBone(charInst.group, charInst.model, 'Head', pumpkin, {
            offsetMeters: [0, 0.25, 0],
          });
        }
      } else if (bossId === 'bandit_chief') {
        const crown = quaternius.instantiateStatic('q-crown', { targetHeight: 0.36 });
        if (crown) {
          attachPropToBone(charInst.group, charInst.model, 'Head', crown, {
            offsetMeters: [0, 0.28, 0],
          });
        }
        const claymore = quaternius.instantiateStatic('q-claymore', { targetHeight: 1.85 });
        if (claymore) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', claymore, {
            offsetMeters: [0, -0.05, 0.08],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
      } else if (bossId === 'frost_golem') {
        const crystal = quaternius.instantiateStatic('q-crystal', {
          targetHeight: 0.85,
          materialColorOverrides: { Purple: 0x7fd8fa },
        });
        if (crystal) {
          attachPropToBone(charInst.group, charInst.model, 'Head', crystal, {
            offsetMeters: [0, 0.26, 0],
          });
        }
      } else if (bossId === 'warlord') {
        const crown = quaternius.instantiateStatic('q-crown', { targetHeight: 0.42 });
        if (crown) {
          attachPropToBone(charInst.group, charInst.model, 'Head', crown, {
            offsetMeters: [0, 0.26, 0],
          });
        }
        const claymore = quaternius.instantiateStatic('q-claymore', { targetHeight: 2.2 });
        if (claymore) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.R', claymore, {
            offsetMeters: [0, -0.06, 0.1],
            eulerRad: [Math.PI / 2, 0, 0],
          });
        }
        const shield = quaternius.instantiateStatic('q-shield-heater', { targetHeight: 1.4 });
        if (shield) {
          attachPropToBone(charInst.group, charInst.model, 'Hand.L', shield, {
            offsetMeters: [0.08, -0.06, 0.16],
          });
        }
      }
    } else {
      const accentMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: p.accent,
          metalness: bossId === 'warlord' ? 0.82 : 0.45,
          roughness: 0.34,
        }),
      );

      const heightScale = bossId === 'bandit_chief' ? 0.88 : 1.05;
      const torso = new THREE.Mesh(
        this.trackGeo(createTaperedTorsoGeometry(0.82, 0.54, 1.38 * heightScale, 0.74, 24)),
        this.primaryMat,
      );
      torso.position.y = 1.75 * heightScale;
      torso.castShadow = true;

      const head = new THREE.Mesh(
        bossId === 'harvest_golem'
          ? this.trackGeo(createFacetedRockGeometry(0.54, 0, 5, 0.92))
          : bossId === 'frost_golem'
            ? this.trackGeo(createFacetedRockGeometry(0.46, 0, 8, 1.05))
            : this.trackGeo(createSculptedHeadGeometry(0.38)),
        bossId === 'harvest_golem' ? accentMat : this.primaryMat,
      );
      head.position.y = 2.75 * heightScale;
      head.castShadow = true;

      const pauldronGeo = this.trackGeo(createFacetedPauldronGeometry(0.36));
      const lPauldron = new THREE.Mesh(pauldronGeo, accentMat);
      lPauldron.position.set(-0.92, 2.25 * heightScale, 0);
      lPauldron.rotation.z = 0.25;
      lPauldron.castShadow = true;
      const rPauldron = new THREE.Mesh(pauldronGeo, accentMat);
      rPauldron.position.set(0.92, 2.25 * heightScale, 0);
      rPauldron.rotation.z = -0.25;
      rPauldron.castShadow = true;

      const legGeo = this.trackGeo(createTaperedLimbGeometry(0.24, 0.17, 1.05 * heightScale, 6));
      const lLeg = new THREE.Mesh(legGeo, accentMat);
      lLeg.position.set(-0.4, 0.52 * heightScale, 0);
      lLeg.castShadow = true;
      const rLeg = new THREE.Mesh(legGeo, accentMat);
      rLeg.position.set(0.4, 0.52 * heightScale, 0);
      rLeg.castShadow = true;

      const armGeo = this.trackGeo(createTaperedLimbGeometry(0.22, 0.16, 1.25 * heightScale, 6));
      const lArm = new THREE.Mesh(armGeo, this.primaryMat);
      lArm.position.set(-0.96, 1.65 * heightScale, 0);
      lArm.castShadow = true;
      const rArm = new THREE.Mesh(armGeo, this.primaryMat);
      rArm.position.set(0.96, 1.65 * heightScale, 0);
      rArm.castShadow = true;

      const weaponGeo = this.trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.08, 0.18, 1.72, 4)));
      weaponGeo.scale(0.42, 1, 1.3);
      weaponGeo.rotateX(Math.PI / 2);
      const weapon = new THREE.Mesh(weaponGeo, accentMat);
      weapon.position.set(1.0, 1.2 * heightScale, 0.78);
      weapon.castShadow = true;

      this.bodyGroup.add(torso, head, lPauldron, rPauldron, lLeg, rLeg, lArm, rArm, weapon);

      const bossOutline = applyCartoonOutlines(this.bodyGroup, {
        thickness: 0.036,
        colorHex: 0x140f0c,
        minRadius: 0.14,
      });
      if (bossOutline) {
        this.trackMat(bossOutline);
      }
    }

    // Telegraphs
    const ringGeo = this.trackGeo(new THREE.RingGeometry(slamRadius - 0.25, slamRadius, 36));
    ringGeo.rotateX(-Math.PI / 2);
    this.telegraphRing = new THREE.Mesh(
      ringGeo,
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: bossId === 'frost_golem' ? 0x6ec2ff : 0xff6b3d,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    this.telegraphRing.position.y = 0.08;
    this.telegraphRing.visible = false;
    this.root.add(this.telegraphRing);

    const laneGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 11.5));
    laneGeo.rotateX(-Math.PI / 2);
    laneGeo.translate(0, 0, 5.75);
    this.chargeLane = new THREE.Mesh(
      laneGeo,
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff4f3d,
          transparent: true,
          opacity: 0.3,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    this.chargeLane.position.y = 0.06;
    this.chargeLane.visible = false;
    this.root.add(this.chargeLane);

    const spinGeo = this.trackGeo(new THREE.RingGeometry(spinRadius - 0.5, spinRadius, 32));
    spinGeo.rotateX(-Math.PI / 2);
    this.spinRing = new THREE.Mesh(
      spinGeo,
      this.trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffb35c,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    this.spinRing.position.y = 0.12;
    this.spinRing.visible = false;
    this.root.add(this.spinRing);

    const waveGeo = this.trackGeo(new THREE.RingGeometry(0.75, 1.0, 36));
    waveGeo.rotateX(-Math.PI / 2);
    this.shockwaveMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: bossId === 'frost_golem' ? 0x8fd6ff : 0xffb35c,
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

  private playGlbAction(
    name: string,
    options?: { loop?: boolean; timeScale?: number; fade?: number },
  ): void {
    const action = this.glbActions.get(name);
    if (!action) return;
    const loop = options?.loop ?? true;
    const timeScale = options?.timeScale ?? 1;
    const fade = options?.fade ?? 0.12;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.timeScale = timeScale;
    if (this.activeGlbAction === name) return;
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

  private applyBossRigPose(swing: number, state: DynamicBossState, moving: boolean): void {
    if (!this.rigAnimator) return;
    const legA = moving ? swing : 0;
    this.rigAnimator.setBoneRootEuler('UpperLeg.L', legA, 0, 0);
    this.rigAnimator.setBoneRootEuler('UpperLeg.R', -legA, 0, 0);
    this.rigAnimator.setBoneRootEuler('LowerLeg.L', moving ? Math.max(0, -swing) * 0.6 : 0.05, 0, 0);
    this.rigAnimator.setBoneRootEuler('LowerLeg.R', moving ? Math.max(0, swing) * 0.6 : 0.05, 0, 0);
    if (state === 'swipe_windup' || state === 'slam_windup' || state === 'charge_windup') {
      this.rigAnimator.setBoneRootEuler('UpperArm.R', -2.2, 0, 1.15);
      this.rigAnimator.setBoneRootEuler('UpperArm.L', -1.4, 0, -1.15);
      this.rigAnimator.setBoneRootEuler('Torso', -0.14, 0, 0);
    } else if (state === 'spinning') {
      this.rigAnimator.setBoneRootEuler('UpperArm.R', -1.5, 0.3, 0.4);
      this.rigAnimator.setBoneRootEuler('UpperArm.L', -1.5, -0.3, -0.4);
      this.rigAnimator.setBoneRootEuler('Torso', 0.1, 0, 0);
    } else {
      const armA = moving ? swing * 0.65 : 0;
      this.rigAnimator.setBoneRootEuler('UpperArm.L', -armA - 0.2, 0, -1.22);
      this.rigAnimator.setBoneRootEuler('UpperArm.R', armA - 0.32, 0, 1.22);
      this.rigAnimator.setBoneRootEuler('Torso', moving ? 0.08 : 0.02, 0, 0);
    }
  }

  public sync(controller: DynamicBossController, deltaSeconds: number): void {
    const pos = controller.getPosition();
    this.root.position.set(pos.x, 0, pos.z);
    this.bodyGroup.position.y = pos.y;
    this.bodyGroup.rotation.y = controller.getFacingYaw();

    const state = controller.getState();
    if (state === 'dead') {
      this.telegraphRing.visible = false;
      this.chargeLane.visible = false;
      this.spinRing.visible = false;
      if (this.glbMixer && this.glbActions.has('Death')) {
        this.playGlbAction('Death', { loop: false, timeScale: 1.0, fade: 0.12 });
        this.glbMixer.update(deltaSeconds);
        this.bodyGroup.rotation.x = 0;
      } else {
        this.deathFall += (Math.PI / 2 - this.deathFall) * (1 - Math.exp(-7 * deltaSeconds));
        this.bodyGroup.rotation.x = this.deathFall;
      }
      const s = Math.max(0.01, 1 - Math.max(0, controller.getDeathTimer() - 0.9) / 0.6);
      this.root.scale.setScalar(s);
      this.root.visible = controller.getDeathTimer() < 1.5;
    } else {
      this.root.visible = true;
      this.root.scale.setScalar(1);
      this.bodyGroup.rotation.x = state === 'charging' ? 0.22 : 0;
      this.telegraphRing.visible = state === 'slam_windup';
      if (state === 'charge_windup') {
        const dir = controller.getChargeDirection();
        this.chargeLane.visible = true;
        this.chargeLane.rotation.y = Math.atan2(dir.x, dir.z);
      } else {
        this.chargeLane.visible = false;
      }
      this.spinRing.visible = state === 'spin_windup' || state === 'spinning';

      if (this.glbMixer) {
        const isKnight = this.glbActions.has('Idle_swordRight');
        if (state === 'slam_windup') {
          this.playGlbAction(this.glbActions.has('Jump') ? 'Jump' : 'Punch', { loop: true, timeScale: 1.2 });
        } else if (state === 'swipe_windup' || state === 'spinning' || state === 'spin_windup') {
          const atk = isKnight
            ? 'Run_swordAttack'
            : this.glbActions.has('SwordSlash')
              ? 'SwordSlash'
              : 'Punch';
          this.playGlbAction(atk, { loop: true, timeScale: 1.35 });
        } else if (state === 'charging' || controller.isMoving()) {
          const runClip = isKnight ? 'Run_swordRight' : this.glbActions.has('Run') ? 'Run' : 'Walk';
          this.playGlbAction(runClip, { loop: true, timeScale: state === 'charging' ? 1.55 : 1.1 });
        } else {
          const idleClip = isKnight ? 'Idle_swordRight' : 'Idle';
          this.playGlbAction(idleClip, { loop: true, timeScale: 1.0 });
        }
        this.glbMixer.update(deltaSeconds);
      } else if (this.rigAnimator) {
        if (controller.isMoving()) {
          this.stridePhase += deltaSeconds * 8.5;
        }
        this.applyBossRigPose(Math.sin(this.stridePhase) * 0.58, state, controller.isMoving());
      }
    }

    if (controller.isHitFlashing()) {
      if (this.useGlb) {
        setMaterialsEmissive(this.glbMaterials, 0xffffff, 0.82);
      } else {
        this.primaryMat.emissive.setHex(0xffffff);
        this.primaryMat.emissiveIntensity = 0.85;
      }
    } else if (controller.bossId === 'warlord' && controller.getPhase() >= 2) {
      const hex = controller.getPhase() === 3 ? 0xc92a2a : 0xa36418;
      if (this.useGlb) {
        setMaterialsEmissive(this.glbMaterials, hex, 0.36);
      } else {
        this.primaryMat.emissive.setHex(hex);
        this.primaryMat.emissiveIntensity = 0.42;
      }
    } else {
      if (this.useGlb) {
        setMaterialsEmissive(this.glbMaterials, 0x000000, 0);
      } else {
        this.primaryMat.emissive.setHex(0x000000);
        this.primaryMat.emissiveIntensity = 0;
      }
    }

    if (this.shockwaveAge >= 0) {
      this.shockwaveAge += deltaSeconds;
      if (this.shockwaveAge >= 0.45) {
        this.shockwaveAge = -1;
        this.shockwaveMesh.visible = false;
      } else {
        const t = this.shockwaveAge / 0.45;
        this.shockwaveMesh.scale.setScalar(Math.max(0.5, this.slamRadius * (1 - (1 - t) * (1 - t))));
        this.shockwaveMat.opacity = 0.9 * (1 - t);
      }
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const m of this.glbMaterials) m.dispose();
    this.glbMaterials.length = 0;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }
}
