import * as THREE from 'three';
import type { QuaterniusAssetRegistry } from '../render/quaternius-assets';
import type { PhysicsWorld, Vec3 } from '../systems/physics';

export type PlayerProjectileKind = 'arrow' | 'bullet' | 'pellet' | 'rocket' | 'hatchet';

export interface PlayerProjectileSpawnOptions {
  origin: Vec3;
  dir: Vec3;
  speed: number;
  maxRange: number;
  damage: number;
  knockback: number;
  pierce: number;
  blastRadius: number;
  kind: PlayerProjectileKind;
}

export interface EnemyRockSpawnOptions {
  origin: Vec3;
  velocity: Vec3;
  gravity: number;
  damage: number;
  knockback: number;
  colorHex?: number;
  chillSlowMultiplier?: number;
  chillDurationSeconds?: number;
}

export interface ProjectileEnemyTarget {
  id: number;
  position: Vec3;
  radius: number;
  height: number;
}

export interface ProjectileHitEvent {
  targetId: number;
  position: Vec3;
  damage: number;
  knockbackX: number;
  knockbackZ: number;
  attackerOrigin: Vec3;
  isSplash: boolean;
}

export interface ProjectilePlayerHitEvent {
  damage: number;
  knockbackX: number;
  knockbackZ: number;
  position: Vec3;
  chillSlowMultiplier?: number;
  chillDurationSeconds?: number;
}

export interface ProjectileExplosionEvent {
  position: Vec3;
  radius: number;
}

export interface ProjectileUpdateResult {
  enemyHits: ProjectileHitEvent[];
  bossHits: ProjectileHitEvent[];
  playerHits: ProjectilePlayerHitEvent[];
  explosions: ProjectileExplosionEvent[];
}

interface ActiveProjectile {
  source: 'player' | 'enemy';
  kind: PlayerProjectileKind | 'rock';
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  traveled: number;
  maxRange: number;
  damage: number;
  knockback: number;
  pierceRemaining: number;
  blastRadius: number;
  hitIds: Set<number>;
  originX: number;
  originZ: number;
  age: number;
  chillSlowMultiplier?: number;
  chillDurationSeconds?: number;
}

interface BlastRingFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  radius: number;
}

const MAX_ROCK_LIFE = 4.0;

export class ProjectileManager {
  public readonly group = new THREE.Group();

  private readonly arrowGeo: THREE.BufferGeometry;
  private readonly bulletGeo: THREE.BufferGeometry;
  private readonly pelletGeo: THREE.BufferGeometry;
  private readonly rocketGeo: THREE.BufferGeometry;
  private readonly rocketTipGeo: THREE.BufferGeometry;
  private readonly hatchetHandleGeo: THREE.BufferGeometry;
  private readonly hatchetBladeGeo: THREE.BufferGeometry;
  private readonly rockGeo: THREE.BufferGeometry;
  private readonly blastGeo: THREE.BufferGeometry;

  private readonly arrowMat: THREE.MeshStandardMaterial;
  private readonly bulletMat: THREE.MeshBasicMaterial;
  private readonly rocketMat: THREE.MeshStandardMaterial;
  private readonly tipMat: THREE.MeshBasicMaterial;
  private readonly hatchetWoodMat: THREE.MeshStandardMaterial;
  private readonly hatchetSteelMat: THREE.MeshStandardMaterial;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly hatchetPrototype: THREE.Object3D | null = null;

  private projectiles: ActiveProjectile[] = [];
  private blasts: BlastRingFx[] = [];
  private disposed = false;

