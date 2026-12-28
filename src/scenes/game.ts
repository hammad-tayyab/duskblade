import * as THREE from 'three';
import {
  loadUrbanStreetLayout,
  type ArenaBounds,
  type GameData,
  type StreetModelPlacement,
  type UrbanStreetLayout,
} from '../data';
import { PlayerController, PlayerVisual } from '../entities/player';
import { loadModelRegistry, type LoadedModelRegistry } from '../render/assets';
import { createPostEffects, type PostEffects } from '../render/effects';
import { createLightingRig, type LightingRig } from '../render/lights';
import { createSkyAndFog, MAP_PALETTES, type SkyAndFogHandle } from '../render/sky';
import { OrbitCameraRig } from '../systems/camera';
import { DesktopInput } from '../systems/input';
import { initPhysics, PhysicsWorld } from '../systems/physics';

export interface GameSceneOptions {
  container: HTMLElement;
  gameData: GameData;
  shadowsEnabled?: boolean;
  bloomEnabled?: boolean;
}

export class GameScene {
  private readonly container: HTMLElement;
  private readonly gameData: GameData;
  private readonly shadowsEnabled: boolean;
  private readonly bloomEnabled: boolean;
  private readonly abortController = new AbortController();

  private renderer: THREE.WebGLRenderer | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private sky: SkyAndFogHandle | null = null;
  private lights: LightingRig | null = null;
  private effects: PostEffects | null = null;
  private modelRegistry: LoadedModelRegistry | null = null;
  private physics: PhysicsWorld | null = null;
  private input: DesktopInput | null = null;
  private cameraRig: OrbitCameraRig | null = null;
  private playerController: PlayerController | null = null;
  private playerVisual: PlayerVisual | null = null;
  private finialOrbMesh: THREE.Mesh | null = null;
  private crosshairEl: HTMLDivElement | null = null;
  private lockHintEl: HTMLDivElement | null = null;

  private readonly sunOffset = new THREE.Vector3(...MAP_PALETTES.urban.sunPosition);

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private elapsedSeconds = 0;
  private lastReportedSteps = -1;
  private lastCameraDistance = 0;
  private lastCameraY = 0;
  private reducedMotion = false;
  private disposed = false;

  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableMaterials: THREE.Material[] = [];

  private readonly onResizeBound: () => void;

  public constructor(options: GameSceneOptions) {
    this.container = options.container;
    this.gameData = options.gameData;
    this.shadowsEnabled = options.shadowsEnabled ?? true;
    this.bloomEnabled = options.bloomEnabled ?? true;
    this.onResizeBound = (): void => {
      this.handleResize();
    };
  }

