import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, MapId } from '../data';
import type { PhysicsWorld, Vec3 } from '../systems/physics';
import { createRadialLightPoolMaterial } from './lights';
import {
  addLowPolyHorizonVista,
  addTerracedPlatform,
  buildInstancedMesh,
  createFacetedRockGeometry,
  createGrassTuftGeometry,
  createJaggedPineTierGeometry,
  createStylizedSurfaceTexture,
  createWildflowerClusterGeometry,
  perturbGeometry,
  toFlatFaceted,
  type InstancedPlacement,
} from './lowpoly';
import {
  applyFoliageSSS,
  applySnowIceSSS,
  createPbrTextureSet,
  type PbrTextureSet,
} from './pbr-materials';
import { MAP_PALETTES } from './sky';
import { createReflectivePond } from './water';

export interface MapBuildResult {
  mapId: MapId;
  group: THREE.Group;
  staticColliders: RAPIER.Collider[];
  spawnPoints: Array<[number, number]>;
  update: (dt: number, elapsedSeconds: number, playerPos: Vec3, reducedMotion: boolean) => void;
  setReflectionsEnabled?: (enabled: boolean) => void;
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
  const textures: THREE.Texture[] = [];

  const trackGeo: TrackGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat: TrackMat = (m) => {
    materials.push(m);
    return m;
  };
  const trackTex = (t: THREE.Texture | null): THREE.Texture | undefined => {
    if (!t) {
      return undefined;
    }
    textures.push(t);
    return t;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  const grassPbr = createPbrTextureSet('grass', 18, 18);
  const dirtPbr = createPbrTextureSet('dirt', 16, 16);
  const cobblePbr = createPbrTextureSet('cobble', 8, 8);
  const plazaCobblePbr = createPbrTextureSet('cobble', 4, 4);
  const woodPbr = createPbrTextureSet('wood', 2, 2);
  const pbrSets: PbrTextureSet[] = [];
  for (const s of [grassPbr, dirtPbr, cobblePbr, plazaCobblePbr, woodPbr]) {
    if (s) pbrSets.push(s);
  }
  const grassTex = grassPbr?.map ?? trackTex(createStylizedSurfaceTexture('grass', 18, 18));
  const cliffGrassTex = trackTex(createStylizedSurfaceTexture('grass', 3, 3));
  const dirtTex = dirtPbr?.map ?? trackTex(createStylizedSurfaceTexture('dirt', 16, 16));
  const cobbleTex = cobblePbr?.map ?? trackTex(createStylizedSurfaceTexture('cobble', 8, 8));
  const plazaCobbleTex = plazaCobblePbr?.map ?? trackTex(createStylizedSurfaceTexture('cobble', 4, 4));

  // Shared pastoral PBR palette with roughness, AO & bump maps + foliage SSS
  const dirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: dirtTex ? 0xf5eadc : palette.roadColor,
      map: dirtTex,
      roughnessMap: dirtPbr?.roughnessMap,
      aoMap: dirtPbr?.aoMap,
      aoMapIntensity: 0.6,
      bumpMap: dirtPbr?.bumpMap,
      bumpScale: 0.04,
      roughness: 0.92,
    }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cobbleTex ? 0xf2ece2 : palette.pavementColor,
      map: cobbleTex,
      roughnessMap: cobblePbr?.roughnessMap,
      aoMap: cobblePbr?.aoMap,
      aoMapIntensity: 0.65,
      bumpMap: cobblePbr?.bumpMap,
      bumpScale: 0.045,
      roughness: 0.85,
    }),
  );
  const plazaCobbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: plazaCobbleTex ? 0xf7efe2 : palette.pavementColor,
      map: plazaCobbleTex,
      roughnessMap: plazaCobblePbr?.roughnessMap,
      aoMap: plazaCobblePbr?.aoMap,
      aoMapIntensity: 0.65,
      bumpMap: plazaCobblePbr?.bumpMap,
      bumpScale: 0.04,
      roughness: 0.84,
    }),
  );
  const darkStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7c746c, roughness: 0.88 }));
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f623d,
      map: woodPbr?.map,
      roughnessMap: woodPbr?.roughnessMap,
      aoMap: woodPbr?.aoMap,
      aoMapIntensity: 0.5,
      bumpMap: woodPbr?.bumpMap,
      bumpScale: 0.025,
      roughness: 0.82,
    }),
  );
  const darkWoodMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4f3522, roughness: 0.84 }));
  const barnRedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xa63a31, roughness: 0.8 }));
  const creamMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf0e5cf, roughness: 0.86 }));
  const ochreMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xdfb874, roughness: 0.86 }));
  const roofTerracotta = trackMat(new THREE.MeshStandardMaterial({ color: 0xb8523a, roughness: 0.78 }));
  const roofSlate = trackMat(new THREE.MeshStandardMaterial({ color: 0x48505a, roughness: 0.76 }));
  const roofDark = trackMat(new THREE.MeshStandardMaterial({ color: 0x4b423c, roughness: 0.84 }));
  const awningGreen = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b7a52, roughness: 0.82 }));
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.75, roughness: 0.36 }));
  const siloMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb6bec7, metalness: 0.72, roughness: 0.32 }));
  const winMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe0a3, emissive: 0xffb347, emissiveIntensity: 1.4, roughness: 0.3 }));
  const bulbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffe4ad, emissive: 0xffa63d, emissiveIntensity: 3.1, roughness: 0.25 }));
  const flowerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe65c6b, roughness: 0.72 }));
  const sunflowerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf5c83b, roughness: 0.72 }));
  const wheatMat = trackMat(
    applyFoliageSSS(new THREE.MeshStandardMaterial({ color: 0xdcb44c, roughness: 0.84 }), 0xffd970),
  );
  const soilMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.94 }));
  const hayMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd6b14f, roughness: 0.88 }));
  const pumpkinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe07628, roughness: 0.68 }));
  const appleMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc93530, roughness: 0.42 }));
  const leafMat = trackMat(
    applyFoliageSSS(new THREE.MeshStandardMaterial({ color: 0x4b8036, roughness: 0.72 }), 0x9fe052),
  );
  const leafLightMat = trackMat(
    applyFoliageSSS(new THREE.MeshStandardMaterial({ color: 0x629942, roughness: 0.7 }), 0xc8f06a),
  );
  const boatMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x8d5932, roughness: 0.74 }));
  const reedMat = trackMat(
    applyFoliageSSS(new THREE.MeshStandardMaterial({ color: 0x4c6e34, roughness: 0.78 }), 0xa4d662),
  );

  // Far outer meadow apron fading into bright golden-hour horizon
  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 150, 0.8, depth + 150)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x4f7836, roughness: 0.95 })),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  // Main playable green meadow (full PBR grass maps)
  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: grassTex ? 0xf6fff0 : palette.groundColor,
        map: grassTex,
        roughnessMap: grassPbr?.roughnessMap,
        aoMap: grassPbr?.aoMap,
        aoMapIntensity: 0.55,
        bumpMap: grassPbr?.bumpMap,
        bumpScale: 0.035,
        roughness: 0.88,
      }),
    ),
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
  const courtyard = new THREE.Mesh(
    trackGeo(toFlatFaceted(new THREE.CylinderGeometry(8.8, 9.2, 0.04, 8))),
    plazaCobbleMat,
  );
  courtyard.position.set(0, 0.02, 0);
  courtyard.rotation.y = Math.PI / 8;
  courtyard.receiveShadow = true;
  const plazaRing = new THREE.Mesh(
    trackGeo(toFlatFaceted(new THREE.RingGeometry(4.2, 4.9, 8))),
    darkStoneMat,
  );
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.rotation.z = Math.PI / 8;
  plazaRing.position.set(0, 0.044, 0);
  plazaRing.receiveShadow = true;
  group.add(roadNS, roadEW, loopN, loopS, loopW, courtyard, plazaRing);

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

  // Scenic sculpted low-poly hills, distant sunlit peaks & treeline ringing the valley
  addLowPolyHorizonVista(group, 'countryside', bounds, trackGeo, trackMat);

  // Signature Megabonk climbable green-capped faceted cliff terraces with stepped ramps
  const cliffEarthMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb56d34, roughness: 0.9, flatShading: true }),
  );
  const cliffGrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cliffGrassTex ? 0xf2ffe8 : 0x5ea836,
      map: cliffGrassTex,
      roughness: 0.86,
      flatShading: true,
    }),
  );
  addTerracedPlatform(
    group,
    {
      x: -17.5,
      z: -6.5,
      width: 6.2,
      depth: 5.4,
      height: 1.65,
      rampSide: 'east',
      cliffMat: cliffEarthMat,
      topMat: cliffGrassMat,
      stepMat: darkStoneMat,
      addCollider: (h, p) => staticColliders.push(physics.addStaticCuboid(h, p)),
    },
    trackGeo,
  );
  addTerracedPlatform(
    group,
    {
      x: 16.5,
      z: -15.5,
      width: 6.0,
      depth: 5.2,
      height: 1.85,
      rampSide: 'west',
      cliffMat: cliffEarthMat,
      topMat: cliffGrassMat,
      stepMat: darkStoneMat,
      addCollider: (h, p) => staticColliders.push(physics.addStaticCuboid(h, p)),
    },
    trackGeo,
  );

  // True Fresnel planar reflection pond in SE quadrant (+ pier, moored rowboat & reeds)
  const pond = createReflectivePond(22, 22, 9.2, 'countryside', 0);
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
    spar.castShadow = false;
    spar.receiveShadow = false;
    const blade = new THREE.Mesh(sailGeo, sailMat);
    blade.position.set(0.35, 3.1, 0.04);
    blade.castShadow = false;
    blade.receiveShadow = false;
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

  // 6. Rolled Low-Poly Hay Bales across the meadow (non-blocky cylindrical bales)
  const haySpots: Array<[number, number, number]> = [
    [-10, 11.5, 0.9], [-12.2, 11.5, 0.9], [-11.1, 11.5, 2.0],
    [13, 21.5, 0.9],
    [-34, -22, 0.9], [-36.2, -22, 0.9],
    [34, 8, 0.9], [36.2, 8, 0.9],
  ];
  const hayGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.68, 0.68, 1.55, 8)));
  hayGeo.rotateZ(Math.PI / 2);
  const hayPlacements: InstancedPlacement[] = [];
  for (let i = 0; i < haySpots.length; i += 1) {
    const [hx, hz, hy] = haySpots[i];
    hayPlacements.push({ x: hx, y: hy - 0.22, z: hz, rotY: (i % 3) * 0.22 });
    staticColliders.push(
      physics.addStaticCuboid({ x: 0.9, y: 0.58, z: 0.72 }, { x: hx, y: hy - 0.32, z: hz }),
    );
  }
  group.add(
    buildInstancedMesh(hayGeo, hayMat, hayPlacements, {
      castShadow: true,
      receiveShadow: true,
      name: 'countryside-hay-bales',
    }),
  );

  // 7. Sculpted Branching Deciduous Trees (multi-lobe canopies) & Jagged Pine Groves (Instanced)
  const leafGoldMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xc99c3e, roughness: 0.86, flatShading: true }),
  );
  const pineLeafMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x355e36, roughness: 0.9, flatShading: true }),
  );
  const trunkGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.24, 0.44, 2.9, 6)));
  const branchGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.11, 0.2, 1.65, 5)));
  const crownMainGeo = trackGeo(perturbGeometry(new THREE.DodecahedronGeometry(1.75, 0), 0.16, 3, 0.88));
  const crownSideGeo = trackGeo(perturbGeometry(new THREE.DodecahedronGeometry(1.22, 0), 0.18, 7, 0.86));
  const appleGeo = trackGeo(toFlatFaceted(new THREE.IcosahedronGeometry(0.21, 0)));

  const treeSpots: Array<[number, number, boolean]> = [
    [-38, 12, true], [-38, 26, true], [-38, -28, false],
    [36, -26, true], [38, -4, true], [38, 24, false],
    [14, 38, true], [-10, 38, false], [-22, -38, false], [26, -38, true],
    [-12, -36, false], [35, 36, false],
  ];
  const trunkPlacements: InstancedPlacement[] = [];
  const branchPlacements: InstancedPlacement[] = [];
  const greenCrownPlacements: InstancedPlacement[] = [];
  const lightCrownPlacements: InstancedPlacement[] = [];
  const goldCrownPlacements: InstancedPlacement[] = [];
  const applePlacements: InstancedPlacement[] = [];

  for (let i = 0; i < treeSpots.length; i += 1) {
    const [tx, tz, hasApples] = treeSpots[i];
    const yaw = i * 1.17;
    const s = 0.92 + (i % 3) * 0.12;
    trunkPlacements.push({ x: tx, y: 1.45 * s, z: tz, rotY: yaw, scaleX: s, scaleY: s, scaleZ: s });
    // Two organic branching forks per deciduous tree
    branchPlacements.push({
      x: tx + Math.cos(yaw) * 0.55 * s,
      y: 2.75 * s,
      z: tz + Math.sin(yaw) * 0.55 * s,
      rotY: yaw,
      rotZ: -0.58,
      scaleX: s,
      scaleY: s,
      scaleZ: s,
    });
    branchPlacements.push({
      x: tx - Math.cos(yaw + 0.5) * 0.5 * s,
      y: 2.6 * s,
      z: tz - Math.sin(yaw + 0.5) * 0.5 * s,
      rotY: yaw + 0.5,
      rotZ: 0.62,
      scaleX: s,
      scaleY: s,
      scaleZ: s,
    });

    const targetList = hasApples
      ? lightCrownPlacements
      : i % 3 === 0
        ? goldCrownPlacements
        : greenCrownPlacements;
    targetList.push({ x: tx, y: 4.15 * s, z: tz, rotY: yaw, scaleX: s, scaleY: s, scaleZ: s });
    // Side lobe foliage clusters
    const sideList = i % 2 === 0 ? greenCrownPlacements : lightCrownPlacements;
    sideList.push({
      x: tx + Math.cos(yaw) * 1.18 * s,
      y: 3.5 * s,
      z: tz + Math.sin(yaw) * 1.18 * s,
      rotY: yaw + 1.2,
      scaleX: s * 0.72,
      scaleY: s * 0.72,
      scaleZ: s * 0.72,
    });
    sideList.push({
      x: tx - Math.cos(yaw + 0.6) * 1.1 * s,
      y: 3.35 * s,
      z: tz - Math.sin(yaw + 0.6) * 1.1 * s,
      rotY: yaw + 2.4,
      scaleX: s * 0.68,
      scaleY: s * 0.68,
      scaleZ: s * 0.68,
    });

    if (hasApples) {
      for (const [ax, ay, az] of [[-1.05, 3.3, 1.05], [1.15, 3.7, 0.95], [0.2, 4.35, -1.1]]) {
        applePlacements.push({ x: tx + ax * s, y: ay * s, z: tz + az * s });
      }
    }
    staticColliders.push(physics.addStaticCuboid({ x: 0.55, y: 1.6, z: 0.55 }, { x: tx, y: 1.6, z: tz }));
  }

  group.add(
    buildInstancedMesh(trunkGeo, woodMat, trunkPlacements, { castShadow: true, receiveShadow: true }),
    buildInstancedMesh(branchGeo, woodMat, branchPlacements, { castShadow: true }),
    buildInstancedMesh(crownMainGeo, leafMat, greenCrownPlacements, { castShadow: true, receiveShadow: true }),
    buildInstancedMesh(crownMainGeo, leafLightMat, lightCrownPlacements, { castShadow: true, receiveShadow: true }),
  );
  if (goldCrownPlacements.length > 0) {
    group.add(
      buildInstancedMesh(crownSideGeo, leafGoldMat, goldCrownPlacements, {
        castShadow: true,
        receiveShadow: true,
      }),
    );
  }
  if (applePlacements.length > 0) {
    group.add(buildInstancedMesh(appleGeo, appleMat, applePlacements));
  }

  // Jagged tiered low-poly pine clusters framing the outer glade (Reference Image 1)
  const csPineT1 = trackGeo(createJaggedPineTierGeometry(2.0, 3.1, 7, 13));
  const csPineT2 = trackGeo(createJaggedPineTierGeometry(1.5, 2.5, 7, 29));
  const csPineT3 = trackGeo(createJaggedPineTierGeometry(1.0, 1.9, 7, 41));
  const csPineSpots: Array<[number, number, number]> = [
    [-41, -18, 1.1], [-40, 2, 0.95], [-40, 35, 1.15],
    [40, -35, 1.1], [41, -14, 1.0], [40, 12, 1.05],
    [-4, -40, 0.95], [22, -40, 1.08], [-34, 40, 1.0], [32, 40, 1.12],
  ];
  const cpTrunk: InstancedPlacement[] = [];
  const cp1: InstancedPlacement[] = [];
  const cp2: InstancedPlacement[] = [];
  const cp3: InstancedPlacement[] = [];
  for (let i = 0; i < csPineSpots.length; i += 1) {
    const [px, pz, s] = csPineSpots[i];
    const r = i * 0.9;
    cpTrunk.push({ x: px, y: 0.9 * s, z: pz, rotY: r, scaleX: s * 0.75, scaleY: s * 0.65, scaleZ: s * 0.75 });
    cp1.push({ x: px, y: 2.35 * s, z: pz, rotY: r, scaleX: s, scaleY: s, scaleZ: s });
    cp2.push({ x: px, y: 3.95 * s, z: pz, rotY: r + 0.5, scaleX: s, scaleY: s, scaleZ: s });
    cp3.push({ x: px, y: 5.25 * s, z: pz, rotY: r + 1.1, scaleX: s, scaleY: s, scaleZ: s });
  }
  group.add(
    buildInstancedMesh(trunkGeo, darkWoodMat, cpTrunk, { castShadow: true }),
    buildInstancedMesh(csPineT1, pineLeafMat, cp1, { castShadow: true, receiveShadow: true }),
    buildInstancedMesh(csPineT2, pineLeafMat, cp2, { castShadow: true, receiveShadow: true }),
    buildInstancedMesh(csPineT3, leafMat, cp3, { castShadow: true, receiveShadow: true }),
  );

  // Sculpted Explorer Camp Clearing (Canvas Tent + Stone-Ring Campfire + Bench — Reference Image 2!)
  const campX = -15.5;
  const campZ = 10.5;
  const tentMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6d3b0, roughness: 0.88, side: THREE.DoubleSide, flatShading: true }),
  );
  const tentGroup = new THREE.Group();
  tentGroup.position.set(campX - 2.6, 0, campZ - 1.2);
  tentGroup.rotation.y = 0.52;
  const tentShape = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.05, 1.85, 2.2, 3)));
  tentShape.scale(1.0, 1.0, 1.35);
  const tentMesh = new THREE.Mesh(tentShape, tentMat);
  tentMesh.position.y = 1.08;
  tentMesh.castShadow = true;
  tentMesh.receiveShadow = true;
  const ridgePole = new THREE.Mesh(
    trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.06, 0.06, 2.9, 5))),
    darkWoodMat,
  );
  ridgePole.rotation.x = Math.PI / 2;
  ridgePole.position.y = 2.15;
  tentGroup.add(tentMesh, ridgePole);
  group.add(tentGroup);
  staticColliders.push(
    physics.addStaticCuboid({ x: 1.5, y: 1.0, z: 1.5 }, { x: campX - 2.6, y: 1.0, z: campZ - 1.2 }),
  );

  // Stone-ring glowing campfire & warm radial light pool next to tent
  const campFlameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xff7b24,
      emissiveIntensity: 2.9,
      roughness: 0.3,
      flatShading: true,
    }),
  );
  const campStoneGeo = trackGeo(createFacetedRockGeometry(0.28, 0, 17, 0.72));
  const campStonePlacements: InstancedPlacement[] = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    campStonePlacements.push({
      x: campX + Math.cos(a) * 0.92,
      y: 0.16,
      z: campZ + Math.sin(a) * 0.92,
      rotY: i * 0.8,
      scaleX: 0.9 + (i % 3) * 0.14,
      scaleY: 0.85,
      scaleZ: 0.95,
    });
  }
  group.add(buildInstancedMesh(campStoneGeo, darkStoneMat, campStonePlacements, { receiveShadow: true }));
  const campFlame = new THREE.Mesh(
    trackGeo(toFlatFaceted(new THREE.OctahedronGeometry(0.42, 0))),
    campFlameMat,
  );
  campFlame.position.set(campX, 0.56, campZ);
  const campPoolGeo = trackGeo(new THREE.PlaneGeometry(9.6, 9.6));
  campPoolGeo.rotateX(-Math.PI / 2);
  const campPool = new THREE.Mesh(campPoolGeo, trackMat(createRadialLightPoolMaterial(0xff8f3d, 0.32)));
  campPool.position.set(campX, 0.04, campZ);
  group.add(campFlame, campPool);

  // Faceted Mossy Boulders, Stepping Stones & Fallen Mossy Logs (Reference Image 1!)
  const rockGeo = trackGeo(createFacetedRockGeometry(0.95, 0, 21, 0.72));
  const mossyRockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7c8674, roughness: 0.92, flatShading: true }),
  );
  const boulderPlacements: InstancedPlacement[] = [
    { x: -16, y: 0.45, z: -13, rotY: 0.5, scaleX: 1.15, scaleY: 0.85, scaleZ: 1.0 },
    { x: 16, y: 0.42, z: 14, rotY: 1.4, scaleX: 1.05, scaleY: 0.78, scaleZ: 1.2 },
    { x: -29, y: 0.5, z: 8, rotY: 2.2, scaleX: 1.25, scaleY: 0.9, scaleZ: 1.1 },
    { x: 29, y: 0.48, z: -12, rotY: 0.9, scaleX: 1.1, scaleY: 0.82, scaleZ: 0.95 },
    { x: -8, y: 0.38, z: -27, rotY: 1.9, scaleX: 0.95, scaleY: 0.74, scaleZ: 1.15 },
    { x: 18, y: 0.42, z: 32, rotY: 0.4, scaleX: 1.2, scaleY: 0.8, scaleZ: 1.0 },
  ];
  group.add(
    buildInstancedMesh(rockGeo, mossyRockMat, boulderPlacements, {
      castShadow: true,
      receiveShadow: true,
      name: 'countryside-boulders',
    }),
  );

  // Flat faceted stepping stones along village trails (castShadow = false for speed)
  const stepStoneGeo = trackGeo(createFacetedRockGeometry(0.62, 0, 33, 0.16));
  const stepPlacements: InstancedPlacement[] = [];
  for (let i = 0; i < 28; i += 1) {
    const seed = (i * 97 + 13) % 101;
    const alongX = i % 2 === 0;
    const t = -34 + (i * 2.5);
    const sx = alongX ? t : ((seed % 5) - 2) * 1.1;
    const sz = alongX ? ((seed % 5) - 2) * 1.1 : t;
    if (Math.hypot(sx, sz) < 7.5) continue;
    stepPlacements.push({
      x: sx,
      y: 0.03,
      z: sz,
      rotY: seed * 0.6,
      scaleX: 0.75 + (seed % 4) * 0.18,
      scaleY: 1,
      scaleZ: 0.7 + ((seed + 2) % 4) * 0.16,
    });
  }
  group.add(buildInstancedMesh(stepStoneGeo, stoneMat, stepPlacements, { receiveShadow: true }));

  // Fallen warm-bark logs nestled in meadow grass (Reference Image 1!)
  const logGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.32, 0.38, 3.2, 7)));
  logGeo.rotateZ(Math.PI / 2);
  const fallenLogMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9c5a28, roughness: 0.88, flatShading: true }),
  );
  const logPlacements: InstancedPlacement[] = [
    { x: -18, y: 0.28, z: -2, rotY: 0.65 },
    { x: 18, y: 0.28, z: -6, rotY: -0.85 },
    { x: -6, y: 0.28, z: 22, rotY: 0.35 },
  ];
  group.add(
    buildInstancedMesh(logGeo, fallenLogMat, logPlacements, {
      castShadow: true,
      receiveShadow: true,
    }),
  );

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

  // Multi-blade crossed low-poly grass tufts (3 InstancedMesh wind-phase sway groups)
  const grassGeo = trackGeo(createGrassTuftGeometry(0.62, 0.24));
  const grassMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6ba147, roughness: 0.88, flatShading: true }));
  const swayGroups: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D();
  const perGroup = 135;
  for (let g = 0; g < 3; g += 1) {
    const inst = new THREE.InstancedMesh(grassGeo, grassMat, perGroup);
    let placed = 0;
    let attempt = 0;
    while (placed < perGroup && attempt < 560) {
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

  // Stylized low-poly wildflower clusters (lavender, white, gold — Reference Image 1, Instanced)
  const wildflowerGeo = trackGeo(createWildflowerClusterGeometry());
  const wfColors: readonly number[] = [0x9c72e8, 0xf7f5ef, 0xf5cf45];
  for (let c = 0; c < wfColors.length; c += 1) {
    const wfMat = trackMat(
      new THREE.MeshStandardMaterial({ color: wfColors[c], roughness: 0.78, flatShading: true }),
    );
    const placements: InstancedPlacement[] = [];
    for (let i = 0; i < 42; i += 1) {
      const seed = (c * 313 + i * 83 + 19) % 997;
      const fx = ((seed * 41) % 84) - 42;
      const fz = ((seed * 67 + c * 29) % 84) - 42;
      if (Math.hypot(fx - 22, fz - 22) < 11.2) continue;
      if (Math.abs(fx) < 5.0 || Math.abs(fz) < 5.0) continue;
      if (Math.hypot(fx + 24, fz + 26) < 9.5) continue;
      if (Math.hypot(fx - 24, fz + 26) < 7.5) continue;
      const sc = 0.8 + (seed % 4) * 0.16;
      placements.push({ x: fx, y: 0, z: fz, rotY: seed * 0.7, scaleX: sc, scaleY: sc, scaleZ: sc });
    }
    group.add(buildInstancedMesh(wildflowerGeo, wfMat, placements));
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
    setReflectionsEnabled: (enabled: boolean): void => {
      pond.setReflectionsEnabled(enabled);
    },
    dispose: (): void => {
      pond.dispose();
      for (const s of pbrSets) s.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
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
  const textures: THREE.Texture[] = [];

  const trackGeo: TrackGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat: TrackMat = (m) => {
    materials.push(m);
    return m;
  };
  const trackTex = (t: THREE.Texture | null): THREE.Texture | undefined => {
    if (!t) {
      return undefined;
    }
    textures.push(t);
    return t;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  const snowPbr = createPbrTextureSet('snow', 16, 16);
  const snowCobblePbr = createPbrTextureSet('cobble', 8, 8);
  const icePbr = createPbrTextureSet('ice', 3, 3);
  const snowPbrSets: PbrTextureSet[] = [];
  for (const s of [snowPbr, snowCobblePbr, icePbr]) {
    if (s) snowPbrSets.push(s);
  }
  const snowTex = snowPbr?.map ?? trackTex(createStylizedSurfaceTexture('snow', 16, 16));
  const snowCapTex = trackTex(createStylizedSurfaceTexture('snow', 3, 3));
  const snowCobbleTex = snowCobblePbr?.map ?? trackTex(createStylizedSurfaceTexture('cobble', 8, 8));

  const trailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: snowCobbleTex ? 0x7b8999 : palette.roadColor,
      map: snowCobbleTex,
      roughnessMap: snowCobblePbr?.roughnessMap,
      aoMap: snowCobblePbr?.aoMap,
      aoMapIntensity: 0.6,
      bumpMap: snowCobblePbr?.bumpMap,
      bumpScale: 0.04,
      roughness: 0.82,
    }),
  );
  const stoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x7b8ea1, roughness: 0.84 }));
  const darkStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x56687a, roughness: 0.86 }));
  const logMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b472d, roughness: 0.82 }));
  const darkLogMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x452d1d, roughness: 0.86 }));
  const capMat = trackMat(
    applySnowIceSSS(
      new THREE.MeshStandardMaterial({
        color: snowCapTex ? 0xf5faff : 0xeaf2fa,
        map: snowCapTex,
        roughnessMap: snowPbr?.roughnessMap,
        bumpMap: snowPbr?.bumpMap,
        bumpScale: 0.025,
        roughness: 0.78,
      }),
      0xffdfd2,
    ),
  );
  const iceMat = trackMat(
    applySnowIceSSS(
      new THREE.MeshStandardMaterial({
        color: 0x9ed2f2,
        roughnessMap: icePbr?.roughnessMap,
        bumpMap: icePbr?.bumpMap,
        bumpScale: 0.02,
        roughness: 0.14,
        metalness: 0.35,
        envMapIntensity: 2.2,
      }),
      0x6cd8ff,
    ),
  );
  const crystalMat = trackMat(
    applySnowIceSSS(
      new THREE.MeshStandardMaterial({
        color: 0x8be2ff,
        emissive: 0x2f88b8,
        emissiveIntensity: 0.85,
        roughness: 0.14,
        metalness: 0.42,
      }),
      0x7de8ff,
    ),
  );
  const amberWinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffe2a8,
      emissive: 0xff9b36,
      emissiveIntensity: 2.2,
      roughness: 0.22,
    }),
  );
  const flameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xff8024,
      emissiveIntensity: 3.4,
      roughness: 0.25,
    }),
  );
  const bannerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb83735, roughness: 0.8 }));
  const carrotMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe87c24, roughness: 0.76 }));
  const coalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x242830, roughness: 0.82 }));
  const pineMat = trackMat(
    applyFoliageSSS(new THREE.MeshStandardMaterial({ color: 0x2d544c, roughness: 0.84 }), 0x6ca89e),
  );
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3b424d, metalness: 0.76, roughness: 0.34 }));

  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 150, 0.8, depth + 150)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xb5c9de, roughness: 0.9 })),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: snowTex ? 0xf4f9ff : palette.groundColor,
        map: snowTex,
        roughnessMap: snowPbr?.roughnessMap,
        aoMap: snowPbr?.aoMap,
        aoMapIntensity: 0.55,
        bumpMap: snowPbr?.bumpMap,
        bumpScale: 0.032,
        roughness: 0.84,
      }),
    ),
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

  // Mirrored frozen glacier planar reflection pond (SE) + frosted ice patches
  const frozenPond = createReflectivePond(22, 22, 8.2, 'snow', 0.28);
  group.add(frozenPond.group);

  const iceSpecs: Array<[number, number, number]> = [
    [-19, 12, 5.8],
    [12, -20, 5.6],
  ];
  for (const [ix, iz, r] of iceSpecs) {
    const patch = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(r, 32)), iceMat);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(ix, 0.03, iz);
    patch.receiveShadow = true;
    group.add(patch);
  }

  // Stone wall rim + boundary colliders
  addPerimeterWalls(group, physics, staticColliders, bounds, stoneMat, 0.9, trackGeo);

  // Towering faceted snow-capped alpine peaks ringing the mountain plateau under alpenglow sunset
  addLowPolyHorizonVista(group, 'snow', bounds, trackGeo, trackMat);

  // Climbable snow-capped alpine rock cliff ledges with walkable timber steps
  addTerracedPlatform(
    group,
    {
      x: -17.5,
      z: -7.5,
      width: 6.2,
      depth: 5.4,
      height: 1.75,
      rampSide: 'east',
      cliffMat: darkStoneMat,
      topMat: capMat,
      stepMat: darkLogMat,
      addCollider: (h, p) => staticColliders.push(physics.addStaticCuboid(h, p)),
    },
    trackGeo,
  );
  addTerracedPlatform(
    group,
    {
      x: 17.0,
      z: 10.0,
      width: 5.8,
      depth: 5.2,
      height: 1.65,
      rampSide: 'west',
      cliffMat: darkStoneMat,
      topMat: capMat,
      stepMat: darkLogMat,
      addCollider: (h, p) => staticColliders.push(physics.addStaticCuboid(h, p)),
    },
    trackGeo,
  );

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

  // Warm glowing campfires with faceted stone rings & smooth radial firelight gradients
  const flameGeo = trackGeo(toFlatFaceted(new THREE.OctahedronGeometry(0.48, 0)));
  const fireRockGeo = trackGeo(createFacetedRockGeometry(0.28, 0, 27, 0.72));
  const firePoolGeo = trackGeo(new THREE.PlaneGeometry(10.5, 10.5));
  firePoolGeo.rotateX(-Math.PI / 2);
  const firePoolMat = trackMat(createRadialLightPoolMaterial(0xff8f3d, 0.34));
  const campfireSpots: Array<[number, number]> = [
    [-7.5, -7.5], [7.5, 7.5], [-16, 4.5], [16, -9.5],
  ];
  const fireRingStones: InstancedPlacement[] = [];
  for (const [fx, fz] of campfireSpots) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.62, fz);
    group.add(flame);
    for (let s = 0; s < 8; s += 1) {
      const a = (s / 8) * Math.PI * 2;
      fireRingStones.push({
        x: fx + Math.cos(a) * 0.96,
        y: 0.16,
        z: fz + Math.sin(a) * 0.96,
        rotY: s * 0.9,
        scaleX: 0.9 + (s % 3) * 0.12,
        scaleY: 0.82,
        scaleZ: 0.95,
      });
    }
    const logA = new THREE.Mesh(
      trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.085, 0.095, 1.15, 6))),
      darkLogMat,
    );
    logA.rotation.z = Math.PI / 2;
    logA.position.set(fx, 0.25, fz);
    logA.rotation.y = 0.6;
    const logB = new THREE.Mesh(
      trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.085, 0.095, 1.15, 6))),
      darkLogMat,
    );
    logB.rotation.z = Math.PI / 2;
    logB.position.set(fx, 0.25, fz);
    logB.rotation.y = -0.6;
    const fp = new THREE.Mesh(firePoolGeo, firePoolMat);
    fp.position.set(fx, 0.04, fz);
    group.add(logA, logB, fp);
    staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 0.35, z: 0.85 }, { x: fx, y: 0.35, z: fz }));
  }
  group.add(buildInstancedMesh(fireRockGeo, darkStoneMat, fireRingStones, { receiveShadow: true }));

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

  // Dense multi-tiered jagged snow-laden pine groves (batched into 4 InstancedMeshes!)
  const pineTier1 = trackGeo(createJaggedPineTierGeometry(2.3, 3.3, 7, 17));
  const pineTier2 = trackGeo(createJaggedPineTierGeometry(1.75, 2.75, 7, 31));
  const pineTier3 = trackGeo(createJaggedPineTierGeometry(1.22, 2.15, 7, 47));
  const trunkGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.24, 0.38, 1.85, 6)));
  const pineSpots: Array<[number, number]> = [
    [-35, -10], [-36, 12], [-34, 28], [34, -18], [36, 12], [35, 30],
    [10, 34], [-22, 36], [-12, -35], [14, -35], [-34, -34], [34, -34],
  ];
  const spTrunk: InstancedPlacement[] = [];
  const sp1: InstancedPlacement[] = [];
  const sp2: InstancedPlacement[] = [];
  const sp3: InstancedPlacement[] = [];
  for (let i = 0; i < pineSpots.length; i += 1) {
    const [px, pz] = pineSpots[i];
    const s = 0.92 + (i % 3) * 0.12;
    const r = i * 1.1;
    spTrunk.push({ x: px, y: 0.92 * s, z: pz, rotY: r, scaleX: s, scaleY: s, scaleZ: s });
    sp1.push({ x: px, y: 2.55 * s, z: pz, rotY: r, scaleX: s, scaleY: s, scaleZ: s });
    sp2.push({ x: px, y: 4.18 * s, z: pz, rotY: r + 0.6, scaleX: s, scaleY: s, scaleZ: s });
    sp3.push({ x: px, y: 5.58 * s, z: pz, rotY: r + 1.2, scaleX: s, scaleY: s, scaleZ: s });
    staticColliders.push(physics.addStaticCuboid({ x: 0.65, y: 1.8, z: 0.65 }, { x: px, y: 1.8, z: pz }));
  }
  group.add(
    buildInstancedMesh(trunkGeo, darkLogMat, spTrunk, { castShadow: true }),
    buildInstancedMesh(pineTier1, pineMat, sp1, { castShadow: true, receiveShadow: true }),
    buildInstancedMesh(pineTier2, pineMat, sp2, { castShadow: true, receiveShadow: true }),
    buildInstancedMesh(pineTier3, capMat, sp3, { castShadow: true, receiveShadow: true }),
  );

  // Sculpted crystalline glacier boulders (jumpable cover, Instanced)
  const boulderGeo = trackGeo(createFacetedRockGeometry(1.18, 0, 19, 0.78));
  const boulderSpots: Array<[number, number]> = [
    [10, -10], [-10, 10], [26, -12], [-28, 8], [6, 26], [-8, -24],
  ];
  const snowBoulders: InstancedPlacement[] = [];
  for (let i = 0; i < boulderSpots.length; i += 1) {
    const [bx, bz] = boulderSpots[i];
    snowBoulders.push({ x: bx, y: 0.7, z: bz, rotY: i * 1.1 });
    staticColliders.push(physics.addStaticCuboid({ x: 0.9, y: 0.72, z: 0.9 }, { x: bx, y: 0.72, z: bz }));
  }
  group.add(
    buildInstancedMesh(boulderGeo, iceMat, snowBoulders, {
      castShadow: true,
      receiveShadow: true,
      name: 'snow-boulders',
    }),
  );

  // Sculpted organic snowdrift mounds softening ground transitions (castShadow = false)
  const driftGeo = trackGeo(createFacetedRockGeometry(2.6, 1, 53, 0.24));
  const driftSpots: InstancedPlacement[] = [
    { x: -16, y: 0.14, z: -29, rotY: 0.4, scaleX: 1.4, scaleY: 1, scaleZ: 0.9 },
    { x: 14, y: 0.14, z: -29, rotY: -0.6, scaleX: 1.3, scaleY: 1, scaleZ: 1.0 },
    { x: -31, y: 0.14, z: -18, rotY: 1.2, scaleX: 1.5, scaleY: 1, scaleZ: 0.85 },
    { x: 31, y: 0.14, z: 10, rotY: 2.1, scaleX: 1.35, scaleY: 1, scaleZ: 0.9 },
    { x: -30, y: 0.14, z: 18, rotY: 0.8, scaleX: 1.25, scaleY: 1, scaleZ: 1.0 },
    { x: 4, y: 0.14, z: 32, rotY: 0.3, scaleX: 1.6, scaleY: 1, scaleZ: 0.85 },
    { x: -18, y: 0.14, z: 36, rotY: -0.5, scaleX: 1.4, scaleY: 1, scaleZ: 0.95 },
    { x: 26, y: 0.14, z: -30, rotY: 1.5, scaleX: 1.3, scaleY: 1, scaleZ: 0.9 },
  ];
  group.add(buildInstancedMesh(driftGeo, capMat, driftSpots, { receiveShadow: true }));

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
      frozenPond.update(elapsedSeconds);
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
    setReflectionsEnabled: (enabled: boolean): void => {
      frozenPond.setReflectionsEnabled(enabled);
    },
    dispose: (): void => {
      frozenPond.dispose();
      for (const s of snowPbrSets) s.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
