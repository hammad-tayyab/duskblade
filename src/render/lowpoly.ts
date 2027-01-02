import * as THREE from 'three';
import type { ArenaBounds } from '../data';
import { applySnowIceSSS } from './pbr-materials';
import type {
  QuaterniusAssetRegistry,
  QuaterniusModelId,
  UniformInstancedPlacement,
} from './quaternius-assets';
import type { MapMood } from './sky';

export interface InstancedPlacement {
  x: number;
  y: number;
  z: number;
  rotY?: number;
  rotX?: number;
  rotZ?: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
}

const _dummy = new THREE.Object3D();

function seededNoise(x: number, y: number, z: number, seed: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 19.19) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
}

/**
 * Computes welded smooth vertex normals for high-poly sculpted PBR silhouettes.
 */
export function toSmoothHighPoly(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.computeVertexNormals();
  return geo;
}

/**
 * Legacy helper name retained for API compatibility across entities/maps.
 * Now preserves smooth high-poly vertex normals so PBR shading, soft shadows,
 * roughness maps, and subsurface scattering read cleanly.
 */
export function toFlatFaceted(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  return toSmoothHighPoly(geo);
}

/**
 * Perturbs vertices deterministically by position (preserving shared seams)
 * to produce organic sculpted high-poly boulders, foliage, and alpine peaks.
 */
export function perturbGeometry(
  geo: THREE.BufferGeometry,
  amount: number,
  seed: number,
  scaleY = 1,
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const qx = Math.round(vx * 100) * 0.01;
    const qy = Math.round(vy * 100) * 0.01;
    const qz = Math.round(vz * 100) * 0.01;
    const n1 = seededNoise(qx, qy, qz, seed);
    const n2 = seededNoise(qz, qx, qy, seed + 7.3);
    const n3 = seededNoise(qy * 2.1, qz * 2.1, qx * 2.1, seed + 19.7) * 0.35;
    const factor = 1 + (n1 + n3) * amount * 0.78;
    pos.setXYZ(i, vx * factor, vy * (1 + n2 * amount * 0.65) * scaleY, vz * factor);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** Organic high-poly sculpted boulder / stepping stone with smooth vertex normals. */
export function createFacetedRockGeometry(
  radius: number,
  detail: 0 | 1 = 0,
  seed = 1,
  squashY = 0.78,
): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(radius, Math.min(2, Math.max(2, detail + 1)));
  return perturbGeometry(base, 0.2, seed, squashY);
}

