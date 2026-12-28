import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { createPostEffects, type PostEffects } from '../render/effects';
import { createLightingRig, type LightingRig } from '../render/lights';
import { createSkyAndFog, MAP_PALETTES, type SkyAndFogHandle } from '../render/sky';
import { initPhysics, PhysicsWorld } from '../systems/physics';

export interface BootSceneOptions {
  container: HTMLElement;
  shadowsEnabled?: boolean;
  bloomEnabled?: boolean;
}

interface DynamicProp {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
}

export class BootScene {
  private readonly container: HTMLElement;
  private readonly shadowsEnabled: boolean;
  private readonly bloomEnabled: boolean;

  private renderer: THREE.WebGLRenderer | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private sky: SkyAndFogHandle | null = null;
  private lights: LightingRig | null = null;
  private effects: PostEffects | null = null;
  private physics: PhysicsWorld | null = null;
  private dynamicProps: DynamicProp[] = [];
  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableMaterials: THREE.Material[] = [];

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private elapsedSeconds = 0;
  private lastReportedSteps = -1;
  private reducedMotion = false;
  private disposed = false;

  private readonly onResizeBound: () => void;

  public constructor(options: BootSceneOptions) {
    this.container = options.container;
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

    this.container.dataset.scene = 'boot';
    this.container.dataset.rendererReady = 'false';
    this.container.dataset.physicsReady = 'false';
    this.container.dataset.rapierSteps = '0';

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

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200);
    camera.position.set(11, 9, 13);
    camera.lookAt(0, 1.2, 0);
    this.camera = camera;

