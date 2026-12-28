import * as THREE from 'three';
import { computeKnockback } from '../systems/combat';
import type { Vec3 } from '../systems/physics';

export type HazardKind = 'slow_trap' | 'frost_zone' | 'bomb_telegraph';

export interface HazardDamageEvent {
  damage: number;
  knockbackX: number;
  knockbackZ: number;
  slowMultiplier?: number;
  slowDuration?: number;
  label: string;
}

export interface HazardUpdateResult {
  playerDamageEvents: HazardDamageEvent[];
  detonations: Array<{ position: Vec3; radius: number }>;
}

interface ActiveHazard {
  kind: HazardKind;
  x: number;
  z: number;
  radius: number;
  damage: number;
  age: number;
  duration: number;
  slowMultiplier: number;
  slowDuration: number;
  tickCooldown: number;
  mesh: THREE.Group;
  fillMesh?: THREE.Mesh;
}

export class HazardManager {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private hazards: ActiveHazard[] = [];
  private disposed = false;

  public constructor() {
    this.group.name = 'hazards-group';
  }

  public spawnSlowTrap(
    position: Vec3,
    radius: number,
    damage: number,
    slowMultiplier: number,
    slowDuration: number,
  ): void {
    if (this.disposed) return;
    const g = new THREE.Group();
    g.position.set(position.x, 0.06, position.z);
    const ringGeo = this.trackGeo(new THREE.RingGeometry(radius - 0.14, radius, 16));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xb08a58, side: THREE.DoubleSide, transparent: true, opacity: 0.72 }),
    );
    const jawGeo = this.trackGeo(new THREE.CylinderGeometry(0.45, 0.52, 0.12, 8));
    const jawMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b3532, metalness: 0.6, roughness: 0.5, flatShading: true }),
    );
    g.add(new THREE.Mesh(ringGeo, ringMat), new THREE.Mesh(jawGeo, jawMat));
    this.group.add(g);

    this.hazards.push({
      kind: 'slow_trap',
      x: position.x,
      z: position.z,
      radius,
      damage,
      age: 0,
      duration: 18,
      slowMultiplier,
      slowDuration,
      tickCooldown: 0,
      mesh: g,
    });
  }

  public spawnFrostZone(
    position: Vec3,
    radius: number,
    durationSeconds: number,
    tickDamage: number,
    slowMultiplier = 0.58,
  ): void {
    if (this.disposed) return;
    const g = new THREE.Group();
    g.position.set(position.x, 0.05, position.z);
    const discGeo = this.trackGeo(new THREE.CircleGeometry(radius, 28));
    discGeo.rotateX(-Math.PI / 2);
    const discMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x6ec2ff,
        transparent: true,
        opacity: 0.34,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const rimGeo = this.trackGeo(new THREE.RingGeometry(radius - 0.18, radius, 28));
    rimGeo.rotateX(-Math.PI / 2);
    const rimMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x9be2ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    g.add(new THREE.Mesh(discGeo, discMat), new THREE.Mesh(rimGeo, rimMat));
    this.group.add(g);

    this.hazards.push({
      kind: 'frost_zone',
      x: position.x,
      z: position.z,
      radius,
      damage: tickDamage,
      age: 0,
      duration: durationSeconds,
      slowMultiplier,
      slowDuration: 0.6,
      tickCooldown: 0.25,
      mesh: g,
    });
  }

  public spawnBombTelegraph(
    position: Vec3,
    radius: number,
    fuseSeconds: number,
    damage: number,
  ): void {
    if (this.disposed) return;
    const g = new THREE.Group();
    g.position.set(position.x, 0.07, position.z);
    const rimGeo = this.trackGeo(new THREE.RingGeometry(radius - 0.18, radius, 24));
    rimGeo.rotateX(-Math.PI / 2);
    const rimMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff6b3d,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const fillGeo = this.trackGeo(new THREE.CircleGeometry(radius, 24));
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff4f2b,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const fillMesh = new THREE.Mesh(fillGeo, fillMat);
    fillMesh.scale.setScalar(0.05);
    g.add(new THREE.Mesh(rimGeo, rimMat), fillMesh);
    this.group.add(g);

    this.hazards.push({
      kind: 'bomb_telegraph',
      x: position.x,
      z: position.z,
      radius,
      damage,
      age: 0,
      duration: fuseSeconds,
      slowMultiplier: 1,
      slowDuration: 0,
      tickCooldown: 0,
      mesh: g,
      fillMesh,
    });
  }

  public update(dt: number, playerPos: Vec3, playerAlive: boolean): HazardUpdateResult {
    const safeDt = Math.max(0, dt);
    const playerDamageEvents: HazardDamageEvent[] = [];
    const detonations: Array<{ position: Vec3; radius: number }> = [];

    for (let i = this.hazards.length - 1; i >= 0; i -= 1) {
      const h = this.hazards[i];
      h.age += safeDt;
      h.tickCooldown = Math.max(0, h.tickCooldown - safeDt);

      const dist = Math.hypot(playerPos.x - h.x, playerPos.z - h.z);
      let remove = false;

      if (h.kind === 'slow_trap') {
        if (playerAlive && dist <= h.radius) {
          const kb = computeKnockback({ x: h.x, y: 0, z: h.z }, playerPos, 3.0);
          playerDamageEvents.push({
            damage: h.damage,
            knockbackX: kb.x,
            knockbackZ: kb.z,
            slowMultiplier: h.slowMultiplier,
            slowDuration: h.slowDuration,
            label: 'TRAPPED!',
          });
          remove = true;
        } else if (h.age >= h.duration) {
          remove = true;
        }
      } else if (h.kind === 'frost_zone') {
        if (playerAlive && dist <= h.radius && h.tickCooldown <= 0) {
          h.tickCooldown = 0.75;
          playerDamageEvents.push({
            damage: h.damage,
            knockbackX: 0,
            knockbackZ: 0,
            slowMultiplier: h.slowMultiplier,
            slowDuration: h.slowDuration,
            label: 'CHILLED',
          });
        }
        if (h.age >= h.duration) {
          remove = true;
        }
      } else if (h.kind === 'bomb_telegraph') {
        const p = Math.min(1, h.age / Math.max(0.05, h.duration));
        h.fillMesh?.scale.setScalar(Math.max(0.05, p));
        if (h.age >= h.duration) {
          detonations.push({ position: { x: h.x, y: 0.35, z: h.z }, radius: h.radius });
          if (playerAlive && dist <= h.radius) {
            const kb = computeKnockback({ x: h.x, y: 0, z: h.z }, playerPos, 8.5);
            playerDamageEvents.push({
              damage: h.damage,
              knockbackX: kb.x,
              knockbackZ: kb.z,
              label: 'BLAST!',
            });
          }
          remove = true;
        }
      }

      if (remove) {
        this.group.remove(h.mesh);
        this.hazards.splice(i, 1);
      }
    }

    return { playerDamageEvents, detonations };
  }

  public clear(): void {
    for (const h of this.hazards) {
      this.group.remove(h.mesh);
    }
    this.hazards = [];
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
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
