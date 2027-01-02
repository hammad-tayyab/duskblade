import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';

interface ParticleSlot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  life: number;
  baseScale: number;
  active: boolean;
}

const MAX_PARTICLES = 64;
const _sparkDummy = new THREE.Object3D();
const _sparkColor = new THREE.Color();

export class HitParticlePool {
  public readonly group = new THREE.Group();
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly instanced: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;
  private activeCount = 0;

  public constructor() {
    this.group.name = 'hit-particles';
    // All 64 glowing faceted HDR sparks batched into 1 single InstancedMesh draw call!
    this.geometry = new THREE.OctahedronGeometry(0.11, 0);
    this.material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.instanced = new THREE.InstancedMesh(this.geometry, this.material, MAX_PARTICLES);
    this.instanced.frustumCulled = false;
    this.instanced.visible = false;

    _sparkDummy.scale.setScalar(0);
    _sparkDummy.updateMatrix();
    _sparkColor.setHex(0xffd27d);
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.instanced.setMatrixAt(i, _sparkDummy.matrix);
      this.instanced.setColorAt(i, _sparkColor);
      this.slots.push({
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        age: 0,
        life: 0.35,
        baseScale: 1,
        active: false,
      });
    }
    this.instanced.instanceMatrix.needsUpdate = true;
    if (this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
    this.group.add(this.instanced);
  }

  public burst(origin: Vec3, colorHex: number, count = 6, scale = 1): void {
    _sparkColor.setHex(colorHex).multiplyScalar(1.45);
    for (let i = 0; i < count; i += 1) {
      const idx = this.cursor;
      const slot = this.slots[idx];
      this.cursor = (this.cursor + 1) % this.slots.length;
      if (!slot.active) {
        this.activeCount += 1;
      }

      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.7;
      const speed = (3.4 + Math.random() * 5.4) * Math.max(0.7, scale);
      slot.x = origin.x;
      slot.y = origin.y;
      slot.z = origin.z;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = (2.8 + Math.random() * 4.4) * Math.max(0.7, scale);
      slot.vz = Math.sin(angle) * speed;
      slot.rx = Math.random() * Math.PI;
      slot.ry = Math.random() * Math.PI;
      slot.rz = Math.random() * Math.PI;
      slot.age = 0;
      slot.life = 0.32 + Math.random() * 0.24;
      slot.baseScale = (0.72 + Math.random() * 0.65) * scale;
      slot.active = true;

      this.instanced.setColorAt(idx, _sparkColor);
      _sparkDummy.position.set(slot.x, slot.y, slot.z);
      _sparkDummy.rotation.set(slot.rx, slot.ry, slot.rz);
      _sparkDummy.scale.setScalar(slot.baseScale);
      _sparkDummy.updateMatrix();
      this.instanced.setMatrixAt(idx, _sparkDummy.matrix);
    }
    this.instanced.visible = this.activeCount > 0;
    this.instanced.instanceMatrix.needsUpdate = true;
    if (this.instanced.instanceColor) {
      this.instanced.instanceColor.needsUpdate = true;
    }
  }

  public update(deltaSeconds: number): void {
    if (this.activeCount <= 0) {
      return;
    }
    let dirty = false;
    for (let i = 0; i < this.slots.length; i += 1) {
      const slot = this.slots[i];
      if (!slot.active) {
        continue;
      }
      dirty = true;
      slot.age += deltaSeconds;
      if (slot.age >= slot.life) {
        slot.active = false;
        this.activeCount = Math.max(0, this.activeCount - 1);
        _sparkDummy.scale.setScalar(0);
        _sparkDummy.updateMatrix();
        this.instanced.setMatrixAt(i, _sparkDummy.matrix);
        continue;
      }
      slot.vy -= 16 * deltaSeconds;
      slot.x += slot.vx * deltaSeconds;
      const nextY = slot.y + slot.vy * deltaSeconds;
      if (nextY <= 0.08 && slot.vy < 0) {
        slot.y = 0.08;
        slot.vy = -slot.vy * 0.38;
        slot.vx *= 0.76;
        slot.vz *= 0.76;
      } else {
        slot.y = nextY;
      }
      slot.z += slot.vz * deltaSeconds;
      slot.rx += deltaSeconds * 11;
      slot.ry += deltaSeconds * 8;
      const remaining = 1 - slot.age / slot.life;
      _sparkDummy.position.set(slot.x, slot.y, slot.z);
      _sparkDummy.rotation.set(slot.rx, slot.ry, slot.rz);
      _sparkDummy.scale.setScalar(Math.max(0.05, remaining * slot.baseScale));
      _sparkDummy.updateMatrix();
      this.instanced.setMatrixAt(i, _sparkDummy.matrix);
    }
    if (dirty) {
      this.instanced.instanceMatrix.needsUpdate = true;
      this.instanced.visible = this.activeCount > 0;
    }
  }

