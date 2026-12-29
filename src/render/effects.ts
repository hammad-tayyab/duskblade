import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export const BLOOM_DEFAULTS = {
  strength: 0.22,
  radius: 0.25,
  threshold: 1.25,
} as const;

export interface EffectsOptions {
  bloomEnabled: boolean;
  width: number;
  height: number;
  pixelRatio: number;
}

export interface PostEffects {
  render: () => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  setBloomEnabled: (enabled: boolean) => void;
  isBloomEnabled: () => boolean;
  getLastFrameStats: () => { calls: number; triangles: number };
  dispose: () => void;
}

export function createPostEffects(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: EffectsOptions,
): PostEffects {
  let bloomEnabled = options.bloomEnabled;
  let lastCalls = 0;
  let lastTriangles = 0;
  const safeWidth = Math.max(1, options.width);
  const safeHeight = Math.max(1, options.height);

  renderer.info.autoReset = false;

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(options.pixelRatio);
  composer.setSize(safeWidth, safeHeight);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(safeWidth, safeHeight),
    BLOOM_DEFAULTS.strength,
    BLOOM_DEFAULTS.radius,
    BLOOM_DEFAULTS.threshold,
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    render: (): void => {
      renderer.info.reset();
      if (bloomEnabled) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
      lastCalls = renderer.info.render.calls;
      lastTriangles = renderer.info.render.triangles;
    },
    resize: (width: number, height: number, pixelRatio: number): void => {
      const nextWidth = Math.max(1, width);
      const nextHeight = Math.max(1, height);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(nextWidth, nextHeight);
      bloomPass.resolution.set(nextWidth, nextHeight);
    },
    setBloomEnabled: (enabled: boolean): void => {
      bloomEnabled = enabled;
    },
    isBloomEnabled: (): boolean => bloomEnabled,
    getLastFrameStats: (): { calls: number; triangles: number } => ({
      calls: lastCalls,
      triangles: lastTriangles,
    }),
    dispose: (): void => {
      renderer.info.autoReset = true;
      renderPass.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
    },
  };
}
