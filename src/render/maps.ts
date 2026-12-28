import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, MapId } from '../data';
import type { PhysicsWorld, Vec3 } from '../systems/physics';
import { createRadialLightPoolMaterial } from './lights';
import { MAP_PALETTES } from './sky';
import { createReflectivePond } from './water';

export interface MapBuildResult {
  mapId: MapId;
  group: THREE.Group;
  staticColliders: RAPIER.Collider[];
  spawnPoints: Array<[number, number]>;
  update: (dt: number, elapsedSeconds: number, playerPos: Vec3, reducedMotion: boolean) => void;
  dispose: () => void;
}

type TrackGeo = <T extends THREE.BufferGeometry>(g: T) => T;
type TrackMat = <T extends THREE.Material>(m: T) => T;

function addPerimeterWalls(
  group: THREE.Group,
  physics: PhysicsWorld,
  staticColliders: RAPIER.Collider[],
  bounds: ArenaBounds,
  wallMat: THREE.Material,
  wallHeight: number,
  trackGeo: TrackGeo,
): void {
  const w = bounds.halfWidth * 2;
  const d = bounds.halfDepth * 2;
  const t = 2.0;
  const colH = 14.0;
  const specs: Array<{
    pos: [number, number, number];
    vis: [number, number, number];
    half: [number, number, number];
  }> = [
    {
      pos: [0, 0, -(bounds.halfDepth + t / 2)],
      vis: [w + t * 2, wallHeight, t],
      half: [bounds.halfWidth + t, colH / 2, t / 2],
    },
    {
      pos: [0, 0, bounds.halfDepth + t / 2],
      vis: [w + t * 2, wallHeight, t],
      half: [bounds.halfWidth + t, colH / 2, t / 2],
    },
    {
      pos: [-(bounds.halfWidth + t / 2), 0, 0],
      vis: [t, wallHeight, d],
      half: [t / 2, colH / 2, bounds.halfDepth],
    },
    {
      pos: [bounds.halfWidth + t / 2, 0, 0],
      vis: [t, wallHeight, d],
      half: [t / 2, colH / 2, bounds.halfDepth],
    },
  ];
  for (const s of specs) {
    const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(...s.vis)), wallMat);
    mesh.position.set(s.pos[0], wallHeight / 2, s.pos[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    staticColliders.push(
      physics.addStaticCuboid(
        { x: s.half[0], y: s.half[1], z: s.half[2] },
        { x: s.pos[0], y: colH / 2, z: s.pos[2] },
      ),
    );
  }
}

function addWoodenLanternPost(
  group: THREE.Group,
  x: number,
  z: number,
  woodMat: THREE.Material,
  bulbMat: THREE.Material,
  ironMat: THREE.Material,
  poolGeo: THREE.BufferGeometry,
  poolMat: THREE.Material,
  trackGeo: TrackGeo,
): void {
  const post = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 3.4, 0.18)), woodMat);
  post.position.set(x, 1.7, z);
  post.castShadow = true;
  const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 0.14, 0.14)), woodMat);
  arm.position.set(x + 0.3, 3.25, z);
  const cap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.28, 0.2, 4)), ironMat);
  cap.position.set(x + 0.58, 3.05, z);
  cap.rotation.y = Math.PI / 4;
  const bulb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.3, 0.24)), bulbMat);
  bulb.position.set(x + 0.58, 2.82, z);
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.position.set(x + 0.58, 0.04, z);
  group.add(post, arm, cap, bulb, pool);
}

function addSplitRailFence(
  group: THREE.Group,
  physics: PhysicsWorld,
  staticColliders: RAPIER.Collider[],
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  woodMat: THREE.Material,
  trackGeo: TrackGeo,
): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const cx = (x1 + x2) / 2;
  const cz = (z1 + z2) / 2;
  const yaw = Math.atan2(dx, dz);

  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  g.rotation.y = yaw;

  const railGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.11, len));
  const rTop = new THREE.Mesh(railGeo, woodMat);
  rTop.position.set(0, 0.72, 0);
  rTop.castShadow = true;
  const rMid = new THREE.Mesh(railGeo, woodMat);
  rMid.position.set(0, 0.4, 0);
  g.add(rTop, rMid);

  const postCount = Math.max(2, Math.round(len / 2.6) + 1);
  const postGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.92, 0.18));
  for (let i = 0; i < postCount; i += 1) {
    const t = i / (postCount - 1) - 0.5;
    const p = new THREE.Mesh(postGeo, woodMat);
    p.position.set(0, 0.46, t * len);
    p.castShadow = true;
    g.add(p);
  }
  group.add(g);

  const isAlongX = Math.abs(dx) >= Math.abs(dz);
  staticColliders.push(
    physics.addStaticCuboid(
      isAlongX ? { x: len / 2, y: 0.44, z: 0.16 } : { x: 0.16, y: 0.44, z: len / 2 },
      { x: cx, y: 0.44, z: cz },
    ),
  );
}

