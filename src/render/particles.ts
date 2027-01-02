import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';
import type { MapMood } from './sky';

interface BirdState {
  radius: number;
  height: number;
  angle: number;
  speed: number;
  flapPhase: number;
  flapSpeed: number;
  centerX: number;
  centerZ: number;
  scale: number;
}

export interface AtmosphericParticlesHandle {
  group: THREE.Group;
  update: (dt: number, elapsedSeconds: number, focusPos: Vec3, reducedMotion: boolean) => void;
  dispose: () => void;
}

function createSoftGlowSpriteTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.28, 'rgba(255,244,218,0.85)');
  grad.addColorStop(0.65, 'rgba(255,220,168,0.24)');
  grad.addColorStop(1, 'rgba(255,200,140,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeSeeded(seed: number): () => number {
  let s = seed >>> 0;
  return (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Multi-layer biome-aware atmospheric particles:
 * - Urban: sunlit golden dust motes & embers + fluttering autumn leaves + circling dusk birds (Everpath motif)
 * - Countryside: warm glowing fireflies/pollen motes + floating seeds + circling dusk birds
 * - Snow: soft depth-layered falling snow + shimmering sunlit diamond dust + campfire embers
 */
export function createAtmosphericParticles(mood: MapMood): AtmosphericParticlesHandle {
  const group = new THREE.Group();
  group.name = `atmospheric-particles-${mood}`;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const softTex = createSoftGlowSpriteTexture();
  if (softTex) {
    textures.push(softTex);
  }

  const rand = makeSeeded(
    mood === 'urban' ? 313 : mood === 'countryside' ? 521 : mood === 'swamp' ? 677 : 809,
  );

  // Layer 1: sparse luminous golden motes / swamp fireflies / diamond dust (low overdraw)
  const moteCount = mood === 'snow' ? 35 : mood === 'swamp' ? 72 : 65;
  const motePositions = new Float32Array(moteCount * 3);
  const motePhases = new Float32Array(moteCount);
  const moteSpeeds = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i += 1) {
    motePositions[i * 3] = (rand() - 0.5) * 44;
    motePositions[i * 3 + 1] = 0.8 + rand() * 10;
    motePositions[i * 3 + 2] = (rand() - 0.5) * 44;
    motePhases[i] = rand() * Math.PI * 2;
    moteSpeeds[i] = 0.35 + rand() * 0.65;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  geometries.push(moteGeo);

  const moteMat = new THREE.PointsMaterial({
    color: mood === 'snow' ? 0xeaf4ff : mood === 'swamp' ? 0xcdf57c : 0xf7f7f2,
    size: mood === 'snow' ? 0.18 : mood === 'swamp' ? 0.2 : 0.14,
    ...(softTex ? { map: softTex } : {}),
    transparent: true,
    opacity: mood === 'snow' ? 0.35 : mood === 'swamp' ? 0.34 : 0.14,
    blending: THREE.NormalBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  materials.push(moteMat);
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  group.add(motePoints);

  // Layer 2: gentle falling embers / seeds / soft snow (lightweight single layer)
  const secondaryCount = mood === 'snow' ? 110 : mood === 'urban' ? 16 : 14;
  const secPositions = new Float32Array(secondaryCount * 3);
  const secSpeeds = new Float32Array(secondaryCount);
  for (let i = 0; i < secondaryCount; i += 1) {
    secPositions[i * 3] = (rand() - 0.5) * 50;
    secPositions[i * 3 + 1] = rand() * 17;
    secPositions[i * 3 + 2] = (rand() - 0.5) * 50;
    secSpeeds[i] = mood === 'snow' ? 1.8 + rand() * 1.9 : 0.5 + rand() * 0.8;
  }
  const secGeo = new THREE.BufferGeometry();
  secGeo.setAttribute('position', new THREE.BufferAttribute(secPositions, 3));
  geometries.push(secGeo);

  const secMat = new THREE.PointsMaterial({
    color: mood === 'snow' ? 0xf5faff : 0xf4f2e8,
    size: mood === 'snow' ? 0.24 : 0.12,
    ...(softTex ? { map: softTex } : {}),
    transparent: true,
    opacity: mood === 'snow' ? 0.58 : 0.14,
    blending: THREE.NormalBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  materials.push(secMat);
  const secPoints = new THREE.Points(secGeo, secMat);
  secPoints.frustumCulled = false;
  group.add(secPoints);

  // Layer 3: Everpath-inspired circling silhouette birds batched into 1 single InstancedMesh draw call (24 wings -> 1 call!)
  const birds: BirdState[] = [];
  let birdInst: THREE.InstancedMesh | null = null;
  const birdDummy = new THREE.Object3D();
  const wingDummy = new THREE.Object3D();
  const wingMatrix = new THREE.Matrix4();
  if (mood !== 'snow') {
    const birdMat = new THREE.MeshBasicMaterial({
      color: 0x1a151c,
      side: THREE.DoubleSide,
    });
    materials.push(birdMat);

    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([
        0, 0, 0.14,
        0, 0, -0.14,
        0.52, 0.08, -0.06,
      ], 3),
    );
    wingGeo.computeVertexNormals();
    geometries.push(wingGeo);

    const birdCount = 12;
    birdInst = new THREE.InstancedMesh(wingGeo, birdMat, birdCount * 2);
    birdInst.frustumCulled = false;
    group.add(birdInst);

    for (let i = 0; i < birdCount; i += 1) {
      const flock = Math.floor(i / 4);
      const member = i % 4;
      const scale = 0.85 + rand() * 0.55;
      const radius = 22 + flock * 12 + member * 2.4;
      const height = 18 + flock * 6 + (member % 2) * 1.4;
      const angle = (flock / 3) * Math.PI * 2 + member * 0.085;
      const centerX = (flock - 1) * 18;
      const centerZ = -26 - flock * 14;

      birds.push({
        radius,
        height,
        angle,
        speed: 0.16 + flock * 0.04,
        flapPhase: member * 1.3 + rand() * 1.5,
        flapSpeed: 5.2 + rand() * 2.4,
        centerX,
        centerZ,
        scale,
      });
    }
  }

  const syncBirds = (elapsedSeconds: number): void => {
    if (!birdInst) return;
    for (let i = 0; i < birds.length; i += 1) {
      const b = birds[i];
      const bx = b.centerX + Math.cos(b.angle) * b.radius;
      const bz = b.centerZ + Math.sin(b.angle) * b.radius * 0.65;
      const by = b.height + Math.sin(elapsedSeconds * 0.7 + b.flapPhase) * 0.8;
      const flap = Math.sin(elapsedSeconds * b.flapSpeed + b.flapPhase) * 0.55;

      birdDummy.position.set(bx, by, bz);
      birdDummy.rotation.set(0, -b.angle, 0);
      birdDummy.scale.setScalar(b.scale);
      birdDummy.updateMatrix();

      // Left wing (mirrored X)
      wingDummy.position.set(0, 0, 0);
      wingDummy.rotation.set(0, 0, -flap);
      wingDummy.scale.set(-1, 1, 1);
      wingDummy.updateMatrix();
      wingMatrix.multiplyMatrices(birdDummy.matrix, wingDummy.matrix);
      birdInst.setMatrixAt(i * 2, wingMatrix);

      // Right wing
      wingDummy.rotation.set(0, 0, flap);
      wingDummy.scale.set(1, 1, 1);
      wingDummy.updateMatrix();
      wingMatrix.multiplyMatrices(birdDummy.matrix, wingDummy.matrix);
      birdInst.setMatrixAt(i * 2 + 1, wingMatrix);
    }
    birdInst.instanceMatrix.needsUpdate = true;
  };
  syncBirds(0);

  return {
    group,
    update: (dt: number, elapsedSeconds: number, focusPos: Vec3, reducedMotion: boolean): void => {
      motePoints.position.set(focusPos.x, 0, focusPos.z);
      secPoints.position.set(focusPos.x, 0, focusPos.z);

      if (reducedMotion) {
        return;
      }

      const mAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i += 1) {
        const phase = motePhases[i];
        const spd = moteSpeeds[i];
        let x = mAttr.getX(i) + Math.sin(elapsedSeconds * 0.45 + phase) * dt * 0.65;
        let y = mAttr.getY(i) + (mood === 'urban' ? 0.32 : 0.18) * spd * dt + Math.sin(elapsedSeconds * 1.1 + phase) * dt * 0.3;
        let z = mAttr.getZ(i) + Math.cos(elapsedSeconds * 0.38 + phase) * dt * 0.55;
        if (y > 11.5) y = 0.6;
        if (y < 0.4) y = 10.5;
        if (x > 24) x -= 48;
        if (x < -24) x += 48;
        if (z > 24) z -= 48;
        if (z < -24) z += 48;
        mAttr.setXYZ(i, x, y, z);
      }
      mAttr.needsUpdate = true;

      const sAttr = secGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < secondaryCount; i += 1) {
        let x = sAttr.getX(i) + Math.sin(elapsedSeconds * 0.6 + i * 0.7) * dt * (mood === 'snow' ? 0.9 : 1.3);
        let y = sAttr.getY(i) - secSpeeds[i] * dt;
        const z = sAttr.getZ(i);
        if (y < 0.15) {
          y = 17.5;
        }
        if (x > 28) x -= 56;
        if (x < -28) x += 56;
        sAttr.setXYZ(i, x, y, z);
      }
      sAttr.needsUpdate = true;

      for (const b of birds) {
        b.angle += b.speed * dt;
      }
      syncBirds(elapsedSeconds);
    },
    dispose: (): void => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
