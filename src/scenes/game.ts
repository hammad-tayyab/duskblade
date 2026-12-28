import * as THREE from 'three';
import type { ArenaBounds, GameData } from '../data';
import { PlayerController, PlayerVisual } from '../entities/player';
import { createPostEffects, type PostEffects } from '../render/effects';
import { createLightingRig, type LightingRig } from '../render/lights';
import { createSkyAndFog, MAP_PALETTES, type SkyAndFogHandle } from '../render/sky';
import { DesktopInput } from '../systems/input';
import { initPhysics, PhysicsWorld } from '../systems/physics';

export interface GameSceneOptions {
  container: HTMLElement;
  gameData: GameData;
  shadowsEnabled?: boolean;
  bloomEnabled?: boolean;
}

const CAMERA_OFFSET = new THREE.Vector3(0, 14, 12);
const CAMERA_LOOK_HEIGHT = 0.9;
const CAMERA_AIM_LEAD_FACTOR = 0.1;
const CAMERA_AIM_LEAD_MAX = 1.6;
const CAMERA_FOLLOW_DAMPING = 8.5;
const GROUND_AIM_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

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
  private playerController: PlayerController | null = null;
  private playerVisual: PlayerVisual | null = null;
  private reticleGroup: THREE.Group | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec2 = new THREE.Vector2();
  private readonly aimHitPoint = new THREE.Vector3();
  private readonly desiredFocus = new THREE.Vector3();
  private readonly currentFocus = new THREE.Vector3();
  private readonly sunOffset = new THREE.Vector3(...MAP_PALETTES.urban.sunPosition);

  private hasAimPoint = false;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private lastReportedSteps = -1;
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

    const urbanMap = this.gameData.stages.maps.find((m) => m.id === 'urban');
    if (!urbanMap) {
      throw new Error('Missing urban map configuration in stages.json.');
    }
    const arenaBounds = urbanMap.arenaBounds;

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    this.container.replaceChildren(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 220);
    camera.position.copy(CAMERA_OFFSET);
    camera.lookAt(0, CAMERA_LOOK_HEIGHT, 0);
    this.camera = camera;

    this.sky = createSkyAndFog(scene, 'urban');
    this.lights = createLightingRig(scene, renderer, 'urban', {
      shadowsEnabled: this.shadowsEnabled,
    });
    // Slightly widen shadow frustum and attach target so shadows follow the player crisply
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

    this.reticleGroup = this.createAimReticle(scene);
    this.input = new DesktopInput(renderer.domElement);

    this.currentFocus.set(0, CAMERA_LOOK_HEIGHT, 0);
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
    this.reticleGroup = null;
  }

  private buildBoundedUrbanMap(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    bounds: ArenaBounds,
  ): void {
    const palette = MAP_PALETTES.urban;
    const width = bounds.halfWidth * 2;
    const depth = bounds.halfDepth * 2;

    // Outer sidewalk apron for visual framing beyond the playable arena
    const apronGeo = this.trackGeometry(new THREE.BoxGeometry(width + 18, 0.8, depth + 18));
    const apronMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x6f6861,
        roughness: 0.94,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.position.set(0, -0.45, 0);
    apronMesh.receiveShadow = true;
    scene.add(apronMesh);

    // Playable urban plaza ground (top surface at y = 0)
    const groundGeo = this.trackGeometry(new THREE.BoxGeometry(width, 1, depth));
    const groundMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: palette.groundColor,
        roughness: 0.9,
        metalness: 0.05,
        flatShading: true,
      }),
    );
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.set(0, -0.5, 0);
    groundMesh.receiveShadow = true;
    groundMesh.name = 'urban-arena-ground';
    scene.add(groundMesh);
    physics.addStaticCuboid({ x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth }, { x: 0, y: -0.5, z: 0 });

    // Subtle paving cross-bands so movement speed reads clearly against the floor
    const bandMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xa4988c,
        roughness: 0.86,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const nsBand = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(5.5, 0.02, depth - 0.6)),
      bandMat,
    );
    nsBand.position.set(0, 0.01, 0);
    nsBand.receiveShadow = true;
    scene.add(nsBand);

    const ewBand = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width - 0.6, 0.02, 5.5)),
      bandMat,
    );
    ewBand.position.set(0, 0.012, 0);
    ewBand.receiveShadow = true;
    scene.add(ewBand);

    // 4 solid perimeter walls (visual + Rapier static collider flush at ±halfWidth/±halfDepth)
    const wallThickness = 2;
    const wallHeight = 1.65;
    const colliderHeight = 4;
    const wallMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x7b6a5d,
        roughness: 0.84,
        metalness: 0.06,
        flatShading: true,
      }),
    );
    const trimMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xb7a492,
        roughness: 0.78,
        metalness: 0.05,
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

    // Surrounding warm low-poly building silhouettes outside the perimeter walls
    const buildingColors = [0xc29370, 0xb67b62, 0x9c8273, 0xb88f72, 0x8e7265];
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
          roughness: 0.88,
          metalness: 0.04,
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
    }

    // Center-north brushed-metal reflection monument (clear of spawn at 0, 0)
    const monumentX = 0;
    const monumentZ = -8.5;
    const pedestal = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(1.4, 1.65, 0.85, 6)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0x6e6864,
          roughness: 0.78,
          metalness: 0.14,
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
          metalness: 0.9,
          roughness: 0.18,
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

    // Street lamps framing the plaza corners (warm emissive lanterns for bloom)
    const lampPositions: Array<[number, number]> = [
      [-10.5, -10.5],
      [10.5, -10.5],
      [-10.5, 10.5],
      [10.5, 10.5],
    ];
    for (const [lx, lz] of lampPositions) {
      this.addStreetLamp(scene, physics, lx, lz);
    }

    // Obstacle props (planters / crates) with Rapier colliders to test obstacle sliding
    const obstacleSpecs: Array<{
      pos: [number, number];
      size: [number, number, number];
      color: number;
    }> = [
      { pos: [-7.5, 0], size: [2.6, 1.3, 2.6], color: 0x9c6e4c },
      { pos: [7.5, 0], size: [2.6, 1.3, 2.6], color: 0x8f6b53 },
      { pos: [-11.5, -3.5], size: [1.9, 1.8, 1.9], color: 0xc28550 },
      { pos: [11.5, 4.5], size: [2.2, 1.2, 3.2], color: 0x79876e },
      { pos: [0, 9.5], size: [3.2, 1.1, 1.8], color: 0xa6896d },
    ];
    for (const obs of obstacleSpecs) {
      const mat = this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: obs.color,
          roughness: 0.78,
          metalness: 0.06,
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
        color: 0x3a3735,
        metalness: 0.72,
        roughness: 0.42,
        flatShading: true,
      }),
    );
    const lanternMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe2ad,
        emissive: 0xffb85c,
        emissiveIntensity: 2.2,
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

  private createAimReticle(scene: THREE.Scene): THREE.Group {
    const group = new THREE.Group();
    group.name = 'aim-reticle';
    group.visible = false;

    const ringGeo = this.trackGeometry(new THREE.RingGeometry(0.28, 0.38, 20));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: 0xffe2ad,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.03;
    group.add(ring);

    const dotGeo = this.trackGeometry(new THREE.CircleGeometry(0.09, 12));
    dotGeo.rotateX(-Math.PI / 2);
    const dot = new THREE.Mesh(dotGeo, ringMat);
    dot.position.y = 0.035;
    group.add(dot);

    scene.add(group);
    return group;
  }

  private updateAimPoint(): void {
    if (!this.input || !this.camera || !this.reticleGroup) {
      this.hasAimPoint = false;
      return;
    }
    if (!this.input.hasPointer()) {
      this.hasAimPoint = false;
      this.reticleGroup.visible = false;
      return;
    }
    const ndc = this.input.getPointerNdc();
    this.pointerVec2.set(ndc.x, ndc.y);
    this.raycaster.setFromCamera(this.pointerVec2, this.camera);
    const hit = this.raycaster.ray.intersectPlane(GROUND_AIM_PLANE, this.aimHitPoint);
    if (hit) {
      this.hasAimPoint = true;
      this.reticleGroup.position.set(this.aimHitPoint.x, 0, this.aimHitPoint.z);
      this.reticleGroup.visible = true;
    } else {
      this.hasAimPoint = false;
      this.reticleGroup.visible = false;
    }
  }

  private renderFrame(timestamp: number): void {
    if (
      this.disposed ||
      !this.physics ||
      !this.effects ||
      !this.camera ||
      !this.input ||
      !this.playerController ||
      !this.playerVisual
    ) {
      return;
    }

    const deltaSeconds = Math.max(0, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;

    this.updateAimPoint();

    const moveAxes = this.input.getMoveAxes();
    let dashPending = this.input.consumeDashRequest(timestamp);
    const aimWorldX = this.hasAimPoint ? this.aimHitPoint.x : undefined;
    const aimWorldZ = this.hasAimPoint ? this.aimHitPoint.z : undefined;

    this.physics.step(deltaSeconds, (fixedDt: number) => {
      this.playerController?.updateFixed(fixedDt, {
        moveX: moveAxes.x,
        moveZ: moveAxes.z,
        dashRequested: dashPending,
        aimWorldX,
        aimWorldZ,
      });
      dashPending = false;
    });

    const steps = this.physics.getStepCount();
    if (steps !== this.lastReportedSteps) {
      this.lastReportedSteps = steps;
      this.container.dataset.rapierSteps = String(steps);
    }

    this.playerVisual.sync(this.playerController, deltaSeconds);

    const playerPos = this.playerController.getPosition();
    let leadX = 0;
    let leadZ = 0;
    if (this.hasAimPoint && !this.reducedMotion) {
      const rawLeadX = (this.aimHitPoint.x - playerPos.x) * CAMERA_AIM_LEAD_FACTOR;
      const rawLeadZ = (this.aimHitPoint.z - playerPos.z) * CAMERA_AIM_LEAD_FACTOR;
      const leadLen = Math.hypot(rawLeadX, rawLeadZ);
      if (leadLen > CAMERA_AIM_LEAD_MAX) {
        const scale = CAMERA_AIM_LEAD_MAX / leadLen;
        leadX = rawLeadX * scale;
        leadZ = rawLeadZ * scale;
      } else {
        leadX = rawLeadX;
        leadZ = rawLeadZ;
      }
    }

    this.desiredFocus.set(playerPos.x + leadX, CAMERA_LOOK_HEIGHT, playerPos.z + leadZ);
    if (this.reducedMotion) {
      this.currentFocus.copy(this.desiredFocus);
    } else {
      const camBlend = 1 - Math.exp(-CAMERA_FOLLOW_DAMPING * deltaSeconds);
      this.currentFocus.lerp(this.desiredFocus, camBlend);
    }

    this.camera.position.set(
      this.currentFocus.x + CAMERA_OFFSET.x,
      CAMERA_OFFSET.y,
      this.currentFocus.z + CAMERA_OFFSET.z,
    );
    this.camera.lookAt(this.currentFocus);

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
    if (!this.playerController) {
      return;
    }
    const pos = this.playerController.getPosition();
    this.container.dataset.playerX = pos.x.toFixed(3);
    this.container.dataset.playerZ = pos.z.toFixed(3);
    this.container.dataset.playerDashing = String(this.playerController.isDashing());
    this.container.dataset.playerInvulnerable = String(this.playerController.isInvulnerable());
    this.container.dataset.playerInBounds = String(this.playerController.isInsideBounds());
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