function addCountryCottage(
  group: THREE.Group,
  physics: PhysicsWorld,
  staticColliders: RAPIER.Collider[],
  opts: {
    x: number;
    z: number;
    rotY?: number;
    w: number;
    h: number;
    d: number;
    wallMat: THREE.Material;
    roofMat: THREE.Material;
    trimMat: THREE.Material;
    stoneMat: THREE.Material;
    winMat: THREE.Material;
    flowerMat: THREE.Material;
    doorMat: THREE.Material;
    awningMat?: THREE.Material;
  },
  trackGeo: TrackGeo,
): void {
  const g = new THREE.Group();
  g.position.set(opts.x, 0, opts.z);
  const rotY = opts.rotY ?? 0;
  g.rotation.y = rotY;

  // Stone foundation plinth
  const plinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(opts.w + 0.4, 0.45, opts.d + 0.4)),
    opts.stoneMat,
  );
  plinth.position.y = 0.225;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Main plaster wall body
  const body = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(opts.w, opts.h, opts.d)),
    opts.wallMat,
  );
  body.position.y = opts.h / 2 + 0.35;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Corner timber framing beams
  const beamGeo = trackGeo(new THREE.BoxGeometry(0.24, opts.h + 0.1, 0.24));
  for (const sx of [-opts.w / 2, opts.w / 2]) {
    for (const sz of [-opts.d / 2, opts.d / 2]) {
      const b = new THREE.Mesh(beamGeo, opts.trimMat);
      b.position.set(sx, opts.h / 2 + 0.35, sz);
      g.add(b);
    }
  }
  const beltBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(opts.w + 0.12, 0.22, opts.d + 0.12)),
    opts.trimMat,
  );
  beltBeam.position.y = opts.h * 0.56 + 0.35;
  g.add(beltBeam);

  // Gabled pitched roof with overhanging eaves & ridge beam
  const roofH = 2.6;
  const roofGeo = trackGeo(new THREE.ConeGeometry(Math.max(opts.w, opts.d) * 0.78, roofH, 4));
  const roof = new THREE.Mesh(roofGeo, opts.roofMat);
  roof.position.y = opts.h + 0.35 + roofH * 0.46;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(
    (opts.w + 1.1) / Math.max(opts.w, opts.d),
    1.0,
    (opts.d + 1.1) / Math.max(opts.w, opts.d),
  );
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Stone chimney
  const chimney = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 2.2, 0.9)), opts.stoneMat);
  chimney.position.set(opts.w * 0.28, opts.h + 2.0, -opts.d * 0.22);
  chimney.castShadow = true;
  const chimCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.12, 0.22, 1.12)), opts.trimMat);
  chimCap.position.set(opts.w * 0.28, opts.h + 3.15, -opts.d * 0.22);
  g.add(chimney, chimCap);

  // Recessed timber front door + step
  const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.25, 2.1, 0.18)), opts.doorMat);
  door.position.set(0, 1.4, opts.d / 2 + 0.04);
  const doorFrame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 2.25, 0.12)), opts.trimMat);
  doorFrame.position.set(0, 1.42, opts.d / 2 + 0.01);
  const step = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.26, 0.75)), opts.stoneMat);
  step.position.set(0, 0.13, opts.d / 2 + 0.38);
  g.add(doorFrame, door, step);

  if (opts.awningMat) {
    const awning = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(opts.w * 0.75, 0.14, 1.45)),
      opts.awningMat,
    );
    awning.position.set(0, 2.8, opts.d / 2 + 0.7);
    awning.rotation.x = 0.24;
    awning.castShadow = true;
    g.add(awning);
  }

  // Framed windows with wooden shutters & flowerboxes
  const winFrameGeo = trackGeo(new THREE.BoxGeometry(1.05, 1.05, 0.16));
  const winPaneGeo = trackGeo(new THREE.BoxGeometry(0.82, 0.82, 0.2));
  const boxGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.28, 0.34));
  const petalGeo = trackGeo(new THREE.DodecahedronGeometry(0.18, 0));
  for (const wx of [-opts.w * 0.28, opts.w * 0.28]) {
    if (Math.abs(wx) < 1.2) continue;
    for (const side of [1, -1]) {
      const wz = side * (opts.d / 2 + 0.03);
      const wf = new THREE.Mesh(winFrameGeo, opts.trimMat);
      wf.position.set(wx, 2.15, wz);
      const wp = new THREE.Mesh(winPaneGeo, opts.winMat);
      wp.position.set(wx, 2.15, wz);
      g.add(wf, wp);
      if (side === 1) {
        const fbox = new THREE.Mesh(boxGeo, opts.doorMat);
        fbox.position.set(wx, 1.56, wz + 0.14);
        const f1 = new THREE.Mesh(petalGeo, opts.flowerMat);
        f1.position.set(wx - 0.22, 1.78, wz + 0.18);
        const f2 = new THREE.Mesh(petalGeo, opts.flowerMat);
        f2.position.set(wx + 0.22, 1.8, wz + 0.18);
        g.add(fbox, f1, f2);
      }
    }
  }

  group.add(g);

  const isRotated = Math.abs(Math.sin(rotY)) > 0.7;
  const hx = (isRotated ? opts.d : opts.w) / 2 + 0.15;
  const hz = (isRotated ? opts.w : opts.d) / 2 + 0.15;
  staticColliders.push(
    physics.addStaticCuboid({ x: hx, y: opts.h / 2 + 0.35, z: hz }, { x: opts.x, y: opts.h / 2 + 0.35, z: opts.z }),
  );
}

function addWoodenBarrel(
  group: THREE.Group,
  x: number,
  z: number,
  woodMat: THREE.Material,
  ironMat: THREE.Material,
  trackGeo: TrackGeo,
): void {
  const barrel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.36, 0.32, 0.88, 8)), woodMat);
  barrel.position.set(x, 0.44, z);
  barrel.castShadow = true;
  const hoopTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.37, 0.37, 0.08, 8)), ironMat);
  hoopTop.position.set(x, 0.72, z);
  const hoopBot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 8)), ironMat);
  hoopBot.position.set(x, 0.22, z);
  group.add(barrel, hoopTop, hoopBot);
}

