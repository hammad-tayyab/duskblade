import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { mergeSolidColorPrimitives } from '../../src/render/quaternius-assets';

const MODELS_DIR = path.resolve(__dirname, '../../public/models');

async function parseGlb(relPath: string): Promise<THREE.Group> {
  const buf = fs.readFileSync(path.join(MODELS_DIR, relPath));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(ab, '', resolve, reject);
  });
  return gltf.scene;
}

function countMeshes(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) n += 1;
  });
  return n;
}

function normalizeForTest(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial) {
        m.roughness = Math.max(m.roughness, 0.92);
        m.metalness = 0;
        m.envMapIntensity = 0.16;
      }
    }
  });
}

describe('mergeSolidColorPrimitives (load-time GLB draw-call merger)', () => {
  it('merges multi-primitive static buildings into 1 mesh with identical bounds', async () => {
    const scene = await parseGlb('urban-quaternius/buildings/building-1-large.glb');
    normalizeForTest(scene);
    const beforeCount = countMeshes(scene);
    scene.updateMatrixWorld(true);
    const beforeBox = new THREE.Box3().setFromObject(scene);

    mergeSolidColorPrimitives(scene);

    const afterCount = countMeshes(scene);
    scene.updateMatrixWorld(true);
    const afterBox = new THREE.Box3().setFromObject(scene);

    expect(beforeCount).toBeGreaterThanOrEqual(5);
    expect(afterCount).toBe(1);
    expect(afterBox.min.distanceTo(beforeBox.min)).toBeLessThan(1e-3);
    expect(afterBox.max.distanceTo(beforeBox.max)).toBeLessThan(1e-3);
  });

  it('merges q-mill static body while keeping Mill_Blades as an independent spinning node', async () => {
    const scene = await parseGlb('biomes/mill.glb');
    normalizeForTest(scene);
    const beforeCount = countMeshes(scene);
    const beforeBox = new THREE.Box3().setFromObject(scene);

    mergeSolidColorPrimitives(scene);

    const afterCount = countMeshes(scene);
    const afterBox = new THREE.Box3().setFromObject(scene);
    const blades = scene.getObjectByName('Mill_Blades');

    expect(beforeCount).toBeGreaterThanOrEqual(10);
    expect(afterCount).toBe(2);
    expect(blades).toBeTruthy();
    expect(countMeshes(blades!)).toBe(1);
    expect(afterBox.min.distanceTo(beforeBox.min)).toBeLessThan(1e-3);
    expect(afterBox.max.distanceTo(beforeBox.max)).toBeLessThan(1e-3);
  });

  it('merges multi-primitive rigged SkinnedMesh characters to 1 draw call with exact pose deformation', async () => {
    for (const rel of [
      'enemies/adventurer-man.glb',
      'enemies/villager-a.glb',
      'enemies/villager-b.glb',
      'enemies/boss-butcher.glb',
      'enemies/king.glb',
      'player/knight-hero.glb',
    ]) {
      const refScene = await parseGlb(rel);
      const mergedScene = await parseGlb(rel);
      normalizeForTest(refScene);
      normalizeForTest(mergedScene);

      const beforeCount = countMeshes(mergedScene);
      mergeSolidColorPrimitives(mergedScene);
      const afterCount = countMeshes(mergedScene);

      expect(beforeCount).toBeGreaterThanOrEqual(3);
      expect(afterCount).toBe(1);

      // Clone via SkeletonUtils just like instantiateCharacter does, animate a bone, and verify bounds match!
      const refClone = SkeletonUtils.clone(refScene);
      const mergedClone = SkeletonUtils.clone(mergedScene);
      for (const root of [refClone, mergedClone]) {
        root.traverse((o) => {
          if (o instanceof THREE.Bone && (o.name === 'UpperArm.R' || o.name === 'Head')) {
            o.rotation.x += 0.6;
            o.rotation.z -= 0.4;
          }
        });
        root.updateMatrixWorld(true);
      }

      const refBox = new THREE.Box3();
      const refVerts: THREE.Vector3[] = [];
      refClone.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) {
          o.skeleton.update();
          const pos = o.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i += 1) {
            const v = new THREE.Vector3();
            o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
            refBox.expandByPoint(v);
            refVerts.push(v);
          }
        }
      });

      const mergedBox = new THREE.Box3();
      const mergedVerts: THREE.Vector3[] = [];
      mergedClone.traverse((o) => {
        if (o instanceof THREE.SkinnedMesh) {
          o.skeleton.update();
          const pos = o.geometry.getAttribute('position');
          for (let i = 0; i < pos.count; i += 1) {
            const v = new THREE.Vector3();
            o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
            mergedBox.expandByPoint(v);
            mergedVerts.push(v);
          }
        }
      });

      expect(mergedVerts.length).toBe(refVerts.length);
      let maxVertDiff = 0;
      for (let i = 0; i < refVerts.length; i += 1) {
        const d = mergedVerts[i].distanceTo(refVerts[i]);
        if (d > maxVertDiff) maxVertDiff = d;
      }
      expect(maxVertDiff, `vertex mismatch on ${rel}`).toBeLessThan(1e-4);
      expect(mergedBox.min.distanceTo(refBox.min), `min mismatch on ${rel}`).toBeLessThan(1e-4);
      expect(mergedBox.max.distanceTo(refBox.max), `max mismatch on ${rel}`).toBeLessThan(1e-4);
    }
  });
});
