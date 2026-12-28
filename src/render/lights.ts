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