export function buildCountrysideMap(
  physics: PhysicsWorld,
  bounds: ArenaBounds,
): MapBuildResult {
  const palette = MAP_PALETTES.countryside;
  const group = new THREE.Group();
  group.name = 'map-countryside';
  const staticColliders: RAPIER.Collider[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo: TrackGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat: TrackMat = (m) => {
    materials.push(m);
    return m;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  // Shared pastoral palette
  const dirtMat = trackMat(new THREE.MeshStandardMaterial({ color: palette.roadColor, roughness: 0.94, flatShading: true }));
  const stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: palette.pavementColor, roughness: 0.9, flatShading: true }));
  const darkStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c746c, roughness: 0.92, flatShading: true }));
  const woodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7d5333, roughness: 0.87, flatShading: true }));
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4f3522, roughness: 0.88, flatShading: true }));
  const barnRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xa63a31, roughness: 0.84, flatShading: true }));
  const creamMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf0e5cf, roughness: 0.88, flatShading: true }));
  const ochreMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdfb874, roughness: 0.88, flatShading: true }));
  const roofTerracotta = trackMat(new THREE.MeshStandardMaterial({ color: 0xb8523a, roughness: 0.84, flatShading: true }));
  const roofSlate = trackMat(new THREE.MeshStandardMaterial({ color: 0x48505a, roughness: 0.84, flatShading: true }));
  const roofDark = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b423c, roughness: 0.88, flatShading: true }));
  const awningGreen = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b7a52, roughness: 0.86, flatShading: true }));
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.55, roughness: 0.45, flatShading: true }));
  const siloMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb6bec7, metalness: 0.48, roughness: 0.42, flatShading: true }));
  const winMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe0a3, emissive: 0xffb347, emissiveIntensity: 0.9, roughness: 0.35, flatShading: true }));
  const bulbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe4ad, emissive: 0xffa63d, emissiveIntensity: 2.8, roughness: 0.3, flatShading: true }));
  const flowerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe65c6b, roughness: 0.85, flatShading: true }));
  const sunflowerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf5c83b, roughness: 0.85, flatShading: true }));
  const wheatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdcb44c, roughness: 0.92, flatShading: true }));
  const soilMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.96, flatShading: true }));
  const hayMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd6b14f, roughness: 0.92, flatShading: true }));
  const pumpkinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe07628, roughness: 0.84, flatShading: true }));
  const appleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc93530, roughness: 0.72, flatShading: true }));
  const leafMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b8036, roughness: 0.88, flatShading: true }));
  const leafLightMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x629942, roughness: 0.88, flatShading: true }));
  const boatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8d5932, roughness: 0.82, flatShading: true }));
  const reedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4c6e34, roughness: 0.9, flatShading: true }));

  // Far outer meadow apron fading into bright midday horizon
  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 150, 0.8, depth + 150)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x4f7836, roughness: 0.95, flatShading: true })),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  // Main playable green meadow
  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(new THREE.MeshStandardMaterial({ color: palette.groundColor, roughness: 0.92, flatShading: true })),
  );
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  group.add(ground);
  staticColliders.push(
    physics.addStaticCuboid({ x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth }, { x: 0, y: -0.5, z: 0 }),
  );

  // Winding dirt crossroads, stone curbing, village ring road & central cobbled plaza
  const roadNS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.03, depth - 0.5)), dirtMat);
  roadNS.position.y = 0.015;
  roadNS.receiveShadow = true;
  const roadEW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.5, 0.03, 6.8)), dirtMat);
  roadEW.position.y = 0.016;
  roadEW.receiveShadow = true;
  // Secondary village lane loop connecting the barn, cottages, mill, and pond
  const loopN = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(58, 0.024, 3.6)), stoneMat);
  loopN.position.set(0, 0.012, -16);
  loopN.receiveShadow = true;
  const loopS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(54, 0.024, 3.6)), stoneMat);
  loopS.position.set(-2, 0.012, 16);
  loopS.receiveShadow = true;
  const loopW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.024, 36)), stoneMat);
  loopW.position.set(-28, 0.012, 0);
  loopW.receiveShadow = true;
  const courtyard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(15.5, 0.04, 15.5)), stoneMat);
  courtyard.position.set(0, 0.02, 0);
  courtyard.receiveShadow = true;
  group.add(roadNS, roadEW, loopN, loopS, loopW, courtyard);

  // Central Stone Wishing Well landmark (keep plaza open around it!)
  const wellGroup = new THREE.Group();
  wellGroup.position.set(4.5, 0, -4.5);
  const wellBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.15, 1.25, 0.92, 10)), darkStoneMat);
  wellBase.position.y = 0.46;
  wellBase.castShadow = true;
  const wellWater = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.88, 10)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x3b86b8, roughness: 0.15, metalness: 0.25 })),
  );
  wellWater.rotation.x = -Math.PI / 2;
  wellWater.position.y = 0.86;
  const wellPostGeo = trackGeo(new THREE.BoxGeometry(0.16, 2.0, 0.16));
  const wpL = new THREE.Mesh(wellPostGeo, woodMat);
  wpL.position.set(-0.98, 1.65, 0);
  const wpR = new THREE.Mesh(wellPostGeo, woodMat);
  wpR.position.set(0.98, 1.65, 0);
  const wellRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(1.65, 1.1, 4)), roofTerracotta);
  wellRoof.position.y = 3.05;
  wellRoof.rotation.y = Math.PI / 4;
  wellRoof.scale.set(1.15, 1, 0.85);
  wellRoof.castShadow = true;
  wellGroup.add(wellBase, wellWater, wpL, wpR, wellRoof);
  group.add(wellGroup);
  staticColliders.push(physics.addStaticCuboid({ x: 1.15, y: 0.55, z: 1.15 }, { x: 4.5, y: 0.55, z: -4.5 }));

  // Perimeter wooden fence curb + colliders
  addPerimeterWalls(group, physics, staticColliders, bounds, woodMat, 0.85, trackGeo);

  // Scenic rolling green hills ringing the valley outside bounds
  const hillGeo = trackGeo(new THREE.ConeGeometry(24, 20, 9));
  const hillMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4c7838, roughness: 0.94, flatShading: true }));
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2;
    const dist = bounds.halfWidth + 28 + (i % 3) * 10;
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.position.set(Math.cos(a) * dist, 6 + (i % 2) * 3.5, Math.sin(a) * dist);
    hill.scale.set(1.3 + (i % 3) * 0.22, 0.72 + (i % 2) * 0.35, 1.25);
    group.add(hill);
  }

  // True planar reflection pond in SE quadrant (+ pier, moored rowboat & reeds)
  const pond = createReflectivePond(22, 22, 9.2);
  group.add(pond.group);
  const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.36, 7.6)), woodMat);
  pier.position.set(22, 0.18, 13.8);
  pier.castShadow = true;
  pier.receiveShadow = true;
  group.add(pier);
  for (const px of [20.9, 23.1]) {
    const post = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 1.2, 6)), darkWoodMat);
    post.position.set(px, 0.6, 10.6);
    group.add(post);
  }
  staticColliders.push(physics.addStaticCuboid({ x: 1.3, y: 0.18, z: 3.8 }, { x: 22, y: 0.18, z: 13.8 }));

  // Moored low-poly rowboat next to pier
  const boat = new THREE.Group();
  boat.position.set(17.8, 0.18, 18.2);
  boat.rotation.y = 0.45;
  const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.45, 3.0)), boatMat);
  const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.32, 0.1, 0.45)), darkWoodMat);
  seat.position.y = 0.26;
  boat.add(hull, seat);
  group.add(boat);

  // Shoreline cattail reeds
  const reedGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 5));
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 1.4 + 0.5;
    const rx = 22 + Math.cos(a) * 9.3;
    const rz = 22 + Math.sin(a) * 9.3;
    const reed = new THREE.Mesh(reedGeo, reedMat);
    reed.position.set(rx, 0.65, rz);
    reed.rotation.z = ((i % 3) - 1) * 0.1;
    group.add(reed);
  }

  // 1. Refined Red Barn & Domed Grain Silo (NW)
  const barnGroup = new THREE.Group();
  barnGroup.position.set(-24, 0, -26);
  const barn = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.6, 6.4, 8.6)), barnRedMat);
  barn.position.y = 3.2;
  barn.castShadow = true;
  barn.receiveShadow = true;
  const barnRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(8.2, 3.8, 4)), roofDark);
  barnRoof.position.y = 8.1;
  barnRoof.rotation.y = Math.PI / 4;
  barnRoof.scale.set(1.22, 1.0, 0.92);
  barnRoof.castShadow = true;
  // White X-braced double barn doors + loft window
  const doorBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 3.8, 0.22)), darkWoodMat);
  doorBase.position.set(0, 1.9, 4.32);
  const braceGeo = trackGeo(new THREE.BoxGeometry(0.22, 4.2, 0.28));
  const x1 = new THREE.Mesh(braceGeo, creamMat);
  x1.position.set(-1.05, 1.9, 4.34);
  x1.rotation.z = 0.45;
  const x2 = new THREE.Mesh(braceGeo, creamMat);
  x2.position.set(1.05, 1.9, 4.34);
  x2.rotation.z = -0.45;
  const loftWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 1.6, 0.24)), winMat);
  loftWin.position.set(0, 4.9, 4.34);
  const silo = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.3, 2.3, 10.6, 10)), siloMat);
  silo.position.set(8.6, 5.3, 0);
  silo.castShadow = true;
  const siloDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(2.32, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), siloMat);
  siloDome.position.set(8.6, 10.6, 0);
  barnGroup.add(barn, barnRoof, doorBase, x1, x2, loftWin, silo, siloDome);
  group.add(barnGroup);
  staticColliders.push(physics.addStaticCuboid({ x: 5.8, y: 3.2, z: 4.3 }, { x: -24, y: 3.2, z: -26 }));
  staticColliders.push(physics.addStaticCuboid({ x: 2.3, y: 5.3, z: 2.3 }, { x: -15.4, y: 5.3, z: -26 }));

  // Barn split-rail corral
  addSplitRailFence(group, physics, staticColliders, -33, -21, -29, -21, woodMat, trackGeo);
  addSplitRailFence(group, physics, staticColliders, -33, -21, -33, -15, woodMat, trackGeo);

  // 2. Refined Stone Windmill with rotating lattice sails (NE)
  const millBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.4, 3.6, 10.2, 8)), stoneMat);
  millBase.position.set(24, 5.1, -26);
  millBase.castShadow = true;
  const millCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.9, 2.6, 8)), roofDark);
  millCap.position.set(24, 11.4, -26);
  const millDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 2.2, 0.3)), darkWoodMat);
  millDoor.position.set(24, 1.1, -22.55);
  const millWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 1.1, 0.3)), winMat);
  millWin.position.set(24, 6.0, -23.15);
  const sailPivot = new THREE.Group();
  sailPivot.position.set(24, 8.8, -22.6);
  const sailMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4ead2, roughness: 0.85, flatShading: true }));
  const sailGeo = trackGeo(new THREE.BoxGeometry(1.15, 5.6, 0.14));
  const sparGeo = trackGeo(new THREE.BoxGeometry(0.18, 5.8, 0.22));
  for (let i = 0; i < 4; i += 1) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    const spar = new THREE.Mesh(sparGeo, darkWoodMat);
    spar.position.y = 2.9;
    const blade = new THREE.Mesh(sailGeo, sailMat);
    blade.position.set(0.35, 3.1, 0.04);
    blade.castShadow = true;
    arm.add(spar, blade);
    sailPivot.add(arm);
  }
  group.add(millBase, millCap, millDoor, millWin, sailPivot);
  addWoodenBarrel(group, 20.6, -22.2, woodMat, ironMat, trackGeo);
  addWoodenBarrel(group, 21.4, -22.0, woodMat, ironMat, trackGeo);
  staticColliders.push(physics.addStaticCuboid({ x: 3.0, y: 5.1, z: 3.0 }, { x: 24, y: 5.1, z: -26 }));

  // 3. Three Cozy Detailed Timber Cottages
  addCountryCottage(
    group,
    physics,
    staticColliders,
    {
      x: -24,
      z: 26,
      rotY: Math.PI,
      w: 8.6,
      h: 4.5,
      d: 6.4,
      wallMat: creamMat,
      roofMat: roofTerracotta,
      trimMat: darkWoodMat,
      stoneMat: darkStoneMat,
      winMat,
      flowerMat,
      doorMat: woodMat,
    },
    trackGeo,
  );
  addCountryCottage(
    group,
    physics,
    staticColliders,
    {
      x: -36,
      z: -8,
      rotY: Math.PI / 2,
      w: 7.8,
      h: 4.2,
      d: 5.8,
      wallMat: ochreMat,
      roofMat: roofSlate,
      trimMat: darkWoodMat,
      stoneMat: darkStoneMat,
      winMat,
      flowerMat: sunflowerMat,
      doorMat: woodMat,
    },
    trackGeo,
  );
  addCountryCottage(
    group,
    physics,
    staticColliders,
    {
      x: 10,
      z: -35,
      rotY: 0,
      w: 8.2,
      h: 4.4,
      d: 6.0,
      wallMat: creamMat,
      roofMat: roofTerracotta,
      trimMat: darkWoodMat,
      stoneMat: darkStoneMat,
      winMat,
      flowerMat,
      doorMat: woodMat,
      awningMat: awningGreen,
    },
    trackGeo,
  );

  // 4. Village Farmstand Stall & Wooden Wagon
  const stall = new THREE.Group();
  stall.position.set(-10.5, 0, -10.5);
  const counter = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.95, 1.5)), woodMat);
  counter.position.y = 0.475;
  counter.castShadow = true;
  const stCanopy = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(4.2, 0.16, 2.5)), awningGreen);
  stCanopy.position.set(0, 2.5, 0.15);
  stCanopy.rotation.x = 0.16;
  for (const px of [-1.75, 1.75]) {
    const sp = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 2.45, 0.16)), darkWoodMat);
    sp.position.set(px, 1.22, -0.55);
    stall.add(sp);
  }
  // Apples & pumpkins displayed on stall
  for (const dx of [-1.0, -0.5, 0.6, 1.1]) {
    const prod = new THREE.Mesh(
      trackGeo(new THREE.DodecahedronGeometry(0.24, 0)),
      dx < 0 ? appleMat : pumpkinMat,
    );
    prod.position.set(dx, 1.12, 0.1);
    stall.add(prod);
  }
  stall.add(counter, stCanopy);
  group.add(stall);
  staticColliders.push(physics.addStaticCuboid({ x: 1.9, y: 0.5, z: 0.75 }, { x: -10.5, y: 0.5, z: -10.5 }));

  // Wooden farm cart loaded with hay
  const cart = new THREE.Group();
  cart.position.set(11.5, 0, 9.5);
  cart.rotation.y = -0.35;
  const bed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.35, 3.6)), woodMat);
  bed.position.y = 0.85;
  bed.castShadow = true;
  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.16, 10));
  wheelGeo.rotateZ(Math.PI / 2);
  for (const wx of [-1.22, 1.22]) {
    const w = new THREE.Mesh(wheelGeo, darkWoodMat);
    w.position.set(wx, 0.68, 0);
    w.castShadow = true;
    cart.add(w);
  }
  const cartHay = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.85, 2.8)), hayMat);
  cartHay.position.y = 1.4;
  cartHay.castShadow = true;
  cart.add(bed, cartHay);
  group.add(cart);
  staticColliders.push(physics.addStaticCuboid({ x: 1.3, y: 0.85, z: 1.85 }, { x: 11.5, y: 0.85, z: 9.5 }));

  // 5. Golden Wheat Field Plots, Pumpkin Patches & Sunflowers
  const plotSpecs: Array<[number, number, number, number]> = [
    [13, -10.5, 7.5, 4.8],
    [35, -10, 6.5, 8.0],
    [-12, 26, 7.5, 6.2],
  ];
  for (const [px, pz, pw, pd] of plotSpecs) {
    const soil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw, 0.12, pd)), soilMat);
    soil.position.set(px, 0.06, pz);
    soil.receiveShadow = true;
    const crop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw - 0.5, 0.65, pd - 0.5)), wheatMat);
    crop.position.set(px, 0.36, pz);
    crop.castShadow = true;
    group.add(soil, crop);
  }

  // Sunflowers along fence line
  const stemGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 1.65, 5));
  const discGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 8));
  discGeo.rotateX(Math.PI / 2);
  const sfSpots: Array<[number, number]> = [
    [-18, 22], [-19.4, 22.3], [-20.8, 22.1],
    [16, -18], [17.4, -18.2], [18.8, -17.9],
    [-31, 14], [-31.2, 15.6], [-30.9, 17.2],
  ];
  for (const [sx, sz] of sfSpots) {
    const stem = new THREE.Mesh(stemGeo, leafMat);
    stem.position.set(sx, 0.82, sz);
    const petal = new THREE.Mesh(discGeo, sunflowerMat);
    petal.position.set(sx, 1.65, sz);
    const center = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.18, 6, 5)), darkWoodMat);
    center.position.set(sx, 1.65, sz + 0.06);
    group.add(stem, petal, center);
  }

  // Pumpkins scattered near barn & farmstand
  const pGeo = trackGeo(new THREE.DodecahedronGeometry(0.45, 0));
  const pSpots: Array<[number, number]> = [
    [-19, -19.5], [-17.8, -19.2], [-20.2, -18.6],
    [-13.5, -10.5], [-14.2, -9.4], [-30, 21.5],
  ];
  for (const [px, pz] of pSpots) {
    const pk = new THREE.Mesh(pGeo, pumpkinMat);
    pk.position.set(px, 0.35, pz);
    pk.scale.set(1.15, 0.85, 1.15);
    pk.castShadow = true;
    group.add(pk);
  }

  // 6. Jumpable Hay Bale stacks across the meadow
  const haySpots: Array<[number, number, number]> = [
    [-10, 11.5, 0.9], [-12.2, 11.5, 0.9], [-11.1, 11.5, 2.0],
    [13, 21.5, 0.9],
    [-34, -22, 0.9], [-36.2, -22, 0.9],
    [34, 8, 0.9], [36.2, 8, 0.9],
  ];
  const hayGeo = trackGeo(new THREE.BoxGeometry(2.1, 1.0, 1.5));
  for (const [hx, hz, hy] of haySpots) {
    const bale = new THREE.Mesh(hayGeo, hayMat);
    bale.position.set(hx, hy - 0.4, hz);
    bale.castShadow = true;
    bale.receiveShadow = true;
    group.add(bale);
    staticColliders.push(physics.addStaticCuboid({ x: 1.05, y: 0.5, z: 0.75 }, { x: hx, y: hy - 0.4, z: hz }));
  }

  // 7. Apple Orchard & Lush Shade Trees
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.46, 2.8, 6));
  const crownGeo = trackGeo(new THREE.DodecahedronGeometry(2.2, 0));
  const appleGeo = trackGeo(new THREE.SphereGeometry(0.22, 5, 4));
  const treeSpots: Array<[number, number, boolean]> = [
    [-38, 12, true], [-38, 26, true], [-38, -28, false],
    [36, -26, true], [38, -4, true], [38, 24, false],
    [14, 38, true], [-10, 38, false], [-22, -38, false], [26, -38, true],
    [-12, -36, false], [35, 36, false],
  ];
  for (const [tx, tz, hasApples] of treeSpots) {
    const trunk = new THREE.Mesh(trunkGeo, woodMat);
    trunk.position.set(tx, 1.4, tz);
    trunk.castShadow = true;
    const crown = new THREE.Mesh(crownGeo, hasApples ? leafLightMat : leafMat);
    crown.position.set(tx, 3.8, tz);
    crown.castShadow = true;
    group.add(trunk, crown);
    if (hasApples) {
      for (const [ax, ay, az] of [[-1.1, 3.1, 1.2], [1.2, 3.8, 1.1], [0.2, 4.4, -1.3]]) {
        const apple = new THREE.Mesh(appleGeo, appleMat);
        apple.position.set(tx + ax, ay, tz + az);
        group.add(apple);
      }
    }
    staticColliders.push(physics.addStaticCuboid({ x: 0.55, y: 1.6, z: 0.55 }, { x: tx, y: 1.6, z: tz }));
  }

  // Warm wooden lantern posts lining the crossroads with smooth radial light pools
  const lampPoolGeo = trackGeo(new THREE.PlaneGeometry(8.4, 8.4));
  lampPoolGeo.rotateX(-Math.PI / 2);
  const lampPoolMat = trackMat(createRadialLightPoolMaterial(0xffbe68, 0.24));
  const lampSpots: Array<[number, number]> = [
    [-4.6, -8.5], [4.6, 8.5], [-16, -4.6], [16, -4.6],
    [-4.6, 20], [4.6, -20],
  ];
  for (const [lx, lz] of lampSpots) {
    addWoodenLanternPost(group, lx, lz, darkWoodMat, bulbMat, ironMat, lampPoolGeo, lampPoolMat, trackGeo);
  }

  // Soft warm window-spill glow pools outside the 3 timber cottages
  const winPoolGeo = trackGeo(new THREE.PlaneGeometry(7.2, 7.2));
  winPoolGeo.rotateX(-Math.PI / 2);
  const winPoolMat = trackMat(createRadialLightPoolMaterial(0xffc272, 0.15));
  for (const [wx, wz] of [[-24, 21.5], [-31.5, -8], [10, -30.5]]) {
    const wp = new THREE.Mesh(winPoolGeo, winPoolMat);
    wp.position.set(wx, 0.04, wz);
    group.add(wp);
  }

  // Moving grass tufts (3 InstancedMesh wind-phase sway groups)
  const grassGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.72, 4));
  grassGeo.translate(0, 0.36, 0);
  const grassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6ba147, roughness: 0.88, flatShading: true }));
  const swayGroups: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D();
  const perGroup = 110;
  for (let g = 0; g < 3; g += 1) {
    const inst = new THREE.InstancedMesh(grassGeo, grassMat, perGroup);
    let placed = 0;
    let attempt = 0;
    while (placed < perGroup && attempt < 480) {
      attempt += 1;
      const seed = (g * 1000 + attempt * 73) % 997;
      const gx = (((seed * 37) % 88) - 44);
      const gz = (((seed * 53 + g * 19) % 88) - 44);
      if (Math.hypot(gx - 22, gz - 22) < 11.2) continue;
      if (Math.abs(gx) < 4.8 || Math.abs(gz) < 4.8) continue;
      if (Math.hypot(gx + 24, gz + 26) < 9) continue;
      if (Math.hypot(gx - 24, gz + 26) < 7) continue;
      dummy.position.set(gx, 0, gz);
      dummy.rotation.set(0, seed * 0.5, 0);
      dummy.scale.setScalar(0.85 + (seed % 5) * 0.14);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    swayGroups.push(inst);
  }

  // 16 verified clear spawn points along crossroads, village loops, and open fields
  const spawnPoints: Array<[number, number]> = [
    [0, -24], [0, 24], [-22, 0], [22, 0],
    [0, -38], [0, 38], [-38, 0], [38, 0],
    [-16, -16], [16, -16], [-16, 16], [30, -14],
    [32, 0], [-28, 12], [0, -16], [0, 16],
  ];

  return {
    mapId: 'countryside',
    group,
    staticColliders,
    spawnPoints,
    update: (dt: number, elapsedSeconds: number, _playerPos: Vec3, reducedMotion: boolean): void => {
      pond.update(elapsedSeconds);
      if (!reducedMotion) {
        sailPivot.rotation.z += dt * 0.65;
        boat.position.y = 0.18 + Math.sin(elapsedSeconds * 1.4) * 0.04;
        for (let i = 0; i < swayGroups.length; i += 1) {
          swayGroups[i].rotation.x = Math.sin(elapsedSeconds * 1.6 + i * 2.1) * 0.025;
        }
      }
    },
    dispose: (): void => {
      pond.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

function addNordicCabin(
  group: THREE.Group,
  physics: PhysicsWorld,
  staticColliders: RAPIER.Collider[],
  opts: {
    x: number;
    z: number;
    rotY?: number;
    w: number;
    h: number;
    d: number;
    logMat: THREE.Material;
    darkLogMat: THREE.Material;
    snowCapMat: THREE.Material;
    stoneMat: THREE.Material;
    amberWinMat: THREE.Material;
  },
  trackGeo: TrackGeo,
): void {
  const g = new THREE.Group();
  g.position.set(opts.x, 0, opts.z);
  const rotY = opts.rotY ?? 0;
  g.rotation.y = rotY;

  // Stone base plinth
  const base = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(opts.w + 0.5, 0.5, opts.d + 0.5)),
    opts.stoneMat,
  );
  base.position.y = 0.25;
  base.receiveShadow = true;
  g.add(base);

  // Stacked timber log body
  const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(opts.w, opts.h, opts.d)), opts.logMat);
  body.position.y = opts.h / 2 + 0.4;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Protruding corner log notches
  const notchGeo = trackGeo(new THREE.BoxGeometry(opts.w + 0.7, 0.3, 0.32));
  for (const ry of [1.2, 2.3, 3.4]) {
    if (ry > opts.h) continue;
    for (const sz of [-opts.d / 2 + 0.15, opts.d / 2 - 0.15]) {
      const n = new THREE.Mesh(notchGeo, opts.darkLogMat);
      n.position.set(0, ry, sz);
      g.add(n);
    }
  }

  // Steep snow-draped Nordic A-frame roof
  const roofH = 3.4;
  const roof = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(Math.max(opts.w, opts.d) * 0.8, roofH, 4)),
    opts.snowCapMat,
  );
  roof.position.y = opts.h + 0.4 + roofH * 0.46;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(
    (opts.w + 1.4) / Math.max(opts.w, opts.d),
    1.0,
    (opts.d + 1.4) / Math.max(opts.w, opts.d),
  );
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Stone chimney with snow rim
  const chim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.0, 2.8, 1.0)), opts.stoneMat);
  chim.position.set(opts.w * 0.28, opts.h + 2.2, -opts.d * 0.22);
  chim.castShadow = true;
  g.add(chim);

  // Timber door & warm glowing multi-pane amber windows (subtle HDR bloom)
  const door = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 2.15, 0.22)), opts.darkLogMat);
  door.position.set(0, 1.45, opts.d / 2 + 0.04);
  const porchStep = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.3, 1.1)), opts.darkLogMat);
  porchStep.position.set(0, 0.15, opts.d / 2 + 0.55);
  g.add(door, porchStep);

  const winGeo = trackGeo(new THREE.BoxGeometry(1.1, 1.0, 0.2));
  const frameGeo = trackGeo(new THREE.BoxGeometry(1.32, 1.22, 0.14));
  for (const wx of [-opts.w * 0.28, opts.w * 0.28]) {
    if (Math.abs(wx) < 1.2) continue;
    const f = new THREE.Mesh(frameGeo, opts.darkLogMat);
    f.position.set(wx, 2.35, opts.d / 2 + 0.03);
    const w = new THREE.Mesh(winGeo, opts.amberWinMat);
    w.position.set(wx, 2.35, opts.d / 2 + 0.06);
    g.add(f, w);
  }

  group.add(g);
  const isRotated = Math.abs(Math.sin(rotY)) > 0.7;
  const hx = (isRotated ? opts.d : opts.w) / 2 + 0.2;
  const hz = (isRotated ? opts.w : opts.d) / 2 + 0.2;
  staticColliders.push(
    physics.addStaticCuboid({ x: hx, y: opts.h / 2 + 0.4, z: hz }, { x: opts.x, y: opts.h / 2 + 0.4, z: opts.z }),
  );
}