  public clear(): void {
    if (this.activeCount === 0) {
      return;
    }
    _sparkDummy.scale.setScalar(0);
    _sparkDummy.updateMatrix();
    for (let i = 0; i < this.slots.length; i += 1) {
      this.slots[i].active = false;
      this.instanced.setMatrixAt(i, _sparkDummy.matrix);
    }
    this.activeCount = 0;
    this.instanced.visible = false;
    this.instanced.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.clear();
    this.instanced.dispose();
    this.material.dispose();
    this.geometry.dispose();
  }
}

interface ImpactRingSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  peakOpacity: number;
  active: boolean;
}

const MAX_IMPACT_RINGS = 16;

/** Reusable 3D ground/air shockwave ring pool for Megabonk crits, kills, jumps, dashes & level-ups. */
export class ImpactRingPool {
  public readonly group = new THREE.Group();
  private readonly geometry: THREE.BufferGeometry;
  private readonly slots: ImpactRingSlot[] = [];
  private cursor = 0;

  public constructor() {
    this.group.name = 'impact-rings';
    this.geometry = new THREE.RingGeometry(0.68, 1.0, 24);
    this.geometry.rotateX(-Math.PI / 2);

    for (let i = 0; i < MAX_IMPACT_RINGS; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffd27d,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      this.group.add(mesh);
      this.slots.push({
        mesh,
        material,
        age: 0,
        life: 0.28,
        startScale: 0.4,
        endScale: 2.2,
        peakOpacity: 0.78,
        active: false,
      });
    }
  }

  public spawn(
    origin: Vec3,
    colorHex: number,
    options?: { startScale?: number; endScale?: number; life?: number; opacity?: number },
  ): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    slot.age = 0;
    slot.life = options?.life ?? 0.28;
    slot.startScale = options?.startScale ?? 0.35;
    slot.endScale = options?.endScale ?? 2.3;
    slot.peakOpacity = options?.opacity ?? 0.76;
    slot.active = true;
    slot.material.color.setHex(colorHex);
    slot.material.opacity = slot.peakOpacity;
    slot.mesh.position.set(origin.x, Math.max(0.06, origin.y), origin.z);
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
  }

  public update(deltaSeconds: number): void {
    for (const slot of this.slots) {
      if (!slot.active) {
        continue;
      }
      slot.age += deltaSeconds;
      if (slot.age >= slot.life) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const t = slot.age / slot.life;
      const easeOut = 1 - (1 - t) * (1 - t) * (1 - t);
      slot.mesh.scale.setScalar(slot.startScale + (slot.endScale - slot.startScale) * easeOut);
      slot.material.opacity = slot.peakOpacity * (1 - t);
    }
  }

  public clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
      slot.mesh.visible = false;
    }
  }

  public dispose(): void {
    this.clear();
    for (const slot of this.slots) {
      slot.material.dispose();
    }
    this.geometry.dispose();
  }
}

export type DamageNumberKind =
  | 'enemy'
  | 'crit'
  | 'player'
  | 'dodge'
  | 'heal'
  | 'gold'
  | 'xp'
  | 'ammo'
  | 'blocked'
  | 'revive';

interface FloatingNumberEntry {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  vx: number;
  age: number;
  life: number;
  isBig: boolean;
  active: boolean;
}

const MAX_FLOATING_NUMBERS = 48;

export class DamageNumberOverlay {
  private readonly layer: HTMLDivElement;
  private readonly pool: FloatingNumberEntry[] = [];
  private cursor = 0;
  private activeCount = 0;
  private readonly projected = new THREE.Vector3();