  public async start(): Promise<void> {
    if (this.disposed) {
      return;
    }

    const urbanStreetLayout = loadUrbanStreetLayout();

    this.container.dataset.scene = 'game';
    this.container.dataset.rendererReady = 'false';
    this.container.dataset.physicsReady = 'false';
    this.container.dataset.rapierSteps = '0';
    this.container.dataset.pointerLocked = 'false';
    this.container.dataset.modelsExpected = String(urbanStreetLayout.models.length);
    this.container.dataset.modelsLoaded = '0';
    this.container.dataset.modelsReady = 'false';

    const urbanMap = this.gameData.stages.maps.find((m) => m.id === 'urban');
    if (!urbanMap) {
      throw new Error('Missing urban map configuration in stages.json.');
    }
    const arenaBounds = urbanMap.arenaBounds;
    const cameraRules = this.gameData.stages.camera;

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    this.container.replaceChildren(renderer.domElement);
    this.renderer = renderer;

    const { crosshair, lockHint } = this.createOverlayElements();
    this.crosshairEl = crosshair;
    this.lockHintEl = lockHint;
    this.container.append(crosshair, lockHint);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(cameraRules.fov, width / height, 0.1, 280);
    this.camera = camera;

    this.sky = createSkyAndFog(scene, 'urban');
    this.lights = createLightingRig(scene, renderer, 'urban', {
      shadowsEnabled: this.shadowsEnabled,
    });
    // Track player with wide crisp shadow frustum across the 120x120 town
    this.lights.sunLight.shadow.camera.left = -36;
    this.lights.sunLight.shadow.camera.right = 36;
    this.lights.sunLight.shadow.camera.top = 36;
    this.lights.sunLight.shadow.camera.bottom = -36;
    this.lights.sunLight.shadow.camera.far = 95;
    this.lights.sunLight.shadow.camera.updateProjectionMatrix();
    scene.add(this.lights.sunLight.target);

    this.effects = createPostEffects(renderer, scene, camera, {
      bloomEnabled: this.bloomEnabled,
      width,
      height,
      pixelRatio,
    });

    const [rapier, registry] = await Promise.all([
      initPhysics(),
      loadModelRegistry(urbanStreetLayout.models, this.abortController.signal),
    ]);
    if (this.disposed) {
      registry.dispose();
      return;
    }

    this.modelRegistry = registry;
    this.container.dataset.modelsLoaded = String(registry.loadedCount);
    this.container.dataset.modelsReady = 'true';

    this.physics = new PhysicsWorld(rapier);
    this.buildFinishedUrbanTown(scene, this.physics, arenaBounds, urbanStreetLayout, registry);

    // Sync Rapier broad-phase scene queries before first player tick & camera raycast
    this.physics.syncQueries();

    this.playerController = new PlayerController({
      physics: this.physics,
      rules: this.gameData.stages.player,
      arenaBounds,
      spawn: { x: 0, z: 0 },
    });
    this.playerVisual = new PlayerVisual();
    scene.add(this.playerVisual.root);

    this.cameraRig = new OrbitCameraRig({
      rules: cameraRules,
      initialYaw: 0,
      initialFocus: { x: 0, y: cameraRules.pivotHeight, z: 0 },
    });
    const initialCam = this.cameraRig.update(
      0,
      this.playerController.getPosition(),
      this.physics,
      this.playerController.getCollider(),
      true,
    );
    camera.position.set(initialCam.position.x, initialCam.position.y, initialCam.position.z);
    camera.lookAt(initialCam.lookAt.x, initialCam.lookAt.y, initialCam.lookAt.z);
    this.lastCameraDistance = initialCam.distance;
    this.lastCameraY = initialCam.position.y;

    this.input = new DesktopInput(renderer.domElement);

    this.syncTelemetry();

    this.container.dataset.rendererReady = 'true';
    this.container.dataset.physicsReady = 'true';

    window.addEventListener('resize', this.onResizeBound);

    this.lastTimestamp = performance.now();
    this.renderFrame(this.lastTimestamp);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.abortController.abort();

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    window.removeEventListener('resize', this.onResizeBound);

    this.input?.dispose();
    this.input = null;

    this.playerVisual?.dispose();
    this.playerVisual = null;

    this.playerController?.dispose();
    this.playerController = null;

    this.crosshairEl?.remove();
    this.crosshairEl = null;

    this.lockHintEl?.remove();
    this.lockHintEl = null;

    for (const geometry of this.disposableGeometries) {
      geometry.dispose();
    }
    this.disposableGeometries = [];

    for (const material of this.disposableMaterials) {
      material.dispose();
    }
    this.disposableMaterials = [];

    this.modelRegistry?.dispose();
    this.modelRegistry = null;

    this.effects?.dispose();
    this.effects = null;

    this.lights?.dispose();
    this.lights = null;

    this.sky?.dispose();
    this.sky = null;

    this.physics?.dispose();
    this.physics = null;

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.camera = null;
    this.cameraRig = null;
    this.finialOrbMesh = null;
  }

  private createOverlayElements(): { crosshair: HTMLDivElement; lockHint: HTMLDivElement } {
    const crosshair = document.createElement('div');
    crosshair.className = 'crosshair';
    crosshair.setAttribute('aria-hidden', 'true');
    crosshair.innerHTML =
      '<span class="ch-arm ch-top"></span>' +
      '<span class="ch-arm ch-bottom"></span>' +
      '<span class="ch-arm ch-left"></span>' +
      '<span class="ch-arm ch-right"></span>' +
      '<span class="ch-dot"></span>';

    const lockHint = document.createElement('div');
    lockHint.className = 'lock-hint';
    lockHint.textContent = 'Click to look around · WASD move · Space jump · Shift dash · Esc unlock';

    return { crosshair, lockHint };
  }