/** High-poly sculpted humanoid head with smooth brow ridge, cheeks, orbital taper, and jaw. */
export function createSculptedHeadGeometry(radius = 0.24): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 22, 18);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ny = y / radius;
    const nx = x / radius;
    const nz = z / radius;

    y *= 1.1;
    if (ny < 0) {
      const t = Math.min(1, -ny);
      // Taper jaw smoothly into sculpted chin
      x *= 1 - t * 0.3;
      z *= 1 - t * 0.14;
      if (nz > 0.25) {
        z += radius * 0.09 * Math.exp(-nx * nx * 5.0) * (1 - Math.abs(t - 0.65) * 1.6);
      }
    } else {
      // Full natural cranium
      z *= 1.05;
      if (nz > 0.4 && ny > 0.08 && ny < 0.45) {
        // Subtle brow ridge
        z += radius * 0.045 * Math.cos(Math.min(1.5, Math.abs(nx) * 2.2));
      }
    }
    // Gentle cheekbone flare
    if (nz > 0.2 && ny > -0.25 && ny < 0.12 && Math.abs(nx) > 0.35) {
      x *= 1.06;
      z += radius * 0.035;
    }
    // Subtle orbital eye socket contour
    if (nz > 0.55 && ny > 0.02 && ny < 0.28 && Math.abs(nx) > 0.16 && Math.abs(nx) < 0.56) {
      z -= radius * 0.028;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** High-poly anatomically curved tapered torso (pectoral fullness, ribcage taper, sculpted waist). */
export function createTaperedTorsoGeometry(
  shoulderRadius: number,
  waistRadius: number,
  height: number,
  depthScale = 0.72,
  radialSegments = 20,
): THREE.BufferGeometry {
  const segs = Math.max(18, radialSegments);
  const geo = new THREE.CylinderGeometry(shoulderRadius, waistRadius, height, segs, 7);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i) * depthScale;
    const ny = y / (height * 0.5); // -1 bottom to +1 top
    if (ny > 0.65) {
      const t = (ny - 0.65) / 0.35;
      x *= 1 - t * 0.12;
      z *= 1 - t * 0.14;
    } else if (ny > -0.1) {
      const chest = Math.sin(((ny + 0.1) / 0.75) * Math.PI);
      x *= 1 + chest * 0.085;
      if (z > 0) {
        z *= 1 + chest * 0.15;
      } else {
        z *= 1 + chest * 0.06;
      }
    } else {
      const hip = Math.sin(((ny + 1.0) / 0.9) * Math.PI);
      x *= 1 - hip * 0.05;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** Smooth high-poly tapered limb with subtle muscle contour. */
export function createTaperedLimbGeometry(
  topRadius: number,
  bottomRadius: number,
  length: number,
  segments = 12,
): THREE.BufferGeometry {
  const segs = Math.max(10, segments);
  const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, length, segs, 3);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y / (length * 0.5); // -1..+1
    const muscle = 1 + Math.sin(Math.max(0, Math.min(1, (ny + 0.6) * 0.65)) * Math.PI) * 0.09;
    pos.setXYZ(i, x * muscle, y, z * muscle);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** Sculpted high-poly boot with rounded toe cap, arch heel, and smooth cuff. */
export function createFacetedBootGeometry(
  width = 0.11,
  height = 0.16,
  length = 0.28,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(width * 0.8, width * 1.04, height, 16, 4);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const ny = y / (height * 0.5);
    if (z > 0) {
      const lower = Math.max(0.62, 1 - Math.max(0, ny) * 0.34);
      z = z * (length / (width * 2)) * lower;
      if (ny > 0.3) {
        x *= 0.94;
      }
    } else {
      z *= 0.92;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** High-poly domed shoulder pauldron with smooth beveled armor plate contour. */
export function createFacetedPauldronGeometry(radius = 0.16): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 20, 14);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i) * 1.15;
    let y = pos.getY(i) * 0.78;
    const z = pos.getZ(i) * 1.25;
    if (y < -radius * 0.22) {
      // Slight flared lip rim
      x *= 1.08;
      y *= 0.75;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** High-poly curved beveled kite shield for Watchmen, Frost Knights & Hero. */
export function createKiteShieldGeometry(width = 0.64, height = 0.88): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const hh = height * 0.5;
  shape.moveTo(0, hh);
  shape.quadraticCurveTo(hw * 0.7, hh * 0.88, hw, hh * 0.64);
  shape.quadraticCurveTo(hw * 0.96, -hh * 0.2, 0, -hh);
  shape.quadraticCurveTo(-hw * 0.96, -hh * 0.2, -hw, hh * 0.64);
  shape.quadraticCurveTo(-hw * 0.7, hh * 0.88, 0, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.075,
    curveSegments: 12,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.028,
    bevelSegments: 4,
  });
  geo.center();
  // Gently bend shield into a protective convex arc
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const bend = (1 - (x / Math.max(0.1, hw)) ** 2) * 0.055;
    pos.setZ(i, z + bend);
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** Multi-blade crossed low-poly grass tuft (3 angled blades, lush non-blocky foliage). */
export function createGrassTuftGeometry(height = 0.62, spread = 0.24): THREE.BufferGeometry {
  const positions: number[] = [];
  const bladeCount = 3;
  for (let i = 0; i < bladeCount; i += 1) {
    const angle = (i / bladeCount) * Math.PI * 2 + 0.35;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const px = -sa * 0.095;
    const pz = ca * 0.095;
    const leanX = ca * spread;
    const leanZ = sa * spread;
    const bh = height * (0.85 + (i % 2) * 0.22);

    // Front face
    positions.push(
      -px, 0, -pz,
      px, 0, pz,
      leanX, bh, leanZ,
    );
    // Back face so single-sided material renders cleanly from all angles
    positions.push(
      px, 0, pz,
      -px, 0, -pz,
      leanX, bh, leanZ,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 3-blossom low-poly wildflower cluster (inspired by lush forest glade reference). */
export function createWildflowerClusterGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const offsets: Array<[number, number, number, number]> = [
    [0, 0.34, 0, 0.14],
    [0.16, 0.27, 0.11, 0.11],
    [-0.14, 0.3, -0.09, 0.12],
  ];
  for (const [ox, oy, oz, r] of offsets) {
    // 4-sided faceted blossom diamond cup
    const pts: Array<[number, number, number]> = [
      [ox, oy - r * 0.55, oz],
      [ox + r, oy + r * 0.2, oz],
      [ox, oy + r * 0.2, oz + r],
      [ox - r, oy + r * 0.2, oz],
      [ox, oy + r * 0.2, oz - r],
      [ox, oy + r * 0.72, oz],
    ];
    const tris: Array<[number, number, number]> = [
      [0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1],
      [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4],
    ];
    for (const [a, b, c] of tris) {
      positions.push(...pts[a], ...pts[b], ...pts[c]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** High-poly scalloped evergreen pine tier cone with organic undulating branch skirts. */
export function createJaggedPineTierGeometry(
  radius: number,
  height: number,
  radialSegments = 18,
  seed = 1,
): THREE.BufferGeometry {
  const segs = Math.max(16, radialSegments);
  const geo = new THREE.ConeGeometry(radius, height, segs, 5);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    if (vy < height * 0.35) {
      const ang = Math.atan2(vz, vx);
      const lobe = 1 + Math.sin(ang * 7 + seed * 0.8) * 0.14;
      const n = seededNoise(Math.round(vx * 50) * 0.02, 0, Math.round(vz * 50) * 0.02, seed);
      const droop = vy < -height * 0.25 ? n * 0.22 - Math.abs(Math.sin(ang * 3.5)) * 0.14 : n * 0.06;
      pos.setXYZ(i, vx * lobe * (1 + n * 0.1), vy + droop, vz * lobe * (1 + n * 0.1));
    }
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** High-poly ridged sculpted alpine mountain peak with smooth erosion creases. */
export function createMountainPeakGeometry(
  radius: number,
  height: number,
  seed = 1,
): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(radius, height, 16, 6);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ny = (vy + height * 0.5) / height; // 0 base -> 1 apex
    const ang = Math.atan2(vz, vx);
    const qx = Math.round(vx * 10) * 0.1;
    const qy = Math.round(vy * 10) * 0.1;
    const qz = Math.round(vz * 10) * 0.1;
    const n1 = seededNoise(qx, qy, qz, seed);
    const n2 = seededNoise(qz, qy, qx, seed + 13.7);
    const ridgeFlute = Math.cos(ang * 5 + seed * 0.4) * 0.14 * (1 - ny * 0.55);
    const ridge = (1 - ny * 0.65) * 0.24;
    const summitLeanX = ny * ny * radius * 0.1 * (seed % 2 === 0 ? 1 : -1);
    const summitLeanZ = ny * ny * radius * 0.08 * (seed % 3 === 0 ? 1 : -1);
    pos.setXYZ(
      i,
      vx * (1 + n1 * ridge + ridgeFlute) + summitLeanX,
      vy + (ny > 0.12 && ny < 0.92 ? n2 * height * 0.055 : 0),
      vz * (1 + n2 * ridge + ridgeFlute) + summitLeanZ,
    );
  }
  pos.needsUpdate = true;
  return toSmoothHighPoly(geo);
}

/** Helper to populate an InstancedMesh cleanly with zero runtime allocations. */
export function buildInstancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: readonly InstancedPlacement[],
  options?: { castShadow?: boolean; receiveShadow?: boolean; name?: string },
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, placements.length));
  mesh.count = placements.length;
  mesh.castShadow = options?.castShadow ?? false;
  mesh.receiveShadow = options?.receiveShadow ?? false;
  if (options?.name) {
    mesh.name = options.name;
  }
  for (let i = 0; i < placements.length; i += 1) {
    const p = placements[i];
    _dummy.position.set(p.x, p.y, p.z);
    _dummy.rotation.set(p.rotX ?? 0, p.rotY ?? 0, p.rotZ ?? 0);
    _dummy.scale.set(p.scaleX ?? 1, p.scaleY ?? 1, p.scaleZ ?? 1);
    _dummy.updateMatrix();
    mesh.setMatrixAt(i, _dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Freezes local & world matrix auto-updates on static world subtrees so Three.js skips
 * hundreds of redundant per-frame matrix multiplications. Any object with
 * `userData.dynamicTransform === true` (and its ancestors) remains live.
 */
export function freezeStaticTransforms(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const dynamicAncestors = new Set<THREE.Object3D>();
  root.traverse((obj) => {
    if (obj.userData?.dynamicTransform) {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        dynamicAncestors.add(cur);
        cur = cur.parent;
      }
    }
  });
  root.traverse((obj) => {
    if (!dynamicAncestors.has(obj)) {
      obj.matrixAutoUpdate = false;
      obj.matrixWorldAutoUpdate = false;
    }
  });
}

export interface HorizonVistaHandle {
  group: THREE.Group;
  update: (dt: number, elapsedSeconds: number, reducedMotion: boolean) => void;
}

interface ChimneyPuff {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  riseSpeed: number;
}

/**
 * Builds a lush, multi-layered, lively low-poly mountain valley & hillside village backdrop
 * around any map beyond the playable bounds using instanced Quaternius CC0 mountains, forests,
 * hilltop hamlets, turning windmills, and rising chimney smoke wisps.
 */
export function addLowPolyHorizonVista(
  parent: THREE.Object3D,
  mood: MapMood,
  bounds: ArenaBounds,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  quaternius?: QuaterniusAssetRegistry | null,
): HorizonVistaHandle {
  const vista = new THREE.Group();
  vista.name = `horizon-vista-${mood}`;

  const spinningBlades: Array<{ obj: THREE.Object3D; speed: number }> = [];
  const chimneyPuffs: ChimneyPuff[] = [];

  const outerR = Math.max(bounds.halfWidth, bounds.halfDepth);

  const colors: Record<
    MapMood,
    {
      mountain: number;
      hillBright: number;
      hillMid: number;
      cap: number | null;
      pine: number;
      mountainOverrides: Record<string, number>;
      ridgeOverrides: Record<string, number>;
    }
  > = {
    urban: {
      mountain: 0x708ca6,
      hillBright: 0x67a144,
      hillMid: 0x528839,
      cap: 0xf4f8fc,
      pine: 0x456f40,
      mountainOverrides: { Stone: 0x758da6, Snow: 0xf4f8fc, Dirt: 0x5b9640 },
      ridgeOverrides: { Stone: 0x7c93a8, Snow: 0xedf4fa, Dirt: 0x629e44 },
    },
    countryside: {
      mountain: 0x7392ad,
      hillBright: 0x6ea844,
      hillMid: 0x58913b,
      cap: 0xf4f8fc,
      pine: 0x41703e,
      mountainOverrides: { Stone: 0x7892ab, Snow: 0xf5f9fc, Dirt: 0x64a042 },
      ridgeOverrides: { Stone: 0x8299ad, Snow: 0xeef5fb, Dirt: 0x6ca848 },
    },
    snow: {
      mountain: 0x7892ad,
      hillBright: 0xe2eef8,
      hillMid: 0xc2d6e8,
      cap: 0xf6faff,
      pine: 0x355c54,
      mountainOverrides: { Stone: 0x768ea8, Snow: 0xf6faff, Dirt: 0xdbe8f4 },
      ridgeOverrides: { Stone: 0x8096ae, Snow: 0xf2f7fc, Dirt: 0xd2e2f0 },
    },
    swamp: {
      mountain: 0x62828a,
      hillBright: 0x5c9149,
      hillMid: 0x45733c,
      cap: 0xdceae6,
      pine: 0x365e40,
      mountainOverrides: { Stone: 0x64828a, Snow: 0xe0eee9, Dirt: 0x4c7e3e },
      ridgeOverrides: { Stone: 0x6e8a90, Snow: 0xd6e6e0, Dirt: 0x568a44 },
    },
  };

  const cfg = colors[mood];

  // 1. Lush undulating rolling foothills bridging the arena edge to the surrounding alpine range
  const moundGeo = trackGeo(perturbGeometry(new THREE.IcosahedronGeometry(16, 2), 0.14, mood === 'snow' ? 17 : 9, 0.3));
  const hillBrightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.hillBright,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      flatShading: true,
    }),
  );
  const hillMidMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cfg.hillMid,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.14,
      flatShading: true,
    }),
  );

  const brightHillPlacements: InstancedPlacement[] = [];
  const midHillPlacements: InstancedPlacement[] = [];
  const hillRingCount = 28;
  for (let i = 0; i < hillRingCount; i += 1) {
    const angle = (i / hillRingCount) * Math.PI * 2 + (i % 2) * 0.04;
    const seed = (i * 89 + 23) % 83;
    const dist = outerR + 26 + (seed % 4) * 6.0;
    const sx = 1.05 + (seed % 4) * 0.18;
    const sy = 0.52 + (seed % 4) * 0.18;
    const placement: InstancedPlacement = {
      x: Math.cos(angle) * dist,
      y: -1.4 + sy * 1.1,
      z: Math.sin(angle) * dist,
      rotY: seed * 0.63,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sx * (0.85 + (seed % 3) * 0.12),
    };
    if (i % 2 === 0) {
      brightHillPlacements.push(placement);
    } else {
      midHillPlacements.push(placement);
    }
  }
  // Outer valley apron ridges behind the inner foothills
  for (let i = 0; i < 22; i += 1) {
    const angle = (i / 22) * Math.PI * 2 + 0.13;
    const seed = (i * 71 + 41) % 79;
    const dist = outerR + 50 + (seed % 3) * 7.5;
    const sx = 1.35 + (seed % 3) * 0.22;
    const sy = 0.78 + (seed % 4) * 0.22;
    midHillPlacements.push({
      x: Math.cos(angle) * dist,
      y: -1.8 + sy * 1.4,
      z: Math.sin(angle) * dist,
      rotY: seed * 0.51,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sx * 0.92,
    });
  }
  vista.add(
    buildInstancedMesh(moundGeo, hillBrightMat, brightHillPlacements, { name: `vista-hills-bright-${mood}` }),
    buildInstancedMesh(moundGeo, hillMidMat, midHillPlacements, { name: `vista-hills-mid-${mood}` }),
  );

  // 2. Majestic 2-tier Quaternius CC0 Alpine Mountain Ranges (instanced, 3-4 draw calls total)
  const useQuaterniusMountains = Boolean(
    quaternius &&
      quaternius.has('q-mountain-group-1') &&
      quaternius.has('q-mountain-group-2') &&
      quaternius.has('q-mountain-single'),
  );

  if (useQuaterniusMountains && quaternius) {
    const farG1: UniformInstancedPlacement[] = [];
    const farG2: UniformInstancedPlacement[] = [];
    const midSingle: UniformInstancedPlacement[] = [];

    const farCount = 24;
    for (let i = 0; i < farCount; i += 1) {
      const angle = (i / farCount) * Math.PI * 2 + 0.1;
      const seed = (i * 131 + 17) % 97;
      const dist = outerR + 82 + (seed % 4) * 10.0;
      const baseH = mood === 'snow' ? 42 : mood === 'countryside' ? 36 : 34;
      const h = baseH + (seed % 5) * 4.0;
      const entry: UniformInstancedPlacement = {
        x: Math.cos(angle) * dist,
        y: -2.0,
        z: Math.sin(angle) * dist,
        targetHeight: h,
        rotY: seed * 0.67,
        scaleXZ: 1.05 + (seed % 3) * 0.14,
      };
      if (i % 2 === 0) {
        farG1.push(entry);
      } else {
        farG2.push(entry);
      }
    }

    const midCount = 16;
    for (let i = 0; i < midCount; i += 1) {
      const angle = (i / midCount) * Math.PI * 2 + 0.24;
      const seed = (i * 107 + 29) % 89;
      const dist = outerR + 60 + (seed % 3) * 7.0;
      const baseH = mood === 'snow' ? 22 : 18;
      const h = baseH + (seed % 4) * 2.6;
      midSingle.push({
        x: Math.cos(angle) * dist,
        y: -1.6,
        z: Math.sin(angle) * dist,
        targetHeight: h,
        rotY: seed * 0.83,
        scaleXZ: 0.86 + (seed % 3) * 0.12,
      });
    }

    const mtSpecs: Array<{
      id: QuaterniusModelId;
      list: UniformInstancedPlacement[];
      overrides: Record<string, number>;
      name: string;
    }> = [
      { id: 'q-mountain-group-1', list: farG1, overrides: cfg.mountainOverrides, name: `vista-q-mt1-${mood}` },
      { id: 'q-mountain-group-2', list: farG2, overrides: cfg.mountainOverrides, name: `vista-q-mt2-${mood}` },
      { id: 'q-mountain-single', list: midSingle, overrides: cfg.ridgeOverrides, name: `vista-q-mt3-${mood}` },
    ];
    for (const ms of mtSpecs) {
      const res = quaternius.instantiateInstancedUniform(ms.id, ms.list, {
        name: ms.name,
        castShadow: false,
        receiveShadow: false,
        materialColorOverrides: ms.overrides,
        roughness: 0.96,
        envMapIntensity: 0.14,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        vista.add(res.group);
      }
    }
  } else {
    // Procedural mountain fallback (used by unit tests without GLB registry)
    const peakGeo = trackGeo(createMountainPeakGeometry(24, 34, mood === 'snow' ? 11 : mood === 'urban' ? 5 : 3));
    const distantPineGeo = trackGeo(createJaggedPineTierGeometry(2.6, 8.2, 6, 4));
    const mountainMat = trackMat(
      new THREE.MeshStandardMaterial({ color: cfg.mountain, roughness: 0.96, metalness: 0.0, envMapIntensity: 0.15 }),
    );
    const pineMat = trackMat(
      new THREE.MeshStandardMaterial({ color: cfg.pine, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.15 }),
    );
    const mountainPlacements: InstancedPlacement[] = [];
    const capPlacements: InstancedPlacement[] = [];
    const pinePlacements: InstancedPlacement[] = [];
    for (let i = 0; i < 22; i += 1) {
      const angle = (i / 22) * Math.PI * 2 + 0.14;
      const seed = (i * 131 + 17) % 97;
      const dist = outerR + 46 + (seed % 4) * 7;
      const heightMult =
        mood === 'snow' ? 0.95 + (seed % 5) * 0.2 : mood === 'urban' ? 0.58 + (seed % 4) * 0.16 : 0.72 + (seed % 4) * 0.18;
      const widthMult = 1.05 + (seed % 3) * 0.28;
      const y = 34 * heightMult * 0.42 - 3.5;
      mountainPlacements.push({
        x: Math.cos(angle) * dist,
        y,
        z: Math.sin(angle) * dist,
        rotY: seed * 0.47,
        scaleX: widthMult,
        scaleY: heightMult,
        scaleZ: widthMult * (0.9 + (seed % 2) * 0.2),
      });
      if (cfg.cap !== null && (mood === 'snow' || i % 2 === 0)) {
        capPlacements.push({
          x: Math.cos(angle) * dist,
          y: y + 34 * heightMult * 0.31,
          z: Math.sin(angle) * dist,
          rotY: seed * 0.47,
          scaleX: widthMult * 0.44,
          scaleY: heightMult * 0.42,
          scaleZ: widthMult * (0.9 + (seed % 2) * 0.2) * 0.44,
        });
      }
    }
    for (let i = 0; i < 44; i += 1) {
      const angle = (i / 44) * Math.PI * 2 + (i % 2) * 0.04;
      const seed = (i * 61 + 11) % 79;
      const dist = outerR + 10.5 + (seed % 5) * 3.8;
      const s = 0.72 + (seed % 4) * 0.22;
      pinePlacements.push({
        x: Math.cos(angle) * dist,
        y: 4.1 * s - 0.6,
        z: Math.sin(angle) * dist,
        rotY: seed * 0.9,
        scaleX: s,
        scaleY: s * (0.95 + (seed % 3) * 0.14),
        scaleZ: s,
      });
    }
    vista.add(buildInstancedMesh(peakGeo, mountainMat, mountainPlacements, { name: `vista-peaks-${mood}` }));
    if (cfg.cap !== null && capPlacements.length > 0) {
      const capMat = trackMat(
        applySnowIceSSS(
          new THREE.MeshStandardMaterial({ color: cfg.cap, roughness: 0.78, metalness: 0.04 }),
          0xffe4cc,
        ),
      );
      vista.add(buildInstancedMesh(peakGeo, capMat, capPlacements, { name: `vista-caps-${mood}` }));
    }
    vista.add(buildInstancedMesh(distantPineGeo, pineMat, pinePlacements, { name: `vista-pines-${mood}` }));
  }

  // 3. Dense surrounding foothill forests, boulders & picturesque distant villages/windmills
  if (quaternius) {
    const forestSpecies: readonly QuaterniusModelId[] =
      mood === 'snow'
        ? ['q-tree-pine-snow-1', 'q-tree-pine-snow-2', 'q-tree-birch-snow-1', 'q-tree-pine-snow-1']
        : mood === 'swamp'
          ? ['q-willow-1', 'q-willow-2', 'q-willow-dead-1', 'q-tree-dead-1', 'q-tree-pine-1']
          : mood === 'countryside'
            ? ['q-tree-1', 'q-tree-2', 'q-tree-birch-1', 'q-tree-autumn-1', 'q-tree-pine-1', 'q-tree-pine-2']
            : ['q-tree-1', 'q-tree-2', 'q-tree-birch-1', 'q-tree-autumn-1', 'q-tree-pine-1'];

    const buckets = new Map<QuaterniusModelId, UniformInstancedPlacement[]>();
    for (const sp of forestSpecies) {
      if (!buckets.has(sp)) buckets.set(sp, []);
    }

    // Reserve visual clearings for hillside landmarks so trees frame them cleanly
    const landmarkSpots: ReadonlyArray<{ x: number; z: number }> = [
      { x: -17, z: -(outerR + 27) },
      { x: 9, z: -(outerR + 25) },
      { x: -(outerR + 26), z: -12 },
      { x: outerR + 26, z: 14 },
      { x: -14, z: outerR + 27 },
    ];

    const treeCount = 115;
    for (let i = 0; i < treeCount; i += 1) {
      const angle = (i / treeCount) * Math.PI * 2 + ((i * 19) % 13) * 0.006;
      const seed = (i * 73 + 17) % 103;
      const band = i % 3;
      const dist =
        band === 0
          ? outerR + 9.5 + (seed % 5) * 2.2
          : band === 1
            ? outerR + 19.5 + (seed % 6) * 2.8
            : outerR + 32.0 + (seed % 5) * 3.4;
      const tx = Math.cos(angle) * dist;
      const tz = Math.sin(angle) * dist;

      // Leave gentle framing sightline right down North street center & around hilltop villages
      if (tz < -outerR && Math.abs(tx) < 5.5 && dist < outerR + 24) {
        continue;
      }
      let nearLandmark = false;
      for (const lm of landmarkSpots) {
        if (Math.hypot(tx - lm.x, tz - lm.z) < 9.5) {
          nearLandmark = true;
          break;
        }
      }
      if (nearLandmark) {
        continue;
      }

      const species = forestSpecies[seed % forestSpecies.length];
      const hillRise = band === 0 ? 0.0 : band === 1 ? 0.6 + (seed % 3) * 0.7 : 1.4 + (seed % 4) * 0.85;
      const h = (band === 2 ? 9.5 : 7.2) + (seed % 5) * 1.15;
      buckets.get(species)?.push({
        x: tx,
        y: hillRise,
        z: tz,
        targetHeight: h,
        rotY: seed * 0.77,
      });
    }

    for (const [id, placements] of buckets.entries()) {
      if (placements.length === 0) continue;
      const res = quaternius.instantiateInstancedUniform(id, placements, {
        name: `vista-forest-${id}-${mood}`,
        castShadow: false,
        receiveShadow: false,
        roughness: 0.94,
        envMapIntensity: 0.14,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        vista.add(res.group);
      }
    }

    // Scattered hillside boulders along the valley slopes
    const rockId: QuaterniusModelId = mood === 'snow' ? 'q-rock-snow-1' : 'q-rock-moss-1';
    const rockPlacements: UniformInstancedPlacement[] = [];
    for (let i = 0; i < 36; i += 1) {
      const angle = (i / 36) * Math.PI * 2 + 0.08;
      const seed = (i * 53 + 7) % 89;
      const dist = outerR + 13 + (seed % 5) * 4.5;
      rockPlacements.push({
        x: Math.cos(angle) * dist,
        y: (seed % 3) * 0.45,
        z: Math.sin(angle) * dist,
        targetHeight: 2.2 + (seed % 4) * 0.85,
        rotY: seed * 0.91,
      });
    }
    const rockRes = quaternius.instantiateInstancedUniform(rockId, rockPlacements, {
      name: `vista-rocks-${mood}`,
      castShadow: false,
      receiveShadow: false,
      roughness: 0.95,
      envMapIntensity: 0.14,
    });
    if (rockRes) {
      for (const m of rockRes.materials) trackMat(m);
      vista.add(rockRes.group);
    }

    // 4. Lively distant hillside landmarks (Swamp gets ruined keeps & watchtowers, never countryside windmills)
    const distantBuildingOverrides: Record<string, number> | undefined =
      mood === 'snow'
        ? { RoofTiles: 0xeef5fc, RoofTiles_Red: 0xeef5fc, Walls: 0xe6eff7 }
        : mood === 'swamp'
          ? { RoofTiles: 0x48623d, RoofTiles_Red: 0x4d6940, Stone_Light: 0x869482, Stone_Dark: 0x4f5e4d }
          : undefined;

    const addDistantBuilding = (
      id: QuaterniusModelId,
      x: number,
      y: number,
      z: number,
      targetHeight: number,
      rotY: number,
      spinBlades = false,
      chimneyOffset?: [number, number, number],
    ): void => {
      const obj = quaternius.instantiateStatic(id, {
        targetHeight,
        materialColorOverrides: distantBuildingOverrides,
      });
      if (!obj) return;
      obj.position.set(x, y, z);
      obj.rotation.y = rotY;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = false;
          child.receiveShadow = false;
        }
        if (spinBlades && child.name === 'Mill_Blades') {
          child.userData.dynamicTransform = true;
          spinningBlades.push({ obj: child, speed: 0.55 + (Math.abs(x) % 3) * 0.08 });
        }
      });
      vista.add(obj);

      if (chimneyOffset) {
        const smokeGeo = trackGeo(new THREE.IcosahedronGeometry(0.62, 0));
        for (let p = 0; p < 3; p += 1) {
          const smokeMat = trackMat(
            new THREE.MeshStandardMaterial({
              color: 0xf5f7fa,
              roughness: 0.98,
              metalness: 0.0,
              transparent: true,
              opacity: 0.34,
              flatShading: true,
              depthWrite: false,
            }),
          );
          const puff = new THREE.Mesh(smokeGeo, smokeMat);
          puff.userData.dynamicTransform = true;
          const bx = x + chimneyOffset[0];
          const by = y + chimneyOffset[1];
          const bz = z + chimneyOffset[2];
          const phase = p / 3;
          puff.position.set(bx, by + phase * 6.5, bz);
          vista.add(puff);
          chimneyPuffs.push({
            mesh: puff,
            baseX: bx,
            baseY: by,
            baseZ: bz,
            phase,
            riseSpeed: 0.14 + (p % 2) * 0.02,
          });
        }
      }
    };

    if (mood === 'swamp') {
      // Swamp horizon: ancient sunken watchtowers, ruined bell towers, moss-covered keeps & solitary marsh shacks
      addDistantBuilding('q-watchtower', -22, 1.8, -(outerR + 28), 14.5, 0.45);
      addDistantBuilding('q-wall-gate', -12, 1.4, -(outerR + 26), 10.5, 0.25);
      addDistantBuilding('q-bell-tower', 14, 2.0, -(outerR + 27), 15.0, -0.4);
      addDistantBuilding('q-house-m3', 24, 1.5, -(outerR + 23), 6.2, -0.65, false, [-0.8, 5.6, 0.4]);

      addDistantBuilding('q-bell-tower', -(outerR + 28), 2.0, -14, 14.2, 1.3);
      addDistantBuilding('q-house-m4', -(outerR + 24), 1.4, -22, 5.8, 1.05, false, [0.5, 5.4, -0.4]);

      addDistantBuilding('q-watchtower', outerR + 27, 1.8, 12, 13.8, -1.55);
      addDistantBuilding('q-wall-gate', outerR + 29, 1.5, 22, 10.0, -1.85);

      addDistantBuilding('q-watchtower', -16, 1.8, outerR + 28, 13.5, 2.9);
      addDistantBuilding('q-house-m3', -6, 1.4, outerR + 25, 5.8, 3.1);
    } else {
      // North-West sunlit hillside castle & village (framed straight ahead on Urban & Countryside!)
      addDistantBuilding('q-town-center', -18, 2.0, -(outerR + 30), 14.0, 0.38);
      addDistantBuilding('q-watchtower', -25, 2.4, -(outerR + 26), 11.5, 0.5);
      addDistantBuilding('q-house-m1', -11, 1.5, -(outerR + 25), 6.2, 0.2, false, [1.2, 5.8, -0.5]);
      addDistantBuilding('q-house-m2', -22, 1.8, -(outerR + 21), 5.6, 0.7);

      // North-East ridge turning windmill & farmstead (framed down the Urban North boulevard too!)
      addDistantBuilding('q-mill', 9, 2.2, -(outerR + 25), 13.4, -0.35, true);
      addDistantBuilding('q-house-m3', 18, 1.8, -(outerR + 22), 6.2, -0.58, false, [-1.0, 5.8, 0.4]);
      addDistantBuilding('q-stable', 2, 1.4, -(outerR + 31), 5.8, -0.15);

      // West hillside hamlet with bell tower & spinning windmill
      addDistantBuilding('q-mill', -(outerR + 26), 1.8, -12, 12.6, 1.25, true);
      addDistantBuilding('q-bell-tower', -(outerR + 29), 2.2, -3, 13.5, 1.4);
      addDistantBuilding('q-inn', -(outerR + 23), 1.5, -19, 6.8, 1.1, false, [0.5, 6.2, -0.6]);

      // East ridge overlook with watchtower, cottages & distant windmill
      addDistantBuilding('q-bell-tower', outerR + 27, 2.0, 14, 13.2, -1.5);
      addDistantBuilding('q-windmill-distant', outerR + 30, 2.4, 22, 11.5, -1.8);
      addDistantBuilding('q-house-m4', outerR + 23, 1.5, 8, 6.0, -1.3, false, [0.4, 5.6, 0.5]);

      // South meadow ridge hamlet with spinning windmill
      addDistantBuilding('q-mill', -14, 1.8, outerR + 28, 12.4, 2.95, true);
      addDistantBuilding('q-house-m1', -6, 1.4, outerR + 25, 5.8, 3.1);
      addDistantBuilding('q-house-m2', -21, 1.6, outerR + 24, 5.6, 2.7);
    }
  }

  parent.add(vista);
  freezeStaticTransforms(vista);

  return {
    group: vista,
    update: (dt: number, elapsedSeconds: number, reducedMotion: boolean): void => {
      if (reducedMotion) {
        return;
      }
      const safeDt = Math.max(0, Math.min(0.1, dt));
      for (const b of spinningBlades) {
        // Mill_Blades node has -90 deg X rotation in GLB, so local Y axis is the horizontal hub shaft
        b.obj.rotateY(safeDt * b.speed);
      }
      for (const puff of chimneyPuffs) {
        const t = (puff.phase + elapsedSeconds * puff.riseSpeed) % 1;
        puff.mesh.position.set(
          puff.baseX + Math.sin(elapsedSeconds * 0.7 + puff.phase * 6.28) * 0.75 + t * 2.2,
          puff.baseY + t * 7.2,
          puff.baseZ + Math.cos(elapsedSeconds * 0.5 + puff.phase * 6.28) * 0.45,
        );
        const s = 0.65 + t * 1.45;
        puff.mesh.scale.setScalar(s);
        const mat = puff.mesh.material as THREE.MeshStandardMaterial;
        mat.opacity = Math.sin(t * Math.PI) * 0.36;
      }
    },
  };
}

