import * as THREE from 'three';
import type { ArenaBounds } from '../data';
import type { ChestKind } from '../systems/chests';
import type { Vec3 } from '../systems/physics';

export interface ActiveChestInfo {
  id: number;
  kind: ChestKind;
  position: Vec3;
  cost: number;
  distance: number;
}

interface InternalChest {
  id: number;
  kind: ChestKind;
  position: Vec3;
  cost: number;
  opened: boolean;
  openAnim: number;
  group: THREE.Group;
  lidPivot: THREE.Group;
  beaconMesh: THREE.Mesh;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export class ChestManager {
  public readonly group = new THREE.Group();

  private maxBoundX: number;
  private maxBoundZ: number;
  private readonly baseGeo: THREE.BufferGeometry;
  private readonly lidGeo: THREE.BufferGeometry;
  private readonly claspGeo: THREE.BufferGeometry;
  private readonly bandGeo: THREE.BufferGeometry;
  private readonly beaconGeo: THREE.BufferGeometry;
  private readonly materials: Map<string, THREE.MeshStandardMaterial | THREE.MeshBasicMaterial> =
    new Map();

  private chests: InternalChest[] = [];
  private nextId = 1;
  private elapsedSeconds = 0;
  private disposed = false;

  public constructor(arenaBounds: ArenaBounds) {
    this.group.name = 'chests-group';
    this.maxBoundX = Math.max(2, arenaBounds.halfWidth - 2.0);
    this.maxBoundZ = Math.max(2, arenaBounds.halfDepth - 2.0);

    this.baseGeo = new THREE.BoxGeometry(1.16, 0.56, 0.78);
    this.lidGeo = new THREE.BoxGeometry(1.2, 0.28, 0.82);
    this.claspGeo = new THREE.BoxGeometry(0.18, 0.24, 0.12);
    this.bandGeo = new THREE.BoxGeometry(0.14, 0.58, 0.81);
    this.beaconGeo = new THREE.CylinderGeometry(0.14, 0.42, 4.2, 8, 1, true);

    const makeStd = (
      key: string,
      color: number,
      metalness: number,
      roughness: number,
      emissive = 0x000000,
      emissiveIntensity = 0,
    ): void => {
      this.materials.set(
        key,
        new THREE.MeshStandardMaterial({
          color,
          metalness,
          roughness,
          emissive,
          emissiveIntensity,
          flatShading: true,
        }),
      );
    };

    makeStd('wave-body', 0x7b4c2d, 0.15, 0.8);
    makeStd('wave-trim', 0xd69f42, 0.68, 0.35, 0x523608, 0.2);

    makeStd('timed-body', 0x265e61, 0.22, 0.72);
    makeStd('timed-trim', 0xf0c954, 0.76, 0.28, 0x6b4b08, 0.3);

    makeStd('boss-body', 0x2e2636, 0.48, 0.5);
    makeStd('boss-trim', 0xe88b42, 0.78, 0.28, 0x7d360c, 0.45);

    this.materials.set(
      'wave-beacon',
      new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.materials.set(
      'timed-beacon',
      new THREE.MeshBasicMaterial({
        color: 0x5ef0d4,
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.materials.set(
      'boss-beacon',
      new THREE.MeshBasicMaterial({
        color: 0xff9454,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
  }

  public spawnChest(kind: ChestKind, position: Vec3, cost: number): number {
    if (this.disposed) {
      return -1;
    }

    const id = this.nextId;
    this.nextId += 1;
    const x = clamp(position.x, -this.maxBoundX, this.maxBoundX);
    const z = clamp(position.z, -this.maxBoundZ, this.maxBoundZ);

    const bodyMat = this.materials.get(`${kind}-body`) as THREE.MeshStandardMaterial;
    const trimMat = this.materials.get(`${kind}-trim`) as THREE.MeshStandardMaterial;
    const beaconMat = this.materials.get(`${kind}-beacon`) as THREE.MeshBasicMaterial;

    const chestGroup = new THREE.Group();
    chestGroup.name = `chest-${kind}-${id}`;
    chestGroup.position.set(x, 0, z);

    const base = new THREE.Mesh(this.baseGeo, bodyMat);
    base.position.y = 0.28;
    base.castShadow = true;
    base.receiveShadow = true;
    chestGroup.add(base);

    for (const bx of [-0.38, 0.38]) {
      const band = new THREE.Mesh(this.bandGeo, trimMat);
      band.position.set(bx, 0.29, 0);
      band.castShadow = true;
      chestGroup.add(band);
    }

    const clasp = new THREE.Mesh(this.claspGeo, trimMat);
    clasp.position.set(0, 0.5, 0.4);
    chestGroup.add(clasp);

    // Hinged lid pivot at rear top edge of base
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.56, -0.39);
    const lid = new THREE.Mesh(this.lidGeo, bodyMat);
    lid.position.set(0, 0.14, 0.39);
    lid.castShadow = true;
    lidPivot.add(lid);
    chestGroup.add(lidPivot);

    const beaconMesh = new THREE.Mesh(this.beaconGeo, beaconMat);
    beaconMesh.position.y = 2.1;
    chestGroup.add(beaconMesh);

    if (kind === 'boss') {
      chestGroup.scale.setScalar(1.22);
    }

    this.group.add(chestGroup);
    this.chests.push({
      id,
      kind,
      position: { x, y: 0, z },
      cost: Math.max(0, Math.floor(cost)),
      opened: false,
      openAnim: 0,
      group: chestGroup,
      lidPivot,
      beaconMesh,
    });
    return id;
  }

  public findNearestInteractable(
    playerPos: Vec3,
    interactRadius: number,
  ): ActiveChestInfo | null {
    let best: ActiveChestInfo | null = null;
    for (const chest of this.chests) {
      if (chest.opened) {
        continue;
      }
      const dist = Math.hypot(chest.position.x - playerPos.x, chest.position.z - playerPos.z);
      if (dist <= interactRadius && (!best || dist < best.distance)) {
        best = {
          id: chest.id,
          kind: chest.kind,
          position: { ...chest.position },
          cost: chest.cost,
          distance: dist,
        };
      }
    }
    return best;
  }

  public openChest(id: number): ActiveChestInfo | null {
    const chest = this.chests.find((c) => c.id === id && !c.opened);
    if (!chest) {
      return null;
    }
    chest.opened = true;
    chest.openAnim = 0;
    chest.beaconMesh.visible = false;
    return {
      id: chest.id,
      kind: chest.kind,
      position: { ...chest.position },
      cost: chest.cost,
      distance: 0,
    };
  }

  public removeTimedChests(): number {
    let removed = 0;
    for (let i = this.chests.length - 1; i >= 0; i -= 1) {
      if (this.chests[i].kind === 'timed') {
        this.group.remove(this.chests[i].group);
        this.chests.splice(i, 1);
        removed += 1;
      }
    }
    return removed;
  }

  public setArenaBounds(bounds: ArenaBounds): void {
    this.maxBoundX = Math.max(2, bounds.halfWidth - 2.0);
    this.maxBoundZ = Math.max(2, bounds.halfDepth - 2.0);
  }

  public getUnopenedCount(kind?: ChestKind): number {
    let count = 0;
    for (const chest of this.chests) {
      if (!chest.opened && (!kind || chest.kind === kind)) {
        count += 1;
      }
    }
    return count;
  }

  public update(dt: number): void {
    const safeDt = Math.max(0, dt);
    this.elapsedSeconds += safeDt;

    for (let i = this.chests.length - 1; i >= 0; i -= 1) {
      const chest = this.chests[i];
      if (!chest.opened) {
        chest.beaconMesh.rotation.y += safeDt * 0.9;
        const pulse = 1 + Math.sin(this.elapsedSeconds * 3.2 + chest.id) * 0.08;
        chest.beaconMesh.scale.set(pulse, 1, pulse);
      } else {
        chest.openAnim += safeDt;
        const lidProgress = Math.min(1, chest.openAnim / 0.28);
        chest.lidPivot.rotation.x = -lidProgress * 1.45;
        if (chest.openAnim > 0.65) {
          const shrink = Math.max(0.01, 1 - (chest.openAnim - 0.65) / 0.35);
          const baseScale = chest.kind === 'boss' ? 1.22 : 1;
          chest.group.scale.setScalar(baseScale * shrink);
        }
        if (chest.openAnim >= 1.0) {
          this.group.remove(chest.group);
          this.chests.splice(i, 1);
        }
      }
    }
  }

  public clear(): void {
    for (const chest of this.chests) {
      this.group.remove(chest.group);
    }
    this.chests = [];
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clear();
    this.baseGeo.dispose();
    this.lidGeo.dispose();
    this.claspGeo.dispose();
    this.bandGeo.dispose();
    this.beaconGeo.dispose();
    for (const mat of this.materials.values()) {
      mat.dispose();
    }
    this.materials.clear();
  }
}
