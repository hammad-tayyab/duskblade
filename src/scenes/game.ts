import * as THREE from 'three';
import type { ArenaBounds, GameData } from '../data';
import { PlayerController, PlayerVisual } from '../entities/player';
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

  private renderer: THREE.WebGLRenderer | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private sky: SkyAndFogHandle | null = null;
  private lights: LightingRig | null = null;
  private effects: PostEffects | null = null;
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

    this.container.dataset.scene = 'game';
    this.container.dataset.rendererReady = 'false';
    this.container.dataset.physicsReady = 'false';
    this.container.dataset.rapierSteps = '0';
    this.container.dataset.pointerLocked = 'false';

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
    this.lights.sunLight.shadow.camera.left = -22;
    this.lights.sunLight.shadow.camera.right = 22;
    this.lights.sunLight.shadow.camera.top = 22;
    this.lights.sunLight.shadow.camera.bottom = -22;
    this.lights.sunLight.shadow.camera.updateProjectionMatrix();
    scene.add(this.lights.sunLight.target);

    this.effects = createPostEffects(renderer, scene, camera, {
      bloomEnabled: this.bloomEnabled,
      width,
      height,
      pixelRatio,
    });

    const rapier = await initPhysics();
    if (this.disposed) {
      return;
    }

    this.physics = new PhysicsWorld(rapier);
    this.buildBoundedUrbanMap(scene, this.physics, arenaBounds);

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

  private buildBoundedUrbanMap(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    bounds: ArenaBounds,
  ): void {
    const palette = MAP_PALETTES.urban;
    const width = bounds.halfWidth * 2;
    const depth = bounds.halfDepth * 2;

    // Outer ground apron beyond the playable arena
    const apronMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width + 24, 0.8, depth + 24)),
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

    // 1. Distinct ground colour (muted urban courtyard turf/earth)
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

    // 2. Distinct pavement colour (warm light stone/concrete sidewalks & perimeter border)
    const pavementMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.pavementColor,
        roughness: 0.88,
        metalness: 0.03,
        flatShading: true,
      }),
    );

    const nsPavement = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(9.6, 0.02, depth - 0.2)),
      pavementMat,
    );
    nsPavement.position.set(0, 0.01, 0);
    nsPavement.receiveShadow = true;
    nsPavement.name = 'urban-pavement-ns';
    scene.add(nsPavement);

    const ewPavement = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width - 0.2, 0.02, 9.6)),
      pavementMat,
    );
    ewPavement.position.set(0, 0.011, 0);
    ewPavement.receiveShadow = true;
    ewPavement.name = 'urban-pavement-ew';
    scene.add(ewPavement);

    // Perimeter walkway strip inside each wall
    const borderDepth = 2.4;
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

    // 3. Distinct road colour (dark charcoal asphalt cross-roads + muted dashed lane lines)
    const roadMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.roadColor,
        roughness: 0.9,
        metalness: 0.04,
        flatShading: true,
      }),
    );

    const nsRoad = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(6.0, 0.02, depth - 0.2)),
      roadMat,
    );
    nsRoad.position.set(0, 0.02, 0);
    nsRoad.receiveShadow = true;
    nsRoad.name = 'urban-road-ns';
    scene.add(nsRoad);

    const ewRoad = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width - 0.2, 0.02, 6.0)),
      roadMat,
    );
    ewRoad.position.set(0, 0.021, 0);
    ewRoad.receiveShadow = true;
    ewRoad.name = 'urban-road-ew';
    scene.add(ewRoad);

    // Subtle muted road markings
    const dashMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x9b9282,
        roughness: 0.85,
        metalness: 0.02,
        flatShading: true,
      }),
    );
    const nsDashGeo = this.trackGeometry(new THREE.BoxGeometry(0.18, 0.008, 1.5));
    const ewDashGeo = this.trackGeometry(new THREE.BoxGeometry(1.5, 0.008, 0.18));
    for (let d = -16; d <= 16; d += 4) {
      if (Math.abs(d) < 4) {
        continue;
      }
      const dashNS = new THREE.Mesh(nsDashGeo, dashMat);
      dashNS.position.set(0, 0.032, d);
      dashNS.receiveShadow = true;
      scene.add(dashNS);

      const dashEW = new THREE.Mesh(ewDashGeo, dashMat);
      dashEW.position.set(d, 0.032, 0);
      dashEW.receiveShadow = true;
      scene.add(dashEW);
    }

    // 4 solid perimeter walls (visual + tall Rapier colliders so camera never clips out)
    const wallThickness = 2;
    const wallHeight = 1.65;
    const colliderHeight = 12;
    const wallMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x766458,
        roughness: 0.86,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const trimMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xa69483,
        roughness: 0.8,
        metalness: 0.04,
        flatShading: true,
      }),
    );

    const wallSpecs: Array<{
      name: string;
      pos: [number, number, number];
      visualSize: [number, number, number];
      colliderHalf: [number, number, number];
    }> = [
      {
        name: 'wall-north',
        pos: [0, 0, -(bounds.halfDepth + wallThickness / 2)],
        visualSize: [width + wallThickness * 2, wallHeight, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-south',
        pos: [0, 0, bounds.halfDepth + wallThickness / 2],
        visualSize: [width + wallThickness * 2, wallHeight, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-west',
        pos: [-(bounds.halfWidth + wallThickness / 2), 0, 0],
        visualSize: [wallThickness, wallHeight, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
      {
        name: 'wall-east',
        pos: [bounds.halfWidth + wallThickness / 2, 0, 0],
        visualSize: [wallThickness, wallHeight, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
    ];

    for (const wall of wallSpecs) {
      const mesh = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...wall.visualSize)),
        wallMat,
      );
      mesh.position.set(wall.pos[0], wallHeight / 2, wall.pos[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = wall.name;
      scene.add(mesh);

      const trim = new THREE.Mesh(
        this.trackGeometry(
          new THREE.BoxGeometry(wall.visualSize[0] + 0.16, 0.22, wall.visualSize[2] + 0.16),
        ),
        trimMat,
      );
      trim.position.set(wall.pos[0], wallHeight + 0.11, wall.pos[2]);
      trim.castShadow = true;
      trim.receiveShadow = true;
      scene.add(trim);

      physics.addStaticCuboid(
        { x: wall.colliderHalf[0], y: wall.colliderHalf[1], z: wall.colliderHalf[2] },
        { x: wall.pos[0], y: colliderHeight / 2, z: wall.pos[2] },
      );
    }

    // Surrounding warm low-poly building silhouettes with Rapier colliders (prevents camera clipping)
    const buildingColors = [0xb37f5e, 0x9f6a52, 0x8a7265, 0xa87e62, 0x7b6357];
    const buildingSpecs: Array<{
      pos: [number, number];
      size: [number, number, number];
      colorIdx: number;
    }> = [
      { pos: [-16, -26], size: [8, 10, 6], colorIdx: 0 },
      { pos: [-4, -27], size: [9, 13, 6], colorIdx: 1 },
      { pos: [8, -26], size: [8, 9, 6], colorIdx: 2 },
      { pos: [18, -25], size: [7, 12, 6], colorIdx: 3 },
      { pos: [-26, -12], size: [6, 11, 8], colorIdx: 2 },
      { pos: [-27, 2], size: [6, 8, 9], colorIdx: 0 },
      { pos: [-26, 15], size: [6, 12, 7], colorIdx: 4 },
      { pos: [26, -10], size: [6, 9, 8], colorIdx: 3 },
      { pos: [27, 4], size: [6, 13, 8], colorIdx: 1 },
      { pos: [26, 16], size: [6, 8, 7], colorIdx: 4 },
    ];
    for (const b of buildingSpecs) {
      const mat = this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: buildingColors[b.colorIdx],
          roughness: 0.9,
          metalness: 0.03,
          flatShading: true,
        }),
      );
      const mesh = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...b.size)),
        mat,
      );
      mesh.position.set(b.pos[0], b.size[1] / 2, b.pos[1]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      physics.addStaticCuboid(
        { x: b.size[0] / 2, y: b.size[1] / 2, z: b.size[2] / 2 },
        { x: b.pos[0], y: b.size[1] / 2, z: b.pos[1] },
      );
    }

    // Center-north brushed-metal reflection monument (clear of spawn at 0, 0)
    const monumentX = 0;
    const monumentZ = -8.5;
    const pedestal = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(1.4, 1.65, 0.85, 6)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0x625d59,
          roughness: 0.82,
          metalness: 0.12,
          flatShading: true,
        }),
      ),
    );
    pedestal.position.set(monumentX, 0.425, monumentZ);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const metalOrb = new THREE.Mesh(
      this.trackGeometry(new THREE.IcosahedronGeometry(1.05, 1)),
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
    metalOrb.position.set(monumentX, 2.05, monumentZ);
    metalOrb.castShadow = true;
    metalOrb.receiveShadow = true;
    metalOrb.name = 'metal-reflection-probe';
    scene.add(metalOrb);
    physics.addStaticCuboid({ x: 1.5, y: 1.5, z: 1.5 }, { x: monumentX, y: 1.5, z: monumentZ });

    // Street lamps framing the road corners (only lanterns exceed bloom threshold 1.25)
    const lampPositions: Array<[number, number]> = [
      [-10.5, -10.5],
      [10.5, -10.5],
      [-10.5, 10.5],
      [10.5, 10.5],
    ];
    for (const [lx, lz] of lampPositions) {
      this.addStreetLamp(scene, physics, lx, lz);
    }

    // Obstacle props (planters / crates) with Rapier colliders
    const obstacleSpecs: Array<{
      pos: [number, number];
      size: [number, number, number];
      color: number;
    }> = [
      { pos: [-7.8, -5.8], size: [2.6, 1.3, 2.6], color: 0x8f6241 },
      { pos: [7.8, -5.8], size: [2.6, 1.3, 2.6], color: 0x7e5d46 },
      { pos: [-12.5, 6.5], size: [2.1, 1.8, 2.1], color: 0xb27442 },
      { pos: [12.5, 7.5], size: [2.2, 1.2, 3.2], color: 0x67795c },
      { pos: [8.5, 12.5], size: [3.2, 1.1, 1.8], color: 0x99795b },
    ];
    for (const obs of obstacleSpecs) {
      const mat = this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: obs.color,
          roughness: 0.82,
          metalness: 0.04,
          flatShading: true,
        }),
      );
      const mesh = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...obs.size)),
        mat,
      );
      mesh.position.set(obs.pos[0], obs.size[1] / 2, obs.pos[1]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      physics.addStaticCuboid(
        { x: obs.size[0] / 2, y: obs.size[1] / 2, z: obs.size[2] / 2 },
        { x: obs.pos[0], y: obs.size[1] / 2, z: obs.pos[1] },
      );
    }
  }

  private addStreetLamp(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    x: number,
    z: number,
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

    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const base = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.2, 0.28, 0.55, 6)),
      poleMat,
    );
    base.position.y = 0.275;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const pole = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.08, 0.11, 3.6, 6)),
      poleMat,
    );
    pole.position.y = 2.05;
    pole.castShadow = true;
    group.add(pole);

    const lantern = new THREE.Mesh(
      this.trackGeometry(new THREE.OctahedronGeometry(0.32, 0)),
      lanternMat,
    );
    lantern.position.y = 4.05;
    group.add(lantern);

    const cap = new THREE.Mesh(
      this.trackGeometry(new THREE.ConeGeometry(0.42, 0.28, 6)),
      poleMat,
    );
    cap.position.y = 4.42;
    cap.castShadow = true;
    group.add(cap);

    scene.add(group);
    physics.addStaticCuboid({ x: 0.28, y: 1.5, z: 0.28 }, { x, y: 1.5, z });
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
    let jumpPending = this.input.consumeJumpRequest(timestamp);
    let dashPending = this.input.consumeDashRequest(timestamp);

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
