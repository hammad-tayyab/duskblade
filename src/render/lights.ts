import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Vec3 } from '../systems/physics';
import { MAP_PALETTES, type MapMood } from './sky';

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

// Cache RoomEnvironment PMREM texture per renderer so switching maps is instant
const pmremCache = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget>();

const SHADOW_FRUSTUM_HALF = 34;
const SHADOW_MAP_SIZE = 2048;
const SUN_RIG_DISTANCE = 52;

function getOrCreateEnvTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const existing = pmremCache.get(renderer);
  if (existing) {
    return existing;
  }
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnvironment = new RoomEnvironment();
  const envTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
  roomEnvironment.dispose();
  pmremGenerator.dispose();
  pmremCache.set(renderer, envTarget);
  return envTarget;
}

export function createLightingRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  mood: MapMood,
  options: LightingOptions,
): LightingRig {
  const palette = MAP_PALETTES[mood];
  const sunDirection = new THREE.Vector3(...palette.sunPosition).normalize();
  const sunOffset = sunDirection.clone().multiplyScalar(SUN_RIG_DISTANCE);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = palette.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = options.shadowsEnabled;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunIntensity);
  sunLight.name = 'sun-light';
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = options.shadowsEnabled;
  sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 128;
  sunLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
  sunLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
  sunLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
  sunLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
  sunLight.shadow.bias = -0.00055;
  sunLight.shadow.normalBias = 0.048;
  sunLight.shadow.radius = 4.5;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fillLight = new THREE.HemisphereLight(
    palette.skyFillColor,
    palette.groundBounceColor,
    palette.fillIntensity,
  );
  fillLight.name = 'sky-fill-light';
  scene.add(fillLight);

  const envTarget = getOrCreateEnvTarget(renderer);
  const envMapTexture = envTarget.texture;
  scene.environment = envMapTexture;
  scene.environmentIntensity = palette.environmentIntensity;

  // World-space texel snap step to eliminate shadow edge shimmer when camera/player moves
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
