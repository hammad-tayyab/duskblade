import * as THREE from 'three';
import type { AmmoType, ArenaBounds, PickupRules } from '../data';
import type { QuaterniusAssetRegistry } from '../render/quaternius-assets';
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
  private readonly goldInnerGeo: THREE.BufferGeometry;
  private readonly xpGeo: THREE.BufferGeometry;
  private readonly xpHaloGeo: THREE.BufferGeometry;
  private readonly healCaseGeo: THREE.BufferGeometry;
  private readonly healBarHGeo: THREE.BufferGeometry;
  private readonly healBarVGeo: THREE.BufferGeometry;
  private readonly ammoGeo: THREE.BufferGeometry;
  private readonly ammoLidGeo: THREE.BufferGeometry;
  private readonly ammoShellGeo: THREE.BufferGeometry;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly xpMat: THREE.MeshStandardMaterial;
  private readonly healCaseMat: THREE.MeshStandardMaterial;
  private readonly healMat: THREE.MeshStandardMaterial;
  private readonly ammoMat: THREE.MeshStandardMaterial;
  private readonly ammoBrassMat: THREE.MeshStandardMaterial;
  private readonly glbPrototypes = new Map<PickupKind, THREE.Object3D>();
  private readonly ownedGlbMaterials: THREE.Material[] = [];

  private pickups: ActivePickup[] = [];
  private elapsedSeconds = 0;
  private disposed = false;

  public constructor(
    rules: PickupRules,
    arenaBounds: ArenaBounds,
    quaternius?: QuaterniusAssetRegistry | null,
  ) {
    this.group.name = 'pickups-group';
    this.rules = rules;
    this.maxBoundX = Math.max(1, arenaBounds.halfWidth - 0.8);
    this.maxBoundZ = Math.max(1, arenaBounds.halfDepth - 0.8);

    this.goldGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.075, 10);
    this.goldGeo.rotateZ(Math.PI / 2);
    this.goldInnerGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.095, 8);
    this.goldInnerGeo.rotateZ(Math.PI / 2);

    this.xpGeo = new THREE.OctahedronGeometry(0.26, 0);
    this.xpGeo.scale(0.88, 1.44, 0.88);
    this.xpHaloGeo = new THREE.TorusGeometry(0.36, 0.032, 6, 16);

    this.healCaseGeo = new THREE.BoxGeometry(0.42, 0.34, 0.2);
    this.healBarHGeo = new THREE.BoxGeometry(0.26, 0.085, 0.24);
    this.healBarVGeo = new THREE.BoxGeometry(0.085, 0.26, 0.24);
    this.ammoGeo = new THREE.BoxGeometry(0.38, 0.22, 0.24);
    this.ammoLidGeo = new THREE.BoxGeometry(0.4, 0.06, 0.26);
    this.ammoShellGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.16, 6);

    // Vibrant Megabonk loot visibility (emissive kept under 1.25 bloom threshold)
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xffd24a,
      metalness: 0.72,
      roughness: 0.22,
      emissive: 0x996b0a,
      emissiveIntensity: 0.55,
      flatShading: true,
    });
    this.xpMat = new THREE.MeshStandardMaterial({
      color: 0x38f2d4,
      metalness: 0.18,
      roughness: 0.2,
      emissive: 0x18b5a0,
      emissiveIntensity: 0.98,
      flatShading: true,
    });
    this.healCaseMat = new THREE.MeshStandardMaterial({
      color: 0xf2f4f7,
      metalness: 0.08,
      roughness: 0.45,
      flatShading: true,
    });
    this.healMat = new THREE.MeshStandardMaterial({
      color: 0x43d462,
      metalness: 0.1,
      roughness: 0.36,
      emissive: 0x1e8a38,
      emissiveIntensity: 0.6,
      flatShading: true,
    });
    this.ammoMat = new THREE.MeshStandardMaterial({
      color: 0x556b44,
      metalness: 0.32,
      roughness: 0.56,
      flatShading: true,
    });
    this.ammoBrassMat = new THREE.MeshStandardMaterial({
      color: 0xe3b84f,
      metalness: 0.78,
      roughness: 0.28,
      emissive: 0x5e4214,
      emissiveIntensity: 0.25,
      flatShading: true,
    });

    if (quaternius) {
      const registerProto = (kind: PickupKind, obj: THREE.Object3D | null): void => {
        if (!obj) return;
        obj.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            const ms = Array.isArray(child.material) ? child.material : [child.material];
            for (const m of ms) this.ownedGlbMaterials.push(m);
          }
        });
        this.glbPrototypes.set(kind, obj);
      };
      registerProto(
        'gold',
        quaternius.instantiateStatic('q-coin', {
          targetHeight: 0.44,
          cloneMaterials: true,
          materialColorOverrides: { Gold: 0xf2c238 },
        }),
      );
      registerProto(
        'xp',
        quaternius.instantiateStatic('q-crystal', {
          targetHeight: 0.54,
          cloneMaterials: true,
          materialColorOverrides: { Purple: 0x38e8cc },
        }),
      );
      registerProto(
        'heal',
        quaternius.instantiateStatic('q-heart', {
          targetHeight: 0.46,
          cloneMaterials: true,
          materialColorOverrides: { Red: 0xe64552 },
        }),
      );
      registerProto(
        'ammo',
        quaternius.instantiateStatic('q-crate', {
          targetHeight: 0.54,
          cloneMaterials: true,
        }),
      );
    }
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

  public spawnAmmoCrate(position: Vec3, ammoType: AmmoType, amount: number, rng?: Rng): void {
    if (this.disposed || amount <= 0) {
      return;
    }
    const mesh = this.createMesh('ammo');
    const startX = clamp(position.x, -this.maxBoundX, this.maxBoundX);
    const startZ = clamp(position.z, -this.maxBoundZ, this.maxBoundZ);
    const startY = 0.75;
    const angle = (rng ? rng() : 0.35) * Math.PI * 2;
    mesh.position.set(startX, startY, startZ);
    this.group.add(mesh);

    this.pickups.push({
      kind: 'ammo',
      amount: Math.max(1, Math.floor(amount)),
      ammoType,
      mesh,
      x: startX,
      y: startY,
      z: startZ,
      vx: Math.cos(angle) * 1.1,
      vy: 2.6,
      vz: Math.sin(angle) * 1.1,
      landed: false,
      phase: angle,
    });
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
    this.goldInnerGeo.dispose();
    this.xpGeo.dispose();
    this.xpHaloGeo.dispose();
    this.healCaseGeo.dispose();
    this.healBarHGeo.dispose();
    this.healBarVGeo.dispose();
    this.ammoGeo.dispose();
    this.ammoLidGeo.dispose();
    this.ammoShellGeo.dispose();
    this.goldMat.dispose();
    this.xpMat.dispose();
    this.healCaseMat.dispose();
    this.healMat.dispose();
    this.ammoMat.dispose();
    this.ammoBrassMat.dispose();
    for (const m of this.ownedGlbMaterials) {
      m.dispose();
    }
    this.ownedGlbMaterials.length = 0;
    this.glbPrototypes.clear();
  }

  private createMesh(kind: PickupKind): THREE.Object3D {
    const proto = this.glbPrototypes.get(kind);
    if (proto) {
      return proto.clone(true);
    }

    if (kind === 'gold') {
      const g = new THREE.Group();
      const rim = new THREE.Mesh(this.goldGeo, this.goldMat);
      rim.castShadow = true;
      const inner = new THREE.Mesh(this.goldInnerGeo, this.ammoBrassMat);
      g.add(rim, inner);
      return g;
    }
    if (kind === 'xp') {
      const g = new THREE.Group();
      const gem = new THREE.Mesh(this.xpGeo, this.xpMat);
      gem.castShadow = true;
      const halo = new THREE.Mesh(this.xpHaloGeo, this.xpMat);
      halo.rotation.x = Math.PI / 2.5;
      g.add(gem, halo);
      return g;
    }
    if (kind === 'ammo') {
      const g = new THREE.Group();
      const crate = new THREE.Mesh(this.ammoGeo, this.ammoMat);
      crate.castShadow = true;
      const lid = new THREE.Mesh(this.ammoLidGeo, this.ammoMat);
      lid.position.y = 0.12;
      g.add(crate, lid);
      for (const sx of [-0.09, 0, 0.09]) {
        const shell = new THREE.Mesh(this.ammoShellGeo, this.ammoBrassMat);
        shell.position.set(sx, 0.18, 0);
        g.add(shell);
      }
      return g;
    }
    const kit = new THREE.Group();
    const body = new THREE.Mesh(this.healCaseGeo, this.healCaseMat);
    body.castShadow = true;
    const hBar = new THREE.Mesh(this.healBarHGeo, this.healMat);
    const vBar = new THREE.Mesh(this.healBarVGeo, this.healMat);
    kit.add(body, hBar, vBar);
    return kit;
  }
}
