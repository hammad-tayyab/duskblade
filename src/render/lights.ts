import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MAP_PALETTES, type MapMood } from './sky';

export interface LightingOptions {
  shadowsEnabled: boolean;
}

export interface LightingRig {
  sunLight: THREE.DirectionalLight;
  fillLight: THREE.HemisphereLight;
  envMapTexture: THREE.Texture;
  setShadowsEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

export function createLightingRig(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  mood: MapMood,
  options: LightingOptions,
): LightingRig {
  const palette = MAP_PALETTES[mood];

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = palette.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = options.shadowsEnabled;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const sunLight = new THREE.DirectionalLight(palette.sunColor, palette.sunIntensity);
  sunLight.name = 'sun-light';
  sunLight.position.set(...palette.sunPosition);
  sunLight.castShadow = options.shadowsEnabled;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 90;
  sunLight.shadow.camera.left = -34;
  sunLight.shadow.camera.right = 34;
  sunLight.shadow.camera.top = 34;
  sunLight.shadow.camera.bottom = -34;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.032;
  sunLight.shadow.radius = 6;
  sunLight.shadow.blurSamples = 16;
  scene.add(sunLight);

  const fillLight = new THREE.HemisphereLight(
    palette.skyFillColor,
    palette.groundBounceColor,
    palette.fillIntensity,
  );
  fillLight.name = 'sky-fill-light';
  scene.add(fillLight);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnvironment = new RoomEnvironment();
  const envTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
  const envMapTexture = envTarget.texture;
  scene.environment = envMapTexture;
  scene.environmentIntensity = palette.environmentIntensity;

  roomEnvironment.dispose();
  pmremGenerator.dispose();

  return {
    sunLight,
    fillLight,
    envMapTexture,
    setShadowsEnabled: (enabled: boolean): void => {
      renderer.shadowMap.enabled = enabled;
      sunLight.castShadow = enabled;
      renderer.shadowMap.needsUpdate = true;
    },
    dispose: (): void => {
      scene.remove(sunLight);
      scene.remove(fillLight);
      if (scene.environment === envMapTexture) {
        scene.environment = null;
      }
      envTarget.dispose();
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