  public constructor(container: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'damage-layer';
    this.layer.setAttribute('aria-hidden', 'true');
    // Pre-allocate pooled DOM nodes so rapid-fire AR & multi-boss hits never churn DOM tree
    for (let i = 0; i < MAX_FLOATING_NUMBERS; i += 1) {
      const el = document.createElement('div');
      el.className = 'damage-number dmg-enemy';
      el.style.display = 'none';
      el.style.willChange = 'transform, opacity';
      this.layer.append(el);
      this.pool.push({
        el,
        worldPos: new THREE.Vector3(),
        vx: 0,
        age: 0,
        life: 0.68,
        isBig: false,
        active: false,
      });
    }
    container.append(this.layer);
  }

  public spawn(worldPos: Vec3, label: string, kind: DamageNumberKind): void {
    const entry = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    if (!entry.active) {
      this.activeCount += 1;
    }

    const jitterX = (Math.random() - 0.5) * 0.55;
    entry.worldPos.set(worldPos.x + jitterX, worldPos.y, worldPos.z);
    entry.vx = (Math.random() - 0.5) * 1.1;
    entry.age = 0;
    entry.life = kind === 'crit' ? 0.82 : 0.68;
    entry.isBig = kind === 'crit' || kind === 'player';
    entry.active = true;

    const nextClass = `damage-number dmg-${kind}`;
    if (entry.el.className !== nextClass) {
      entry.el.className = nextClass;
    }
    if (entry.el.textContent !== label) {
      entry.el.textContent = label;
    }
    entry.el.style.display = 'block';
    entry.el.style.opacity = '1';
  }

  public update(deltaSeconds: number, camera: THREE.Camera, width: number, height: number): void {
    if (this.activeCount <= 0) {
      return;
    }
    for (let i = 0; i < this.pool.length; i += 1) {
      const entry = this.pool[i];
      if (!entry.active) {
        continue;
      }
      entry.age += deltaSeconds;
      if (entry.age >= entry.life) {
        entry.active = false;
        entry.el.style.display = 'none';
        this.activeCount = Math.max(0, this.activeCount - 1);
        continue;
      }

      const t = entry.age / entry.life;
      this.projected.copy(entry.worldPos);
      // Punchy arcade hop arc (rises fast, hovers briefly, drifts slightly sideways)
      const hopY = Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.5) * 1.35;
      this.projected.x += entry.vx * t * 0.65;
      this.projected.y += hopY;
      this.projected.project(camera);

      if (this.projected.z > 1) {
        entry.el.style.opacity = '0';
        continue;
      }

      const screenX = (this.projected.x * 0.5 + 0.5) * width;
      const screenY = (-this.projected.y * 0.5 + 0.5) * height;
      const popPeak = entry.isBig ? 0.65 : 0.42;
      const scale = t < 0.16 ? 1 + (1 - t / 0.16) * popPeak : 1;
      entry.el.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
      entry.el.style.opacity = String(Math.max(0, 1 - t * t * t).toFixed(2));
    }
  }

  public clear(): void {
    for (const entry of this.pool) {
      if (entry.active) {
        entry.active = false;
        entry.el.style.display = 'none';
      }
    }
    this.activeCount = 0;
  }

  public dispose(): void {
    this.clear();
    this.layer.remove();
  }
}

export class PunchArcEffect {
  public readonly mesh: THREE.Mesh;
  private readonly innerMesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly innerGeometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly innerMaterial: THREE.MeshBasicMaterial;
  private readonly isFullCircle: boolean;
  private age = 0;
  private readonly life = 0.2;
  private targetScale = 1;
  private sweepDir = 1;
  private baseYaw = 0;
  private active = false;

