import * as THREE from 'three';
import {
  loadUrbanStreetLayout,
  type ArenaBounds,
  type GameData,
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
  private crosshairEl: HTMLDivElement | null = null;
  private lockHintEl: HTMLDivElement | null = null;

  private readonly sunOffset = new THREE.Vector3(...MAP_PALETTES.urban.sunPosition);

  private rafId: number | null = null;
  private lastTimestamp = 0;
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

    const camera = new THREE.PerspectiveCamera(cameraRules.fov, width / height, 0.1, 220);
    this.camera = camera;

    this.sky = createSkyAndFog(scene, 'urban');
    this.lights = createLightingRig(scene, renderer, 'urban', {
      shadowsEnabled: this.shadowsEnabled,
    });
    this.lights.sunLight.shadow.camera.left = -24;
    this.lights.sunLight.shadow.camera.right = 24;
    this.lights.sunLight.shadow.camera.top = 24;
    this.lights.sunLight.shadow.camera.bottom = -24;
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
    this.buildFinishedUrbanStreet(scene, this.physics, arenaBounds, urbanStreetLayout, registry);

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

  private buildFinishedUrbanStreet(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    bounds: ArenaBounds,
    layout: UrbanStreetLayout,
    registry: LoadedModelRegistry,
  ): void {
    const palette = MAP_PALETTES.urban;
    const width = bounds.halfWidth * 2;
    const depth = bounds.halfDepth * 2;

    // Outer ground apron extending smoothly into the warm fog
    const apronMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width + 80, 0.8, depth + 80)),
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

    // 2. Distinct pavement colour (warm stone sidewalks & perimeter walkway)
    const pavementMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.pavementColor,
        roughness: 0.88,
        metalness: 0.03,
        flatShading: true,
      }),
    );
    const curbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x9e9384,
        roughness: 0.85,
        metalness: 0.04,
        flatShading: true,
      }),
    );

    const nsPavement = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(9.8, 0.02, depth - 0.1)),
      pavementMat,
    );
    nsPavement.position.set(0, 0.01, 0);
    nsPavement.receiveShadow = true;
    nsPavement.name = 'urban-pavement-ns';
    scene.add(nsPavement);

    const ewPavement = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width - 0.1, 0.02, 9.8)),
      pavementMat,
    );
    ewPavement.position.set(0, 0.011, 0);
    ewPavement.receiveShadow = true;
    ewPavement.name = 'urban-pavement-ew';
    scene.add(ewPavement);

    // Perimeter walkway strip flanking the storefronts
    const borderDepth = 2.6;
    const borderSpecs: Array<{ pos: [number, number]; size: [number, number] }> = [
      { pos: [0, -(bounds.halfDepth - borderDepth / 2)], size: [width, borderDepth] },
      { pos: [0, bounds.halfDepth - borderDepth / 2], size: [width, borderDepth] },
      { pos: [-(bounds.halfWidth - borderDepth / 2), 0], size: [borderDepth, depth - borderDepth * 2] },
      { pos: [bounds.halfWidth - borderDepth / 2, 0], size: [borderDepth, depth - borderDepth * 2] },
    ];
    for (const b of borderSpecs) {
      const strip = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(b.size[0], 0.02, b.size[1])),
        pavementMat,
      );
      strip.position.set(b.pos[0], 0.01, b.pos[1]);
      strip.receiveShadow = true;
      scene.add(strip);
    }

    // Crisp raised curb trim lining the road edges
    const curbLen = (bounds.halfDepth - 4.9) - 0.1;
    const curbSegGeoNS = this.trackGeometry(new THREE.BoxGeometry(0.26, 0.09, curbLen));
    const curbSegGeoEW = this.trackGeometry(new THREE.BoxGeometry(curbLen, 0.09, 0.26));
    const curbCenter = 4.9 + curbLen / 2;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const curbNS = new THREE.Mesh(curbSegGeoNS, curbMat);
        curbNS.position.set(sx * 3.15, 0.045, sz * curbCenter);
        curbNS.castShadow = true;
        curbNS.receiveShadow = true;
        scene.add(curbNS);

        const curbEW = new THREE.Mesh(curbSegGeoEW, curbMat);
        curbEW.position.set(sx * curbCenter, 0.045, sz * 3.15);
        curbEW.castShadow = true;
        curbEW.receiveShadow = true;
        scene.add(curbEW);
      }
    }

    // 3. Distinct road colour (dark charcoal asphalt cross-roads + lane dashes + crosswalks)
    const roadMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.roadColor,
        roughness: 0.9,
        metalness: 0.04,
        flatShading: true,
      }),
    );

    const nsRoad = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(6.0, 0.02, depth - 0.1)),
      roadMat,
    );
    nsRoad.position.set(0, 0.02, 0);
    nsRoad.receiveShadow = true;
    nsRoad.name = 'urban-road-ns';
    scene.add(nsRoad);

    const ewRoad = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width - 0.1, 0.02, 6.0)),
      roadMat,
    );
    ewRoad.position.set(0, 0.021, 0);
    ewRoad.receiveShadow = true;
    ewRoad.name = 'urban-road-ew';
    scene.add(ewRoad);

    // Muted road lane markings & zebra crosswalk stripes
    const paintMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xb0a695,
        roughness: 0.88,
        metalness: 0.02,
        flatShading: true,
      }),
    );
    const nsDashGeo = this.trackGeometry(new THREE.BoxGeometry(0.18, 0.008, 1.5));
    const ewDashGeo = this.trackGeometry(new THREE.BoxGeometry(1.5, 0.008, 0.18));
    for (let d = -16; d <= 16; d += 4) {
      if (Math.abs(d) < 6) {
        continue;
      }
      const dashNS = new THREE.Mesh(nsDashGeo, paintMat);
      dashNS.position.set(0, 0.032, d);
      dashNS.receiveShadow = true;
      scene.add(dashNS);

      const dashEW = new THREE.Mesh(ewDashGeo, paintMat);
      dashEW.position.set(d, 0.032, 0);
      dashEW.receiveShadow = true;
      scene.add(dashEW);
    }

    // Zebra crosswalk stripes framing the central intersection
    const cwGeoNS = this.trackGeometry(new THREE.BoxGeometry(0.42, 0.008, 1.25));
    const cwGeoEW = this.trackGeometry(new THREE.BoxGeometry(1.25, 0.008, 0.42));
    for (const s of [-1, 1]) {
      for (let lane = -2.1; lane <= 2.15; lane += 0.84) {
        const stripeNS = new THREE.Mesh(cwGeoNS, paintMat);
        stripeNS.position.set(lane, 0.032, s * 4.05);
        stripeNS.receiveShadow = true;
        scene.add(stripeNS);

        const stripeEW = new THREE.Mesh(cwGeoEW, paintMat);
        stripeEW.position.set(s * 4.05, 0.032, lane);
        stripeEW.receiveShadow = true;
        scene.add(stripeEW);
      }
    }

    // 4 solid tall perimeter Rapier colliders + low stone perimeter curb visuals
    const wallThickness = 2;
    const colliderHeight = 12;
    const perimeterCurbHeight = 0.55;
    const wallSpecs: Array<{
      name: string;
      pos: [number, number, number];
      visualSize: [number, number, number];
      colliderHalf: [number, number, number];
    }> = [
      {
        name: 'wall-north',
        pos: [0, 0, -(bounds.halfDepth + wallThickness / 2)],
        visualSize: [width + wallThickness * 2, perimeterCurbHeight, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-south',
        pos: [0, 0, bounds.halfDepth + wallThickness / 2],
        visualSize: [width + wallThickness * 2, perimeterCurbHeight, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-west',
        pos: [-(bounds.halfWidth + wallThickness / 2), 0, 0],
        visualSize: [wallThickness, perimeterCurbHeight, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
      {
        name: 'wall-east',
        pos: [bounds.halfWidth + wallThickness / 2, 0, 0],
        visualSize: [wallThickness, perimeterCurbHeight, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
    ];
    for (const wall of wallSpecs) {
      const curb = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...wall.visualSize)),
        curbMat,
      );
      curb.position.set(wall.pos[0], perimeterCurbHeight / 2, wall.pos[2]);
      curb.castShadow = true;
      curb.receiveShadow = true;
      curb.name = wall.name;
      scene.add(curb);

      physics.addStaticCuboid(
        { x: wall.colliderHalf[0], y: wall.colliderHalf[1], z: wall.colliderHalf[2] },
        { x: wall.pos[0], y: colliderHeight / 2, z: wall.pos[2] },
      );
    }

    // Instantiate all Kenney CC0 .glb models from urban-street.json
    const streetGroup = new THREE.Group();
    streetGroup.name = 'urban-street-models';
    for (const placement of layout.placements) {
      const instance = registry.instantiate(placement.modelId);
      instance.name = placement.id;
      instance.position.set(...placement.position);
      instance.rotation.y = (placement.rotationYDeg * Math.PI) / 180;
      instance.scale.setScalar(placement.scale);
      streetGroup.add(instance);

      if (placement.collider) {
        physics.addStaticCuboid(
          {
            x: placement.collider.halfExtents[0],
            y: placement.collider.halfExtents[1],
            z: placement.collider.halfExtents[2],
          },
          {
            x: placement.position[0],
            y: placement.collider.offsetY,
            z: placement.position[2],
          },
        );
      }
    }
    scene.add(streetGroup);

    // Metallic reflection finial floating cleanly above the town square fountain
    const finialOrb = new THREE.Mesh(
      this.trackGeometry(new THREE.IcosahedronGeometry(0.62, 1)),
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
    finialOrb.position.set(0, 3.05, -10.5);
    finialOrb.castShadow = true;
    finialOrb.name = 'metal-reflection-probe';
    scene.add(finialOrb);

    // Street lamps with HDR emissive amber lanterns (only lamps exceed bloom threshold 1.25)
    this.addStreetLamps(scene, physics, layout.streetLamps);

    // Street furniture (benches, planters, low avenue gateway barricades)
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
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    const baseGeo = this.trackGeometry(new THREE.CylinderGeometry(0.2, 0.28, 0.55, 6));
    const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.08, 0.11, 3.6, 6));
    const lanternGeo = this.trackGeometry(new THREE.OctahedronGeometry(0.32, 0));
    const capGeo = this.trackGeometry(new THREE.ConeGeometry(0.42, 0.28, 6));
    const poolGeo = this.trackGeometry(new THREE.CircleGeometry(2.4, 20));
    poolGeo.rotateX(-Math.PI / 2);

    for (const lamp of lamps) {
      const [x, z] = lamp.position;
      const group = new THREE.Group();
      group.position.set(x, 0, z);

      const base = new THREE.Mesh(baseGeo, poleMat);
      base.position.y = 0.275;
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

      // Soft additive warm light pool on pavement (zero extra shadow-light cost)
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.y = 0.036;
      group.add(pool);

      scene.add(group);
      physics.addStaticCuboid({ x: 0.28, y: 1.5, z: 0.28 }, { x, y: 1.5, z });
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

    this.playerVisual.sync(this.playerController, deltaSeconds);

    const playerPos = this.playerController.getPosition();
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
