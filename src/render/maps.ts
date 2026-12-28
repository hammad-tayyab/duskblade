import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { ArenaBounds, MapId } from '../data';
import type { PhysicsWorld, Vec3 } from '../systems/physics';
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

function addPerimeterWalls(
  group: THREE.Group,
  physics: PhysicsWorld,
  staticColliders: RAPIER.Collider[],
  bounds: ArenaBounds,
  wallMat: THREE.Material,
  wallHeight: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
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

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  // Far outer meadow apron fading into bright midday horizon
  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 140, 0.8, depth + 140)),
    trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4f7836, roughness: 0.95, flatShading: true }),
    ),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  // Main playable green meadow
  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: palette.groundColor,
        roughness: 0.92,
        flatShading: true,
      }),
    ),
  );
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  group.add(ground);
  staticColliders.push(
    physics.addStaticCuboid(
      { x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth },
      { x: 0, y: -0.5, z: 0 },
    ),
  );

  // Warm dirt cross-roads and stone courtyard
  const dirtMat = trackMat(
    new THREE.MeshStandardMaterial({ color: palette.roadColor, roughness: 0.94, flatShading: true }),
  );
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: palette.pavementColor, roughness: 0.9, flatShading: true }),
  );
  const roadNS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.5, 0.03, depth - 0.5)), dirtMat);
  roadNS.position.y = 0.015;
  roadNS.receiveShadow = true;
  const roadEW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.5, 0.03, 6.5)), dirtMat);
  roadEW.position.y = 0.016;
  roadEW.receiveShadow = true;
  const courtyard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(16, 0.04, 16)), stoneMat);
  courtyard.position.set(0, 0.02, 0);
  courtyard.receiveShadow = true;
  group.add(roadNS, roadEW, courtyard);

  // Perimeter wooden fence curb + colliders
  const fenceMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7d5736, roughness: 0.88, flatShading: true }),
  );
  addPerimeterWalls(group, physics, staticColliders, bounds, fenceMat, 0.85, trackGeo);

  // Scenic rolling green hills ringing the valley outside bounds
  const hillGeo = trackGeo(new THREE.ConeGeometry(22, 18, 9));
  const hillMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4c7838, roughness: 0.94, flatShading: true }),
  );
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    const dist = bounds.halfWidth + 28 + (i % 3) * 10;
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.position.set(Math.cos(a) * dist, 5.5 + (i % 2) * 3, Math.sin(a) * dist);
    hill.scale.set(1.25 + (i % 3) * 0.2, 0.7 + (i % 2) * 0.35, 1.2);
    group.add(hill);
  }

  // True planar reflection pond in SE quadrant (+ jumpable wooden pier)
  const pond = createReflectivePond(20, 20, 9.0);
  group.add(pond.group);
  const pierMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x875c39, roughness: 0.86, flatShading: true }),
  );
  const pier = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.6, 0.36, 7.5)), pierMat);
  pier.position.set(20, 0.18, 12.2);
  pier.castShadow = true;
  pier.receiveShadow = true;
  group.add(pier);
  staticColliders.push(physics.addStaticCuboid({ x: 1.3, y: 0.18, z: 3.75 }, { x: 20, y: 0.18, z: 12.2 }));

  // NW Red Barn + Silo landmark
  const barnRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xa63a31, roughness: 0.84, flatShading: true }),
  );
  const roofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b423c, roughness: 0.88, flatShading: true }),
  );
  const siloMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xadb4bd, metalness: 0.45, roughness: 0.45, flatShading: true }),
  );
  const barn = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11, 6.2, 8.2)), barnRedMat);
  barn.position.set(-22, 3.1, -22);
  barn.castShadow = true;
  barn.receiveShadow = true;
  const barnRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.8, 3.4, 4)), roofMat);
  barnRoof.position.set(-22, 7.9, -22);
  barnRoof.rotation.y = Math.PI / 4;
  barnRoof.scale.set(1.2, 1.0, 0.9);
  barnRoof.castShadow = true;
  const silo = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.2, 2.2, 10.5, 10)), siloMat);
  silo.position.set(-13.8, 5.25, -22);
  silo.castShadow = true;
  group.add(barn, barnRoof, silo);
  staticColliders.push(physics.addStaticCuboid({ x: 5.5, y: 3.1, z: 4.1 }, { x: -22, y: 3.1, z: -22 }));
  staticColliders.push(physics.addStaticCuboid({ x: 2.2, y: 5.25, z: 2.2 }, { x: -13.8, y: 5.25, z: -22 }));

  // NE Stone Windmill with rotating sails
  const millBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.3, 3.4, 9.5, 8)), stoneMat);
  millBase.position.set(22, 4.75, -22);
  millBase.castShadow = true;
  const millCap = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(2.8, 2.4, 8)), roofMat);
  millCap.position.set(22, 10.6, -22);
  const sailPivot = new THREE.Group();
  sailPivot.position.set(22, 8.2, -18.8);
  const sailMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xefe3c8, roughness: 0.85, flatShading: true }),
  );
  const sailGeo = trackGeo(new THREE.BoxGeometry(1.05, 5.4, 0.14));
  for (let i = 0; i < 4; i += 1) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    const blade = new THREE.Mesh(sailGeo, sailMat);
    blade.position.y = 2.9;
    blade.castShadow = true;
    arm.add(blade);
    sailPivot.add(arm);
  }
  group.add(millBase, millCap, sailPivot);
  staticColliders.push(physics.addStaticCuboid({ x: 2.8, y: 4.75, z: 2.8 }, { x: 22, y: 4.75, z: -22 }));

  // Jumpable Hay Bale stacks across the meadow
  const hayMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xd6b14f, roughness: 0.92, flatShading: true }),
  );
  const haySpots: Array<[number, number, number]> = [
    [-10, 14, 0.9],
    [-12.2, 14, 0.9],
    [-11.1, 14, 2.1],
    [12, -10, 0.9],
    [14.2, -10, 0.9],
    [-18, 22, 0.9],
    [-20.2, 22, 0.9],
    [-25, -10, 0.9],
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

  // Orchard trees
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9, flatShading: true }),
  );
  const leafMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4b8036, roughness: 0.88, flatShading: true }),
  );
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.44, 2.6, 6));
  const crownGeo = trackGeo(new THREE.DodecahedronGeometry(2.1, 0));
  const treeSpots: Array<[number, number]> = [
    [-34, -12],
    [-36, 6],
    [-32, 26],
    [34, -8],
    [36, 12],
    [12, 34],
    [-12, -34],
    [14, -34],
  ];
  for (const [tx, tz] of treeSpots) {
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.set(tx, 1.3, tz);
    trunk.castShadow = true;
    const crown = new THREE.Mesh(crownGeo, leafMat);
    crown.position.set(tx, 3.6, tz);
    crown.castShadow = true;
    group.add(trunk, crown);
    staticColliders.push(physics.addStaticCuboid({ x: 0.55, y: 1.6, z: 0.55 }, { x: tx, y: 1.6, z: tz }));
  }

  // Moving grass tufts (3 InstancedMesh wind-phase sway groups)
  const grassGeo = trackGeo(new THREE.ConeGeometry(0.14, 0.72, 4));
  grassGeo.translate(0, 0.36, 0);
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6ba147, roughness: 0.88, flatShading: true }),
  );
  const swayGroups: THREE.InstancedMesh[] = [];
  const dummy = new THREE.Object3D();
  const perGroup = 90;
  for (let g = 0; g < 3; g += 1) {
    const inst = new THREE.InstancedMesh(grassGeo, grassMat, perGroup);
    let placed = 0;
    let attempt = 0;
    while (placed < perGroup && attempt < 400) {
      attempt += 1;
      const seed = (g * 1000 + attempt * 73) % 997;
      const gx = (((seed * 37) % 86) - 43);
      const gz = (((seed * 53 + g * 19) % 86) - 43);
      if (Math.hypot(gx - 20, gz - 20) < 11) continue; // skip pond
      if (Math.abs(gx) < 4.5 || Math.abs(gz) < 4.5) continue; // skip roads
      dummy.position.set(gx, 0, gz);
      dummy.rotation.set(0, seed * 0.5, 0);
      dummy.scale.setScalar(0.85 + (seed % 5) * 0.12);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    swayGroups.push(inst);
  }

  const spawnPoints: Array<[number, number]> = [
    [0, -24],
    [0, 24],
    [-24, 0],
    [24, 0],
    [-20, 12],
    [10, -22],
    [32, -26],
    [-32, -26],
    [-32, 20],
    [34, 2],
    [0, -36],
    [0, 36],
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

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const width = bounds.halfWidth * 2;
  const depth = bounds.halfDepth * 2;

  const apron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width + 140, 0.8, depth + 140)),
    trackMat(
      new THREE.MeshStandardMaterial({ color: 0xb5c9de, roughness: 0.92, flatShading: true }),
    ),
  );
  apron.position.y = -0.46;
  apron.receiveShadow = true;
  group.add(apron);

  const ground = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(width, 1, depth)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: palette.groundColor,
        roughness: 0.88,
        flatShading: true,
      }),
    ),
  );
  ground.position.y = -0.5;
  ground.receiveShadow = true;
  group.add(ground);
  staticColliders.push(
    physics.addStaticCuboid(
      { x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth },
      { x: 0, y: -0.5, z: 0 },
    ),
  );

  // Packed alpine slate trail cross-roads
  const trailMat = trackMat(
    new THREE.MeshStandardMaterial({ color: palette.roadColor, roughness: 0.86, flatShading: true }),
  );
  const trailNS = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.5, 0.03, depth - 0.5)), trailMat);
  trailNS.position.y = 0.015;
  trailNS.receiveShadow = true;
  const trailEW = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(width - 0.5, 0.03, 6.5)), trailMat);
  trailEW.position.y = 0.016;
  trailEW.receiveShadow = true;
  group.add(trailNS, trailEW);

  // Shiny reflective ice patches (PMREM envMap reflection, no planar Reflector outside water)
  const iceMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9ed2f2,
      roughness: 0.08,
      metalness: 0.25,
      envMapIntensity: 2.4,
      flatShading: true,
    }),
  );
  const iceSpecs: Array<[number, number, number]> = [
    [18, 18, 7.5],
    [-19, 16, 6.5],
    [15, -20, 6.2],
  ];
  for (const [ix, iz, r] of iceSpecs) {
    const patch = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(r, 18)), iceMat);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(ix, 0.03, iz);
    patch.receiveShadow = true;
    group.add(patch);
  }

  // Stone wall rim + boundary colliders
  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7b8ea1, roughness: 0.88, flatShading: true }),
  );
  addPerimeterWalls(group, physics, staticColliders, bounds, wallMat, 0.9, trackGeo);

  // Towering snow-capped peaks ringing the mountain plateau
  const peakGeo = trackGeo(new THREE.ConeGeometry(24, 34, 7));
  const peakMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c728a, roughness: 0.92, flatShading: true }),
  );
  const capGeo = trackGeo(new THREE.ConeGeometry(10.5, 14, 7));
  const capMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6eff7, roughness: 0.85, flatShading: true }),
  );
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2;
    const dist = bounds.halfWidth + 28 + (i % 3) * 8;
    const peak = new THREE.Mesh(peakGeo, peakMat);
    peak.position.set(Math.cos(a) * dist, 14 + (i % 3) * 5, Math.sin(a) * dist);
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = 10.5;
    peak.add(cap);
    group.add(peak);
  }

  // NW Timber Mountain Lodge landmark
  const logMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5e412c, roughness: 0.88, flatShading: true }),
  );
  const lodge = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(10, 5.2, 7.5)), logMat);
  lodge.position.set(-22, 2.6, -22);
  lodge.castShadow = true;
  const lodgeRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.2, 3.2, 4)), capMat);
  lodgeRoof.position.set(-22, 6.8, -22);
  lodgeRoof.rotation.y = Math.PI / 4;
  lodgeRoof.scale.set(1.15, 1.0, 0.9);
  lodgeRoof.castShadow = true;
  group.add(lodge, lodgeRoof);
  staticColliders.push(physics.addStaticCuboid({ x: 5.0, y: 2.6, z: 3.75 }, { x: -22, y: 2.6, z: -22 }));

  // Warm glowing campfires (HDR amber ember > 1.25 bloom threshold)
  const flameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xff8024,
      emissiveIntensity: 3.0,
      roughness: 0.3,
      flatShading: true,
    }),
  );
  const flameGeo = trackGeo(new THREE.OctahedronGeometry(0.45, 0));
  const campfireSpots: Array<[number, number]> = [
    [-8, -8],
    [8, 8],
    [-16, 4],
  ];
  for (const [fx, fz] of campfireSpots) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.55, fz);
    group.add(flame);
    const ring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.95, 1.05, 0.25, 8)), wallMat);
    ring.position.set(fx, 0.125, fz);
    group.add(ring);
    staticColliders.push(physics.addStaticCuboid({ x: 0.85, y: 0.35, z: 0.85 }, { x: fx, y: 0.35, z: fz }));
  }

  // Snow-laden pine trees
  const pineMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2d544c, roughness: 0.9, flatShading: true }),
  );
  const pineTier1 = trackGeo(new THREE.ConeGeometry(2.1, 3.2, 6));
  const pineTier2 = trackGeo(new THREE.ConeGeometry(1.5, 2.6, 6));
  const pineSpots: Array<[number, number]> = [
    [-33, -10],
    [-34, 14],
    [32, -12],
    [34, 10],
    [10, 32],
    [-12, 32],
    [-8, -33],
    [12, -33],
  ];
  for (const [px, pz] of pineSpots) {
    const t1 = new THREE.Mesh(pineTier1, pineMat);
    t1.position.set(px, 2.2, pz);
    t1.castShadow = true;
    const t2 = new THREE.Mesh(pineTier2, capMat);
    t2.position.set(px, 4.0, pz);
    t2.castShadow = true;
    group.add(t1, t2);
    staticColliders.push(physics.addStaticCuboid({ x: 0.65, y: 1.8, z: 0.65 }, { x: px, y: 1.8, z: pz }));
  }

  // Crystalline ice boulders (jumpable cover)
  const boulderGeo = trackGeo(new THREE.DodecahedronGeometry(1.1, 0));
  const boulderSpots: Array<[number, number]> = [
    [10, -10],
    [-12, 12],
    [24, -4],
    [-26, 20],
  ];
  for (const [bx, bz] of boulderSpots) {
    const rock = new THREE.Mesh(boulderGeo, iceMat);
    rock.position.set(bx, 0.72, bz);
    rock.castShadow = true;
    group.add(rock);
    staticColliders.push(physics.addStaticCuboid({ x: 0.9, y: 0.72, z: 0.9 }, { x: bx, y: 0.72, z: bz }));
  }

  // Falling snow particle system centered around the player
  const flakeCount = 420;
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
    [0, -24],
    [0, 24],
    [-24, 0],
    [24, 0],
    [22, 12],
    [-20, 12],
    [28, -22],
    [-28, -28],
    [32, 0],
    [-32, 0],
    [0, -35],
    [0, 35],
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
