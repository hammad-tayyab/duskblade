import * as THREE from 'three';

export type MapMood = 'urban' | 'countryside' | 'snow';

export interface MapPalette {
  zenithColor: number;
  horizonColor: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPosition: [number, number, number];
  skyFillColor: number;
  groundBounceColor: number;
  fillIntensity: number;
  environmentIntensity: number;
  roadColor: number;
  pavementColor: number;
  groundColor: number;
  exposure: number;
}

export const MAP_PALETTES: Record<MapMood, MapPalette> = {
  urban: {
    zenithColor: 0x476494,
    horizonColor: 0xe6a674,
    fogColor: 0xdca77e,
    fogDensity: 0.0052,
    sunColor: 0xffd2a0,
    sunIntensity: 1.35,
    sunPosition: [14, 18, 10],
    skyFillColor: 0x9ec5ff,
    groundBounceColor: 0x5c4a3e,
    fillIntensity: 0.38,
    environmentIntensity: 0.3,
    roadColor: 0x383b40,
    pavementColor: 0xbfb4a4,
    groundColor: 0x5c7448,
    exposure: 1.0,
  },
  countryside: {
    zenithColor: 0x3b84d4,
    horizonColor: 0xcbe8f6,
    fogColor: 0xcce4f0,
    fogDensity: 0.009,
    sunColor: 0xfff6dc,
    sunIntensity: 1.5,
    sunPosition: [12, 26, 12],
    skyFillColor: 0xb7dcff,
    groundBounceColor: 0x5c7344,
    fillIntensity: 0.45,
    environmentIntensity: 0.35,
    roadColor: 0x6e5c4a,
    pavementColor: 0xa69884,
    groundColor: 0x5d8540,
    exposure: 1.0,
  },
  snow: {
    zenithColor: 0x2f547f,
    horizonColor: 0xd4e7f7,
    fogColor: 0xc7dcef,
    fogDensity: 0.012,
    sunColor: 0xdbeeff,
    sunIntensity: 1.3,
    sunPosition: [16, 16, -12],
    skyFillColor: 0x9ec8f5,
    groundBounceColor: 0x8ca6be,
    fillIntensity: 0.45,
    environmentIntensity: 0.35,
    roadColor: 0x5d6875,
    pavementColor: 0x9aa9b8,
    groundColor: 0xd2e0ed,
    exposure: 1.0,
  },
};

export interface SkyAndFogHandle {
  skyMesh: THREE.Mesh;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDirection;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldDirection = normalize(worldPosition.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  varying vec3 vWorldDirection;
  void main() {
    float h = clamp(vWorldDirection.y, 0.0, 1.0);
    float t = pow(h, 0.65);
    vec3 color = mix(uHorizonColor, uZenithColor, t);
    gl_FragColor = vec4(color, 1.0);
  }
`;

export function createSkyAndFog(scene: THREE.Scene, mood: MapMood): SkyAndFogHandle {
  const palette = MAP_PALETTES[mood];

  scene.background = new THREE.Color(palette.fogColor);
  scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);

  const geometry = new THREE.SphereGeometry(120, 24, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(palette.zenithColor) },
      uHorizonColor: { value: new THREE.Color(palette.horizonColor) },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });

  const skyMesh = new THREE.Mesh(geometry, material);
  skyMesh.name = `sky-${mood}`;
  scene.add(skyMesh);

  return {
    skyMesh,
    dispose: (): void => {
      scene.remove(skyMesh);
      geometry.dispose();
      material.dispose();
    },
  };
}
