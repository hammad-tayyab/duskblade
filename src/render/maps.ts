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
  freezeStaticTransforms,
  perturbGeometry,
  toFlatFaceted,
  type HorizonVistaHandle,
  type InstancedPlacement,
} from './lowpoly';
import {
  applyFoliageSSS,
  applySnowIceSSS,
  createPbrTextureSet,
  type PbrTextureSet,
} from './pbr-materials';
import type {
  QuaterniusAssetRegistry,
  QuaterniusModelId,
  TileGridPlacement,
  UniformInstancedPlacement,
} from './quaternius-assets';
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
  quaternius?: QuaterniusAssetRegistry | null,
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
      color: dirtTex ? 0xffffff : palette.roadColor,
      map: dirtTex,
      aoMap: dirtPbr?.aoMap,
      aoMapIntensity: 0.2,
      bumpMap: dirtPbr?.bumpMap,
      bumpScale: 0.025,
      roughness: 0.94,
    }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cobbleTex ? 0xffffff : palette.pavementColor,
      map: cobbleTex,
      aoMap: cobblePbr?.aoMap,
      aoMapIntensity: 0.22,
      bumpMap: cobblePbr?.bumpMap,
      bumpScale: 0.025,
      roughness: 0.92,
    }),
  );
  const plazaCobbleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: plazaCobbleTex ? 0xffffff : palette.pavementColor,
      map: plazaCobbleTex,
      aoMap: plazaCobblePbr?.aoMap,
      aoMapIntensity: 0.22,
      bumpMap: plazaCobblePbr?.bumpMap,
      bumpScale: 0.025,
      roughness: 0.92,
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
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x454950, metalness: 0.16, roughness: 0.84 }));
  const siloMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb6bec7, metalness: 0.18, roughness: 0.78 }));
  const winMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd9e8f4, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.82 }));
  const bulbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4efe2, emissive: 0xffe8b8, emissiveIntensity: 0.12, roughness: 0.88 }));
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
    trackMat(new THREE.MeshStandardMaterial({ color: 0x70a84c, roughness: 0.95 })),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  // Main playable green meadow (matte sunlit grass)
  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: grassTex ? 0xffffff : palette.groundColor,
        map: grassTex,
        aoMap: grassPbr?.aoMap,
        aoMapIntensity: 0.2,
        bumpMap: grassPbr?.bumpMap,
        bumpScale: 0.02,
        roughness: 0.94,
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

  // Real 3D Quaternius cobblestone courtyard & village loop tiles when registry is loaded
  if (quaternius) {
    const csSquareTiles: TileGridPlacement[] = [];
    const csStraightTiles: TileGridPlacement[] = [];
    const tints = [0xffffff, 0xf6f0e4, 0xefe7d8, 0xfaf5ec];
    let tIdx = 0;
    const nt = (): number => tints[tIdx++ % tints.length];

    // Central octagonal courtyard pavers
    for (let gx = -2; gx <= 2; gx += 1) {
      for (let gz = -2; gz <= 2; gz += 1) {
        if (Math.hypot(gx * 3.2, gz * 3.2) > 8.6) continue;
        csSquareTiles.push({
          x: gx * 3.2,
          y: 0.028,
          z: gz * 3.2,
          width: 3.16,
          depth: 3.16,
          height: 0.018,
          rotY: ((gx + gz + 8) % 4) * (Math.PI / 2),
          colorTint: nt(),
        });
      }
    }
    // Village stone loops (North z=-16, South z=16, West x=-28)
    for (let i = 0; i < 11; i += 1) {
      const mx = -26.5 + i * 5.3;
      csStraightTiles.push({
        x: mx,
        y: 0.022,
        z: -16,
        width: 3.4,
        depth: 5.3,
        height: 0.016,
        rotY: Math.PI / 2 + (i % 2) * Math.PI,
        colorTint: nt(),
      });
      if (i < 10) {
        csStraightTiles.push({
          x: -26.0 + i * 5.3,
          y: 0.022,
          z: 16,
          width: 3.4,
          depth: 5.3,
          height: 0.016,
          rotY: Math.PI / 2 + ((i + 1) % 2) * Math.PI,
          colorTint: nt(),
        });
      }
    }
    for (let i = 0; i < 7; i += 1) {
      csStraightTiles.push({
        x: -28,
        y: 0.022,
        z: -15.5 + i * 5.2,
        width: 3.4,
        depth: 5.2,
        height: 0.016,
        rotY: (i % 2) * Math.PI,
        colorTint: nt(),
      });
    }

    const ruralOverrides = { Stone_Light: 0xd5cbb8, Stone_Dark: 0xb6ab96 };
    const sqGrid = quaternius.instantiateInstancedGrid('q-path-square', csSquareTiles, {
      name: 'countryside-cobble-plaza',
      receiveShadow: true,
      materialColorOverrides: ruralOverrides,
    });
    if (sqGrid) {
      for (const m of sqGrid.materials) trackMat(m);
      group.add(sqGrid.group);
    }
    const stGrid = quaternius.instantiateInstancedGrid('q-path-straight', csStraightTiles, {
      name: 'countryside-cobble-loops',
      receiveShadow: true,
      materialColorOverrides: ruralOverrides,
    });
    if (stGrid) {
      for (const m of stGrid.materials) trackMat(m);
      group.add(stGrid.group);
    }
  }

  // Central Stone Wishing Well landmark (keep plaza open around it!)
  const qWell = quaternius?.instantiateStatic('q-well', { targetHeight: 3.2 });
  if (qWell) {
    qWell.position.set(4.5, 0.03, -4.5);
    qWell.rotation.y = -0.35;
    group.add(qWell);
  } else {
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
  }
  staticColliders.push(physics.addStaticCuboid({ x: 1.15, y: 0.55, z: 1.15 }, { x: 4.5, y: 0.55, z: -4.5 }));

  // Perimeter wooden fence curb + colliders (Quaternius wooden fences lining the border!)
  addPerimeterWalls(group, physics, staticColliders, bounds, woodMat, quaternius ? 0.35 : 0.85, trackGeo);
  if (quaternius) {
    const borderFences: UniformInstancedPlacement[] = [];
    const halfW = bounds.halfWidth - 0.6;
    const halfD = bounds.halfDepth - 0.6;
    for (let x = -halfW + 2; x <= halfW - 2; x += 4.2) {
      borderFences.push({ x, y: 0, z: -halfD, targetHeight: 1.25, rotY: 0 });
      borderFences.push({ x, y: 0, z: halfD, targetHeight: 1.25, rotY: Math.PI });
    }
    for (let z = -halfD + 2; z <= halfD - 2; z += 4.2) {
      borderFences.push({ x: -halfW, y: 0, z, targetHeight: 1.25, rotY: Math.PI / 2 });
      borderFences.push({ x: halfW, y: 0, z, targetHeight: 1.25, rotY: -Math.PI / 2 });
    }
    const fRes = quaternius.instantiateInstancedUniform('q-fence', borderFences, {
      name: 'countryside-perimeter-fences',
      castShadow: true,
      receiveShadow: true,
    });
    if (fRes) {
      for (const m of fRes.materials) trackMat(m);
      group.add(fRes.group);
    }
  }

  // Scenic sculpted low-poly hills, alpine mountains, forests & hilltop villages ringing the valley
  const vista: HorizonVistaHandle = addLowPolyHorizonVista(
    group,
    'countryside',
    bounds,
    trackGeo,
    trackMat,
    quaternius,
  );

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

  // Moored low-poly rowboat next to pier + floating lilypads
  const boat = new THREE.Group();
  boat.position.set(17.8, 0.1, 18.2);
  boat.rotation.y = 0.45;
  const qBoat = quaternius?.instantiateStatic('q-boat', { targetHeight: 1.05 });
  if (qBoat) {
    boat.add(qBoat);
  } else {
    const hull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.45, 3.0)), boatMat);
    const seat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.32, 0.1, 0.45)), darkWoodMat);
    seat.position.y = 0.26;
    boat.add(hull, seat);
  }
  group.add(boat);

  if (quaternius) {
    const lilySpots: UniformInstancedPlacement[] = [
      { x: 25.5, y: 0.08, z: 24.5, targetHeight: 0.18, rotY: 0.4, scaleXZ: 1.2 },
      { x: 26.8, y: 0.08, z: 22.8, targetHeight: 0.16, rotY: 1.7, scaleXZ: 1.0 },
      { x: 24.2, y: 0.08, z: 26.4, targetHeight: 0.2, rotY: 2.5, scaleXZ: 1.3 },
      { x: 18.6, y: 0.08, z: 25.2, targetHeight: 0.17, rotY: 0.9, scaleXZ: 1.1 },
      { x: 20.1, y: 0.08, z: 27.1, targetHeight: 0.19, rotY: 2.1, scaleXZ: 1.2 },
      { x: 27.2, y: 0.08, z: 19.6, targetHeight: 0.16, rotY: 3.0, scaleXZ: 1.0 },
    ];
    const lilyRes = quaternius.instantiateInstancedUniform('q-lilypad', lilySpots, {
      name: 'countryside-lilypads',
      receiveShadow: true,
    });
    if (lilyRes) {
      for (const m of lilyRes.materials) trackMat(m);
      group.add(lilyRes.group);
    }
  }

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

  // 1. Country Stable / Barn & Blacksmith Annex (NW)
  const qStable = quaternius?.instantiateStatic('q-stable', {
    fitFootprint: { maxWidth: 11.8, maxDepth: 9.0, maxHeight: 7.4 },
    materialColorOverrides: { RoofTiles: 0xa83c32 },
  });
  const qAnnex = quaternius?.instantiateStatic('q-blacksmith', {
    fitFootprint: { maxWidth: 5.4, maxDepth: 5.4, maxHeight: 7.2 },
  });
  if (qStable && qAnnex) {
    qStable.position.set(-24, 0, -26);
    qAnnex.position.set(-15.4, 0, -26);
    qAnnex.rotation.y = -Math.PI / 2;
    group.add(qStable, qAnnex);
  } else {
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
  }
  staticColliders.push(physics.addStaticCuboid({ x: 5.8, y: 3.2, z: 4.3 }, { x: -24, y: 3.2, z: -26 }));
  staticColliders.push(physics.addStaticCuboid({ x: 2.3, y: 5.3, z: 2.3 }, { x: -15.4, y: 5.3, z: -26 }));

  // Barn split-rail corral
  if (quaternius) {
    const corralFences: UniformInstancedPlacement[] = [
      { x: -31.0, y: 0, z: -21.0, targetHeight: 1.15, rotY: 0 },
      { x: -33.0, y: 0, z: -19.2, targetHeight: 1.15, rotY: Math.PI / 2 },
      { x: -33.0, y: 0, z: -16.2, targetHeight: 1.15, rotY: Math.PI / 2 },
    ];
    const cf = quaternius.instantiateInstancedUniform('q-fence', corralFences, {
      castShadow: true,
      receiveShadow: true,
    });
    if (cf) {
      for (const m of cf.materials) trackMat(m);
      group.add(cf.group);
    }
    staticColliders.push(physics.addStaticCuboid({ x: 2.0, y: 0.44, z: 0.16 }, { x: -31, y: 0.44, z: -21 }));
    staticColliders.push(physics.addStaticCuboid({ x: 0.16, y: 0.44, z: 3.0 }, { x: -33, y: 0.44, z: -18 }));
  } else {
    addSplitRailFence(group, physics, staticColliders, -33, -21, -29, -21, woodMat, trackGeo);
    addSplitRailFence(group, physics, staticColliders, -33, -21, -33, -15, woodMat, trackGeo);
  }

  // 2. Quaternius Stone Windmill with rotating sails (NE)
  let sailPivot: THREE.Object3D | null = null;
  let sailSpinAxis: 'y' | 'z' = 'z';
  const qMill = quaternius?.instantiateStatic('q-mill', { targetHeight: 12.6 });
  if (qMill) {
    qMill.position.set(24, 0, -26);
    qMill.rotation.y = -0.22;
    qMill.traverse((obj) => {
      if (obj.name === 'Mill_Blades') {
        sailPivot = obj;
        sailSpinAxis = 'y';
      }
    });
    group.add(qMill);
    for (const [bx, bz] of [[20.6, -22.2], [21.4, -22.0]]) {
      const b = quaternius?.instantiateStatic('q-barrel', { targetHeight: 0.95 });
      if (b) {
        b.position.set(bx, 0, bz);
        group.add(b);
      }
    }
  } else {
    const millBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.4, 3.6, 10.2, 8)), stoneMat);
    millBase.position.set(24, 5.1, -26);
    millBase.castShadow = true;
    const millCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.9, 2.6, 8)), roofDark);
    millCap.position.set(24, 11.4, -26);
    const millDoor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 2.2, 0.3)), darkWoodMat);
    millDoor.position.set(24, 1.1, -22.55);
    const millWin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 1.1, 0.3)), winMat);
    millWin.position.set(24, 6.0, -23.15);
    const fallbackPivot = new THREE.Group();
    fallbackPivot.position.set(24, 8.8, -22.6);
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
      arm.add(spar, blade);
      fallbackPivot.add(arm);
    }
    sailPivot = fallbackPivot;
    group.add(millBase, millCap, millDoor, millWin, fallbackPivot);
    addWoodenBarrel(group, 20.6, -22.2, woodMat, ironMat, trackGeo);
    addWoodenBarrel(group, 21.4, -22.0, woodMat, ironMat, trackGeo);
  }
  staticColliders.push(physics.addStaticCuboid({ x: 3.0, y: 5.1, z: 3.0 }, { x: 24, y: 5.1, z: -26 }));

  // 3. Three Cozy Medieval Timber Cottages & Inn
  if (quaternius) {
    const cottageSpecs: ReadonlyArray<{
      id: QuaterniusModelId;
      x: number;
      z: number;
      rotY: number;
      w: number;
      h: number;
      d: number;
    }> = [
      { id: 'q-house-m1', x: -24, z: 26, rotY: Math.PI, w: 8.6, h: 6.4, d: 6.6 },
      { id: 'q-house-m2', x: -36, z: -8, rotY: Math.PI / 2, w: 7.8, h: 6.0, d: 6.0 },
      { id: 'q-inn', x: 10, z: -35, rotY: 0, w: 8.4, h: 6.8, d: 6.4 },
    ];
    for (const c of cottageSpecs) {
      const obj = quaternius.instantiateStatic(c.id, {
        fitFootprint: { maxWidth: c.w, maxDepth: c.d, maxHeight: c.h },
      });
      if (obj) {
        obj.position.set(c.x, 0, c.z);
        obj.rotation.y = c.rotY;
        group.add(obj);
      }
      const isRotated = Math.abs(Math.sin(c.rotY)) > 0.7;
      staticColliders.push(
        physics.addStaticCuboid(
          { x: (isRotated ? c.d : c.w) / 2 + 0.15, y: 2.5, z: (isRotated ? c.w : c.d) / 2 + 0.15 },
          { x: c.x, y: 2.5, z: c.z },
        ),
      );
    }
  } else {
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
  }

  // 4. Village Farmstand Stall & Wooden Wagon
  const qFarmStand = quaternius?.instantiateStatic('q-market-stand-2', { targetHeight: 2.95 });
  if (qFarmStand && quaternius) {
    qFarmStand.position.set(-10.5, 0, -10.5);
    group.add(qFarmStand);
    const cr = quaternius.instantiateStatic('q-crate', { targetHeight: 0.78 });
    if (cr) {
      cr.position.set(-12.3, 0, -10.3);
      group.add(cr);
    }
    const bg = quaternius.instantiateStatic('q-bags', { targetHeight: 0.72 });
    if (bg) {
      bg.position.set(-8.6, 0, -10.4);
      group.add(bg);
    }
  } else {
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
  }
  staticColliders.push(physics.addStaticCuboid({ x: 1.9, y: 0.5, z: 0.75 }, { x: -10.5, y: 0.5, z: -10.5 }));

  // Wooden farm cart loaded with hay
  const qFarmCart = quaternius?.instantiateStatic('q-cart', { targetHeight: 1.85 });
  if (qFarmCart && quaternius) {
    qFarmCart.position.set(11.5, 0, 9.5);
    qFarmCart.rotation.y = -0.35;
    group.add(qFarmCart);
  } else {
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
  }
  staticColliders.push(physics.addStaticCuboid({ x: 1.3, y: 0.85, z: 1.85 }, { x: 11.5, y: 0.85, z: 9.5 }));

  // 5. Golden Wheat Field Plots, Pumpkin Patches & Sunflowers
  const plotSpecs: Array<[number, number, number, number]> = [
    [13, -10.5, 7.5, 4.8],
    [35, -10, 6.5, 8.0],
    [-12, 26, 7.5, 6.2],
  ];
  const wheatPlacements: UniformInstancedPlacement[] = [];
  for (const [px, pz, pw, pd] of plotSpecs) {
    const soil = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw, 0.12, pd)), soilMat);
    soil.position.set(px, 0.06, pz);
    soil.receiveShadow = true;
    group.add(soil);
    if (quaternius) {
      const cols = Math.max(3, Math.floor((pw - 0.8) / 1.15));
      const rows = Math.max(2, Math.floor((pd - 0.8) / 1.15));
      for (let c = 0; c < cols; c += 1) {
        for (let r = 0; r < rows; r += 1) {
          const wx = px - (pw - 1.2) / 2 + (cols > 1 ? (c / (cols - 1)) * (pw - 1.2) : 0);
          const wz = pz - (pd - 1.2) / 2 + (rows > 1 ? (r / (rows - 1)) * (pd - 1.2) : 0);
          wheatPlacements.push({
            x: wx,
            y: 0.1,
            z: wz,
            targetHeight: 1.42 + ((c * 7 + r * 11) % 4) * 0.1,
            scaleXZ: 1.38,
            rotY: (c * 1.1 + r * 0.7) % (Math.PI * 2),
          });
        }
      }
    } else {
      const crop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(pw - 0.5, 0.65, pd - 0.5)), wheatMat);
      crop.position.set(px, 0.36, pz);
      crop.castShadow = true;
      group.add(crop);
    }
  }
  if (quaternius && wheatPlacements.length > 0) {
    const wRes = quaternius.instantiateInstancedUniform('q-wheat', wheatPlacements, {
      name: 'countryside-wheat',
      castShadow: true,
      receiveShadow: true,
      materialColorOverrides: { Yellow: 0xe8be46 },
    });
    if (wRes) {
      for (const m of wRes.materials) trackMat(m);
      group.add(wRes.group);
    }
  }

  // Pumpkins scattered near barn & farmstand
  const pSpots: Array<[number, number]> = [
    [-19, -19.5], [-17.8, -19.2], [-20.2, -18.6],
    [-13.5, -10.5], [-14.2, -9.4], [-30, 21.5],
    [-9.5, -11.8], [-11.8, -12.0],
  ];
  if (quaternius) {
    const pkPlacements: UniformInstancedPlacement[] = pSpots.map(([px, pz], idx) => ({
      x: px,
      y: 0,
      z: pz,
      targetHeight: 0.68 + (idx % 3) * 0.1,
      rotY: idx * 1.15,
    }));
    const pkRes = quaternius.instantiateInstancedUniform('q-pumpkin', pkPlacements, {
      name: 'countryside-pumpkins',
      castShadow: true,
      receiveShadow: true,
    });
    if (pkRes) {
      for (const m of pkRes.materials) trackMat(m);
      group.add(pkRes.group);
    }
  } else {
    const pGeo = trackGeo(new THREE.DodecahedronGeometry(0.45, 0));
    for (const [px, pz] of pSpots) {
      const pk = new THREE.Mesh(pGeo, pumpkinMat);
      pk.position.set(px, 0.35, pz);
      pk.scale.set(1.15, 0.85, 1.15);
      pk.castShadow = true;
      group.add(pk);
    }
  }

  // 6. Quaternius Hay Bales across the meadow
  const haySpots: Array<[number, number, number]> = [
    [-10, 11.5, 0.9], [-12.2, 11.5, 0.9], [-11.1, 11.5, 2.0],
    [13, 21.5, 0.9],
    [-34, -22, 0.9], [-36.2, -22, 0.9],
    [34, 8, 0.9], [36.2, 8, 0.9],
  ];
  if (quaternius) {
    const qHaySpots: UniformInstancedPlacement[] = [];
    for (let i = 0; i < haySpots.length; i += 1) {
      const [hx, hz, hy] = haySpots[i];
      qHaySpots.push({
        x: hx,
        y: hy > 1.5 ? 1.05 : 0,
        z: hz,
        targetHeight: 1.18,
        rotY: (i % 3) * 0.32,
      });
      staticColliders.push(
        physics.addStaticCuboid({ x: 0.9, y: 0.58, z: 0.72 }, { x: hx, y: hy - 0.32, z: hz }),
      );
    }
    const hRes = quaternius.instantiateInstancedUniform('q-hay', qHaySpots, {
      name: 'countryside-q-hay',
      castShadow: true,
      receiveShadow: true,
    });
    if (hRes) {
      for (const m of hRes.materials) trackMat(m);
      group.add(hRes.group);
    }
  } else {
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
  }

  // 7. Cohesive Quaternius Deciduous, Autumn, Birch & Pine Groves (Instanced)
  const treeSpots: Array<[number, number, boolean]> = [
    [-38, 12, true], [-38, 26, true], [-38, -28, false],
    [36, -26, true], [38, -4, true], [38, 24, false],
    [14, 38, true], [-10, 38, false], [-22, -38, false], [26, -38, true],
    [-12, -36, false], [35, 36, false],
  ];
  const csPineSpots: Array<[number, number, number]> = [
    [-41, -18, 1.1], [-40, 2, 0.95], [-40, 35, 1.15],
    [40, -35, 1.1], [41, -14, 1.0], [40, 12, 1.05],
    [-4, -40, 0.95], [22, -40, 1.08], [-34, 40, 1.0], [32, 40, 1.12],
  ];

  if (quaternius) {
    const decBuckets: Record<string, UniformInstancedPlacement[]> = {
      'q-tree-common-1': [],
      'q-tree-common-2': [],
      'q-tree-birch-1': [],
      'q-tree-autumn-1': [],
    };
    const decOrder: QuaterniusModelId[] = ['q-tree-common-1', 'q-tree-common-2', 'q-tree-birch-1', 'q-tree-autumn-1'];
    for (let i = 0; i < treeSpots.length; i += 1) {
      const [tx, tz] = treeSpots[i];
      const sp = decOrder[i % decOrder.length];
      decBuckets[sp].push({
        x: tx,
        y: 0,
        z: tz,
        targetHeight: 6.4 + (i % 3) * 0.95,
        rotY: i * 1.17,
      });
      staticColliders.push(physics.addStaticCuboid({ x: 0.55, y: 1.6, z: 0.55 }, { x: tx, y: 1.6, z: tz }));
    }
    const pineBuckets: Record<string, UniformInstancedPlacement[]> = {
      'q-tree-pine-1': [],
      'q-tree-pine-2': [],
    };
    for (let i = 0; i < csPineSpots.length; i += 1) {
      const [px, pz, s] = csPineSpots[i];
      const sp = i % 2 === 0 ? 'q-tree-pine-1' : 'q-tree-pine-2';
      pineBuckets[sp].push({
        x: px,
        y: 0,
        z: pz,
        targetHeight: 7.4 * s,
        rotY: i * 0.95,
      });
    }
    for (const [id, list] of [...Object.entries(decBuckets), ...Object.entries(pineBuckets)]) {
      if (list.length === 0) continue;
      const res = quaternius.instantiateInstancedUniform(id as QuaterniusModelId, list, {
        name: `countryside-${id}`,
        castShadow: true,
        receiveShadow: true,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        group.add(res.group);
      }
    }
  } else {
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
      const targetList = hasApples ? lightCrownPlacements : i % 3 === 0 ? goldCrownPlacements : greenCrownPlacements;
      targetList.push({ x: tx, y: 4.15 * s, z: tz, rotY: yaw, scaleX: s, scaleY: s, scaleZ: s });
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
      group.add(buildInstancedMesh(crownSideGeo, leafGoldMat, goldCrownPlacements, { castShadow: true, receiveShadow: true }));
    }
    if (applePlacements.length > 0) {
      group.add(buildInstancedMesh(appleGeo, appleMat, applePlacements));
    }
    const csPineT1 = trackGeo(createJaggedPineTierGeometry(2.0, 3.1, 7, 13));
    const csPineT2 = trackGeo(createJaggedPineTierGeometry(1.5, 2.5, 7, 29));
    const csPineT3 = trackGeo(createJaggedPineTierGeometry(1.0, 1.9, 7, 41));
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
  }

  // Explorer Camp Clearing (Quaternius Canvas Tent + Bonfire)
  const campX = -15.5;
  const campZ = 10.5;
  const qTent = quaternius?.instantiateStatic('q-tent', { targetHeight: 2.45 });
  const qBonfire = quaternius?.instantiateStatic('q-bonfire', { targetHeight: 1.15 });
  if (qTent && qBonfire) {
    qTent.position.set(campX - 2.6, 0, campZ - 1.2);
    qTent.rotation.y = 0.52;
    qBonfire.position.set(campX, 0, campZ);
    group.add(qTent, qBonfire);
  } else {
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

    const campFlameMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf2a552,
        emissive: 0xd96e26,
        emissiveIntensity: 0.55,
        roughness: 0.78,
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
    group.add(campFlame);
  }
  staticColliders.push(
    physics.addStaticCuboid({ x: 1.5, y: 1.0, z: 1.5 }, { x: campX - 2.6, y: 1.0, z: campZ - 1.2 }),
  );

  // Mossy Boulders, Stepping Stones & Fallen Logs
  if (quaternius) {
    const qRock1: UniformInstancedPlacement[] = [
      { x: -16, y: 0, z: -13, targetHeight: 1.45, rotY: 0.5 },
      { x: -29, y: 0, z: 8, targetHeight: 1.65, rotY: 2.2 },
      { x: -8, y: 0, z: -27, targetHeight: 1.3, rotY: 1.9 },
    ];
    const qRock2: UniformInstancedPlacement[] = [
      { x: 16, y: 0, z: 14, targetHeight: 1.4, rotY: 1.4 },
      { x: 29, y: 0, z: -12, targetHeight: 1.5, rotY: 0.9 },
      { x: 18, y: 0, z: 32, targetHeight: 1.55, rotY: 0.4 },
    ];
    for (const [id, list] of [['q-rock-moss-1', qRock1], ['q-rock-moss-2', qRock2]] as const) {
      const rRes = quaternius.instantiateInstancedUniform(id, list, {
        castShadow: true,
        receiveShadow: true,
      });
      if (rRes) {
        for (const m of rRes.materials) trackMat(m);
        group.add(rRes.group);
      }
    }
    const qLogs: UniformInstancedPlacement[] = [
      { x: -18, y: 0, z: -2, targetHeight: 0.85, rotY: 0.65 },
      { x: 18, y: 0, z: -6, targetHeight: 0.85, rotY: -0.85 },
      { x: -6, y: 0, z: 22, targetHeight: 0.85, rotY: 0.35 },
    ];
    const logRes = quaternius.instantiateInstancedUniform('q-logs', qLogs, {
      castShadow: true,
      receiveShadow: true,
    });
    if (logRes) {
      for (const m of logRes.materials) trackMat(m);
      group.add(logRes.group);
    }
  } else {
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
    group.add(buildInstancedMesh(logGeo, fallenLogMat, logPlacements, { castShadow: true, receiveShadow: true }));
  }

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

  // Lantern posts lining the crossroads
  const lampSpots: Array<[number, number]> = [
    [-4.6, -8.5], [4.6, 8.5], [-16, -4.6], [16, -4.6],
    [-4.6, 20], [4.6, -20],
  ];
  if (quaternius?.has('q-streetlight-single')) {
    for (const [lx, lz] of lampSpots) {
      const lp = quaternius.instantiateStatic('q-streetlight-single', { targetHeight: 4.15 });
      if (lp) {
        lp.position.set(lx, 0, lz);
        lp.rotation.y = Math.abs(lx) < Math.abs(lz) ? (lx < 0 ? Math.PI / 2 : -Math.PI / 2) : lz < 0 ? 0 : Math.PI;
        group.add(lp);
      }
    }
  } else {
    const lampPoolGeo = trackGeo(new THREE.PlaneGeometry(8.4, 8.4));
    lampPoolGeo.rotateX(-Math.PI / 2);
    const lampPoolMat = trackMat(createRadialLightPoolMaterial(0xffbe68, 0.0));
    for (const [lx, lz] of lampSpots) {
      addWoodenLanternPost(group, lx, lz, darkWoodMat, bulbMat, ironMat, lampPoolGeo, lampPoolMat, trackGeo);
    }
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

  // Meadow wildflowers (Quaternius instanced flowers with procedural fallback)
  if (quaternius) {
    const qFlowers: UniformInstancedPlacement[] = [];
    for (let i = 0; i < 84; i += 1) {
      const seed = (i * 83 + 19) % 997;
      const fx = ((seed * 41) % 84) - 42;
      const fz = ((seed * 67 + i * 17) % 84) - 42;
      if (Math.hypot(fx - 22, fz - 22) < 11.2) continue;
      if (Math.abs(fx) < 5.0 || Math.abs(fz) < 5.0) continue;
      if (Math.hypot(fx + 24, fz + 26) < 9.5) continue;
      if (Math.hypot(fx - 24, fz + 26) < 7.5) continue;
      qFlowers.push({
        x: fx,
        y: 0,
        z: fz,
        targetHeight: 0.45 + (seed % 4) * 0.08,
        rotY: seed * 0.7,
      });
    }
    const flRes = quaternius.instantiateInstancedUniform('q-flowers', qFlowers, {
      name: 'countryside-q-flowers',
      receiveShadow: true,
    });
    if (flRes) {
      for (const m of flRes.materials) trackMat(m);
      group.add(flRes.group);
    }
  } else {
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
  }

  // 16 verified clear spawn points along crossroads, village loops, and open fields
  const spawnPoints: Array<[number, number]> = [
    [0, -24], [0, 24], [-22, 0], [22, 0],
    [0, -38], [0, 38], [-38, 0], [38, 0],
    [-16, -16], [16, -16], [-16, 16], [30, -14],
    [32, 0], [-28, 12], [0, -16], [0, 16],
  ];

  if (sailPivot) sailPivot.userData.dynamicTransform = true;
  boat.userData.dynamicTransform = true;
  for (const sg of swayGroups) sg.userData.dynamicTransform = true;
  freezeStaticTransforms(group);

  return {
    mapId: 'countryside',
    group,
    staticColliders,
    spawnPoints,
    update: (dt: number, elapsedSeconds: number, _playerPos: Vec3, reducedMotion: boolean): void => {
      pond.update(elapsedSeconds);
      vista.update(dt, elapsedSeconds, reducedMotion);
      if (!reducedMotion) {
        if (sailPivot) {
          if (sailSpinAxis === 'y') {
            sailPivot.rotateY(dt * 0.65);
          } else {
            sailPivot.rotation.z += dt * 0.65;
          }
        }
        boat.position.y = 0.1 + Math.sin(elapsedSeconds * 1.4) * 0.04;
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
  quaternius?: QuaterniusAssetRegistry | null,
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
        color: 0xb6e0f8,
        bumpMap: icePbr?.bumpMap,
        bumpScale: 0.015,
        roughness: 0.62,
        metalness: 0.04,
        envMapIntensity: 0.24,
      }),
      0x8cdfff,
    ),
  );
  const crystalMat = trackMat(
    applySnowIceSSS(
      new THREE.MeshStandardMaterial({
        color: 0x9cd8ee,
        emissive: 0x2f88b8,
        emissiveIntensity: 0.14,
        roughness: 0.72,
        metalness: 0.12,
      }),
      0x7de8ff,
    ),
  );
  const amberWinMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6dec8,
      emissive: 0xffc878,
      emissiveIntensity: 0.18,
      roughness: 0.84,
    }),
  );
  const flameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf2a552,
      emissive: 0xd96e26,
      emissiveIntensity: 0.55,
      roughness: 0.78,
    }),
  );
  const bannerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb83735, roughness: 0.86 }));
  const carrotMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe87c24, roughness: 0.84 }));
  const coalMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x242830, roughness: 0.88 }));
  const pineMat = trackMat(
    applyFoliageSSS(new THREE.MeshStandardMaterial({ color: 0x2d544c, roughness: 0.88 }), 0x6ca89e),
  );
  const ironMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x454a52, metalness: 0.16, roughness: 0.84 }));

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
        color: snowTex ? 0xffffff : palette.groundColor,
        map: snowTex,
        aoMap: snowPbr?.aoMap,
        aoMapIntensity: 0.18,
        bumpMap: snowPbr?.bumpMap,
        bumpScale: 0.02,
        roughness: 0.92,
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

  // Real 3D Quaternius alpine stone plaza & cross-trail flagstones
  if (quaternius) {
    const snowSquareTiles: TileGridPlacement[] = [];
    const snowStraightTiles: TileGridPlacement[] = [];
    const tints = [0xffffff, 0xf2f7fc, 0xe8eff7, 0xf8fbff];
    let sIdx = 0;
    const nt = (): number => tints[sIdx++ % tints.length];

    for (let gx = -2; gx <= 2; gx += 1) {
      for (let gz = -2; gz <= 2; gz += 1) {
        if (Math.hypot(gx * 3.0, gz * 3.0) > 7.4) continue;
        snowSquareTiles.push({
          x: gx * 3.0,
          y: 0.028,
          z: gz * 3.0,
          width: 2.96,
          depth: 2.96,
          height: 0.018,
          rotY: ((gx + gz + 8) % 4) * (Math.PI / 2),
          colorTint: nt(),
        });
      }
    }
    for (const seg of [
      [-37, -7.5],
      [7.5, 37],
    ] as const) {
      const len = (seg[1] - seg[0]) / 5;
      for (let i = 0; i < 5; i += 1) {
        const mid = seg[0] + (i + 0.5) * len;
        for (const side of [-1.7, 1.7]) {
          snowStraightTiles.push({
            x: side,
            y: 0.024,
            z: mid,
            width: 3.38,
            depth: len,
            height: 0.016,
            rotY: (i % 2) * Math.PI,
            colorTint: nt(),
          });
          snowStraightTiles.push({
            x: mid,
            y: 0.024,
            z: side,
            width: 3.38,
            depth: len,
            height: 0.016,
            rotY: Math.PI / 2 + (i % 2) * Math.PI,
            colorTint: nt(),
          });
        }
      }
    }
    const snowOverrides = { Stone_Light: 0xbac7d6, Stone_Dark: 0x8f9fb2 };
    const sqGrid = quaternius.instantiateInstancedGrid('q-path-square', snowSquareTiles, {
      name: 'snow-cobble-plaza',
      receiveShadow: true,
      materialColorOverrides: snowOverrides,
    });
    if (sqGrid) {
      for (const m of sqGrid.materials) trackMat(m);
      group.add(sqGrid.group);
    }
    const stGrid = quaternius.instantiateInstancedGrid('q-path-straight', snowStraightTiles, {
      name: 'snow-cobble-trails',
      receiveShadow: true,
      materialColorOverrides: snowOverrides,
    });
    if (stGrid) {
      for (const m of stGrid.materials) trackMat(m);
      group.add(stGrid.group);
    }
  }

  // Stone wall rim + boundary colliders
  addPerimeterWalls(group, physics, staticColliders, bounds, stoneMat, 0.9, trackGeo);

  // Towering snow-capped alpine peaks, snow-laden pine forests & mountain villages ringing the plateau
  const snowVista: HorizonVistaHandle = addLowPolyHorizonVista(
    group,
    'snow',
    bounds,
    trackGeo,
    trackMat,
    quaternius,
  );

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

  // 1-4. Nordic Timber Mountain Lodge, Cabins & Outpost (Quaternius snow-roofed medieval buildings)
  const snowRoofMat: Record<string, number> = {
    RoofTiles: 0xeef5fc,
    RoofTiles_Red: 0xeef5fc,
    Stone_Light: 0xc2d0de,
    Stone_Dark: 0x677a8e,
  };
  if (quaternius) {
    const cabinSpecs: ReadonlyArray<{
      id: QuaterniusModelId;
      x: number;
      z: number;
      rotY: number;
      w: number;
      h: number;
      d: number;
    }> = [
      { id: 'q-inn', x: -24, z: -24, rotY: 0, w: 11.2, h: 7.4, d: 8.4 },
      { id: 'q-house-m4', x: 24, z: -23, rotY: -Math.PI / 6, w: 7.8, h: 6.2, d: 6.2 },
      { id: 'q-house-m3', x: -24, z: 24, rotY: Math.PI, w: 8.2, h: 6.4, d: 6.4 },
      { id: 'q-blacksmith', x: -12, z: 33, rotY: Math.PI, w: 6.6, h: 5.4, d: 5.4 },
    ];
    for (const c of cabinSpecs) {
      const obj = quaternius.instantiateStatic(c.id, {
        fitFootprint: { maxWidth: c.w, maxDepth: c.d, maxHeight: c.h },
        materialColorOverrides: snowRoofMat,
      });
      if (obj) {
        obj.position.set(c.x, 0, c.z);
        obj.rotation.y = c.rotY;
        group.add(obj);
      }
      const isRotated = Math.abs(Math.sin(c.rotY)) > 0.7;
      staticColliders.push(
        physics.addStaticCuboid(
          { x: (isRotated ? c.d : c.w) / 2 + 0.2, y: 2.8, z: (isRotated ? c.w : c.d) / 2 + 0.2 },
          { x: c.x, y: 2.8, z: c.z },
        ),
      );
    }
  } else {
    addNordicCabin(
      group,
      physics,
      staticColliders,
      { x: -24, z: -24, rotY: 0, w: 11.2, h: 5.4, d: 8.2, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
      trackGeo,
    );
    addNordicCabin(
      group,
      physics,
      staticColliders,
      { x: 24, z: -23, rotY: -Math.PI / 6, w: 7.8, h: 4.2, d: 6.0, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
      trackGeo,
    );
    addNordicCabin(
      group,
      physics,
      staticColliders,
      { x: -24, z: 24, rotY: Math.PI, w: 8.2, h: 4.4, d: 6.2, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
      trackGeo,
    );
    addNordicCabin(
      group,
      physics,
      staticColliders,
      { x: -12, z: 33, rotY: Math.PI, w: 6.4, h: 3.6, d: 5.0, logMat, darkLogMat, snowCapMat: capMat, stoneMat: darkStoneMat, amberWinMat },
      trackGeo,
    );
  }

  // 5. Timber & Stone Watchtower with red outpost banner (East)
  const qTower = quaternius?.instantiateStatic('q-watchtower', {
    targetHeight: 11.5,
    materialColorOverrides: { LightWood: 0x764f30, Celing: 0xeef5fc },
  });
  if (qTower && quaternius) {
    qTower.position.set(32, 0, -4);
    qTower.rotation.y = -Math.PI / 2;
    group.add(qTower);
    const qBanner = quaternius.instantiateStatic('q-banner', {
      targetHeight: 3.6,
      materialColorOverrides: { LightWood: 0x6a452a, Banner: 0xb83634 },
    });
    if (qBanner) {
      qBanner.position.set(29.2, 0, -1.6);
      qBanner.rotation.y = -Math.PI / 4;
      group.add(qBanner);
    }
  } else {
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
  }
  staticColliders.push(physics.addStaticCuboid({ x: 2.6, y: 4.6, z: 2.6 }, { x: 32, y: 4.6, z: -4 }));

  // 6. Stone & Snow Alpine Archway Gate over North Road
  const qGate = quaternius?.instantiateStatic('q-wall-gate', {
    fitFootprint: { maxWidth: 11.6, maxDepth: 4.2, maxHeight: 7.4 },
    materialColorOverrides: { LightRock: 0xc2d0de, DarkRock: 0x6b7f94 },
  });
  if (qGate) {
    qGate.position.set(0, 0, -33);
    group.add(qGate);
  } else {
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
  }
  staticColliders.push(physics.addStaticCuboid({ x: 0.7, y: 3.2, z: 0.7 }, { x: -4.4, y: 3.2, z: -33 }));
  staticColliders.push(physics.addStaticCuboid({ x: 0.7, y: 3.2, z: 0.7 }, { x: 4.4, y: 3.2, z: -33 }));

  // 7. Glacier Crystal Formation & Ice Spires framing SE frozen pond
  if (quaternius) {
    const pondSpireRocks: UniformInstancedPlacement[] = [
      { x: 17.2, y: 0, z: 26.8, targetHeight: 3.8, rotY: 0.4 },
      { x: 26.8, y: 0, z: 17.2, targetHeight: 4.1, rotY: 1.9 },
      { x: 28.4, y: 0, z: 24.5, targetHeight: 3.2, rotY: 2.6 },
    ];
    const prRes = quaternius.instantiateInstancedUniform('q-rock-snow-2', pondSpireRocks, {
      name: 'snow-pond-spires',
      castShadow: true,
      receiveShadow: true,
    });
    if (prRes) {
      for (const m of prRes.materials) trackMat(m);
      group.add(prRes.group);
    }
    const pondCrystals: UniformInstancedPlacement[] = [
      { x: 18.2, y: 0.2, z: 26.0, targetHeight: 3.4, rotY: 0.5 },
      { x: 26.0, y: 0.2, z: 18.2, targetHeight: 3.6, rotY: 2.1 },
      { x: 27.6, y: 0.2, z: 24.8, targetHeight: 2.6, rotY: 1.2 },
    ];
    const pcRes = quaternius.instantiateInstancedUniform('q-crystal', pondCrystals, {
      name: 'snow-pond-crystals',
      castShadow: true,
      receiveShadow: true,
      materialColorOverrides: { Purple: 0x8be2ff },
      roughness: 0.72,
    });
    if (pcRes) {
      for (const m of pcRes.materials) trackMat(m);
      group.add(pcRes.group);
    }
  } else {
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
  }

  const crysSpots: Array<[number, number]> = [
    [14.5, 22.5], [29, 17], [15, -14], [-14, -14],
  ];
  if (quaternius) {
    const crysPlacements: UniformInstancedPlacement[] = [];
    for (let i = 0; i < crysSpots.length; i += 1) {
      const [cx, cz] = crysSpots[i];
      crysPlacements.push({ x: cx, y: 0, z: cz, targetHeight: 2.15, rotY: i * 1.1 });
      crysPlacements.push({ x: cx + 0.65, y: 0, z: cz + 0.4, targetHeight: 1.4, rotY: i * 1.7 + 0.5 });
    }
    const cRes = quaternius.instantiateInstancedUniform('q-crystal', crysPlacements, {
      name: 'snow-q-crystals',
      castShadow: true,
      receiveShadow: true,
      materialColorOverrides: { Purple: 0x7fd8fa },
      roughness: 0.72,
    });
    if (cRes) {
      for (const m of cRes.materials) trackMat(m);
      group.add(cRes.group);
    }
  } else {
    const crysGeo = trackGeo(new THREE.ConeGeometry(0.45, 2.0, 5));
    for (const [cx, cz] of crysSpots) {
      const c1 = new THREE.Mesh(crysGeo, crystalMat);
      c1.position.set(cx, 0.95, cz);
      c1.rotation.z = 0.18;
      const c2 = new THREE.Mesh(crysGeo, iceMat);
      c2.position.set(cx + 0.55, 0.7, cz + 0.35);
      c2.scale.setScalar(0.7);
      c2.rotation.z = -0.25;
      group.add(c1, c2);
    }
  }

  // 8. Expedition Supply Carts, Tents, Campfires, Snowmen & Lanterns
  const sledSpots: Array<[number, number, number]> = [
    [-12.5, -12.5, 0.5],
    [12, 10, -0.4],
  ];
  for (let i = 0; i < sledSpots.length; i += 1) {
    const [sx, sz, rot] = sledSpots[i];
    if (quaternius) {
      const prop = quaternius.instantiateStatic(i === 0 ? 'q-cart' : 'q-tent', {
        targetHeight: i === 0 ? 1.7 : 2.35,
      });
      if (prop) {
        prop.position.set(sx, 0, sz);
        prop.rotation.y = rot;
        group.add(prop);
      }
      const cr = quaternius.instantiateStatic(i === 0 ? 'q-crate' : 'q-barrel', { targetHeight: 0.85 });
      if (cr) {
        cr.position.set(sx + 1.45, 0, sz + 0.4);
        group.add(cr);
      }
    } else {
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
    }
    staticColliders.push(physics.addStaticCuboid({ x: 0.9, y: 0.55, z: 1.4 }, { x: sx, y: 0.55, z: sz }));
  }

  // Campfires (Quaternius bonfires, clean daytime matte)
  const campfireSpots: Array<[number, number]> = [
    [-7.5, -7.5], [7.5, 7.5], [-16, 4.5], [16, -9.5],
  ];
  if (quaternius) {
    for (let i = 0; i < campfireSpots.length; i += 1) {
      const [fx, fz] = campfireSpots[i];
      const bf = quaternius.instantiateStatic('q-bonfire', { targetHeight: 1.2 });
      if (bf) {
        bf.position.set(fx, 0, fz);
        bf.rotation.y = i * 0.9;
        group.add(bf);
      }
      staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 0.35, z: 0.85 }, { x: fx, y: 0.35, z: fz }));
    }
  } else {
    const flameGeo = trackGeo(toFlatFaceted(new THREE.OctahedronGeometry(0.48, 0)));
    const fireRockGeo = trackGeo(createFacetedRockGeometry(0.28, 0, 27, 0.72));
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
      staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 0.35, z: 0.85 }, { x: fx, y: 0.35, z: fz }));
    }
    group.add(buildInstancedMesh(fireRockGeo, darkStoneMat, fireRingStones, { receiveShadow: true }));
  }

  // Charming low-poly snowmen guarding cabins & trails
  addSnowman(group, -17.5, -18.5, 0.6, capMat, carrotMat, coalMat, bannerMat, trackGeo);
  addSnowman(group, 18, -17.5, -0.7, capMat, carrotMat, coalMat, bannerMat, trackGeo);
  addSnowman(group, -17.5, 22, 1.4, capMat, carrotMat, coalMat, bannerMat, trackGeo);

  // Nordic street lamps lining the crossroads
  const snowLampSpots: Array<[number, number]> = [
    [-4.8, -12], [4.8, 12], [-15, -4.8], [15, -4.8],
  ];
  if (quaternius?.has('q-streetlight-single')) {
    for (const [lx, lz] of snowLampSpots) {
      const lp = quaternius.instantiateStatic('q-streetlight-single', { targetHeight: 4.25 });
      if (lp) {
        lp.position.set(lx, 0, lz);
        lp.rotation.y = Math.abs(lx) < Math.abs(lz) ? (lx < 0 ? Math.PI / 2 : -Math.PI / 2) : lz < 0 ? 0 : Math.PI;
        group.add(lp);
      }
    }
  } else {
    const snowLampPoolGeo = trackGeo(new THREE.PlaneGeometry(8.4, 8.4));
    snowLampPoolGeo.rotateX(-Math.PI / 2);
    const snowLampPoolMat = trackMat(createRadialLightPoolMaterial(0xffb866, 0.0));
    for (const [lx, lz] of snowLampSpots) {
      addWoodenLanternPost(group, lx, lz, darkLogMat, amberWinMat, ironMat, snowLampPoolGeo, snowLampPoolMat, trackGeo);
    }
  }

  // Dense snow-laden Quaternius pine & birch groves (Instanced!)
  const pineSpots: Array<[number, number]> = [
    [-35, -10], [-36, 12], [-34, 28], [34, -18], [36, 12], [35, 30],
    [10, 34], [-22, 36], [-12, -35], [14, -35], [-34, -34], [34, -34],
  ];
  if (quaternius) {
    const sp1: UniformInstancedPlacement[] = [];
    const sp2: UniformInstancedPlacement[] = [];
    const sb1: UniformInstancedPlacement[] = [];
    const bushes: UniformInstancedPlacement[] = [];
    for (let i = 0; i < pineSpots.length; i += 1) {
      const [px, pz] = pineSpots[i];
      const h = 7.4 + (i % 3) * 1.1;
      const entry: UniformInstancedPlacement = { x: px, y: 0, z: pz, targetHeight: h, rotY: i * 1.1 };
      if (i % 4 === 2) {
        sb1.push(entry);
      } else if (i % 2 === 0) {
        sp1.push(entry);
      } else {
        sp2.push(entry);
      }
      bushes.push({
        x: px + (i % 2 === 0 ? 1.8 : -1.8),
        y: 0,
        z: pz + 1.4,
        targetHeight: 1.35 + (i % 3) * 0.25,
        rotY: i * 0.7,
      });
      staticColliders.push(physics.addStaticCuboid({ x: 0.65, y: 1.8, z: 0.65 }, { x: px, y: 1.8, z: pz }));
    }
    for (const [id, list] of [
      ['q-tree-pine-snow-1', sp1],
      ['q-tree-pine-snow-2', sp2],
      ['q-tree-birch-snow-1', sb1],
      ['q-bush-snow-1', bushes],
    ] as const) {
      if (list.length === 0) continue;
      const res = quaternius.instantiateInstancedUniform(id, list, {
        name: `snow-${id}`,
        castShadow: true,
        receiveShadow: true,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        group.add(res.group);
      }
    }
  } else {
    const pineTier1 = trackGeo(createJaggedPineTierGeometry(2.3, 3.3, 7, 17));
    const pineTier2 = trackGeo(createJaggedPineTierGeometry(1.75, 2.75, 7, 31));
    const pineTier3 = trackGeo(createJaggedPineTierGeometry(1.22, 2.15, 7, 47));
    const trunkGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.24, 0.38, 1.85, 6)));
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
  }

  // Snow-dusted glacier boulders (jumpable cover, Instanced Quaternius rocks)
  const boulderSpots: Array<[number, number]> = [
    [10, -10], [-10, 10], [26, -12], [-28, 8], [6, 26], [-8, -24],
  ];
  if (quaternius) {
    const r1: UniformInstancedPlacement[] = [];
    const r2: UniformInstancedPlacement[] = [];
    for (let i = 0; i < boulderSpots.length; i += 1) {
      const [bx, bz] = boulderSpots[i];
      const entry: UniformInstancedPlacement = { x: bx, y: 0, z: bz, targetHeight: 1.55 + (i % 2) * 0.25, rotY: i * 1.1 };
      if (i % 2 === 0) r1.push(entry);
      else r2.push(entry);
      staticColliders.push(physics.addStaticCuboid({ x: 0.9, y: 0.72, z: 0.9 }, { x: bx, y: 0.72, z: bz }));
    }
    for (const [id, list] of [['q-rock-snow-1', r1], ['q-rock-snow-2', r2]] as const) {
      const res = quaternius.instantiateInstancedUniform(id, list, {
        name: `snow-${id}`,
        castShadow: true,
        receiveShadow: true,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        group.add(res.group);
      }
    }
  } else {
    const boulderGeo = trackGeo(createFacetedRockGeometry(1.18, 0, 19, 0.78));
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
  }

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

  const spawnPoints: Array<[number, number]> = [
    [0, -24], [0, 24], [-22, 0], [22, 0],
    [0, -37], [0, 36], [-37, 0], [38, 6],
    [16, -15], [-16, -15], [-15, 16], [15, 12],
    [24, -10], [-28, -10], [0, -16], [0, 16],
  ];

  freezeStaticTransforms(group);

  return {
    mapId: 'snow',
    group,
    staticColliders,
    spawnPoints,
    update: (dt: number, elapsedSeconds: number, _playerPos: Vec3, reducedMotion: boolean): void => {
      frozenPond.update(elapsedSeconds);
      snowVista.update(dt, elapsedSeconds, reducedMotion);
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

export function buildSwampMap(
  physics: PhysicsWorld,
  bounds: ArenaBounds,
  quaternius?: QuaterniusAssetRegistry | null,
): MapBuildResult {
  const palette = MAP_PALETTES.swamp;
  const group = new THREE.Group();
  group.name = 'map-swamp';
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
    if (!t) return undefined;
    textures.push(t);
    return t;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  const grassPbr = createPbrTextureSet('grass', 20, 20);
  const woodPbr = createPbrTextureSet('wood', 10, 2);
  const cobblePbr = createPbrTextureSet('cobble', 8, 8);
  const pbrSets: PbrTextureSet[] = [];
  for (const s of [grassPbr, woodPbr, cobblePbr]) {
    if (s) pbrSets.push(s);
  }
  const grassTex = grassPbr?.map ?? trackTex(createStylizedSurfaceTexture('grass', 20, 20));
  const cobbleTex = cobblePbr?.map ?? trackTex(createStylizedSurfaceTexture('cobble', 8, 8));

  const boardwalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7a5c3f,
      map: woodPbr?.map,
      bumpMap: woodPbr?.bumpMap,
      bumpScale: 0.025,
      roughness: 0.92,
    }),
  );
  const darkTimberMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x453322, roughness: 0.92 }));
  const mossStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: cobbleTex ? 0x899884 : palette.pavementColor,
      map: cobbleTex,
      bumpMap: cobblePbr?.bumpMap,
      bumpScale: 0.024,
      roughness: 0.92,
    }),
  );
  const cliffStoneMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x525e50, roughness: 0.93, flatShading: true }));
  const peatMossMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: grassTex ? 0x628554 : palette.groundColor,
      map: grassTex,
      aoMap: grassPbr?.aoMap,
      aoMapIntensity: 0.24,
      bumpMap: grassPbr?.bumpMap,
      bumpScale: 0.022,
      roughness: 0.95,
    }),
  );
  const mudRimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c4c38, roughness: 0.96, flatShading: true }),
  );
  const shallowMarshMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e4a42,
      roughness: 0.56,
      metalness: 0.06,
      flatShading: true,
    }),
  );
  const algaeMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3f6e42, roughness: 0.9, flatShading: true }),
  );
  const mossTopMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4e7c3e, roughness: 0.9, flatShading: true }));

  // Outer flooded bayou & misty wetland apron (distinct from Countryside's bright green meadow)
  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 160, 0.8, depth + 160)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x26483e, roughness: 0.94 })),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  // Main playable flooded wetland floor: shallow dark emerald-teal bayou water across the entire basin!
  const ground = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width, 1, depth)), shallowMarshMat);
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  group.add(ground);
  staticColliders.push(
    physics.addStaticCuboid({ x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth }, { x: 0, y: -0.5, z: 0 }),
  );

  // Organic raised mossy peat-and-mud bayou islands batched into 2 InstancedMeshes (16 -> 2 draw calls!)
  const islandSpecs: ReadonlyArray<[number, number, number, number, number]> = [
    [0, 0, 14.5, 13.5, 0.25],       // Central Sunken Sanctuary Isle
    [-24, -24, 15.0, 13.2, 0.52],   // NW Flooded Keep Isle
    [17, -31, 13.5, 11.2, -0.35],   // NE Sunken Boneyard Crag Isle
    [-25, 21, 15.5, 14.2, -0.28],   // SW Witch's Hollow & Cypress Isle
    [16, 30, 14.0, 11.5, 0.44],     // SE Ruined Causeway Step Isle
    [-36, -2, 10.5, 12.0, 0.15],    // West Dead Cypress Bank
    [39, -22, 10.5, 10.0, -0.4],    // Far NE Stilt-Shack Bank
    [38, 15, 10.2, 11.0, 0.3],      // Far SE Stilt-Shack Bank
  ];
  const rimGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(1.06, 1.14, 0.032, 11)));
  const turfGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.98, 1.03, 0.044, 11)));
  const rimPlacements: InstancedPlacement[] = islandSpecs.map(([cx, cz, rx, rz, rot]) => ({
    x: cx, y: 0.016, z: cz, rotY: rot, scaleX: rx, scaleY: 1, scaleZ: rz,
  }));
  const turfPlacements: InstancedPlacement[] = islandSpecs.map(([cx, cz, rx, rz, rot]) => ({
    x: cx, y: 0.022, z: cz, rotY: rot + 0.14, scaleX: rx, scaleY: 1, scaleZ: rz,
  }));
  group.add(
    buildInstancedMesh(rimGeo, mudRimMat, rimPlacements, { receiveShadow: true, name: 'swamp-island-rims' }),
    buildInstancedMesh(turfGeo, peatMossMat, turfPlacements, { receiveShadow: true, name: 'swamp-island-turf' }),
  );

  // Scattered shallow moss & algae shoals floating in the bayou channels
  const algaeGeo = trackGeo(new THREE.CylinderGeometry(1.0, 1.05, 0.018, 7));
  const algaeSpots: InstancedPlacement[] = [
    { x: -11, y: 0.01, z: -15, rotY: 0.3, scaleX: 2.8, scaleZ: 1.9 },
    { x: 11, y: 0.01, z: -18, rotY: 1.1, scaleX: 3.1, scaleZ: 2.1 },
    { x: 15, y: 0.01, z: 9, rotY: 0.7, scaleX: 2.6, scaleZ: 2.0 },
    { x: -14, y: 0.01, z: 11, rotY: 1.8, scaleX: 2.9, scaleZ: 1.8 },
    { x: 2, y: 0.01, z: 21, rotY: 0.4, scaleX: 3.4, scaleZ: 2.2 },
    { x: -3, y: 0.01, z: -26, rotY: 1.4, scaleX: 3.0, scaleZ: 2.0 },
    { x: 24, y: 0.01, z: 20, rotY: 2.1, scaleX: 2.5, scaleZ: 1.7 },
    { x: -24, y: 0.01, z: -8, rotY: 0.9, scaleX: 2.7, scaleZ: 2.1 },
  ];
  group.add(buildInstancedMesh(algaeGeo, algaeMat, algaeSpots, { receiveShadow: true, name: 'swamp-algae-shoals' }));

  // Winding diagonal timber catwalks & East Bayou Stilt-Dock Pier (NO orthogonal + crossroads!)
  const pilingsSpots: InstancedPlacement[] = [];
  const addTimberWalkway = (x1: number, z1: number, x2: number, z2: number, walkW: number): void => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;

    const deck = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(walkW, 0.06, len)),
      boardwalkMat,
    );
    deck.position.set(cx, 0.052, cz);
    deck.rotation.y = angle;
    deck.receiveShadow = true;
    group.add(deck);

    // Side timber stringers & crooked dock pilings rising from the water
    const perpX = Math.cos(angle);
    const perpZ = -Math.sin(angle);
    const postCount = Math.max(2, Math.floor(len / 5.5));
    for (let i = 0; i <= postCount; i += 1) {
      const t = i / postCount;
      const px = x1 + dx * t;
      const pz = z1 + dz * t;
      for (const side of [-1, 1]) {
        pilingsSpots.push({
          x: px + perpX * side * (walkW * 0.5 + 0.16),
          y: 0.44 + ((i + (side > 0 ? 1 : 0)) % 3) * 0.08,
          z: pz + perpZ * side * (walkW * 0.5 + 0.16),
          rotZ: (side * 0.06) * ((i % 2) === 0 ? 1 : -1),
        });
      }
    }
  };

  // Diagonal Catwalk NW (Central Isle -> NW Flooded Keep)
  addTimberWalkway(-8, -8, -19, -19, 4.4);
  // Diagonal Catwalk SW (Central Isle -> SW Witch's Hollow)
  addTimberWalkway(-9, 7, -19, 16, 4.2);
  // Long East Bayou Stilt-Pier & T-Dock stretching straight over the shimmering emerald lagoon!
  addTimberWalkway(10, -2, 34, -5, 4.8);
  addTimberWalkway(29, -16, 27, 13, 4.2);
  // Short South-East plank bridge toward Sunken Causeway Step
  addTimberWalkway(7, 10, 12, 23, 3.8);
  // North-East stepping-stone causeway toward Boneyard Crag
  const stepStoneGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(1.35, 1.5, 0.07, 7)));
  const stepStones: InstancedPlacement[] = [
    { x: 6.5, y: 0.035, z: -12.5, rotY: 0.3 },
    { x: 9.2, y: 0.035, z: -16.8, rotY: 1.1 },
    { x: 11.8, y: 0.035, z: -21.0, rotY: 0.6 },
    { x: 13.5, y: 0.035, z: -25.2, rotY: 1.9 },
  ];
  group.add(buildInstancedMesh(stepStoneGeo, mossStoneMat, stepStones, { receiveShadow: true, name: 'swamp-step-stones' }));

  const railPostGeo = trackGeo(new THREE.CylinderGeometry(0.15, 0.19, 1.05, 6));
  group.add(
    buildInstancedMesh(railPostGeo, darkTimberMat, pilingsSpots, {
      castShadow: true,
      receiveShadow: true,
      name: 'swamp-dock-pilings',
    }),
  );

  // Real 3D Quaternius dark weathered basalt flagstones across the Central Sunken Ruin Ring
  if (quaternius) {
    const plazaTiles: TileGridPlacement[] = [];
    const tints = [0xffffff, 0xe8efe4, 0xdde5d8, 0xf2f6ee];
    let tIdx = 0;
    for (let gx = -3; gx <= 3; gx += 1) {
      for (let gz = -3; gz <= 3; gz += 1) {
        if (Math.hypot(gx * 3.1, gz * 3.1) > 10.6) continue;
        plazaTiles.push({
          x: gx * 3.1,
          y: 0.048,
          z: gz * 3.1,
          width: 3.04,
          depth: 3.04,
          height: 0.018,
          rotY: ((gx + gz + 12) % 4) * (Math.PI / 2),
          colorTint: tints[tIdx++ % tints.length],
        });
      }
    }
    const sqGrid = quaternius.instantiateInstancedGrid('q-path-square', plazaTiles, {
      name: 'swamp-sanctuary-basalt',
      receiveShadow: true,
      materialColorOverrides: { Stone_Light: 0x808e7c, Stone_Dark: 0x546252 },
    });
    if (sqGrid) {
      for (const m of sqGrid.materials) trackMat(m);
      group.add(sqGrid.group);
    }
  }

  // Ancient broken stone monolith circle batched into 1 InstancedMesh (6 -> 1 draw call!)
  const monolithSpecs: ReadonlyArray<[number, number, number, number, number]> = [
    [-11.8, -1.5, 3.4, 0.14, 0.08],
    [-4.5, -11.4, 2.8, -0.09, -0.06],
    [8.2, -9.2, 3.8, 0.12, -0.1],
    [11.2, 4.8, 2.5, -0.11, 0.07],
    [1.8, 11.6, 3.2, 0.08, 0.1],
    [-10.4, 6.4, 2.4, -0.14, -0.08],
  ];
  const monolithGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(0.42, 0.62, 1.0, 6)));
  const monolithSpots: InstancedPlacement[] = [];
  for (const [mx, mz, mh, tiltX, tiltZ] of monolithSpecs) {
    monolithSpots.push({ x: mx, y: mh * 0.5, z: mz, rotX: tiltX, rotY: mx * 0.4, rotZ: tiltZ, scaleY: mh });
    staticColliders.push(physics.addStaticCuboid({ x: 0.62, y: mh * 0.5, z: 0.62 }, { x: mx, y: mh * 0.5, z: mz }));
  }
  group.add(
    buildInstancedMesh(monolithGeo, cliffStoneMat, monolithSpots, {
      castShadow: true,
      receiveShadow: true,
      name: 'swamp-monoliths',
    }),
  );

  // 3 deep shimmering emerald bayou lagoons positioned asymmetrically (East Lagoon, SE Cove, SW Witch Bog)
  const ponds: Array<ReturnType<typeof createReflectivePond>> = [
    createReflectivePond(28, -14, 9.2, 'swamp', 0),
    createReflectivePond(31, 13, 7.2, 'swamp', 0),
    createReflectivePond(-26, 28, 8.2, 'swamp', 0),
  ];
  for (const p of ponds) {
    group.add(p.group);
  }

  const swampBoats: THREE.Object3D[] = [];
  if (quaternius) {
    // Abundant floating lilypads across both the deep lagoons AND the shallow flooded bayou channels!
    const lilySpots: UniformInstancedPlacement[] = [];
    for (const [px, pz, rad] of [[28, -14, 6.2], [31, 13, 4.8], [-26, 28, 5.5], [-2, -21, 5.0], [-14, 2, 4.5], [10, 17, 4.8], [-4, 23, 5.0]] as const) {
      for (let i = 0; i < 5; i += 1) {
        const a = i * 1.24 + (px * 0.13);
        const r = 1.6 + (i % 3) * (rad * 0.28);
        lilySpots.push({
          x: px + Math.cos(a) * r,
          y: 0.06,
          z: pz + Math.sin(a) * r,
          targetHeight: 0.19,
          rotY: a * 1.7,
          scaleXZ: 1.2,
        });
      }
    }
    const lRes = quaternius.instantiateInstancedUniform('q-lilypad', lilySpots, {
      name: 'swamp-lilypads',
      receiveShadow: true,
    });
    if (lRes) {
      for (const m of lRes.materials) trackMat(m);
      group.add(lRes.group);
    }

    // Moored weathered wooden skiffs bobbing beside the East Bayou Pier & SW Bog
    for (const [bx, bz, rot] of [[23.2, -9.8, 0.35], [22.8, 8.4, -0.45], [-21.5, 22.8, 1.1]] as const) {
      const b = quaternius.instantiateStatic('q-boat', { targetHeight: 1.04 });
      if (b) {
        b.position.set(bx, 0.08, bz);
        b.rotation.y = rot;
        b.userData.dynamicTransform = true;
        group.add(b);
        swampBoats.push(b);
      }
    }
  }

  // Perimeter low mossy slate marsh boundary wall + colliders
  addPerimeterWalls(group, physics, staticColliders, bounds, cliffStoneMat, 0.9, trackGeo);

  // Lush misty-green Swamp horizon vista (weeping willows, dead cypress, alpine crags & ruined watchtowers)
  const swampVista: HorizonVistaHandle = addLowPolyHorizonVista(
    group,
    'swamp',
    bounds,
    trackGeo,
    trackMat,
    quaternius,
  );

  // 2 Asymmetric Elevated Swamp Overlooks (NE Boneyard Crag + SE Sunken Ruin Steps)
  addTerracedPlatform(
    group,
    {
      x: 17.5,
      z: -33.0,
      width: 6.4,
      depth: 5.2,
      height: 1.85,
      rampSide: 'south',
      cliffMat: cliffStoneMat,
      topMat: mossTopMat,
      stepMat: darkTimberMat,
      addCollider: (h, p) => staticColliders.push(physics.addStaticCuboid(h, p)),
    },
    trackGeo,
  );
  addTerracedPlatform(
    group,
    {
      x: 16.0,
      z: 31.5,
      width: 5.6,
      depth: 5.2,
      height: 1.55,
      rampSide: 'west',
      cliffMat: cliffStoneMat,
      topMat: mossTopMat,
      stepMat: darkTimberMat,
      addCollider: (h, p) => staticColliders.push(physics.addStaticCuboid(h, p)),
    },
    trackGeo,
  );

  // 7 Ancient Boss Revival Shrines distributed across distinct Swamp landmarks (all 7 revived bosses spawn here!)
  const bossShrines: Array<[number, number]> = [
    [-21, -21], // NW Flooded Keep Arch
    [13, -25],  // NE Boneyard Crag Foot
    [25, -4],   // East Bayou Stilt-Pier
    [21, 22],   // SE Lagoon Cove
    [-2, 31],   // South Bayou Shoal
    [-23, 15],  // SW Witch's Hollow
    [-31, -4],  // West Dead Cypress Bank
  ];
  const daisGeo = trackGeo(toFlatFaceted(new THREE.CylinderGeometry(2.5, 2.9, 0.14, 8)));
  const daisSpots: InstancedPlacement[] = bossShrines.map(([sx, sz], idx) => ({
    x: sx,
    y: 0.07,
    z: sz,
    rotY: idx * 0.45,
  }));
  group.add(buildInstancedMesh(daisGeo, mossStoneMat, daisSpots, { receiveShadow: true }));

  if (quaternius) {
    const torchSpots: UniformInstancedPlacement[] = [];
    const skullSpots: UniformInstancedPlacement[] = [];
    for (let i = 0; i < bossShrines.length; i += 1) {
      const [sx, sz] = bossShrines[i];
      const ang = Math.atan2(-sx, -sz);
      torchSpots.push({
        x: sx + Math.cos(ang) * 2.4,
        y: 0,
        z: sz - Math.sin(ang) * 2.4,
        targetHeight: 2.35,
        rotY: ang,
      });
      skullSpots.push({
        x: sx - Math.cos(ang) * 2.1,
        y: 0.06,
        z: sz + Math.sin(ang) * 2.1,
        targetHeight: 0.58,
        rotY: ang,
      });
    }
    const tRes = quaternius.instantiateInstancedUniform('q-torch-fire', torchSpots, {
      name: 'swamp-shrine-torches',
      castShadow: true,
      receiveShadow: true,
    });
    if (tRes) {
      for (const m of tRes.materials) trackMat(m);
      group.add(tRes.group);
    }
    const skRes = quaternius.instantiateInstancedUniform('q-skull', skullSpots, {
      name: 'swamp-shrine-skulls',
      castShadow: false,
      receiveShadow: true,
    });
    if (skRes) {
      for (const m of skRes.materials) trackMat(m);
      group.add(skRes.group);
    }
  }

  // Distinct Swamp Architecture: Angled Flooded Keep Gate, Mossy Watchtower, Bayou Stilt Shacks & Witch's Hut
  const swampRoofOverrides: Record<string, number> = {
    RoofTiles: 0x456338,
    RoofTiles_Red: 0x4a693c,
    Stone_Light: 0x869682,
    Stone_Dark: 0x4d5b4a,
  };
  if (quaternius) {
    // Angled Flooded Keep Ruined Gatehouse on the NW Isle
    const nwGate = quaternius.instantiateStatic('q-wall-gate', {
      fitFootprint: { maxWidth: 11.4, maxDepth: 4.2, maxHeight: 7.6 },
      materialColorOverrides: { LightRock: 0x859480, DarkRock: 0x4c5a49 },
    });
    if (nwGate) {
      nwGate.position.set(-28, 0, -29);
      nwGate.rotation.y = 0.72;
      group.add(nwGate);
    }
    staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 3.2, z: 0.85 }, { x: -31.2, y: 3.2, z: -26.2 }));
    staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 3.2, z: 0.85 }, { x: -24.8, y: 3.2, z: -31.8 }));

    // Dark-timber mossy Watchtower flanking the NW Flooded Keep
    const watchtower = quaternius.instantiateStatic('q-watchtower', {
      targetHeight: 11.8,
      materialColorOverrides: { LightWood: 0x4e3c2a, Celing: 0x46633a },
    });
    if (watchtower) {
      watchtower.position.set(-37, 0, -17);
      watchtower.rotation.y = 1.1;
      group.add(watchtower);
    }
    staticColliders.push(physics.addStaticCuboid({ x: 2.5, y: 4.5, z: 2.5 }, { x: -37, y: 4.5, z: -17 }));

    // Bayou Fisherman Stilt-Shacks on the East Lagoon Banks & Witch Cabin in SW Cypress Grove
    const hutSpecs: ReadonlyArray<{
      id: QuaterniusModelId;
      x: number;
      z: number;
      rotY: number;
      w: number;
      h: number;
      d: number;
    }> = [
      { id: 'q-house-m3', x: 40, z: -23, rotY: -1.15, w: 7.8, h: 6.0, d: 6.2 },
      { id: 'q-house-m4', x: 39, z: 16, rotY: -2.05, w: 7.6, h: 5.8, d: 6.0 },
      { id: 'q-blacksmith', x: -37, z: 34, rotY: 2.42, w: 7.2, h: 5.8, d: 5.8 },
    ];
    for (const h of hutSpecs) {
      const obj = quaternius.instantiateStatic(h.id, {
        fitFootprint: { maxWidth: h.w, maxDepth: h.d, maxHeight: h.h },
        materialColorOverrides: swampRoofOverrides,
      });
      if (obj) {
        obj.position.set(h.x, 0.04, h.z);
        obj.rotation.y = h.rotY;
        group.add(obj);
      }
      staticColliders.push(
        physics.addStaticCuboid({ x: h.w / 2, y: 2.8, z: h.d / 2 }, { x: h.x, y: 2.8, z: h.z }),
      );
    }

    // Dockside supply barrels, crates & flickering ritual bonfires batched via InstancedMesh
    const barrelRes = quaternius.instantiateInstancedUniform(
      'q-barrel',
      [
        { x: 25.5, y: 0.08, z: -7.2, targetHeight: 0.95, rotY: 0.2 },
        { x: 32.5, y: 0.08, z: -3.2, targetHeight: 0.95, rotY: 1.1 },
      ],
      { name: 'swamp-dock-barrels', castShadow: true, receiveShadow: true },
    );
    if (barrelRes) {
      for (const m of barrelRes.materials) trackMat(m);
      group.add(barrelRes.group);
    }
    const crateRes = quaternius.instantiateInstancedUniform(
      'q-crate',
      [
        { x: 26.8, y: 0.08, z: -7.4, targetHeight: 0.9, rotY: 0.6 },
        { x: 29.8, y: 0.08, z: 8.8, targetHeight: 0.92, rotY: -0.4 },
      ],
      { name: 'swamp-dock-crates', castShadow: true, receiveShadow: true },
    );
    if (crateRes) {
      for (const m of crateRes.materials) trackMat(m);
      group.add(crateRes.group);
    }
    const bonfireCoords: ReadonlyArray<[number, number]> = [[-9, -3], [9, 3], [-25, 19], [-21, -28]];
    const bfRes = quaternius.instantiateInstancedUniform(
      'q-bonfire',
      bonfireCoords.map(([fx, fz], idx) => ({ x: fx, y: 0.04, z: fz, targetHeight: 1.18, rotY: idx * 0.9 })),
      { name: 'swamp-bonfires', castShadow: true, receiveShadow: true },
    );
    if (bfRes) {
      for (const m of bfRes.materials) trackMat(m);
      group.add(bfRes.group);
    }
    for (const [fx, fz] of bonfireCoords) {
      staticColliders.push(physics.addStaticCuboid({ x: 0.78, y: 0.35, z: 0.78 }, { x: fx, y: 0.35, z: fz }));
    }

    // Dense Asymmetric Weeping Willows, Dead Willows & Skeletal Dead Cypress ringing the Bayou!
    const treeSpots: Array<[number, number]> = [
      [-42, -32], [-43, -8], [-42, 10], [-43, 24], [-32, 40], [-14, 42],
      [-2, 43], [12, 43], [28, 42], [43, 30], [43, 4], [43, -10],
      [42, -36], [28, -42], [8, -43], [-8, -42], [-22, -42],
      [-34, 18], [-17, 32], [-31, 6], [2, -34], [35, -32], [29, 28], [-14, -34],
    ];
    const w1: UniformInstancedPlacement[] = [];
    const w2: UniformInstancedPlacement[] = [];
    const wd1: UniformInstancedPlacement[] = [];
    const wd2: UniformInstancedPlacement[] = [];
    const td1: UniformInstancedPlacement[] = [];
    for (let i = 0; i < treeSpots.length; i += 1) {
      const [tx, tz] = treeSpots[i];
      const entry: UniformInstancedPlacement = {
        x: tx,
        y: 0,
        z: tz,
        targetHeight: 7.6 + (i % 4) * 1.25,
        rotY: i * 1.37,
      };
      const mod = i % 5;
      if (mod === 0) w1.push(entry);
      else if (mod === 1) w2.push(entry);
      else if (mod === 2) wd1.push(entry);
      else if (mod === 3) wd2.push(entry);
      else td1.push(entry);
      staticColliders.push(physics.addStaticCuboid({ x: 0.65, y: 1.8, z: 0.65 }, { x: tx, y: 1.8, z: tz }));
    }
    for (const [id, list] of [
      ['q-willow-1', w1],
      ['q-willow-2', w2],
      ['q-willow-dead-1', wd1],
      ['q-willow-dead-2', wd2],
      ['q-tree-dead-1', td1],
    ] as const) {
      if (list.length === 0) continue;
      const res = quaternius.instantiateInstancedUniform(id, list, {
        name: `swamp-${id}`,
        castShadow: true,
        receiveShadow: true,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        group.add(res.group);
      }
    }

    // Cypress stumps rising out of the shallow water channels, hollow moss logs, mossy boulders & lush marsh ferns
    const stumps: UniformInstancedPlacement[] = [
      { x: -13, y: 0, z: -16, targetHeight: 1.15, rotY: 0.4 },
      { x: 16, y: 0, z: -16, targetHeight: 1.08, rotY: 1.6 },
      { x: -15, y: 0, z: 12, targetHeight: 1.2, rotY: 2.3 },
      { x: 15, y: 0, z: 13, targetHeight: 1.05, rotY: 0.9 },
      { x: -24, y: 0, z: -7, targetHeight: 1.22, rotY: 1.1 },
      { x: 18, y: 0, z: 4, targetHeight: 1.12, rotY: 2.8 },
      { x: -2, y: 0, z: -22, targetHeight: 1.18, rotY: 0.7 },
      { x: 4, y: 0, z: 22, targetHeight: 1.1, rotY: 2.0 },
      { x: -10, y: 0, z: 27, targetHeight: 1.25, rotY: 1.5 },
      { x: 24, y: 0, z: -26, targetHeight: 1.15, rotY: 0.3 },
    ];
    const logs: UniformInstancedPlacement[] = [
      { x: -17, y: 0.03, z: -28, targetHeight: 0.88, rotY: 0.6 },
      { x: -18, y: 0.03, z: 24, targetHeight: 0.88, rotY: -0.7 },
      { x: -30, y: 0.03, z: 11, targetHeight: 0.86, rotY: 1.2 },
      { x: 22, y: 0.03, z: 33, targetHeight: 0.86, rotY: -1.1 },
      { x: 7, y: 0.03, z: -31, targetHeight: 0.85, rotY: 0.3 },
      { x: -33, y: 0.03, z: -9, targetHeight: 0.88, rotY: 1.8 },
    ];
    const mossRocks: UniformInstancedPlacement[] = [
      { x: -15, y: 0.02, z: -12, targetHeight: 1.45, rotY: 0.5 },
      { x: 10, y: 0.02, z: -29, targetHeight: 1.65, rotY: 1.4 },
      { x: -34, y: 0.02, z: -26, targetHeight: 1.8, rotY: 2.2 },
      { x: 25, y: 0.02, z: 29, targetHeight: 1.6, rotY: 0.8 },
      { x: -12, y: 0.02, z: 35, targetHeight: 1.7, rotY: 1.9 },
      { x: 34, y: 0.02, z: -28, targetHeight: 1.55, rotY: 2.6 },
    ];
    const ferns1: UniformInstancedPlacement[] = [];
    const ferns2: UniformInstancedPlacement[] = [];
    const islandCenters: ReadonlyArray<[number, number, number]> = [
      [0, 0, 12.2],
      [-24, -24, 12.5],
      [17, -31, 10.5],
      [-25, 21, 13.0],
      [16, 30, 10.5],
      [-36, -2, 9.5],
    ];
    for (let i = 0; i < 84; i += 1) {
      const [icx, icz, ir] = islandCenters[i % islandCenters.length];
      const seed = (i * 97 + 23) % 997;
      const ang = seed * 0.63 + i * 0.9;
      const rad = 3.4 + ((seed % 100) / 100) * (ir - 3.6);
      const fx = icx + Math.cos(ang) * rad;
      const fz = icz + Math.sin(ang) * rad;
      if (Math.hypot(fx, fz) < 10.4) continue;
      if (
        Math.hypot(fx - 28, fz + 14) < 9.5 ||
        Math.hypot(fx - 31, fz - 13) < 7.6 ||
        Math.hypot(fx + 26, fz - 28) < 8.5
      ) {
        continue;
      }
      const entry: UniformInstancedPlacement = {
        x: fx,
        y: 0.03,
        z: fz,
        targetHeight: 0.72 + (seed % 4) * 0.14,
        rotY: seed * 0.73,
      };
      if (i % 2 === 0) ferns1.push(entry);
      else ferns2.push(entry);
    }

    for (const [id, list, cast] of [
      ['q-stump-moss', stumps, true],
      ['q-log-moss', logs, true],
      ['q-rock-moss-1', mossRocks, true],
      ['q-swamp-fern-1', ferns1, false],
      ['q-swamp-fern-2', ferns2, false],
    ] as const) {
      if (list.length === 0) continue;
      const res = quaternius.instantiateInstancedUniform(id, list, {
        name: `swamp-${id}`,
        castShadow: cast,
        receiveShadow: true,
      });
      if (res) {
        for (const m of res.materials) trackMat(m);
        group.add(res.group);
      }
    }
  }

  // First 7 spawn points are the exact 7 Boss Revival Shrines; remaining points serve minions/crates
  const spawnPoints: Array<[number, number]> = [
    ...bossShrines,
    [0, -24],
    [16, 12],
    [-16, -12],
    [10, -14],
    [-14, 14],
  ];

  freezeStaticTransforms(group);

  return {
    mapId: 'swamp',
    group,
    staticColliders,
    spawnPoints,
    update: (dt: number, elapsedSeconds: number, _playerPos: Vec3, reducedMotion: boolean): void => {
      for (const p of ponds) p.update(elapsedSeconds);
      swampVista.update(dt, elapsedSeconds, reducedMotion);
      if (!reducedMotion) {
        for (let i = 0; i < swampBoats.length; i += 1) {
          swampBoats[i].position.y = 0.08 + Math.sin(elapsedSeconds * 1.3 + i * 1.8) * 0.035;
        }
      }
    },
    setReflectionsEnabled: (enabled: boolean): void => {
      for (const p of ponds) p.setReflectionsEnabled(enabled);
    },
    dispose: (): void => {
      for (const p of ponds) p.dispose();
      for (const s of pbrSets) s.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