  public constructor(quaternius?: QuaterniusAssetRegistry | null) {
    this.group.name = 'projectiles-group';

    this.arrowGeo = new THREE.BoxGeometry(0.05, 0.05, 0.85);
    this.bulletGeo = new THREE.BoxGeometry(0.07, 0.07, 0.42);
    this.pelletGeo = new THREE.BoxGeometry(0.06, 0.06, 0.24);
    this.rocketGeo = new THREE.CylinderGeometry(0.09, 0.1, 0.56, 6);
    this.rocketGeo.rotateX(Math.PI / 2);
    this.rocketTipGeo = new THREE.ConeGeometry(0.11, 0.24, 6);
    this.rocketTipGeo.rotateX(Math.PI / 2);
    this.hatchetHandleGeo = new THREE.BoxGeometry(0.06, 0.62, 0.08);
    this.hatchetBladeGeo = new THREE.BoxGeometry(0.04, 0.24, 0.34);
    this.rockGeo = new THREE.IcosahedronGeometry(0.22, 0);
    this.blastGeo = new THREE.RingGeometry(0.55, 1.0, 28);
    this.blastGeo.rotateX(-Math.PI / 2);

    this.arrowMat = new THREE.MeshStandardMaterial({
      color: 0xd9c29c,
      roughness: 0.72,
      flatShading: true,
    });
    // Keep brightness below lamp-bloom threshold (1.25)
    this.bulletMat = new THREE.MeshBasicMaterial({ color: 0xffd275 });
    this.rocketMat = new THREE.MeshStandardMaterial({
      color: 0x5c6e46,
      roughness: 0.65,
      flatShading: true,
    });
    this.tipMat = new THREE.MeshBasicMaterial({ color: 0xff7b3b });
    this.hatchetWoodMat = new THREE.MeshStandardMaterial({
      color: 0x6e472b,
      roughness: 0.86,
      flatShading: true,
    });
    this.hatchetSteelMat = new THREE.MeshStandardMaterial({
      color: 0xc2ccd6,
      metalness: 0.55,
      roughness: 0.36,
      flatShading: true,
    });
    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0x7a7672,
      roughness: 0.9,
      flatShading: true,
    });

    if (quaternius) {
      this.hatchetPrototype = quaternius.instantiateStatic('q-throwing-hatchet', {
        targetHeight: 0.76,
        cloneMaterials: false,
      });
    }
  }

  public spawnPlayerProjectile(opts: PlayerProjectileSpawnOptions): void {
    if (this.disposed) {
      return;
    }
    const len = Math.hypot(opts.dir.x, opts.dir.y, opts.dir.z);
    const dx = len > 1e-5 ? opts.dir.x / len : 0;
    const dy = len > 1e-5 ? opts.dir.y / len : 0;
    const dz = len > 1e-5 ? opts.dir.z / len : -1;

    const mesh = this.createPlayerMesh(opts.kind);
    mesh.position.set(opts.origin.x, opts.origin.y, opts.origin.z);
    mesh.lookAt(opts.origin.x + dx, opts.origin.y + dy, opts.origin.z + dz);
    this.group.add(mesh);

    this.projectiles.push({
      source: 'player',
      kind: opts.kind,
      mesh,
      x: opts.origin.x,
      y: opts.origin.y,
      z: opts.origin.z,
      vx: dx * opts.speed,
      vy: dy * opts.speed,
      vz: dz * opts.speed,
      gravity: 0,
      traveled: 0,
      maxRange: opts.maxRange,
      damage: opts.damage,
      knockback: opts.knockback,
      pierceRemaining: Math.max(1, opts.pierce),
      blastRadius: opts.blastRadius,
      hitIds: new Set<number>(),
      originX: opts.origin.x,
      originZ: opts.origin.z,
      age: 0,
    });
  }

  public spawnEnemyRock(opts: EnemyRockSpawnOptions): void {
    if (this.disposed) {
      return;
    }
    const mat = opts.colorHex
      ? new THREE.MeshStandardMaterial({ color: opts.colorHex, roughness: 0.45, flatShading: true })
      : this.rockMat;
    const mesh = new THREE.Mesh(this.rockGeo, mat);
    mesh.castShadow = true;
    mesh.position.set(opts.origin.x, opts.origin.y, opts.origin.z);
    this.group.add(mesh);

    this.projectiles.push({
      source: 'enemy',
      kind: 'rock',
      mesh,
      x: opts.origin.x,
      y: opts.origin.y,
      z: opts.origin.z,
      vx: opts.velocity.x,
      vy: opts.velocity.y,
      vz: opts.velocity.z,
      gravity: opts.gravity,
      traveled: 0,
      maxRange: 60,
      damage: opts.damage,
      knockback: opts.knockback,
      pierceRemaining: 1,
      blastRadius: 0,
      hitIds: new Set<number>(),
      originX: opts.origin.x,
      originZ: opts.origin.z,
      age: 0,
      chillSlowMultiplier: opts.chillSlowMultiplier,
      chillDurationSeconds: opts.chillDurationSeconds,
    });
  }

  public update(
    dt: number,
    physics: PhysicsWorld,
    enemies: readonly ProjectileEnemyTarget[],
    boss: ProjectileEnemyTarget | readonly ProjectileEnemyTarget[] | null,
    playerPos: Vec3,
    playerRadius: number,
    playerAlive: boolean,
  ): ProjectileUpdateResult {
    const safeDt = Math.max(0, dt);
    const enemyHits: ProjectileHitEvent[] = [];
    const bossHits: ProjectileHitEvent[] = [];
    const playerHits: ProjectilePlayerHitEvent[] = [];
    const explosions: ProjectileExplosionEvent[] = [];
    const bossList: readonly ProjectileEnemyTarget[] =
      boss === null ? [] : Array.isArray(boss) ? boss : [boss as ProjectileEnemyTarget];

    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      const prevX = p.x;
      const prevY = p.y;
      const prevZ = p.z;
      p.age += safeDt;
      p.vy -= p.gravity * safeDt;

      const stepX = p.vx * safeDt;
      const stepY = p.vy * safeDt;
      const stepZ = p.vz * safeDt;
      const stepLen = Math.hypot(stepX, stepY, stepZ);

      let expired = false;
      let impacted = false;

      if (stepLen > 1e-4) {
        const hitWorld = physics.castRayStatic(
          { x: prevX, y: prevY, z: prevZ },
          { x: stepX / stepLen, y: stepY / stepLen, z: stepZ / stepLen },
          stepLen,
        );
        if (hitWorld !== null) {
          p.x = prevX + (stepX / stepLen) * hitWorld.timeOfImpact;
          p.y = prevY + (stepY / stepLen) * hitWorld.timeOfImpact;
          p.z = prevZ + (stepZ / stepLen) * hitWorld.timeOfImpact;
          impacted = true;
        } else {
          p.x = prevX + stepX;
          p.y = prevY + stepY;
          p.z = prevZ + stepZ;
        }
      }

      p.traveled += stepLen;
      if (p.y <= 0.08 || p.traveled >= p.maxRange || p.age >= MAX_ROCK_LIFE) {
        expired = true;
      }

      if (p.source === 'player') {
        if (p.kind === 'hatchet') {
          const spinChild = p.mesh.userData.spinChild as THREE.Object3D | undefined;
          if (spinChild) {
            spinChild.rotation.x += safeDt * 22;
          }
        }
        const speedXZ = Math.hypot(p.vx, p.vz);
        const kbDirX = speedXZ > 1e-4 ? p.vx / speedXZ : 0;
        const kbDirZ = speedXZ > 1e-4 ? p.vz / speedXZ : -1;

        if (!impacted) {
          for (const enemy of enemies) {
            if (p.hitIds.has(enemy.id)) {
              continue;
            }
            const distXZ = Math.hypot(p.x - enemy.position.x, p.z - enemy.position.z);
            const inHeight = p.y >= enemy.position.y - 0.3 && p.y <= enemy.position.y + enemy.height + 0.45;
            const hitPad = p.kind === 'hatchet' ? 0.62 : p.kind === 'arrow' ? 0.55 : 0.35;
            if (distXZ <= enemy.radius + hitPad && inHeight) {
              p.hitIds.add(enemy.id);
              p.pierceRemaining -= 1;
              if (p.blastRadius > 0) {
                impacted = true;
                break;
              }
              enemyHits.push({
                targetId: enemy.id,
                position: { x: p.x, y: p.y, z: p.z },
                damage: p.damage,
                knockbackX: kbDirX * p.knockback,
                knockbackZ: kbDirZ * p.knockback,
                attackerOrigin: { x: p.originX, y: p.y, z: p.originZ },
                isSplash: false,
              });
              if (p.pierceRemaining <= 0) {
                expired = true;
                break;
              }
            }
          }
        }

        if (!impacted && !expired && bossList.length > 0) {
          const bossPad = p.kind === 'hatchet' ? 0.64 : p.kind === 'arrow' ? 0.55 : 0.4;
          for (const b of bossList) {
            if (p.hitIds.has(-b.id)) {
              continue;
            }
            const distXZ = Math.hypot(p.x - b.position.x, p.z - b.position.z);
            const inHeight = p.y >= b.position.y - 0.4 && p.y <= b.position.y + b.height + 0.5;
            if (distXZ <= b.radius + bossPad && inHeight) {
              p.hitIds.add(-b.id);
              p.pierceRemaining -= 1;
              if (p.blastRadius > 0) {
                impacted = true;
                break;
              }
              bossHits.push({
                targetId: b.id,
                position: { x: p.x, y: p.y, z: p.z },
                damage: p.damage,
                knockbackX: kbDirX * p.knockback,
                knockbackZ: kbDirZ * p.knockback,
                attackerOrigin: { x: p.originX, y: p.y, z: p.originZ },
                isSplash: false,
              });
              if (p.pierceRemaining <= 0) {
                expired = true;
                break;
              }
            }
          }
        }

        if ((impacted || expired) && p.blastRadius > 0) {
          this.triggerExplosion(p.x, Math.max(0.15, p.y), p.z, p.blastRadius);
          explosions.push({ position: { x: p.x, y: p.y, z: p.z }, radius: p.blastRadius });

          for (const enemy of enemies) {
            const dx = enemy.position.x - p.x;
            const dz = enemy.position.z - p.z;
            const d = Math.hypot(dx, dz);
            if (d <= p.blastRadius + enemy.radius) {
              const falloff = Math.max(0.45, 1 - (d / (p.blastRadius + enemy.radius)) * 0.55);
              const nx = d > 1e-4 ? dx / d : kbDirX;
              const nz = d > 1e-4 ? dz / d : kbDirZ;
              enemyHits.push({
                targetId: enemy.id,
                position: { x: enemy.position.x, y: enemy.position.y + 1.0, z: enemy.position.z },
                damage: Math.round(p.damage * falloff),
                knockbackX: nx * p.knockback,
                knockbackZ: nz * p.knockback,
                attackerOrigin: { x: p.x, y: p.y, z: p.z },
                isSplash: true,
              });
            }
          }
          for (const b of bossList) {
            const dx = b.position.x - p.x;
            const dz = b.position.z - p.z;
            const d = Math.hypot(dx, dz);
            if (d <= p.blastRadius + b.radius) {
              const falloff = Math.max(0.5, 1 - (d / (p.blastRadius + b.radius)) * 0.5);
              const nx = d > 1e-4 ? dx / d : kbDirX;
              const nz = d > 1e-4 ? dz / d : kbDirZ;
              bossHits.push({
                targetId: b.id,
                position: { x: b.position.x, y: b.position.y + 1.5, z: b.position.z },
                damage: Math.round(p.damage * falloff),
                knockbackX: nx * p.knockback,
                knockbackZ: nz * p.knockback,
                attackerOrigin: { x: p.x, y: p.y, z: p.z },
                isSplash: true,
              });
            }
          }
          expired = true;
        }
      } else if (playerAlive) {
        p.mesh.rotation.x += safeDt * 7;
        p.mesh.rotation.z += safeDt * 5;
        // Swept closest-point check along step segment (prev -> current) so fast rocks never tunnel
        // or vanish right at the player's feet before dealing damage.
        const segX = p.x - prevX;
        const segY = p.y - prevY;
        const segZ = p.z - prevZ;
        const segLenSq = segX * segX + segY * segY + segZ * segZ;
        const targetCenterY = playerPos.y + 0.95;
        const tClosest =
          segLenSq > 1e-6
            ? Math.min(
                1,
                Math.max(
                  0,
                  ((playerPos.x - prevX) * segX +
                    (targetCenterY - prevY) * segY +
                    (playerPos.z - prevZ) * segZ) /
                    segLenSq,
                ),
              )
            : 1;
        const cx = prevX + segX * tClosest;
        const cy = prevY + segY * tClosest;
        const cz = prevZ + segZ * tClosest;
        const distXZ = Math.hypot(cx - playerPos.x, cz - playerPos.z);
        const inHeight = cy >= playerPos.y - 0.15 && cy <= playerPos.y + 2.1;
        if (distXZ <= playerRadius + 0.42 && inHeight) {
          const speedXZ = Math.hypot(p.vx, p.vz);
          const nx = speedXZ > 1e-4 ? p.vx / speedXZ : 0;
          const nz = speedXZ > 1e-4 ? p.vz / speedXZ : -1;
          playerHits.push({
            damage: p.damage,
            knockbackX: nx * p.knockback,
            knockbackZ: nz * p.knockback,
            position: { x: cx, y: cy, z: cz },
            chillSlowMultiplier: p.chillSlowMultiplier,
            chillDurationSeconds: p.chillDurationSeconds,
          });
          expired = true;
        }
      }

      if (impacted || expired) {
        this.disposeCustomProjectileMaterial(p.mesh);
        this.group.remove(p.mesh);
        this.projectiles.splice(i, 1);
      } else {
        p.mesh.position.set(p.x, p.y, p.z);
      }
    }

    for (let i = this.blasts.length - 1; i >= 0; i -= 1) {
      const b = this.blasts[i];
      b.age += safeDt;
      if (b.age >= b.life) {
        this.group.remove(b.mesh);
        b.mat.dispose();
        this.blasts.splice(i, 1);
        continue;
      }
      const t = b.age / b.life;
      const ease = 1 - (1 - t) * (1 - t);
      b.mesh.scale.setScalar(Math.max(0.25, b.radius * ease));
      b.mat.opacity = 0.85 * (1 - t);
    }

    return { enemyHits, bossHits, playerHits, explosions };
  }

  public getActiveCount(): number {
    return this.projectiles.length;
  }

  public clear(): void {
    for (const p of this.projectiles) {
      this.disposeCustomProjectileMaterial(p.mesh);
      this.group.remove(p.mesh);
    }
    this.projectiles = [];
    for (const b of this.blasts) {
      this.group.remove(b.mesh);
      b.mat.dispose();
    }
    this.blasts = [];
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
    this.arrowGeo.dispose();
    this.bulletGeo.dispose();
    this.pelletGeo.dispose();
    this.rocketGeo.dispose();
    this.rocketTipGeo.dispose();
    this.hatchetHandleGeo.dispose();
    this.hatchetBladeGeo.dispose();
    this.rockGeo.dispose();
    this.blastGeo.dispose();
    this.arrowMat.dispose();
    this.bulletMat.dispose();
    this.rocketMat.dispose();
    this.tipMat.dispose();
    this.hatchetWoodMat.dispose();
    this.hatchetSteelMat.dispose();
    this.rockMat.dispose();
  }

  private disposeCustomProjectileMaterial(mesh: THREE.Object3D): void {
    if (
      mesh instanceof THREE.Mesh &&
      mesh.material instanceof THREE.Material &&
      mesh.material !== this.rockMat &&
      mesh.material !== this.arrowMat &&
      mesh.material !== this.bulletMat &&
      mesh.material !== this.rocketMat &&
      mesh.material !== this.tipMat &&
      mesh.material !== this.hatchetWoodMat &&
      mesh.material !== this.hatchetSteelMat
    ) {
      mesh.material.dispose();
    }
  }

  private createPlayerMesh(kind: PlayerProjectileKind): THREE.Object3D {
    if (kind === 'hatchet') {
      const wrapper = new THREE.Group();
      const spinGroup = new THREE.Group();
      if (this.hatchetPrototype) {
        const axe = this.hatchetPrototype.clone(true);
        axe.position.y = -0.34;
        spinGroup.add(axe);
      } else {
        const handle = new THREE.Mesh(this.hatchetHandleGeo, this.hatchetWoodMat);
        const blade = new THREE.Mesh(this.hatchetBladeGeo, this.hatchetSteelMat);
        blade.position.set(0, 0.2, 0.14);
        spinGroup.add(handle, blade);
      }
      wrapper.add(spinGroup);
      wrapper.userData.spinChild = spinGroup;
      return wrapper;
    }
    if (kind === 'arrow') {
      return new THREE.Mesh(this.arrowGeo, this.arrowMat);
    }
    if (kind === 'pellet') {
      return new THREE.Mesh(this.pelletGeo, this.bulletMat);
    }
    if (kind === 'rocket') {
      const group = new THREE.Group();
      const body = new THREE.Mesh(this.rocketGeo, this.rocketMat);
      const tip = new THREE.Mesh(this.rocketTipGeo, this.tipMat);
      tip.position.z = 0.36;
      group.add(body, tip);
      return group;
    }
    return new THREE.Mesh(this.bulletGeo, this.bulletMat);
  }

  private triggerExplosion(x: number, y: number, z: number, radius: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff8c3b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.blastGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.blasts.push({ mesh, mat, age: 0, life: 0.38, radius });
  }
}