function addSnowman(
  group: THREE.Group,
  x: number,
  z: number,
  rotY: number,
  snowMat: THREE.Material,
  carrotMat: THREE.Material,
  coalMat: THREE.Material,
  scarfMat: THREE.Material,
  trackGeo: TrackGeo,
): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  const s1 = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.58, 0)), snowMat);
  s1.position.y = 0.5;
  s1.castShadow = true;
  const s2 = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.42, 0)), snowMat);
  s2.position.y = 1.22;
  s2.castShadow = true;
  const s3 = new THREE.Mesh(trackGeo(new THREE.DodecahedronGeometry(0.3, 0)), snowMat);
  s3.position.y = 1.78;
  s3.castShadow = true;
  const scarf = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.14, 7)), scarfMat);
  scarf.position.y = 1.54;
  const nose = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.06, 0.34, 5)), carrotMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.78, 0.36);
  const eyeGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.07, 0.07));
  const eL = new THREE.Mesh(eyeGeo, coalMat);
  eL.position.set(-0.1, 1.88, 0.26);
  const eR = new THREE.Mesh(eyeGeo, coalMat);
  eR.position.set(0.1, 1.88, 0.26);
  const hatBrim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 7)), coalMat);
  hatBrim.position.y = 2.06;
  const hatTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.2, 0.22, 0.32, 7)), coalMat);
  hatTop.position.y = 2.24;
  g.add(s1, s2, s3, scarf, nose, eL, eR, hatBrim, hatTop);
  group.add(g);
}