  private buildFinishedUrbanTown(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    bounds: ArenaBounds,
    layout: UrbanStreetLayout,
    registry: LoadedModelRegistry,
  ): void {
    const palette = MAP_PALETTES.urban;
    const width = bounds.halfWidth * 2;
    const depth = bounds.halfDepth * 2;

    // Outer ground apron extending smoothly into the golden-hour fog
    const apronMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width + 120, 0.8, depth + 120)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0x4b5c3c,
          roughness: 0.94,
          metalness: 0.02,
          flatShading: true,
        }),
      ),
    );
    apronMesh.position.set(0, -0.45, 0);
    apronMesh.receiveShadow = true;
    scene.add(apronMesh);

    // 1. Distinct ground colour (muted urban park turf)
    const groundMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width, 1, depth)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: palette.groundColor,
          roughness: 0.92,
          metalness: 0.02,
          flatShading: true,
        }),
      ),
    );
    groundMesh.position.set(0, -0.5, 0);
    groundMesh.receiveShadow = true;
    groundMesh.name = 'urban-arena-ground';
    scene.add(groundMesh);
    physics.addStaticCuboid(
      { x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth },
      { x: 0, y: -0.5, z: 0 },
    );

    // 2. Distinct pavement colour (sidewalks flanking central boulevards, ring road, plazas)
    const pavementMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.pavementColor,
        roughness: 0.88,
        metalness: 0.03,
        flatShading: true,
      }),
    );
    const roadMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.roadColor,
        roughness: 0.9,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const curbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x9b9080,
        roughness: 0.86,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const paintMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xb5aa98,
        roughness: 0.88,
        metalness: 0.02,
        flatShading: true,
      }),
    );

    const addFlatSlab = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      name?: string,
    ): void => {
      const mesh = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(w, h, d)), mat);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      if (name) {
        mesh.name = name;
      }
      scene.add(mesh);
    };

    // Central boulevard & cross avenue pavements (width 11.8 flanking 7.0 roads)
    addFlatSlab(0, 0.01, 0, 11.8, 0.02, depth - 0.2, pavementMat, 'urban-pavement-ns');
    addFlatSlab(0, 0.011, 0, width - 0.2, 0.02, 11.8, pavementMat, 'urban-pavement-ew');

    // Outer ring road pavements at ±40 (width 10.0 flanking 6.0 roads)
    addFlatSlab(0, 0.009, -40, 90.0, 0.02, 10.0, pavementMat);
    addFlatSlab(0, 0.009, 40, 90.0, 0.02, 10.0, pavementMat);
    addFlatSlab(-40, 0.009, 0, 10.0, 0.02, 90.0, pavementMat);
    addFlatSlab(40, 0.009, 0, 10.0, 0.02, 90.0, pavementMat);

    // Market square & fountain plaza stone paving
    addFlatSlab(24.5, 0.012, -24.5, 16.5, 0.02, 16.5, pavementMat);
    addFlatSlab(24.5, 0.012, 24.5, 17.0, 0.02, 17.0, pavementMat);
    // Park cross garden paths
    addFlatSlab(-24.5, 0.012, -24.5, 16.0, 0.02, 3.2, pavementMat);
    addFlatSlab(-24.5, 0.012, -24.5, 3.2, 0.02, 16.0, pavementMat);

    // 3. Distinct road colour (dark charcoal asphalt)
    addFlatSlab(0, 0.02, 0, 7.0, 0.02, depth - 0.2, roadMat, 'urban-road-ns');
    addFlatSlab(0, 0.021, 0, width - 0.2, 0.02, 7.0, roadMat, 'urban-road-ew');

    addFlatSlab(0, 0.018, -40, 86.0, 0.02, 6.0, roadMat);
    addFlatSlab(0, 0.018, 40, 86.0, 0.02, 6.0, roadMat);
    addFlatSlab(-40, 0.018, 0, 6.0, 0.02, 86.0, roadMat);
    addFlatSlab(40, 0.018, 0, 6.0, 0.02, 86.0, roadMat);

    // Center lane dashes along all boulevards & ring roads
    const nsDashGeo = this.trackGeometry(new THREE.BoxGeometry(0.18, 0.008, 1.8));
    const ewDashGeo = this.trackGeometry(new THREE.BoxGeometry(1.8, 0.008, 0.18));
    for (let d = -54; d <= 54; d += 4.5) {
      if (Math.abs(d) > 6 && Math.abs(Math.abs(d) - 40) > 6) {
        const dashNS = new THREE.Mesh(nsDashGeo, paintMat);
        dashNS.position.set(0, 0.032, d);
        dashNS.receiveShadow = true;
        scene.add(dashNS);

        const dashEW = new THREE.Mesh(ewDashGeo, paintMat);
        dashEW.position.set(d, 0.032, 0);
        dashEW.receiveShadow = true;
        scene.add(dashEW);
      }
      if (Math.abs(d) > 6 && Math.abs(d) < 35) {
        for (const r of [-40, 40]) {
          const rDashEW = new THREE.Mesh(ewDashGeo, paintMat);
          rDashEW.position.set(d, 0.03, r);
          rDashEW.receiveShadow = true;
          scene.add(rDashEW);

          const rDashNS = new THREE.Mesh(nsDashGeo, paintMat);
          rDashNS.position.set(r, 0.03, d);
          rDashNS.receiveShadow = true;
          scene.add(rDashNS);
        }
      }
    }

    // Zebra crosswalks at the central intersection and all 4 ring junctions
    const cwGeoNS = this.trackGeometry(new THREE.BoxGeometry(0.45, 0.008, 1.35));
    const cwGeoEW = this.trackGeometry(new THREE.BoxGeometry(1.35, 0.008, 0.45));
    const junctions: Array<[number, number]> = [
      [0, 0],
      [0, -40],
      [0, 40],
      [-40, 0],
      [40, 0],
    ];
    for (const [jx, jz] of junctions) {
      for (const s of [-1, 1]) {
        for (let lane = -2.4; lane <= 2.45; lane += 0.96) {
          const sNS = new THREE.Mesh(cwGeoNS, paintMat);
          sNS.position.set(jx + lane, 0.033, jz + s * 4.5);
          sNS.receiveShadow = true;
          scene.add(sNS);

          const sEW = new THREE.Mesh(cwGeoEW, paintMat);
          sEW.position.set(jx + s * 4.5, 0.033, jz + lane);
          sEW.receiveShadow = true;
          scene.add(sEW);
        }
      }
    }

    // Outer boundary curb visuals + tall Rapier wall colliders (prevents escape & camera clip)
    const wallThickness = 2;
    const colliderHeight = 14;
    const curbH = 0.65;
    const wallSpecs: Array<{
      name: string;
      pos: [number, number, number];
      visualSize: [number, number, number];
      colliderHalf: [number, number, number];
    }> = [
      {
        name: 'wall-north',
        pos: [0, 0, -(bounds.halfDepth + wallThickness / 2)],
        visualSize: [width + wallThickness * 2, curbH, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-south',
        pos: [0, 0, bounds.halfDepth + wallThickness / 2],
        visualSize: [width + wallThickness * 2, curbH, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-west',
        pos: [-(bounds.halfWidth + wallThickness / 2), 0, 0],
        visualSize: [wallThickness, curbH, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
      {
        name: 'wall-east',
        pos: [bounds.halfWidth + wallThickness / 2, 0, 0],
        visualSize: [wallThickness, curbH, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
    ];
    for (const wall of wallSpecs) {
      const curb = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...wall.visualSize)),
        curbMat,
      );
      curb.position.set(wall.pos[0], curbH / 2, wall.pos[2]);
      curb.castShadow = true;
      curb.receiveShadow = true;
      curb.name = wall.name;
      scene.add(curb);

      physics.addStaticCuboid(
        { x: wall.colliderHalf[0], y: wall.colliderHalf[1], z: wall.colliderHalf[2] },
        { x: wall.pos[0], y: colliderHeight / 2, z: wall.pos[2] },
      );
    }

    // Instantiate all Kenney CC0 .glb models with exact mesh-derived colliders
    const streetGroup = new THREE.Group();
    streetGroup.name = 'urban-street-models';
    scene.add(streetGroup);

    const tempBox = new THREE.Box3();
    const tempSize = new THREE.Vector3();
    const tempCenter = new THREE.Vector3();

    for (const placement of layout.placements) {
      const instance = registry.instantiate(placement.modelId);
      instance.name = placement.id;
      instance.position.set(...placement.position);
      instance.rotation.y = (placement.rotationYDeg * Math.PI) / 180;
      instance.scale.setScalar(placement.scale);
      streetGroup.add(instance);

      if (placement.collider) {
        this.addPlacementCollider(physics, instance, placement, tempBox, tempSize, tempCenter);
      }
    }

    // Metallic reflection finial floating above the SE plaza fountain
    const finialOrb = new THREE.Mesh(
      this.trackGeometry(new THREE.IcosahedronGeometry(0.75, 1)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0xd8dce3,
          metalness: 0.92,
          roughness: 0.16,
          envMapIntensity: 2.2,
          flatShading: true,
        }),
      ),
    );
    finialOrb.position.set(24.5, 3.85, 24.5);
    finialOrb.castShadow = true;
    finialOrb.name = 'metal-reflection-probe';
    scene.add(finialOrb);
    this.finialOrbMesh = finialOrb;

    // Creative District Landmarks (shared materials, zero Sprint 3+ gameplay mechanics)
    this.addParkGazebo(scene, physics, -24.5, -24.5);
    this.addMarketSquare(scene, physics, 24.5, -24.5);
    this.addWaterTower(scene, physics, 32.5, 31.5);
    this.addBusStopShelter(scene, physics, 4.9, 17.5);
    this.addParkedCars(scene, physics);

    // Street lamps with shared GPU resources & HDR amber lanterns (lamp-only bloom)
    this.addStreetLamps(scene, physics, layout.streetLamps);

    // Street furniture (jumpable benches, planters, stepped crate stacks, barricades)
    for (const item of layout.streetFurniture) {
      const mesh = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...item.size)),
        this.trackMaterial(
          new THREE.MeshStandardMaterial({
            color: item.color,
            roughness: 0.84,
            metalness: 0.04,
            flatShading: true,
          }),
        ),
      );
      mesh.position.set(item.position[0], item.size[1] / 2, item.position[1]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = item.id;
      scene.add(mesh);

      if (item.collider) {
        physics.addStaticCuboid(
          { x: item.size[0] / 2, y: item.size[1] / 2, z: item.size[2] / 2 },
          { x: item.position[0], y: item.size[1] / 2, z: item.position[1] },
        );
      }
    }
  }

  private addPlacementCollider(
    physics: PhysicsWorld,
    instance: THREE.Object3D,
    placement: StreetModelPlacement,
    tempBox: THREE.Box3,
    tempSize: THREE.Vector3,
    tempCenter: THREE.Vector3,
  ): void {
    const spec = placement.collider;
    if (!spec) {
      return;
    }
    const mode = spec.mode ?? 'box';

    if (mode === 'box' && spec.halfExtents) {
      physics.addStaticCuboid(
        { x: spec.halfExtents[0], y: spec.halfExtents[1], z: spec.halfExtents[2] },
        { x: placement.position[0], y: spec.offsetY ?? spec.halfExtents[1], z: placement.position[2] },
      );
      return;
    }

    if (mode === 'fountain') {
      // Exact jumpable circular/square fountain basin in the center of the tile
      const r = placement.scale * 0.28;
      const h = 0.72;
      physics.addStaticCuboid(
        { x: r, y: h / 2, z: r },
        { x: placement.position[0], y: h / 2, z: placement.position[2] },
      );
      // Center spout pillar
      physics.addStaticCuboid(
        { x: 0.42, y: 1.4, z: 0.42 },
        { x: placement.position[0], y: 1.4, z: placement.position[2] },
      );
      return;
    }

    if (mode === 'tree_grove') {
      // Tight central tree trunk cluster so players can walk freely on outer grass
      const half = placement.scale * 0.16;
      physics.addStaticCuboid(
        { x: half, y: 2.2, z: half },
        { x: placement.position[0], y: 2.2, z: placement.position[2] },
      );
      return;
    }

    // mode === 'mesh': derive tight exact world-space AABB from actual rendered GLB geometry
    instance.updateMatrixWorld(true);
    tempBox.setFromObject(instance);
    tempBox.getSize(tempSize);
    tempBox.getCenter(tempCenter);

    const inset = spec.insetXZ ?? 0.5;
    const hx = Math.max(0.5, tempSize.x / 2 - inset);
    const hy = Math.max(0.5, tempSize.y / 2);
    const hz = Math.max(0.5, tempSize.z / 2 - inset);
    physics.addStaticCuboid(
      { x: hx, y: hy, z: hz },
      { x: tempCenter.x, y: tempCenter.y, z: tempCenter.z },
    );
  }

  private addParkGazebo(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7c5132, roughness: 0.85, flatShading: true }),
    );
    const roofMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xb55a3c, roughness: 0.82, flatShading: true }),
    );

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.name = 'park-gazebo';

    // Jumpable raised octagonal deck (y = 0.42)
    const deck = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(3.2, 3.35, 0.42, 8)),
      woodMat,
    );
    deck.position.y = 0.21;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);
    physics.addStaticCuboid({ x: 2.5, y: 0.21, z: 2.5 }, { x, y: 0.21, z });

    const pillarGeo = this.trackGeometry(new THREE.BoxGeometry(0.24, 2.8, 0.24));
    for (const sx of [-1.85, 1.85]) {
      for (const sz of [-1.85, 1.85]) {
        const pillar = new THREE.Mesh(pillarGeo, woodMat);
        pillar.position.set(sx, 1.82, sz);
        pillar.castShadow = true;
        group.add(pillar);
        physics.addStaticCuboid({ x: 0.14, y: 1.4, z: 0.14 }, { x: x + sx, y: 1.82, z: z + sz });
      }
    }

    const roof = new THREE.Mesh(
      this.trackGeometry(new THREE.ConeGeometry(4.0, 1.85, 8)),
      roofMat,
    );
    roof.position.y = 4.1;
    roof.rotation.y = Math.PI / 8;
    roof.castShadow = true;
    roof.receiveShadow = true;
    group.add(roof);

    scene.add(group);
  }

  private addMarketSquare(scene: THREE.Scene, physics: PhysicsWorld, cx: number, cz: number): void {
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x8a5d3b, roughness: 0.86, flatShading: true }),
    );
    const poleMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.65, metalness: 0.4, flatShading: true }),
    );
    const bulbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe4ad,
        emissive: 0xffa63d,
        emissiveIntensity: 3.2,
        roughness: 0.3,
        flatShading: true,
      }),
    );

    const counterGeo = this.trackGeometry(new THREE.BoxGeometry(3.0, 0.88, 1.2));
    const canopyGeo = this.trackGeometry(new THREE.BoxGeometry(3.4, 0.18, 2.2));
    const stallPostGeo = this.trackGeometry(new THREE.BoxGeometry(0.14, 2.4, 0.14));

    const stalls: Array<{ dx: number; dz: number; rotY: number; color: number }> = [
      { dx: -4.2, dz: -3.2, rotY: 0, color: 0xc85242 },
      { dx: 1.8, dz: -3.2, rotY: 0, color: 0x3a827d },
      { dx: -4.2, dz: 3.2, rotY: Math.PI, color: 0xd9a13b },
      { dx: 1.8, dz: 3.2, rotY: Math.PI, color: 0x6f5b9e },
    ];

    for (const s of stalls) {
      const g = new THREE.Group();
      g.position.set(cx + s.dx, 0, cz + s.dz);
      g.rotation.y = s.rotY;

      const counter = new THREE.Mesh(counterGeo, woodMat);
      counter.position.y = 0.44;
      counter.castShadow = true;
      counter.receiveShadow = true;
      g.add(counter);

      const canopyMat = this.trackMaterial(
        new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.85, flatShading: true }),
      );
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(0, 2.42, 0.1);
      canopy.rotation.x = 0.14;
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      g.add(canopy);

      for (const px of [-1.42, 1.42]) {
        const post = new THREE.Mesh(stallPostGeo, woodMat);
        post.position.set(px, 1.2, -0.45);
        post.castShadow = true;
        g.add(post);
      }

      scene.add(g);
      // Exact jumpable market counter collider
      physics.addStaticCuboid({ x: 1.5, y: 0.44, z: 0.6 }, { x: cx + s.dx, y: 0.44, z: cz + s.dz });
    }

    // Cozy warm festoon string lights overhead across the market
    const bulbGeo = this.trackGeometry(new THREE.OctahedronGeometry(0.14, 0));
    const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 6));
    for (const px of [-6.2, 4.2]) {
      for (const pz of [-5.2, 5.2]) {
        const p = new THREE.Mesh(poleGeo, poleMat);
        p.position.set(cx + px, 1.9, cz + pz);
        p.castShadow = true;
        scene.add(p);
      }
    }
    for (let t = 0; t <= 6; t += 1) {
      const f = t / 6;
      const bx = cx - 6.2 + f * 10.4;
      const sag = Math.sin(f * Math.PI) * 0.45;
      for (const pz of [-5.2, 0, 5.2]) {
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.set(bx, 3.65 - sag, cz + pz);
        scene.add(bulb);
      }
    }
  }

  private addWaterTower(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const legMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4b4642, roughness: 0.72, metalness: 0.4, flatShading: true }),
    );
    const tankMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9b5a44, roughness: 0.86, flatShading: true }),
    );
    const capMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.65, metalness: 0.5, flatShading: true }),
    );

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.name = 'urban-water-tower';

    const legGeo = this.trackGeometry(new THREE.BoxGeometry(0.32, 6.4, 0.32));
    for (const sx of [-1.25, 1.25]) {
      for (const sz of [-1.25, 1.25]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(sx, 3.2, sz);
        leg.castShadow = true;
        group.add(leg);
      }
    }

    const tank = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(2.1, 2.1, 3.6, 10)),
      tankMat,
    );
    tank.position.y = 8.1;
    tank.castShadow = true;
    tank.receiveShadow = true;
    group.add(tank);

    const roof = new THREE.Mesh(
      this.trackGeometry(new THREE.ConeGeometry(2.45, 1.6, 10)),
      capMat,
    );
    roof.position.y = 10.65;
    roof.castShadow = true;
    group.add(roof);

    scene.add(group);
    physics.addStaticCuboid({ x: 1.5, y: 3.5, z: 1.5 }, { x, y: 3.5, z });
  }

  private addBusStopShelter(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const metalMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b4450, metalness: 0.55, roughness: 0.45, flatShading: true }),
    );
    const roofMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xd07c3c, roughness: 0.78, flatShading: true }),
    );
    const glassMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xaad4ec,
        transparent: true,
        opacity: 0.35,
        roughness: 0.15,
        metalness: 0.2,
      }),
    );

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.name = 'bus-stop-shelter';

    const backPanel = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.12, 2.2, 3.2)),
      glassMat,
    );
    backPanel.position.set(0.6, 1.15, 0);
    group.add(backPanel);

    const roof = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(1.7, 0.16, 3.5)),
      roofMat,
    );
    roof.position.set(0.15, 2.38, 0);
    roof.castShadow = true;
    group.add(roof);

    const bench = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.55, 0.5, 2.2)),
      metalMat,
    );
    bench.position.set(0.28, 0.25, 0);
    bench.castShadow = true;
    bench.receiveShadow = true;
    group.add(bench);

    for (const pz of [-1.5, 1.5]) {
      const post = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(0.12, 2.35, 0.12)),
        metalMat,
      );
      post.position.set(0.65, 1.18, pz);
      post.castShadow = true;
      group.add(post);
    }

    scene.add(group);
    // Exact jumpable bench & back panel colliders
    physics.addStaticCuboid({ x: 0.28, y: 0.25, z: 1.1 }, { x: x + 0.28, y: 0.25, z });
    physics.addStaticCuboid({ x: 0.08, y: 1.15, z: 1.6 }, { x: x + 0.6, y: 1.15, z });
  }

  private addParkedCars(scene: THREE.Scene, physics: PhysicsWorld): void {
    const wheelMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.9, flatShading: true }),
    );
    const glassMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7da4be, roughness: 0.25, metalness: 0.35, flatShading: true }),
    );

    const bodyGeo = this.trackGeometry(new THREE.BoxGeometry(1.9, 0.72, 3.8));
    const cabinGeo = this.trackGeometry(new THREE.BoxGeometry(1.65, 0.58, 2.0));
    const wheelGeo = this.trackGeometry(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 8));
    wheelGeo.rotateZ(Math.PI / 2);

    const cars: Array<{ x: number; z: number; rotY: number; color: number }> = [
      { x: -2.0, z: 22.0, rotY: 0, color: 0xd9a938 }, // Yellow taxi on Central Blvd
      { x: 2.0, z: -20.0, rotY: Math.PI, color: 0xc24943 }, // Red sedan
      { x: -23.0, z: -38.4, rotY: Math.PI / 2, color: 0x3b76a8 }, // Blue car on North Ring
      { x: 21.0, z: 38.4, rotY: -Math.PI / 2, color: 0xd9d4c7 }, // Cream car on South Ring
    ];

    for (const car of cars) {
      const group = new THREE.Group();
      group.position.set(car.x, 0, car.z);
      group.rotation.y = car.rotY;

      const bodyMat = this.trackMaterial(
        new THREE.MeshStandardMaterial({ color: car.color, roughness: 0.58, metalness: 0.12, flatShading: true }),
      );
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = 0.66;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      const cabin = new THREE.Mesh(cabinGeo, glassMat);
      cabin.position.set(0, 1.28, -0.15);
      cabin.castShadow = true;
      group.add(cabin);

      for (const wx of [-0.92, 0.92]) {
        for (const wz of [-1.18, 1.18]) {
          const wheel = new THREE.Mesh(wheelGeo, wheelMat);
          wheel.position.set(wx, 0.34, wz);
          wheel.castShadow = true;
          group.add(wheel);
        }
      }

      scene.add(group);

      // Exact rotated-axis collider matching car footprint (jumpable onto hood/roof!)
      const isEW = Math.abs(Math.sin(car.rotY)) > 0.5;
      physics.addStaticCuboid(
        { x: isEW ? 1.9 : 0.95, y: 0.72, z: isEW ? 0.95 : 1.9 },
        { x: car.x, y: 0.72, z: car.z },
      );
    }
  }

  private addStreetLamps(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    lamps: UrbanStreetLayout['streetLamps'],
  ): void {
    const poleMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x353230,
        metalness: 0.72,
        roughness: 0.45,
        flatShading: true,
      }),
    );
    // HDR emissive lantern (> 1.25 threshold) so bloom applies to lamps only
    const lanternMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe4b3,
        emissive: 0xffa63d,
        emissiveIntensity: 3.5,
        roughness: 0.25,
        metalness: 0.0,
        flatShading: true,
      }),
    );
    const poolMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xffb35c,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    const baseGeo = this.trackGeometry(new THREE.CylinderGeometry(0.18, 0.24, 0.52, 6));
    const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.075, 0.1, 3.6, 6));
    const lanternGeo = this.trackGeometry(new THREE.OctahedronGeometry(0.32, 0));
    const capGeo = this.trackGeometry(new THREE.ConeGeometry(0.42, 0.28, 6));
    const poolGeo = this.trackGeometry(new THREE.CircleGeometry(2.5, 18));
    poolGeo.rotateX(-Math.PI / 2);

    for (const lamp of lamps) {
      const [x, z] = lamp.position;
      const group = new THREE.Group();
      group.position.set(x, 0, z);

      const base = new THREE.Mesh(baseGeo, poleMat);
      base.position.y = 0.26;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 2.05;
      pole.castShadow = true;
      group.add(pole);

      const lantern = new THREE.Mesh(lanternGeo, lanternMat);
      lantern.position.y = 4.05;
      group.add(lantern);

      const cap = new THREE.Mesh(capGeo, poleMat);
      cap.position.y = 4.42;
      cap.castShadow = true;
      group.add(cap);

      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.y = 0.036;
      group.add(pool);

      scene.add(group);
      // Tight collider matching actual pole radius
      physics.addStaticCuboid({ x: 0.2, y: 2.0, z: 0.2 }, { x, y: 2.0, z });
    }
  }

  private renderFrame(timestamp: number): void {
    if (
      this.disposed ||
      !this.physics ||
      !this.effects ||
      !this.camera ||
      !this.input ||
      !this.cameraRig ||
      !this.playerController ||
      !this.playerVisual
    ) {
      return;
    }

    const deltaSeconds = Math.max(0, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;
    this.elapsedSeconds += deltaSeconds;

    const mouseDelta = this.input.consumeMouseDelta();
    if (mouseDelta.x !== 0 || mouseDelta.y !== 0) {
      this.cameraRig.applyMouseDelta(mouseDelta.x, mouseDelta.y);
    }

    const moveInput = this.input.getRawMoveInput();
    const cameraYaw = this.cameraRig.getYaw();
    let jumpPending = this.input.consumeJumpRequest();
    let dashPending = this.input.consumeDashRequest();

    this.physics.step(deltaSeconds, (fixedDt: number) => {
      this.playerController?.updateFixed(fixedDt, {
        forwardInput: moveInput.forward,
        strafeInput: moveInput.strafe,
        cameraYaw,
        jumpRequested: jumpPending,
        dashRequested: dashPending,
      });
      jumpPending = false;
      dashPending = false;
    });

    const steps = this.physics.getStepCount();
    if (steps !== this.lastReportedSteps) {
      this.lastReportedSteps = steps;
      this.container.dataset.rapierSteps = String(steps);
    }

    const playerPos = this.playerController.getPosition();
    let groundShadowY = playerPos.y;
    if (!this.playerController.isGrounded()) {
      const hit = this.physics.castRay(
        { x: playerPos.x, y: playerPos.y + 0.5, z: playerPos.z },
        { x: 0, y: -1, z: 0 },
        30,
        this.playerController.getCollider(),
      );
      groundShadowY = hit ? Math.max(0, playerPos.y + 0.5 - hit.timeOfImpact) : 0;
    }
    this.playerVisual.sync(this.playerController, deltaSeconds, groundShadowY);

    if (this.finialOrbMesh && !this.reducedMotion) {
      this.finialOrbMesh.rotation.y = this.elapsedSeconds * 0.6;
      this.finialOrbMesh.position.y = 3.85 + Math.sin(this.elapsedSeconds * 1.6) * 0.14;
    }

    const camResult = this.cameraRig.update(
      deltaSeconds,
      playerPos,
      this.physics,
      this.playerController.getCollider(),
      this.reducedMotion,
    );
    this.camera.position.set(camResult.position.x, camResult.position.y, camResult.position.z);
    this.camera.lookAt(camResult.lookAt.x, camResult.lookAt.y, camResult.lookAt.z);
    this.lastCameraDistance = camResult.distance;
    this.lastCameraY = camResult.position.y;

    if (this.lights) {
      this.lights.sunLight.target.position.set(playerPos.x, 0, playerPos.z);
      this.lights.sunLight.position.set(
        playerPos.x + this.sunOffset.x,
        this.sunOffset.y,
        playerPos.z + this.sunOffset.z,
      );
    }

    this.syncTelemetry();
    this.effects.render();

    this.rafId = requestAnimationFrame((nextTimestamp: number) => {
      this.renderFrame(nextTimestamp);
    });
  }

  private syncTelemetry(): void {
    if (!this.playerController || !this.cameraRig) {
      return;
    }
    const pos = this.playerController.getPosition();
    this.container.dataset.playerX = pos.x.toFixed(3);
    this.container.dataset.playerY = pos.y.toFixed(3);
    this.container.dataset.playerZ = pos.z.toFixed(3);
    this.container.dataset.playerGrounded = String(this.playerController.isGrounded());
    this.container.dataset.playerDashing = String(this.playerController.isDashing());
    this.container.dataset.playerInvulnerable = String(this.playerController.isInvulnerable());
    this.container.dataset.playerInBounds = String(this.playerController.isInsideBounds());
    this.container.dataset.cameraYaw = this.cameraRig.getYaw().toFixed(3);
    this.container.dataset.cameraPitch = this.cameraRig.getPitchDeg().toFixed(2);
    this.container.dataset.cameraDistance = this.lastCameraDistance.toFixed(3);
    this.container.dataset.cameraY = this.lastCameraY.toFixed(3);
    this.container.dataset.pointerLocked = String(this.input?.isPointerLocked() ?? false);
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer || !this.camera || !this.effects) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.effects.resize(width, height, pixelRatio);
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.disposableGeometries.push(geometry);
    return geometry;
  }

  private trackMaterial<T extends THREE.Material>(material: T): T {
    this.disposableMaterials.push(material);
    return material;
  }
}
