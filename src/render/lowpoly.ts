import * as THREE from 'three';
import type { ArenaBounds } from '../data';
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
 * Ensures geometry is non-indexed with crisp flat normals so every polygon catches
 * directional sunset light cleanly in the stylized low-poly aesthetic.
 */
export function toFlatFaceted(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  if (flat !== geo) {
    geo.dispose();
  }
  flat.computeVertexNormals();
  return flat;
}

/**
 * Perturbs vertices deterministically by position (preserving shared seams before
 * splitting to flat shading) to produce organic faceted low-poly rocks, foliage, and peaks.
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
    // Quantize key slightly so coincident UV seam vertices displace identically
    const qx = Math.round(vx * 100) * 0.01;
    const qy = Math.round(vy * 100) * 0.01;
    const qz = Math.round(vz * 100) * 0.01;
    const n1 = seededNoise(qx, qy, qz, seed);
    const n2 = seededNoise(qz, qx, qy, seed + 7.3);
    const factor = 1 + n1 * amount;
    pos.setXYZ(i, vx * factor, vy * (1 + n2 * amount * 0.75) * scaleY, vz * factor);
  }
  pos.needsUpdate = true;
  return toFlatFaceted(geo);
}

/** Organic faceted low-poly boulder / stepping stone. */
export function createFacetedRockGeometry(
  radius: number,
  detail: 0 | 1 = 0,
  seed = 1,
  squashY = 0.78,
): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(radius, detail);
  return perturbGeometry(base, 0.2, seed, squashY);
}

/** Stylized low-poly humanoid head with subtle brow fullness and tapered jawline (non-blocky). */
export function createSculptedHeadGeometry(radius = 0.24): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Slightly taller oval silhouette
    y *= 1.08;
    // Taper chin gently on lower half and give subtle cheekbone definition
    if (y < 0) {
      const t = Math.min(1, -y / (radius * 1.08));
      x *= 1 - t * 0.26;
      z *= 1 - t * 0.14;
      if (z > 0) {
        z *= 1 + t * 0.08;
      }
    } else {
      // Slightly fuller cranium
      z *= 1.04;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toFlatFaceted(geo);
}

/** Tapered faceted low-poly torso (broad shoulders tapering smoothly to waist, non-boxy). */
export function createTaperedTorsoGeometry(
  shoulderRadius: number,
  waistRadius: number,
  height: number,
  depthScale = 0.72,
  radialSegments = 7,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(
    shoulderRadius,
    waistRadius,
    height,
    radialSegments,
    2,
  );
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i) * depthScale;
    const ny = y / (height * 0.5); // -1 bottom to +1 top
    // Subtle chest swell in upper-mid torso, gentle taper at neck
    if (ny > 0.65) {
      x *= 0.92;
      z *= 0.9;
    } else if (ny > -0.15) {
      x *= 1.06;
      if (z > 0) z *= 1.1;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toFlatFaceted(geo);
}

/** Tapered 6-sided faceted limb (arm/leg/forearm) eliminating square Minecraft boxes. */
export function createTaperedLimbGeometry(
  topRadius: number,
  bottomRadius: number,
  length: number,
  segments = 6,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, length, segments, 1);
  return toFlatFaceted(geo);
}

/** Faceted low-poly boot / foot with tapered ankle and forward toe bevel. */
export function createFacetedBootGeometry(
  width = 0.11,
  height = 0.16,
  length = 0.28,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(width * 0.78, width * 1.02, height, 6, 1);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    if (z > 0) {
      // Extend toe forward and taper tip cleanly
      const lower = y < 0 ? 1.0 : 0.68;
      z = z * (length / (width * 2)) * lower;
    } else {
      z *= 0.85;
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  return toFlatFaceted(geo);
}

/** Sculpted domed low-poly pauldron / shoulder guard. */
export function createFacetedPauldronGeometry(radius = 0.16): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 0);
  geo.scale(1.15, 0.78, 1.25);
  return toFlatFaceted(geo);
}