export interface TerracedPlatformOptions {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rampSide: 'north' | 'south' | 'east' | 'west';
  cliffMat: THREE.Material;
  topMat: THREE.Material;
  stepMat: THREE.Material;
  addCollider: (halfExtents: { x: number; y: number; z: number }, pos: { x: number; y: number; z: number }) => void;
}

/**
 * Builds a signature Megabonk-style faceted cliff/terrace plateau with a vibrant grass/snow/stone
 * cap and walkable stepped ramp so players can sprint up high ground and leap over hordes.
 */
export function addTerracedPlatform(
  parent: THREE.Object3D,
  opts: TerracedPlatformOptions,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
): void {
  const g = new THREE.Group();
  g.position.set(opts.x, 0, opts.z);

  const h = opts.height;
  const capH = 0.34;
  const cliffH = Math.max(0.4, h - capH);

  // Tapered faceted cliff base (wider at ground, slightly narrower at top — non-boxy!)
  const baseGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.68, 0.78, cliffH, 6)));
  baseGeo.rotateY(Math.PI / 6);
  baseGeo.scale(opts.width, 1, opts.depth);
  const cliff = new THREE.Mesh(baseGeo, opts.cliffMat);
  cliff.position.y = cliffH * 0.5;
  cliff.castShadow = true;
  cliff.receiveShadow = true;
  g.add(cliff);

  // Slightly overhanging faceted vibrant cap slab (grass / snow / stone plaza top)
  const capGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.71, 0.73, capH, 6)));
  capGeo.rotateY(Math.PI / 6);
  capGeo.scale(opts.width * 1.03, 1, opts.depth * 1.03);
  const cap = new THREE.Mesh(capGeo, opts.topMat);
  cap.position.y = cliffH + capH * 0.5;
  cap.castShadow = true;
  cap.receiveShadow = true;
  g.add(cap);

  // Main plateau physics collider
  opts.addCollider(
    { x: opts.width * 0.56, y: h * 0.5, z: opts.depth * 0.56 },
    { x: opts.x, y: h * 0.5, z: opts.z },
  );

  // Walkable stepped ramp (each riser <= 0.44m so Rapier autostep glides smoothly up!)
  const stepCount = Math.max(3, Math.ceil(h / 0.42));
  const stepRise = h / stepCount;
  const stepRun = 0.92;
  const rampWidth = Math.min(3.2, Math.min(opts.width, opts.depth) * 0.56);

  for (let i = 0; i < stepCount; i += 1) {
    const stepH = stepRise * (i + 1);
    const distFromEdge = (stepCount - 1 - i) * stepRun + stepRun * 0.5;
    let sx = 0;
    let sz = 0;
    let sw = rampWidth;
    let sd = stepRun + 0.12;
    if (opts.rampSide === 'south') {
      sz = opts.depth * 0.55 + distFromEdge;
    } else if (opts.rampSide === 'north') {
      sz = -(opts.depth * 0.55 + distFromEdge);
    } else if (opts.rampSide === 'east') {
      sx = opts.width * 0.55 + distFromEdge;
      sw = stepRun + 0.12;
      sd = rampWidth;
    } else {
      sx = -(opts.width * 0.55 + distFromEdge);
      sw = stepRun + 0.12;
      sd = rampWidth;
    }

    const stepMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(sw, stepH, sd)),
      opts.stepMat,
    );
    stepMesh.position.set(sx, stepH * 0.5, sz);
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    g.add(stepMesh);

    opts.addCollider(
      { x: sw * 0.5, y: stepH * 0.5, z: sd * 0.5 },
      { x: opts.x + sx, y: stepH * 0.5, z: opts.z + sz },
    );
  }

  parent.add(g);
}