  public constructor(arcDeg = 360) {
    this.isFullCircle = arcDeg >= 360;
    const halfArcRad = ((Math.min(arcDeg, 360) / 2) * Math.PI) / 180;
    this.geometry = this.isFullCircle
      ? new THREE.RingGeometry(0.62, 1.0, 32, 1, 0, Math.PI * 2)
      : new THREE.RingGeometry(0.56, 1.0, 22, 1, -halfArcRad, halfArcRad * 2);
    // Align ring center arc to point along local +Z when rotated flat onto XZ plane
    this.geometry.rotateX(-Math.PI / 2);
    this.geometry.rotateY(-Math.PI / 2);

    this.material = new THREE.MeshBasicMaterial({
      color: 0xffe4a8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'punch-arc-fx';
    this.mesh.visible = false;

    // Hot white-gold leading edge crescent inside the outer slash arc
    this.innerGeometry = this.isFullCircle
      ? new THREE.RingGeometry(0.84, 1.03, 28, 1, -Math.PI * 0.7, Math.PI * 1.4)
      : new THREE.RingGeometry(0.84, 1.03, 22, 1, -halfArcRad * 0.85, halfArcRad * 1.7);
    this.innerGeometry.rotateX(-Math.PI / 2);
    this.innerGeometry.rotateY(-Math.PI / 2);
    this.innerMaterial = new THREE.MeshBasicMaterial({
      color: 0xfff8e6,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.innerMesh = new THREE.Mesh(this.innerGeometry, this.innerMaterial);
    this.innerMesh.position.y = 0.03;
    this.mesh.add(this.innerMesh);
  }

  public trigger(
    origin: Vec3,
    dirX: number,
    dirZ: number,
    range: number,
    hand: 'left' | 'right',
    colorHex = 0xffe4a8,
  ): void {
    this.age = 0;
    this.active = true;
    this.targetScale = range * 0.78;
    this.sweepDir = hand === 'left' ? 1 : -1;
    this.baseYaw = Math.atan2(dirX, dirZ);
    this.material.color.setHex(colorHex);
    if (this.isFullCircle) {
      this.mesh.position.set(origin.x, origin.y + 1.04, origin.z);
      this.mesh.rotation.set(0, this.baseYaw - this.sweepDir * 0.8, this.sweepDir * 0.08);
    } else {
      this.mesh.position.set(origin.x + dirX * 0.25, origin.y + 1.06, origin.z + dirZ * 0.25);
      this.mesh.rotation.set(0, this.baseYaw - this.sweepDir * 0.35, this.sweepDir * 0.14);
    }
    this.mesh.scale.setScalar(this.targetScale * 0.55);
    this.material.opacity = 0.72;
    this.innerMaterial.opacity = 0.92;
    this.mesh.visible = true;
  }

  public update(deltaSeconds: number): void {
    if (!this.active) {
      return;
    }
    this.age += deltaSeconds;
    if (this.age >= this.life) {
      this.active = false;
      this.mesh.visible = false;
      return;
    }
    const t = this.age / this.life;
    const easeOut = 1 - (1 - t) * (1 - t);
    this.mesh.scale.setScalar(this.targetScale * (0.55 + easeOut * 0.5));
    // Dynamic rotational cleave sweep across the strike arc (or full 360° whirlwind sweep)
    this.mesh.rotation.y = this.isFullCircle
      ? this.baseYaw + this.sweepDir * (-0.8 + easeOut * Math.PI * 1.6)
      : this.baseYaw + this.sweepDir * (-0.35 + easeOut * 0.7);
    this.material.opacity = 0.72 * (1 - t);
    this.innerMaterial.opacity = 0.92 * Math.max(0, 1 - t * 1.25);
  }

  public clear(): void {
    this.active = false;
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.innerGeometry.dispose();
    this.material.dispose();
    this.innerMaterial.dispose();
  }
}

export class MuzzleFlashEffect {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private age = 0;
  private readonly life = 0.065;
  private targetScale = 0.5;
  private active = false;

  public constructor() {
    this.geometry = new THREE.OctahedronGeometry(0.45, 0);
    // Keep color below bloom threshold so only lamps bloom
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'muzzle-flash-fx';
    this.mesh.visible = false;
  }

  public trigger(origin: Vec3, colorHex = 0xffd27d, scale = 0.55): void {
    this.age = 0;
    this.active = true;
    this.targetScale = scale;
    this.material.color.setHex(colorHex);
    this.material.opacity = 0.9;
    this.mesh.position.set(origin.x, origin.y, origin.z);
    this.mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    this.mesh.scale.setScalar(scale);
    this.mesh.visible = true;
  }

  public update(deltaSeconds: number): void {
    if (!this.active) {
      return;
    }
    this.age += deltaSeconds;
    if (this.age >= this.life) {
      this.active = false;
      this.mesh.visible = false;
      return;
    }
    const t = this.age / this.life;
    this.mesh.scale.setScalar(this.targetScale * (1 - t * 0.6));
    this.material.opacity = 0.9 * (1 - t);
  }

  public clear(): void {
    this.active = false;
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}

interface ActiveLightningBolt {
  line: THREE.Line;
  geometry: THREE.BufferGeometry;
  material: THREE.LineBasicMaterial;
  age: number;
  life: number;
}

export class ChainLightningEffect {
  public readonly group = new THREE.Group();
  private bolts: ActiveLightningBolt[] = [];

  public constructor() {
    this.group.name = 'chain-lightning-fx';
  }

  public trigger(from: Vec3, to: Vec3): void {
    const mid1 = new THREE.Vector3(
      from.x + (to.x - from.x) * 0.33 + (Math.random() - 0.5) * 0.55,
      from.y + (to.y - from.y) * 0.33 + (Math.random() - 0.5) * 0.45,
      from.z + (to.z - from.z) * 0.33 + (Math.random() - 0.5) * 0.55,
    );
    const mid2 = new THREE.Vector3(
      from.x + (to.x - from.x) * 0.66 + (Math.random() - 0.5) * 0.55,
      from.y + (to.y - from.y) * 0.66 + (Math.random() - 0.5) * 0.45,
      from.z + (to.z - from.z) * 0.66 + (Math.random() - 0.5) * 0.55,
    );
    const points = [
      new THREE.Vector3(from.x, from.y, from.z),
      mid1,
      mid2,
      new THREE.Vector3(to.x, to.y, to.z),
    ];
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: 0x74e8ff,
      transparent: true,
      opacity: 0.95,
    });
    const line = new THREE.Line(geometry, material);
    this.group.add(line);
    this.bolts.push({ line, geometry, material, age: 0, life: 0.22 });
  }

  public update(deltaSeconds: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i -= 1) {
      const b = this.bolts[i];
      b.age += deltaSeconds;
      if (b.age >= b.life) {
        this.group.remove(b.line);
        b.geometry.dispose();
        b.material.dispose();
        this.bolts.splice(i, 1);
        continue;
      }
      b.material.opacity = 0.95 * (1 - b.age / b.life);
    }
  }

  public clear(): void {
    for (const b of this.bolts) {
      this.group.remove(b.line);
      b.geometry.dispose();
      b.material.dispose();
    }
    this.bolts = [];
  }

  public dispose(): void {
    this.clear();
  }
}

interface DashGhostSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  active: boolean;
}

const MAX_DASH_GHOSTS = 6;

/** Megabonk-style fading golden-amber low-poly silhouette trail behind dashing player. */
export class DashTrailPool {
  public readonly group = new THREE.Group();
  private readonly geometry: THREE.BufferGeometry;
  private readonly slots: DashGhostSlot[] = [];
  private cursor = 0;