export function buildSnowMap(
  physics: PhysicsWorld,
  bounds: ArenaBounds,
): MapBuildResult {
  const palette = MAP_PALETTES.snow;
  const group = new THREE.Group();
  group.name = 'map-snow';
  const staticColliders: RAPIER.Collider[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo: TrackGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat: TrackMat = (m) => {
    materials.push(m);
    return m;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  const trailMat = trackMat(new THREE.MeshStandardMaterial({ color: palette.roadColor, roughness: 0.86, flatShading: true }));
  const stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7b8ea1, roughness: 0.88, flatShading: true }));
  const darkStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x56687a, roughness: 0.9, flatShading: true }));
  const logMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b472d, roughness: 0.88, flatShading: true }));
  const darkLogMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x452d1d, roughness: 0.9, flatShading: true }));
  const capMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xeaf2fa, roughness: 0.85, flatShading: true }));
  const iceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9ed2f2,
      roughness: 0.08,
      metalness: 0.25,
      envMapIntensity: 2.4,
      flatShading: true,
    }),
  );
  const crystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8be2ff,
      emissive: 0x2f88b8,
      emissiveIntensity: 0.7,
      roughness: 0.16,
      metalness: 0.35,
      flatShading: true,
    }),
  );
  const amberWinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe2a8,
      emissive: 0xff9b36,
      emissiveIntensity: 1.9,
      roughness: 0.25,
      flatShading: true,
    }),
  );
  const flameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xff8024,
      emissiveIntensity: 3.0,
      roughness: 0.3,
      flatShading: true,
    }),
  );
  const bannerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb83735, roughness: 0.84, flatShading: true }));
  const carrotMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe87c24, roughness: 0.8, flatShading: true }));
  const coalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x242830, roughness: 0.85, flatShading: true }));
  const pineMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2d544c, roughness: 0.9, flatShading: true }));
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b424d, metalness: 0.58, roughness: 0.42, flatShading: true }));

  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 150, 0.8, depth + 150)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xb5c9de, roughness: 0.92, flatShading: true })),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(new THREE.MeshStandardMaterial({ color: palette.groundColor, roughness: 0.88, flatShading: true })),
  );
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  group.add(ground);
  staticColliders.push(
    physics.addStaticCuboid({ x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth }, { x: 0, y: -0.5, z: 0 }),
  );

  // Packed alpine slate trail cross-roads, village loop & central rune plaza
  const trailNS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.8, 0.03, depth - 0.5)), trailMat);
  trailNS.position.y = 0.015;
  trailNS.receiveShadow = true;
  const trailEW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.5, 0.03, 6.8)), trailMat);
  trailEW.position.y = 0.016;
  trailEW.receiveShadow = true;
  const boardN = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(52, 0.025, 3.2)), darkLogMat);
  boardN.position.set(0, 0.012, -16);
  const boardS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(48, 0.025, 3.2)), darkLogMat);
  boardS.position.set(-2, 0.012, 16);
  const centerPlaza = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(7.2, 7.6, 0.04, 12)), stoneMat);
  centerPlaza.position.y = 0.02;
  centerPlaza.receiveShadow = true;
  group.add(trailNS, trailEW, boardN, boardS, centerPlaza);

  // Shiny reflective ice patches (PMREM envMap reflection)
  const iceSpecs: Array<[number, number, number]> = [
    [22, 22, 8.2],
    [-19, 12, 5.8],
    [12, -20, 5.6],
  ];
  for (const [ix, iz, r] of iceSpecs) {
    const patch = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(r, 18)), iceMat);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(ix, 0.03, iz);
    patch.receiveShadow = true;
    group.add(patch);
  }

  // Stone wall rim + boundary colliders
  addPerimeterWalls(group, physics, staticColliders, bounds, stoneMat, 0.9, trackGeo);

  // Towering snow-capped peaks ringing the mountain plateau
  const peakGeo = trackGeo(new THREE.ConeGeometry(24, 34, 7));
  const peakMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c728a, roughness: 0.92, flatShading: true }));
  const pCapGeo = trackGeo(new THREE.ConeGeometry(10.5, 14, 7));
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const dist = bounds.halfWidth + 28 + (i % 3) * 8;
    const peak = new THREE.Mesh(peakGeo, peakMat);
    peak.position.set(Math.cos(a) * dist, 14 + (i % 3) * 5, Math.sin(a) * dist);
    const cap = new THREE.Mesh(pCapGeo, capMat);
    cap.position.y = 10.5;
    peak.add(cap);
    group.add(peak);
  }

  // 1. Grand Nordic Timber Mountain Lodge (NW)
  addNordicCabin(
    group,
    physics,
    staticColliders,
    { x: -24, z: -24, rotY: 0, w: 11.2, h: 5.4, d: 8.2, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
    trackGeo,
  );
  // 2. NE Alpine A-Frame Cabin
  addNordicCabin(
    group,
    physics,
    staticColliders,
    { x: 24, z: -23, rotY: -Math.PI / 6, w: 7.8, h: 4.2, d: 6.0, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
    trackGeo,
  );
  // 3. SW Trapper Cabin
  addNordicCabin(
    group,
    physics,
    staticColliders,
    { x: -24, z: 24, rotY: Math.PI, w: 8.2, h: 4.4, d: 6.2, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
    trackGeo,
  );
  // 4. South Outpost Hut
  addNordicCabin(
    group,
    physics,
    staticColliders,
    { x: -12, z: 33, rotY: Math.PI, w: 6.4, h: 3.6, d: 5.0, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
    trackGeo,
  );

  // 5. Stone Watchtower with snow-dusted battlements & red banner (East)
  const tower = new THREE.Group();
  tower.position.set(32, 0, -4);
  const tBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 9.2, 5.0)), darkStoneMat);
  tBody.position.y = 4.6;
  tBody.castShadow = true;
  const tDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.0, 0.7, 6.0)), darkLogMat);
  tDeck.position.y = 9.4;
  tDeck.castShadow = true;
  const tCap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.2, 0.25, 6.2)), capMat);
  tCap.position.y = 9.85;
  const tBannerPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 3.6, 5)), darkLogMat);
  tBannerPole.position.set(2.4, 11.4, 2.4);
  const tBanner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.8, 0.95, 0.12)), bannerMat);
  tBanner.position.set(3.2, 12.2, 2.4);
  const tWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 1.3, 0.9)), amberWinMat);
  tWin.position.set(-2.52, 6.2, 0);
  tower.add(tBody, tDeck, tCap, tBannerPole, tBanner, tWin);
  group.add(tower);
  staticColliders.push(physics.addStaticCuboid({ x: 2.6, y: 4.6, z: 2.6 }, { x: 32, y: 4.6, z: -4 }));

  // 6. Nordic Twin-Pillar Timber Palisade Gate over North Road
  const gate = new THREE.Group();
  gate.position.set(0, 0, -33);
  const gpGeo = trackGeo(new THREE.BoxGeometry(1.2, 6.4, 1.2));
  const gpL = new THREE.Mesh(gpGeo, darkLogMat);
  gpL.position.set(-4.4, 3.2, 0);
  gpL.castShadow = true;
  const gpR = new THREE.Mesh(gpGeo, darkLogMat);
  gpR.position.set(4.4, 3.2, 0);
  gpR.castShadow = true;
  const beam = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10.8, 1.1, 1.4)), logMat);
  beam.position.set(0, 5.8, 0);
  beam.castShadow = true;
  const beamSnow = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.0, 0.35, 1.5)), capMat);
  beamSnow.position.set(0, 6.5, 0);
  gate.add(gpL, gpR, beam, beamSnow);
  group.add(gate);
  staticColliders.push(physics.addStaticCuboid({ x: 0.7, y: 3.2, z: 0.7 }, { x: -4.4, y: 3.2, z: -33 }));
  staticColliders.push(physics.addStaticCuboid({ x: 0.7, y: 3.2, z: 0.7 }, { x: 4.4, y: 3.2, z: -33 }));

  // 7. Glacier Ice Archway & Crystal Clusters over SE frozen pond
  const arch = new THREE.Group();
  arch.position.set(22, 0, 22);
  arch.rotation.y = -Math.PI / 4;
  const aPillarGeo = trackGeo(new THREE.ConeGeometry(1.7, 6.5, 6));
  const aL = new THREE.Mesh(aPillarGeo, iceMat);
  aL.position.set(-5.8, 3.25, 0);
  aL.rotation.z = -0.18;
  const aR = new THREE.Mesh(aPillarGeo, iceMat);
  aR.position.set(5.8, 3.25, 0);
  aR.rotation.z = 0.18;
  const aTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.6, 1.4, 2.0)), crystalMat);
  aTop.position.set(0, 6.2, 0);
  arch.add(aL, aR, aTop);
  group.add(arch);

  const crysGeo = trackGeo(new THREE.ConeGeometry(0.45, 2.0, 5));
  const crysPoolGeo = trackGeo(new THREE.PlaneGeometry(7.6, 7.6));
  crysPoolGeo.rotateX(-Math.PI / 2);
  const crysPoolMat = trackMat(createRadialLightPoolMaterial(0x6ed4ff, 0.16));
  const crysSpots: Array<[number, number]> = [
    [14.5, 22.5], [29, 17], [15, -14], [-14, -14],
  ];
  for (const [cx, cz] of crysSpots) {
    const c1 = new THREE.Mesh(crysGeo, crystalMat);
    c1.position.set(cx, 0.95, cz);
    c1.rotation.z = 0.18;
    const c2 = new THREE.Mesh(crysGeo, iceMat);
    c2.position.set(cx + 0.55, 0.7, cz + 0.35);
    c2.scale.setScalar(0.7);
    c2.rotation.z = -0.25;
    const cp = new THREE.Mesh(crysPoolGeo, crysPoolMat);
    cp.position.set(cx + 0.2, 0.04, cz + 0.1);
    group.add(c1, c2, cp);
  }

  // 8. Supply Sleds, Campfires, Snowmen, Wooden Lanterns & Barrels
  const sledSpots: Array<[number, number, number]> = [
    [-12.5, -12.5, 0.5],
    [12, 10, -0.4],
  ];
  for (const [sx, sz, rot] of sledSpots) {
    const sl = new THREE.Group();
    sl.position.set(sx, 0, sz);
    sl.rotation.y = rot;
    const runnerGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.24, 3.0));
    const rL = new THREE.Mesh(runnerGeo, ironMat);
    rL.position.set(-0.65, 0.12, 0);
    const rR = new THREE.Mesh(runnerGeo, ironMat);
    rR.position.set(0.65, 0.12, 0);
    const deck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.5, 0.18, 2.6)), logMat);
    deck.position.y = 0.34;
    const crate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.78, 1.3)), darkLogMat);
    crate.position.y = 0.8;
    crate.castShadow = true;
    sl.add(rL, rR, deck, crate);
    group.add(sl);
    staticColliders.push(physics.addStaticCuboid({ x: 0.9, y: 0.55, z: 1.4 }, { x: sx, y: 0.55, z: sz }));
  }

  // Warm glowing campfires with smooth radial firelight gradients
  const flameGeo = trackGeo(new THREE.OctahedronGeometry(0.48, 0));
  const firePoolGeo = trackGeo(new THREE.PlaneGeometry(10.5, 10.5));
  firePoolGeo.rotateX(-Math.PI / 2);
  const firePoolMat = trackMat(createRadialLightPoolMaterial(0xff8f3d, 0.34));
  const campfireSpots: Array<[number, number]> = [
    [-7.5, -7.5], [7.5, 7.5], [-16, 4.5], [16, -9.5],
  ];
  for (const [fx, fz] of campfireSpots) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.62, fz);
    group.add(flame);
    const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(1.0, 1.1, 0.28, 8)), darkStoneMat);
    ring.position.set(fx, 0.14, fz);
    const logA = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.18, 0.18)), darkLogMat);
    logA.position.set(fx, 0.28, fz);
    logA.rotation.y = 0.6;
    const logB = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.1, 0.18, 0.18)), darkLogMat);
    logB.position.set(fx, 0.28, fz);
    logB.rotation.y = -0.6;
    const fp = new THREE.Mesh(firePoolGeo, firePoolMat);
    fp.position.set(fx, 0.04, fz);
    group.add(ring, logA, logB, fp);
    staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 0.35, z: 0.85 }, { x: fx, y: 0.35, z: fz }));
  }

  // Charming low-poly snowmen guarding cabins & trails
  addSnowman(group, -17.5, -18.5, 0.6, capMat, carrotMat, coalMat, bannerMat, trackGeo);
  addSnowman(group, 18, -17.5, -0.7, capMat, carrotMat, coalMat, bannerMat, trackGeo);
  addSnowman(group, -17.5, 22, 1.4, capMat, carrotMat, coalMat, bannerMat, trackGeo);

  // Nordic lantern posts lining the cross-roads with soft radial pools
  const snowLampPoolGeo = trackGeo(new THREE.PlaneGeometry(8.4, 8.4));
  snowLampPoolGeo.rotateX(-Math.PI / 2);
  const snowLampPoolMat = trackMat(createRadialLightPoolMaterial(0xffb866, 0.26));
  for (const [lx, lz] of [[-4.8, -12], [4.8, 12], [-15, -4.8], [15, -4.8]]) {
    addWoodenLanternPost(group, lx, lz, darkLogMat, amberWinMat, ironMat, snowLampPoolGeo, snowLampPoolMat, trackGeo);
  }

  // Soft warm window-spill glow outside the Mountain Lodge & Nordic cabins
  const lodgeWinPoolGeo = trackGeo(new THREE.PlaneGeometry(9.0, 9.0));
  lodgeWinPoolGeo.rotateX(-Math.PI / 2);
  const lodgeWinPoolMat = trackMat(createRadialLightPoolMaterial(0xffae52, 0.2));
  for (const [wx, wz] of [[-24, -18.8], [21.5, -19.2], [-24, 19.8], [-12, 29.4]]) {
    const lp = new THREE.Mesh(lodgeWinPoolGeo, lodgeWinPoolMat);
    lp.position.set(wx, 0.04, wz);
    group.add(lp);
  }

  // Dense multi-tiered snow-laden pine groves
  const pineTier1 = trackGeo(new THREE.ConeGeometry(2.2, 3.2, 6));
  const pineTier2 = trackGeo(new THREE.ConeGeometry(1.7, 2.7, 6));
  const pineTier3 = trackGeo(new THREE.ConeGeometry(1.2, 2.1, 6));
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.38, 1.8, 6));
  const pineSpots: Array<[number, number]> = [
    [-35, -10], [-36, 12], [-34, 28], [34, -18], [36, 12], [35, 30],
    [10, 34], [-22, 36], [-12, -35], [14, -35], [-34, -34], [34, -34],
  ];
  for (const [px, pz] of pineSpots) {
    const trunk = new THREE.Mesh(trunkGeo, darkLogMat);
    trunk.position.set(px, 0.9, pz);
    const t1 = new THREE.Mesh(pineTier1, pineMat);
    t1.position.set(px, 2.5, pz);
    t1.castShadow = true;
    const t2 = new THREE.Mesh(pineTier2, pineMat);
    t2.position.set(px, 4.1, pz);
    t2.castShadow = true;
    const t3 = new THREE.Mesh(pineTier3, capMat);
    t3.position.set(px, 5.5, pz);
    t3.castShadow = true;
    group.add(trunk, t1, t2, t3);
    staticColliders.push(physics.addStaticCuboid({ x: 0.65, y: 1.8, z: 0.65 }, { x: px, y: 1.8, z: pz }));
  }

  // Crystalline ice boulders (jumpable cover)
  const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(1.15, 0));
  const boulderSpots: Array<[number, number]> = [
    [10, -10], [-10, 10], [26, -12], [-28, 8], [6, 26], [-8, -24],
  ];
  for (const [bx, bz] of boulderSpots) {
    const rock = new THREE.Mesh(boulderGeo, iceMat);
    rock.position.set(bx, 0.72, bz);
    rock.castShadow = true;
    group.add(rock);
    staticColliders.push(physics.addStaticCuboid({ x: 0.9, y: 0.72, z: 0.9 }, { x: bx, y: 0.72, z: bz }));
  }

  // Falling snow particle system centered around the player
  const flakeCount = 460;
  const positions = new Float32Array(flakeCount * 3);
  for (let i = 0; i < flakeCount; i += 1) {
    positions[i * 3] = (((i * 73) % 100) - 50) * 0.9;
    positions[i * 3 + 1] = (i * 19) % 24;
    positions[i * 3 + 2] = (((i * 41) % 100) - 50) * 0.9;
  }
  const snowGeo = trackGeo(new THREE.BufferGeometry());
  snowGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const snowMat = trackMat(
    new THREE.PointsMaterial({
      color: 0xf0f7ff,
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.name = 'falling-snow';
  group.add(snowPoints);

  const spawnPoints: Array<[number, number]> = [
    [0, -24], [0, 24], [-22, 0], [22, 0],
    [0, -37], [0, 36], [-37, 0], [38, 6],
    [16, -15], [-16, -15], [-15, 16], [15, 12],
    [24, -10], [-28, -10], [0, -16], [0, 16],
  ];

  return {
    mapId: 'snow',
    group,
    staticColliders,
    spawnPoints,
    update: (dt: number, elapsedSeconds: number, playerPos: Vec3, reducedMotion: boolean): void => {
      if (reducedMotion) {
        return;
      }
      const attr = snowGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < flakeCount; i += 1) {
        let y = attr.getY(i) - dt * (3.2 + (i % 5) * 0.4);
        let x = attr.getX(i) + Math.sin(elapsedSeconds * 0.7 + i) * dt * 0.8;
        if (y < 0.2) {
          y = 22 + (i % 4);
        }
        if (x > 40) x -= 80;
        if (x < -40) x += 80;
        attr.setXY(i, x, y);
      }
      attr.needsUpdate = true;
      snowPoints.position.set(playerPos.x, 0, playerPos.z);
    },
    dispose: (): void => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
