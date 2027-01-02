import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';
import { SHARED_SSS_SUN_DIR } from './pbr-materials';
import { createGoldenHourHdriScene, MAP_PALETTES, type MapMood } from './sky';

export interface LightingOptions {
  shadowsEnabled: boolean;
}

export interface LightingRig {
  sunLight: THREE.DirectionalLight;
  fillLight: THREE.HemisphereLight;
  envMapTexture: THREE.Texture;
  sunDirection: THREE.Vector3;
  updateSunTarget: (focusPos: Vec3) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

// Cache Golden-Hour HDRI PMREM render targets per (renderer, mood) so biome switches are instant
const pmremCacheByRenderer = new WeakMap<
  THREE.WebGLRenderer,
  Partial<Record<MapMood, THREE.WebGLRenderTarget>>
>();

const SHADOW_FRUSTUM_HALF = 32;
const SHADOW_MAP_SIZE =
  typeof navigator !== 'undefined' &&
  typeof navigator.hardwareConcurrency === 'number' &&
  navigator.hardwareConcurrency <= 4
    ? 1024
    : 2048;
const SUN_RIG_DISTANCE = 54;

function getOrCreateGoldenHourEnvTarget(
  renderer: THREE.WebGLRenderer,
  mood: MapMood,
): THREE.WebGLRenderTarget {
  let byMood = pmremCacheByRenderer.get(renderer);
  if (!byMood) {
    byMood = {};
    pmremCacheByRenderer.set(renderer, byMood);
  }
  const existing = byMood[mood];
  if (existing) {
    return existing;
  }
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const hdriScene = createGoldenHourHdriScene(mood);
  const envTarget = pmremGenerator.fromScene(hdriScene, 0.03);
  const disposeHdri = hdriScene.userData.disposeHdri as (() => void) | undefined;
  disposeHdri?.();
  pmremGenerator.dispose();
  byMood[mood] = envTarget;
  return envTarget;
}

export function createLightingRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  mood: MapMood,
  options: LightingOptions,
): LightingRig {
  const palette = MAP_PALETTES[mood];
  // High sunny midday directional angle (~57 deg) so streets, plazas, and the player
  // stay bathed in bright sunlight while buildings, trees, and characters cast tight dark shadows
  const sunSignX = palette.sunPosition[0] < 0 ? -1 : 1;
  const sunDirection = new THREE.Vector3(sunSignX * 22, 42, 16).normalize();
  const sunOffset = sunDirection.clone().multiplyScalar(SUN_RIG_DISTANCE);

  // Sync shared SSS sun direction so all subsurface-scattered materials match the biome sun
  SHARED_SSS_SUN_DIR.copy(sunDirection);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = palette.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = options.shadowsEnabled;
  // Three.js 0.188 uses PCFShadowMap (PCFSoftShadowMap was removed); radius gives silky soft penumbras
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // Strong direct midday sun (casts crisp shadows) paired with low sky fill gives
  // a bright, cheerful sunlit scene where ONLY the cast shadows stay deep and dark
  const sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunIntensity * 1.48);
  sunLight.name = 'sun-light';
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = options.shadowsEnabled;
  sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 136;
  sunLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
  sunLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
  sunLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
  sunLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
  sunLight.shadow.bias = -0.0003;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 1.6;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fillLight = new THREE.HemisphereLight(
    palette.skyFillColor,
    palette.groundBounceColor,
    palette.fillIntensity,
  );
  fillLight.name = 'sky-fill-light';
  scene.add(fillLight);

  // Zero extra ambient light so shadows remain crisp and dark without dimming sunlit surfaces

  const envTarget = getOrCreateGoldenHourEnvTarget(renderer, mood);
  const envMapTexture = envTarget.texture;
  scene.environment = envMapTexture;
  scene.environmentIntensity = palette.environmentIntensity;

  // World-space texel snap step eliminates shadow edge shimmer as the camera/player moves
  const texelSnap = (SHADOW_FRUSTUM_HALF * 2) / SHADOW_MAP_SIZE;

  return {
    sunLight,
    fillLight,
    envMapTexture,
    sunDirection,
    updateSunTarget: (focusPos: Vec3): void => {
      const snappedX = Math.round(focusPos.x / texelSnap) * texelSnap;
      const snappedZ = Math.round(focusPos.z / texelSnap) * texelSnap;
      sunLight.target.position.set(snappedX, 0, snappedZ);
      sunLight.position.set(
        snappedX + sunOffset.x,
        sunOffset.y,
        snappedZ + sunOffset.z,
      );
      sunLight.target.updateMatrixWorld();
    },
    setShadowsEnabled: (enabled: boolean): void => {
      renderer.shadowMap.enabled = enabled;
      sunLight.castShadow = enabled;
      renderer.shadowMap.needsUpdate = true;
    },
    dispose: (): void => {
      scene.remove(sunLight);
      scene.remove(sunLight.target);
      scene.remove(fillLight);
      if (scene.environment === envMapTexture) {
        scene.environment = null;
      }
      sunLight.dispose();
      fillLight.dispose();
    },
  };
}

const RADIAL_POOL_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RADIAL_POOL_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPeakOpacity;
  varying vec2 vUv;
  void main() {
    vec2 centered = vUv * 2.0 - 1.0;
    float d = length(centered);
    // Gaussian falloff eased smoothly to zero well before the quad boundary
    float glow = exp(-d * d * 4.2) * smoothstep(1.0, 0.72, d);
    gl_FragColor = vec4(uColor, glow * uPeakOpacity);
  }
`;

export function createRadialLightPoolMaterial(
  colorHex: number,
  peakOpacity: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPeakOpacity: { value: peakOpacity },
    },
    vertexShader: RADIAL_POOL_VERTEX,
    fragmentShader: RADIAL_POOL_FRAGMENT,
  });
}
