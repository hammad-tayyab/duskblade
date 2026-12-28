import * as THREE from 'three';
import type { AmmoType, ArenaBounds, PickupRules } from '../data';
import type { RolledDrops, Rng } from '../systems/loot';
import type { Vec3 } from '../systems/physics';

export type PickupKind = 'gold' | 'xp' | 'heal' | 'ammo';

export interface PickupCollectEvent {
  kind: PickupKind;
  amount: number;
  position: Vec3;
  ammoType?: AmmoType;
}

export interface PickupUpdateResult {
  goldCollected: number;
  xpCollected: number;
  healCollected: number;
  ammoCollected: Array<{ type: AmmoType; amount: number }>;
  events: PickupCollectEvent[];
}

interface ActivePickup {
  kind: PickupKind;
  amount: number;
  ammoType?: AmmoType;
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  landed: boolean;
  phase: number;
}

const REST_HEIGHT = 0.38;
const HOP_GRAVITY = 16;
const BOB_AMPLITUDE = 0.09;
const BOB_SPEED = 3.6;
const SPIN_SPEED = 2.4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export class PickupManager {
  public readonly group = new THREE.Group();

  private readonly rules: PickupRules;
  private maxBoundX: number;
  private maxBoundZ: number;

  private readonly goldGeo: THREE.BufferGeometry;
  private readonly xpGeo: THREE.BufferGeometry;
  private readonly healBarHGeo: THREE.BufferGeometry;
  private readonly healBarVGeo: THREE.BufferGeometry;
  private readonly ammoGeo: THREE.BufferGeometry;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly xpMat: THREE.MeshStandardMaterial;
  private readonly healMat: THREE.MeshStandardMaterial;
  private readonly ammoMat: THREE.MeshStandardMaterial;

  private pickups: ActivePickup[] = [];
  private elapsedSeconds = 0;
  private disposed = false;

  public constructor(rules: PickupRules, arenaBounds: ArenaBounds) {
    this.group.name = 'pickups-group';
    this.rules = rules;
    this.maxBoundX = Math.max(1, arenaBounds.halfWidth - 0.8);
    this.maxBoundZ = Math.max(1, arenaBounds.halfDepth - 0.8);

    this.goldGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 8);
    this.goldGeo.rotateZ(Math.PI / 2);

    this.xpGeo = new THREE.OctahedronGeometry(0.24, 0);

    this.healBarHGeo = new THREE.BoxGeometry(0.38, 0.13, 0.13);
    this.healBarVGeo = new THREE.BoxGeometry(0.13, 0.38, 0.13);
    this.ammoGeo = new THREE.BoxGeometry(0.34, 0.22, 0.24);

    // Keep emissiveIntensity well below bloom threshold (1.25) so only street lamps bloom.
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xf5c144,
      metalness: 0.72,
      roughness: 0.28,
      emissive: 0x6b4b08,
      emissiveIntensity: 0.35,
      flatShading: true,
    });
    this.xpMat = new THREE.MeshStandardMaterial({
      color: 0x46d6b5,
      metalness: 0.18,
      roughness: 0.32,
      emissive: 0x1d8f75,
      emissiveIntensity: 0.65,
      flatShading: true,
    });
    this.healMat = new THREE.MeshStandardMaterial({
      color: 0x57de72,
      metalness: 0.1,
      roughness: 0.38,
      emissive: 0x248f3d,
      emissiveIntensity: 0.65,
      flatShading: true,
    });
    this.ammoMat = new THREE.MeshStandardMaterial({
      color: 0xc29242,
      metalness: 0.48,
      roughness: 0.42,
      emissive: 0x5e4214,
      emissiveIntensity: 0.35,
      flatShading: true,
    });
  }

  public spawnDrops(origin: Vec3, drops: RolledDrops, healRestoreHp: number, rng: Rng): void {
    if (this.disposed) {
      return;
    }

    const totalItems =
      Math.max(0, drops.gold) +
      (drops.xp > 0 ? 1 : 0) +
      (drops.heal ? 1 : 0) +
      (drops.ammo ? 1 : 0);
    if (totalItems === 0) {
      return;
    }

    const baseAngle = rng() * Math.PI * 2;
    let index = 0;

    const spawnOne = (kind: PickupKind, amount: number, ammoType?: AmmoType): void => {
      const angle = baseAngle + (index / totalItems) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      index += 1;
      const horizontalSpeed = this.rules.scatterRadius * (1.8 + rng() * 0.9);
      const mesh = this.createMesh(kind);
      const startX = clamp(origin.x, -this.maxBoundX, this.maxBoundX);
      const startZ = clamp(origin.z, -this.maxBoundZ, this.maxBoundZ);
      const startY = 0.72;

      mesh.position.set(startX, startY, startZ);
      this.group.add(mesh);

      this.pickups.push({
        kind,
        amount,
        ammoType,
        mesh,
        x: startX,
        y: startY,
        z: startZ,
        vx: Math.cos(angle) * horizontalSpeed,
        vy: 3.2 + rng() * 1.2,
        vz: Math.sin(angle) * horizontalSpeed,
        landed: false,
        phase: rng() * Math.PI * 2,
      });
    };

    for (let i = 0; i < drops.gold; i += 1) {
      spawnOne('gold', 1);
    }
    if (drops.xp > 0) {
      spawnOne('xp', drops.xp);
    }
    if (drops.heal && healRestoreHp > 0) {
      spawnOne('heal', healRestoreHp);
    }
    if (drops.ammo && drops.ammo.amount > 0) {
      spawnOne('ammo', drops.ammo.amount, drops.ammo.type);
    }
  }

  public update(
    dt: number,
    playerPos: Vec3,
    playerAlive: boolean,
    playerNeedsHeal: boolean,
    pullAllXpGold: boolean,
    pickupRadiusMultiplier = 1,
    magnetRadiusMultiplier = 1,
  ): PickupUpdateResult {
    const safeDt = Math.max(0, dt);
    this.elapsedSeconds += safeDt;
    const effectivePickupRadius = this.rules.pickupRadius * pickupRadiusMultiplier;
    const effectiveMagnetRadius = this.rules.magnetRadius * magnetRadiusMultiplier;

    let goldCollected = 0;
    let xpCollected = 0;
    let healCollected = 0;
    const ammoCollected: Array<{ type: AmmoType; amount: number }> = [];
    const events: PickupCollectEvent[] = [];

    for (let i = this.pickups.length - 1; i >= 0; i -= 1) {
      const p = this.pickups[i];

      if (!p.landed) {
        p.vy -= HOP_GRAVITY * safeDt;
        p.x = clamp(p.x + p.vx * safeDt, -this.maxBoundX, this.maxBoundX);
        p.z = clamp(p.z + p.vz * safeDt, -this.maxBoundZ, this.maxBoundZ);
        p.y += p.vy * safeDt;
        const drag = Math.exp(-3.5 * safeDt);
        p.vx *= drag;
        p.vz *= drag;
        if (p.y <= REST_HEIGHT) {
          p.y = REST_HEIGHT;
          p.vy = 0;
          p.vx = 0;
          p.vz = 0;
          p.landed = true;
        }
      }

      if (playerAlive) {
        const canCollect = p.kind !== 'heal' || playerNeedsHeal;
        if (canCollect) {
          const dx = playerPos.x - p.x;
          const dz = playerPos.z - p.z;
          const dist = Math.hypot(dx, dz);

          if (dist <= effectivePickupRadius) {
            if (p.kind === 'gold') {
              goldCollected += p.amount;
            } else if (p.kind === 'xp') {
              xpCollected += p.amount;
            } else if (p.kind === 'ammo' && p.ammoType) {
              ammoCollected.push({ type: p.ammoType, amount: p.amount });
            } else {
              healCollected += p.amount;
            }
            events.push({
              kind: p.kind,
              amount: p.amount,
              ammoType: p.ammoType,
              position: { x: p.x, y: p.y + 0.5, z: p.z },
            });
            this.group.remove(p.mesh);
            this.pickups.splice(i, 1);
            continue;
          }

          const shouldPull =
            dist <= effectiveMagnetRadius || (pullAllXpGold && p.kind !== 'heal');
          if (shouldPull && dist > 1e-4) {
            const speed =
              pullAllXpGold && p.kind !== 'heal'
                ? Math.max(this.rules.magnetSpeed, 18)
                : this.rules.magnetSpeed;
            const step = Math.min(dist, speed * safeDt);
            p.x = clamp(p.x + (dx / dist) * step, -this.maxBoundX, this.maxBoundX);
            p.z = clamp(p.z + (dz / dist) * step, -this.maxBoundZ, this.maxBoundZ);
          }
        }
      }

      const bob = p.landed ? Math.sin(this.elapsedSeconds * BOB_SPEED + p.phase) * BOB_AMPLITUDE : 0;
      p.mesh.position.set(p.x, p.y + bob, p.z);
      p.mesh.rotation.y += SPIN_SPEED * safeDt;
    }

    return { goldCollected, xpCollected, healCollected, ammoCollected, events };
  }

  public getActiveCount(): number {
    return this.pickups.length;
  }

  public setArenaBounds(bounds: ArenaBounds): void {
    this.maxBoundX = Math.max(1, bounds.halfWidth - 0.8);
    this.maxBoundZ = Math.max(1, bounds.halfDepth - 0.8);
  }

  public clear(): void {
    for (const p of this.pickups) {
      this.group.remove(p.mesh);
    }
    this.pickups = [];
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
    this.goldGeo.dispose();
    this.xpGeo.dispose();
    this.healBarHGeo.dispose();
    this.healBarVGeo.dispose();
    this.ammoGeo.dispose();
    this.goldMat.dispose();
    this.xpMat.dispose();
    this.healMat.dispose();
    this.ammoMat.dispose();
  }

  private createMesh(kind: PickupKind): THREE.Object3D {
    if (kind === 'gold') {
      const coin = new THREE.Mesh(this.goldGeo, this.goldMat);
      coin.castShadow = true;
      return coin;
    }
    if (kind === 'xp') {
      const gem = new THREE.Mesh(this.xpGeo, this.xpMat);
      gem.castShadow = true;
      return gem;
    }
    if (kind === 'ammo') {
      const crate = new THREE.Mesh(this.ammoGeo, this.ammoMat);
      crate.castShadow = true;
      return crate;
    }
    const cross = new THREE.Group();
    const hBar = new THREE.Mesh(this.healBarHGeo, this.healMat);
    const vBar = new THREE.Mesh(this.healBarVGeo, this.healMat);
    hBar.castShadow = true;
    vBar.castShadow = true;
    cross.add(hBar, vBar);
    return cross;
  }
}
