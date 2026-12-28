import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';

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
    sunIntensity: 1.22,
    sunPosition: [14, 18, 10],
    skyFillColor: 0xaad0ff,
    groundBounceColor: 0x6b584b,
    fillIntensity: 0.56,
    environmentIntensity: 0.36,
    roadColor: 0x383b40,
    pavementColor: 0xbfb4a4,
    groundColor: 0x5c7448,
    exposure: 1.0,
  },
  countryside: {
    zenithColor: 0x3b84d4,
    horizonColor: 0xcbe8f6,
    fogColor: 0xcce4f0,
    fogDensity: 0.0075,
    sunColor: 0xfff6dc,
    sunIntensity: 1.32,
    sunPosition: [12, 26, 12],
    skyFillColor: 0xc2e2ff,
    groundBounceColor: 0x6d8553,
    fillIntensity: 0.62,
    environmentIntensity: 0.4,
    roadColor: 0x6e5c4a,
    pavementColor: 0xa69884,
    groundColor: 0x5d8540,
    exposure: 1.0,
  },
  snow: {
    zenithColor: 0x2f547f,
    horizonColor: 0xd4e7f7,
    fogColor: 0xc7dcef,
    fogDensity: 0.0095,
    sunColor: 0xdbeeff,
    sunIntensity: 1.18,
    sunPosition: [16, 16, -12],
    skyFillColor: 0xadd2fa,
    groundBounceColor: 0x9bb4cc,
    fillIntensity: 0.64,
    environmentIntensity: 0.42,
    roadColor: 0x5d6875,
    pavementColor: 0x9aa9b8,
    groundColor: 0xd2e0ed,
    exposure: 1.0,
  },
};

export interface SkyAndFogHandle {
  skyMesh: THREE.Mesh;
  cloudGroup: THREE.Group;
  update: (dt: number, playerPos: Vec3, reducedMotion: boolean) => void;
  dispose: () => void;
}

const CLOUD_COLORS: Record<MapMood, { top: number; base: number }> = {
  urban: { top: 0xffe5cc, base: 0xf2be96 },
  countryside: { top: 0xfafdff, base: 0xe3effa },
  snow: { top: 0xe8f1fa, base: 0xc8dced },
};

interface DriftingCloud {
  group: THREE.Group;
  speed: number;
  baseY: number;
  phase: number;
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

  // Drifting low-poly 3D cloud clusters (no bloom, soft atmospheric depth)
  const cloudGroup = new THREE.Group();
  cloudGroup.name = `clouds-${mood}`;
  const cloudColors = CLOUD_COLORS[mood];
  const cloudTopMat = new THREE.MeshStandardMaterial({
    color: cloudColors.top,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.92,
  });
  const cloudBaseMat = new THREE.MeshStandardMaterial({
    color: cloudColors.base,
    roughness: 0.98,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.88,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 0);
  const clouds: DriftingCloud[] = [];
  const cloudCount = 20;

  for (let i = 0; i < cloudCount; i += 1) {
    const cluster = new THREE.Group();
    const seed = (i * 197 + 31) % 997;
    const x = -88 + ((seed * 17) % 176);
    const z = -88 + ((seed * 29 + i * 43) % 176);
    const y = 27 + (seed % 16);
    const scaleBase = 2.6 + (seed % 5) * 0.55;
    const puffCount = 3 + (i % 4);

    for (let p = 0; p < puffCount; p += 1) {
      const mat = p % 2 === 0 ? cloudTopMat : cloudBaseMat;
      const puff = new THREE.Mesh(puffGeo, mat);
      const offsetX = (p - (puffCount - 1) / 2) * scaleBase * 0.95;
      const offsetZ = (((p * 13 + i) % 5) - 2) * 0.7;
      const offsetY = p === Math.floor(puffCount / 2) ? 0.65 : -0.15;
      puff.position.set(offsetX, offsetY, offsetZ);
      const sx = scaleBase * (0.9 + (p % 3) * 0.28);
      const sy = scaleBase * (0.42 + (p === 1 ? 0.16 : 0));
      const sz = scaleBase * (0.78 + ((p + 1) % 2) * 0.25);
      puff.scale.set(sx, sy, sz);
      cluster.add(puff);
    }

    cluster.position.set(x, y, z);
    cloudGroup.add(cluster);
    clouds.push({
      group: cluster,
      speed: 0.7 + (seed % 12) * 0.1,
      baseY: y,
      phase: seed * 0.13,
    });
  }
  scene.add(cloudGroup);

  let cloudElapsed = 0;

  return {
    skyMesh,
    cloudGroup,
    update: (dt: number, _playerPos: Vec3, reducedMotion: boolean): void => {
      if (reducedMotion) {
        return;
      }
      cloudElapsed += dt;
      for (const c of clouds) {
        c.group.position.x += c.speed * dt;
        if (c.group.position.x > 95) {
          c.group.position.x = -95;
        }
        c.group.position.y = c.baseY + Math.sin(cloudElapsed * 0.4 + c.phase) * 0.35;
      }
    },
    dispose: (): void => {
      scene.remove(skyMesh);
      scene.remove(cloudGroup);
      geometry.dispose();
      material.dispose();
      puffGeo.dispose();
      cloudTopMat.dispose();
      cloudBaseMat.dispose();
    },
  };
}