/** Faceted curved kite shield for Watchmen & Frost Knights. */
export function createKiteShieldGeometry(width = 0.64, height = 0.88): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const hh = height * 0.5;
  shape.moveTo(0, hh);
  shape.lineTo(hw, hh * 0.68);
  shape.lineTo(hw * 0.86, -hh * 0.15);
  shape.lineTo(0, -hh);
  shape.lineTo(-hw * 0.86, -hh * 0.15);
  shape.lineTo(-hw, hh * 0.68);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  geo.center();
  return toFlatFaceted(geo);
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

/** Jagged tiered low-poly pine skirt cone with organic uneven branch rim (Reference Image 1). */
export function createJaggedPineTierGeometry(
  radius: number,
  height: number,
  radialSegments = 7,
  seed = 1,
): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(radius, height, radialSegments, 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    if (vy < height * 0.2) {
      const n = seededNoise(Math.round(vx * 50) * 0.02, 0, Math.round(vz * 50) * 0.02, seed);
      const droop = vy < -height * 0.25 ? n * 0.24 : n * 0.08;
      pos.setXYZ(i, vx * (1 + n * 0.14), vy + droop, vz * (1 + n * 0.14));
    }
  }
  pos.needsUpdate = true;
  return toFlatFaceted(geo);
}

/** Ridged sculpted faceted low-poly mountain peak (Reference Image 2). */
export function createMountainPeakGeometry(
  radius: number,
  height: number,
  seed = 1,
): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(radius, height, 7, 3);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 1) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const ny = (vy + height * 0.5) / height; // 0 base -> 1 apex
    const qx = Math.round(vx * 10) * 0.1;
    const qy = Math.round(vy * 10) * 0.1;
    const qz = Math.round(vz * 10) * 0.1;
    const n1 = seededNoise(qx, qy, qz, seed);
    const n2 = seededNoise(qz, qy, qx, seed + 13.7);
    const ridge = (1 - ny * 0.65) * 0.26;
    // Slight summit lean for organic mountain silhouette
    const summitLeanX = ny * ny * radius * 0.12 * (seed % 2 === 0 ? 1 : -1);
    const summitLeanZ = ny * ny * radius * 0.08 * (seed % 3 === 0 ? 1 : -1);
    pos.setXYZ(
      i,
      vx * (1 + n1 * ridge) + summitLeanX,
      vy + (ny > 0.15 && ny < 0.92 ? n2 * height * 0.06 : 0),
      vz * (1 + n2 * ridge) + summitLeanZ,
    );
  }
  pos.needsUpdate = true;
  return toFlatFaceted(geo);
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
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Adds a dramatic multi-ring faceted low-poly mountain & hillside backdrop around any map
 * beyond the playable bounds so the setting sun glows over sculpted silhouettes.
 * Uses InstancedMesh (3-4 draw calls total, castShadow = false) for high FPS.
 */