    this.sky = createSkyAndFog(scene, 'urban');
    this.lights = createLightingRig(scene, renderer, 'urban', {
      shadowsEnabled: this.shadowsEnabled,
    });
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
    this.buildUrbanTestPlaza(scene, this.physics);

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
    this.dynamicProps = [];
  }

  private buildUrbanTestPlaza(scene: THREE.Scene, physics: PhysicsWorld): void {
    const palette = MAP_PALETTES.urban;

    // Ground plaza (top surface at y = 0)
    const groundGeo = this.trackGeometry(new THREE.BoxGeometry(24, 1, 24));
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
    groundMesh.name = 'urban-plaza';
    scene.add(groundMesh);
    physics.addStaticCuboid({ x: 12, y: 0.5, z: 12 }, { x: 0, y: -0.5, z: 0 });

    // Subtle cobblestone inset band for visual depth
    const curbGeo = this.trackGeometry(new THREE.BoxGeometry(10, 0.12, 10));
    const curbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xa4988c,
        roughness: 0.85,
        metalness: 0.05,
        flatShading: true,
      }),
    );
    const curbMesh = new THREE.Mesh(curbGeo, curbMat);
    curbMesh.position.set(0, 0.06, 0);
    curbMesh.receiveShadow = true;
    scene.add(curbMesh);
    physics.addStaticCuboid({ x: 5, y: 0.06, z: 5 }, { x: 0, y: 0.06, z: 0 });

    // Architectural low-poly blocks casting warm late-afternoon shadows
    const blockSpecs: Array<{
      pos: [number, number, number];
      size: [number, number, number];
      color: number;
    }> = [
      { pos: [-7.2, 2.6, -6.4], size: [3.2, 5.2, 3.0], color: 0xc29370 },
      { pos: [-3.5, 1.8, -7.8], size: [3.4, 3.6, 2.2], color: 0xb67b62 },
      { pos: [6.8, 2.1, -6.2], size: [2.8, 4.2, 2.8], color: 0x9c8273 },
      { pos: [-8.2, 1.1, 2.2], size: [2.0, 2.2, 2.0], color: 0xb88f72 },
    ];
    for (const spec of blockSpecs) {
      const geo = this.trackGeometry(new THREE.BoxGeometry(...spec.size));
      const mat = this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: spec.color,
          roughness: 0.82,
          metalness: 0.04,
          flatShading: true,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...spec.pos);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }

    // Brushed-metal low-poly centerpiece to verify environment-map reflections
    const pedestalGeo = this.trackGeometry(new THREE.CylinderGeometry(1.05, 1.25, 0.7, 6));
    const pedestalMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x6e6864,
        roughness: 0.75,
        metalness: 0.15,
        flatShading: true,
      }),
    );
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.set(4.5, 0.35, -1.5);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const metalGeo = this.trackGeometry(new THREE.IcosahedronGeometry(0.95, 1));
    const metalMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xd8dce3,
        metalness: 0.9,
        roughness: 0.18,
        flatShading: true,
      }),
    );
    const metalOrb = new THREE.Mesh(metalGeo, metalMat);
    metalOrb.position.set(4.5, 1.75, -1.5);
    metalOrb.castShadow = true;
    metalOrb.receiveShadow = true;
    metalOrb.name = 'metal-reflection-probe';
    scene.add(metalOrb);

    // Stylized urban street lamps with warm emissive lanterns (showcase subtle bloom)
    this.addStreetLamp(scene, -4.6, 4.6);
    this.addStreetLamp(scene, 5.2, 4.2);
    this.addStreetLamp(scene, -1.2, -4.8);

    // Dynamic low-poly crates driven by Rapier physics
    const crateSpecs: Array<{
      half: number;
      pos: [number, number, number];
      color: number;
    }> = [
      { half: 0.55, pos: [-1.4, 4.0, 0.2], color: 0xd98a4e },
      { half: 0.5, pos: [0.1, 5.6, -0.3], color: 0xc96a4a },
      { half: 0.6, pos: [1.1, 7.2, 0.8], color: 0xe3b15c },
      { half: 0.45, pos: [-0.4, 8.6, 1.1], color: 0x6f8fa8 },
      { half: 0.52, pos: [0.4, 10.2, -0.9], color: 0x8fa87b },
    ];

    for (const spec of crateSpecs) {
      const size = spec.half * 2;
      const geo = this.trackGeometry(new THREE.BoxGeometry(size, size, size));
      const mat = this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: spec.color,
          roughness: 0.65,
          metalness: 0.08,
          flatShading: true,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);

      const body = physics.addDynamicBox(
        { x: spec.half, y: spec.half, z: spec.half },
        { x: spec.pos[0], y: spec.pos[1], z: spec.pos[2] },
        0.28,
      );
      this.dynamicProps.push({ mesh, body });
    }
  }

  private addStreetLamp(scene: THREE.Scene, x: number, z: number): void {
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

    const baseGeo = this.trackGeometry(new THREE.CylinderGeometry(0.18, 0.26, 0.55, 6));
    const base = new THREE.Mesh(baseGeo, poleMat);
    base.position.y = 0.275;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.08, 0.11, 3.6, 6));
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 2.05;
    pole.castShadow = true;
    group.add(pole);

    const lanternGeo = this.trackGeometry(new THREE.OctahedronGeometry(0.32, 0));
    const lantern = new THREE.Mesh(lanternGeo, lanternMat);
    lantern.position.y = 4.05;
    group.add(lantern);

    const capGeo = this.trackGeometry(new THREE.ConeGeometry(0.42, 0.28, 6));
    const cap = new THREE.Mesh(capGeo, poleMat);
    cap.position.y = 4.42;
    cap.castShadow = true;
    group.add(cap);

    scene.add(group);
  }

  private renderFrame(timestamp: number): void {
    if (this.disposed || !this.physics || !this.effects || !this.camera) {
      return;
    }

    const deltaSeconds = Math.max(0, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;
    this.elapsedSeconds += deltaSeconds;

    this.physics.step(deltaSeconds);

    const steps = this.physics.getStepCount();
    if (steps !== this.lastReportedSteps) {
      this.lastReportedSteps = steps;
      this.container.dataset.rapierSteps = String(steps);
    }

    for (const prop of this.dynamicProps) {
      const pos = prop.body.translation();
      const rot = prop.body.rotation();
      prop.mesh.position.set(pos.x, pos.y, pos.z);
      prop.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    }

    if (!this.reducedMotion) {
      const sway = Math.sin(this.elapsedSeconds * 0.25) * 0.9;
      this.camera.position.set(11 + sway, 9, 13 - sway * 0.5);
      this.camera.lookAt(0, 1.2, 0);
    }

    this.effects.render();
    this.rafId = requestAnimationFrame((nextTimestamp: number) => {
      this.renderFrame(nextTimestamp);
    });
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
