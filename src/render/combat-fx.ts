import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';

interface ParticleSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  active: boolean;
}

const MAX_PARTICLES = 48;

export class HitParticlePool {
  public readonly group = new THREE.Group();
  private readonly geometry: THREE.BufferGeometry;
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;

  public constructor() {
    this.group.name = 'hit-particles';
    this.geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const material = new THREE.MeshBasicMaterial({ color: 0xffd27d });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      this.group.add(mesh);
      this.slots.push({
        mesh,
        material,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.35,
        active: false,
      });
    }
  }

  public burst(origin: Vec3, colorHex: number, count = 8): void {
    for (let i = 0; i < count; i += 1) {
      const slot = this.slots[this.cursor];
      this.cursor = (this.cursor + 1) % this.slots.length;

      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.6;
      const speed = 2.6 + Math.random() * 3.8;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 2.2 + Math.random() * 3.2;
      slot.vz = Math.sin(angle) * speed;
      slot.age = 0;
      slot.life = 0.28 + Math.random() * 0.16;
      slot.active = true;

      slot.material.color.setHex(colorHex);
      slot.mesh.position.set(origin.x, origin.y, origin.z);
      slot.mesh.scale.setScalar(1);
      slot.mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );
      slot.mesh.visible = true;
    }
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
      slot.vy -= 14 * deltaSeconds;
      slot.mesh.position.x += slot.vx * deltaSeconds;
      slot.mesh.position.y = Math.max(0.08, slot.mesh.position.y + slot.vy * deltaSeconds);
      slot.mesh.position.z += slot.vz * deltaSeconds;
      slot.mesh.rotation.x += deltaSeconds * 8;
      slot.mesh.rotation.y += deltaSeconds * 6;
      const remaining = 1 - slot.age / slot.life;
      slot.mesh.scale.setScalar(Math.max(0.05, remaining));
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
  age: number;
  life: number;
}

export class DamageNumberOverlay {
  private readonly layer: HTMLDivElement;
  private readonly entries: FloatingNumberEntry[] = [];
  private readonly projected = new THREE.Vector3();

  public constructor(container: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'damage-layer';
    this.layer.setAttribute('aria-hidden', 'true');
    container.append(this.layer);
  }

  public spawn(worldPos: Vec3, label: string, kind: DamageNumberKind): void {
    const el = document.createElement('div');
    el.className = `damage-number dmg-${kind}`;
    el.textContent = label;
    this.layer.append(el);

    const jitterX = (Math.random() - 0.5) * 0.45;
    this.entries.push({
      el,
      worldPos: new THREE.Vector3(worldPos.x + jitterX, worldPos.y, worldPos.z),
      age: 0,
      life: 0.68,
    });
  }

  public update(deltaSeconds: number, camera: THREE.Camera, width: number, height: number): void {
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const entry = this.entries[i];
      entry.age += deltaSeconds;
      if (entry.age >= entry.life) {
        entry.el.remove();
        this.entries.splice(i, 1);
        continue;
      }

      const t = entry.age / entry.life;
      this.projected.copy(entry.worldPos);
      this.projected.y += t * 1.15;
      this.projected.project(camera);

      if (this.projected.z > 1) {
        entry.el.style.opacity = '0';
        continue;
      }

      const screenX = (this.projected.x * 0.5 + 0.5) * width;
      const screenY = (-this.projected.y * 0.5 + 0.5) * height;
      const scale = t < 0.15 ? 1 + (1 - t / 0.15) * 0.25 : 1;
      entry.el.style.transform = `translate(-50%, -50%) translate(${screenX.toFixed(1)}px, ${screenY.toFixed(1)}px) scale(${scale.toFixed(2)})`;
      entry.el.style.opacity = String(Math.max(0, 1 - t * t).toFixed(2));
    }
  }

  public clear(): void {
    for (const entry of this.entries) {
      entry.el.remove();
    }
    this.entries.length = 0;
  }

  public dispose(): void {
    this.clear();
    this.layer.remove();
  }
}

export class PunchArcEffect {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private age = 0;
  private readonly life = 0.18;
  private targetScale = 1;
  private active = false;

  public constructor(arcDeg = 135) {
    const halfArcRad = ((arcDeg / 2) * Math.PI) / 180;
    this.geometry = new THREE.RingGeometry(0.68, 1.0, 20, 1, -halfArcRad, halfArcRad * 2);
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
    this.targetScale = range * 0.72;
    this.material.color.setHex(colorHex);
    this.mesh.position.set(origin.x + dirX * 0.25, origin.y + 1.05, origin.z + dirZ * 0.25);
    this.mesh.rotation.set(0, Math.atan2(dirX, dirZ) + (hand === 'left' ? 0.08 : -0.08), 0);
    this.mesh.scale.setScalar(this.targetScale * 0.45);
    this.material.opacity = 0.55;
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
    this.mesh.scale.setScalar(this.targetScale * (0.45 + easeOut * 0.55));
    this.material.opacity = 0.55 * (1 - t);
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