export function addLowPolyHorizonVista(
  parent: THREE.Object3D,
  mood: MapMood,
  bounds: ArenaBounds,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
): void {
  const vista = new THREE.Group();
  vista.name = `horizon-vista-${mood}`;

  const peakGeo = trackGeo(createMountainPeakGeometry(24, 34, mood === 'snow' ? 11 : mood === 'urban' ? 5 : 3));
  const hillGeo = trackGeo(createMountainPeakGeometry(22, 14, mood === 'countryside' ? 19 : 7));
  const distantPineGeo = trackGeo(createJaggedPineTierGeometry(2.6, 8.2, 6, 4));

  const colors: Record<
    MapMood,
    { mountain: number; hill: number; cap: number | null; pine: number }
  > = {
    urban: {
      mountain: 0x5c4d63,
      hill: 0x4f5c47,
      cap: null,
      pine: 0x384d3a,
    },
    countryside: {
      mountain: 0x6c6678,
      hill: 0x527d3e,
      cap: 0xeadcd2,
      pine: 0x355c34,
    },
    snow: {
      mountain: 0x62738c,
      hill: 0x8ea3ba,
      cap: 0xf6ece8,
      pine: 0x2c4f49,
    },
  };

  const cfg = colors[mood];
  const mountainMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.mountain, roughness: 0.94, flatShading: true }),
  );
  const hillMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.hill, roughness: 0.95, flatShading: true }),
  );
  const pineMat = trackMat(
    new THREE.MeshStandardMaterial({ color: cfg.pine, roughness: 0.92, flatShading: true }),
  );

  const outerR = Math.max(bounds.halfWidth, bounds.halfDepth);
  const mountainPlacements: InstancedPlacement[] = [];
  const capPlacements: InstancedPlacement[] = [];
  const hillPlacements: InstancedPlacement[] = [];
  const pinePlacements: InstancedPlacement[] = [];

  // Far jagged mountain range ring (leaves slightly lower pass in sun direction so setting sun peeks gloriously!)
  const peakCount = 22;
  for (let i = 0; i < peakCount; i += 1) {
    const angle = (i / peakCount) * Math.PI * 2 + 0.14;
    const seed = (i * 131 + 17) % 97;
    const dist = outerR + 46 + (seed % 4) * 7;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist;
    const heightMult =
      mood === 'snow'
        ? 0.95 + (seed % 5) * 0.2
        : mood === 'urban'
          ? 0.58 + (seed % 4) * 0.16
          : 0.72 + (seed % 4) * 0.18;
    const widthMult = 1.05 + (seed % 3) * 0.28;
    const y = 34 * heightMult * 0.42 - 3.5;

    mountainPlacements.push({
      x,
      y,
      z,
      rotY: seed * 0.47,
      scaleX: widthMult,
      scaleY: heightMult,
      scaleZ: widthMult * (0.9 + (seed % 2) * 0.2),
    });

    if (cfg.cap !== null && (mood === 'snow' || i % 2 === 0)) {
      capPlacements.push({
        x,
        y: y + 34 * heightMult * 0.31,
        z,
        rotY: seed * 0.47,
        scaleX: widthMult * 0.44,
        scaleY: heightMult * 0.42,
        scaleZ: widthMult * (0.9 + (seed % 2) * 0.2) * 0.44,
      });
    }
  }

  // Mid-ground rolling faceted foothills
  const hillCount = 24;
  for (let i = 0; i < hillCount; i += 1) {
    const angle = (i / hillCount) * Math.PI * 2;
    const seed = (i * 89 + 23) % 83;
    const dist = outerR + 22 + (seed % 3) * 6.5;
    const sx = 0.95 + (seed % 4) * 0.22;
    const sy = 0.65 + (seed % 3) * 0.24;
    hillPlacements.push({
      x: Math.cos(angle) * dist,
      y: 14 * sy * 0.35 - 2.2,
      z: Math.sin(angle) * dist,
      rotY: seed * 0.63,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sx,
    });
  }

  // Distant low-poly evergreen silhouette clusters ringing just beyond the perimeter
  const pineCount = 44;
  for (let i = 0; i < pineCount; i += 1) {
    const angle = (i / pineCount) * Math.PI * 2 + (i % 2) * 0.04;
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
      new THREE.MeshStandardMaterial({ color: cfg.cap, roughness: 0.86, flatShading: true }),
    );
    vista.add(buildInstancedMesh(peakGeo, capMat, capPlacements, { name: `vista-caps-${mood}` }));
  }
  vista.add(buildInstancedMesh(hillGeo, hillMat, hillPlacements, { name: `vista-hills-${mood}` }));
  vista.add(buildInstancedMesh(distantPineGeo, pineMat, pinePlacements, { name: `vista-pines-${mood}` }));

  parent.add(vista);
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