const OUTLINE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aOutlineNormal;
  uniform float uThickness;
  void main() {
    vec3 displaced = position + aOutlineNormal * uThickness;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const OUTLINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
  }
`;

const outlineGeometryCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * Builds a crack-free position-averaged smooth-normal outline geometry for flat-faceted
 * low-poly meshes so inverted-hull cel/ink outlines never split along hard polygon seams.
 */
function buildOutlineGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = outlineGeometryCache.get(source);
  if (cached) {
    return cached;
  }

  const posAttr = source.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) {
    return source;
  }

  const outlineGeo = new THREE.BufferGeometry();
  outlineGeo.setAttribute('position', posAttr);
  if (source.index) {
    outlineGeo.setIndex(source.index);
  }

  // Average normals across coincident vertex positions so split flat faces extrude seamlessly
  const count = posAttr.count;
  const smoothNormals = new Float32Array(count * 3);
  const accum = new Map<string, [number, number, number]>();

  const normAttr = source.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const keys: string[] = new Array<string>(count);
  for (let i = 0; i < count; i += 1) {
    const qx = Math.round(posAttr.getX(i) * 500);
    const qy = Math.round(posAttr.getY(i) * 500);
    const qz = Math.round(posAttr.getZ(i) * 500);
    const key = `${qx},${qy},${qz}`;
    keys[i] = key;
    const nx = normAttr ? normAttr.getX(i) : posAttr.getX(i);
    const ny = normAttr ? normAttr.getY(i) : posAttr.getY(i);
    const nz = normAttr ? normAttr.getZ(i) : posAttr.getZ(i);
    const cur = accum.get(key);
    if (cur) {
      cur[0] += nx;
      cur[1] += ny;
      cur[2] += nz;
    } else {
      accum.set(key, [nx, ny, nz]);
    }
  }

  for (let i = 0; i < count; i += 1) {
    const sum = accum.get(keys[i]);
    if (!sum) {
      continue;
    }
    const len = Math.hypot(sum[0], sum[1], sum[2]);
    if (len > 1e-5) {
      smoothNormals[i * 3] = sum[0] / len;
      smoothNormals[i * 3 + 1] = sum[1] / len;
      smoothNormals[i * 3 + 2] = sum[2] / len;
    } else {
      smoothNormals[i * 3 + 1] = 1;
    }
  }

  outlineGeo.setAttribute('aOutlineNormal', new THREE.BufferAttribute(smoothNormals, 3));
  outlineGeometryCache.set(source, outlineGeo);
  return outlineGeo;
}

/** Creates a subtle high-poly silhouette rim outline ShaderMaterial. */
export function createCartoonOutlineMaterial(
  thickness = 0.011,
  colorHex = 0x16110e,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    uniforms: {
      uThickness: { value: thickness },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: OUTLINE_VERTEX_SHADER,
    fragmentShader: OUTLINE_FRAGMENT_SHADER,
  });
}

export interface CartoonOutlineOptions {
  thickness?: number;
  colorHex?: number;
  minRadius?: number;
  sharedMaterial?: THREE.ShaderMaterial;
}

/**
 * Attaches subtle inverted-hull silhouette outlines to solid meshes while keeping
 * smooth high-poly PBR shading and subsurface scattering clear and crisp.
 */
export function applyCartoonOutlines(
  root: THREE.Object3D,
  options?: CartoonOutlineOptions,
): THREE.ShaderMaterial | null {
  const minRadius = options?.minRadius ?? 0.085;
  const material =
    options?.sharedMaterial ??
    createCartoonOutlineMaterial(options?.thickness ?? 0.011, options?.colorHex ?? 0x16110e);

  const targets: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }
    if (obj.userData.isOutline || obj.userData.skipOutline) {
      return;
    }
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!mat || mat.transparent || mat.side === THREE.DoubleSide) {
      return;
    }
    // Skip tiny eyes, pupils, rivets, or decorative dots
    if (!obj.geometry.boundingSphere) {
      obj.geometry.computeBoundingSphere();
    }
    const r = obj.geometry.boundingSphere?.radius ?? 0;
    if (r < minRadius) {
      return;
    }
    targets.push(obj);
  });

  for (const mesh of targets) {
    const outlineGeo = buildOutlineGeometry(mesh.geometry);
    const outlineMesh = new THREE.Mesh(outlineGeo, material);
    outlineMesh.name = `${mesh.name || 'mesh'}-outline`;
    outlineMesh.userData.isOutline = true;
    outlineMesh.castShadow = false;
    outlineMesh.receiveShadow = false;
    mesh.add(outlineMesh);
  }

  return options?.sharedMaterial ? null : material;
}

export type StylizedSurfaceKind =
  | 'grass'
  | 'urban_grass'
  | 'cobble'
  | 'dirt'
  | 'asphalt'
  | 'pavement'
  | 'snow';

/**
 * Generates deterministic, crisp procedural low-poly stylized ground/road CanvasTextures
 * so arenas never look like flat sterile untextured slabs. Safe in Node/Vitest (returns null).
 */
export function createStylizedSurfaceTexture(
  kind: StylizedSurfaceKind,
  repeatX = 12,
  repeatY = 12,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  let s =
    kind === 'grass'
      ? 101
      : kind === 'urban_grass'
        ? 211
        : kind === 'cobble'
          ? 307
          : kind === 'dirt'
            ? 409
            : kind === 'asphalt'
              ? 503
              : kind === 'pavement'
                ? 607
                : 709;
  const rand = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  if (kind === 'grass' || kind === 'urban_grass') {
    const base = kind === 'grass' ? '#639b3f' : '#5e7a48';
    const light = kind === 'grass' ? '#79b54c' : '#6f8f54';
    const dark = kind === 'grass' ? '#4d8232' : '#4d663a';
    const blade = kind === 'grass' ? '#89c456' : '#7b9c5e';
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    // Painterly low-poly mottled meadow facets
    for (let i = 0; i < 42; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 18 + rand() * 32;
      ctx.fillStyle = i % 2 === 0 ? light : dark;
      ctx.globalAlpha = 0.24 + rand() * 0.16;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy - r * 0.7);
          ctx.lineTo(x + ox + r * 0.85, y + oy + r * 0.35);
          ctx.lineTo(x + ox - r * 0.75, y + oy + r * 0.55);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    // Stylized crisp grass blade tufts
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = blade;
    ctx.lineWidth = 2;
    for (let i = 0; i < 90; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const h = 6 + rand() * 9;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 3, y - h);
      ctx.moveTo(x, y);
      ctx.lineTo(x + 3, y - h * 0.85);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (kind === 'cobble') {
    // Warm sunlit village cobblestones
    ctx.fillStyle = '#7c6e5e';
    ctx.fillRect(0, 0, size, size);
    const rows = 8;
    const cols = 6;
    const cellH = size / rows;
    const cellW = size / cols;
    const tones = ['#b9ab96', '#c5b7a2', '#a89a86', '#b3a38e', '#cfc1ab'];
    for (let r = 0; r < rows; r += 1) {
      const rowOffset = (r % 2) * (cellW * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const bx = c * cellW + rowOffset + 2.5;
        const by = r * cellH + 2.5;
        const bw = cellW - 5;
        const bh = cellH - 5;
        ctx.fillStyle = tones[Math.floor(rand() * tones.length)];
        ctx.fillRect(bx, by, bw, bh);
        // Subtle chamfer corner notches for handcrafted low-poly flagstones
        ctx.fillStyle = '#7c6e5e';
        ctx.fillRect(bx, by, 3, 3);
        ctx.fillRect(bx + bw - 3, by, 3, 3);
        ctx.fillRect(bx, by + bh - 3, 3, 3);
        ctx.fillRect(bx + bw - 3, by + bh - 3, 3, 3);
        // Top sunlit bevel highlight
        ctx.fillStyle = 'rgba(255, 248, 232, 0.18)';
        ctx.fillRect(bx + 3, by + 2, bw - 6, 4);
      }
    }
  } else if (kind === 'dirt') {
    ctx.fillStyle = '#7d664f';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 60; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 8 + rand() * 20;
      ctx.fillStyle = i % 2 === 0 ? '#8f765c' : '#6a5541';
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < 120; i += 1) {
      ctx.fillStyle = i % 3 === 0 ? '#b39a7d' : '#574534';
      ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 3, 2 + rand() * 3);
    }
    ctx.globalAlpha = 1;
  } else if (kind === 'asphalt') {
    ctx.fillStyle = '#3d4149';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 220; i += 1) {
      const shade = i % 2 === 0 ? '#4a4f59' : '#31353c';
      ctx.fillStyle = shade;
      ctx.globalAlpha = 0.35;
      const w = 2 + rand() * 6;
      ctx.fillRect(rand() * size, rand() * size, w, w);
    }
    // Subtle road tire wear bands
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#25282e';
    ctx.fillRect(0, 46, size, 28);
    ctx.fillRect(0, 178, size, 28);
    ctx.globalAlpha = 1;
  } else if (kind === 'pavement') {
    ctx.fillStyle = '#c5baaa';
    ctx.fillRect(0, 0, size, size);
    const step = 64;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const delta = Math.floor((rand() - 0.5) * 14);
        const r = Math.min(255, Math.max(0, 197 + delta));
        const g = Math.min(255, Math.max(0, 186 + delta));
        const b = Math.min(255, Math.max(0, 170 + delta));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      }
    }
    ctx.strokeStyle = 'rgba(78, 70, 60, 0.32)';
    ctx.lineWidth = 2;
    for (let p = 0; p <= size; p += step) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  } else {
    // Wind-swept sparkling alpine snow
    ctx.fillStyle = '#dce7f3';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 28; i += 1) {
      const y = rand() * size;
      ctx.fillStyle = i % 2 === 0 ? '#eef5fc' : '#c6d6e8';
      ctx.globalAlpha = 0.34;
      ctx.beginPath();
      ctx.ellipse(rand() * size, y, 36 + rand() * 44, 7 + rand() * 10, -0.18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 55; i += 1) {
      ctx.fillRect(rand() * size, rand() * size, 3, 3);
    }
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}