  public constructor() {
    this.group.name = 'dash-trail-fx';
    this.geometry = new THREE.CylinderGeometry(0.28, 0.22, 1.32, 6);

    for (let i = 0; i < MAX_DASH_GHOSTS; i += 1) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffcf6b,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      this.group.add(mesh);
      this.slots.push({
        mesh,
        material,
        age: 0,
        life: 0.26,
        active: false,
      });
    }
  }

  public spawn(pos: Vec3, facingYaw: number): void {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    slot.age = 0;
    slot.life = 0.26;
    slot.active = true;
    slot.mesh.position.set(pos.x, pos.y + 0.92, pos.z);
    slot.mesh.rotation.set(0.28, facingYaw, 0);
    slot.mesh.scale.set(1.0, 1.0, 0.85);
    slot.material.opacity = 0.48;
    slot.mesh.visible = true;
  }

  public update(deltaSeconds: number): void {
    for (const slot of this.slots) {
      if (!slot.active) {
        continue;
      }
      slot.age += deltaSeconds;
      if (slot.age >= slot.life) {
        slot.active = false;
        slot.mesh.visible = false;
        continue;
      }
      const t = slot.age / slot.life;
      slot.material.opacity = 0.48 * (1 - t) * (1 - t);
      const shrink = 1 - t * 0.28;
      slot.mesh.scale.set(shrink, 1 + t * 0.08, shrink * 0.85);
    }
  }

  public clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
      slot.mesh.visible = false;
    }
  }

  public dispose(): void {
    this.clear();
    for (const slot of this.slots) {
      slot.material.dispose();
    }
    this.geometry.dispose();
  }
}
