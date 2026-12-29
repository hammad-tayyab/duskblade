import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';

export type MapMood = 'urban' | 'countryside' | 'snow';

export interface MapPalette {
  zenithColor: number;
  midSkyColor: number;
  horizonColor: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunDiscColor: number;
  sunHaloColor: number;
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
    zenithColor: 0x2c3863,
    midSkyColor: 0x695078,
    horizonColor: 0xec9258,
    fogColor: 0xde976c,
    fogDensity: 0.0048,
    sunColor: 0xffc07a,
    sunDiscColor: 0xfff0c4,
    sunHaloColor: 0xff7f3d,
    sunIntensity: 1.38,
    sunPosition: [-5.5, 11.5, -44],
    skyFillColor: 0x8fb0e3,
    groundBounceColor: 0x6b4e40,
    fillIntensity: 0.56,
    environmentIntensity: 0.36,
    roadColor: 0x383b40,
    pavementColor: 0xbfb4a4,
    groundColor: 0x5c7448,
    exposure: 1.0,
  },
  countryside: {
    zenithColor: 0x3664a3,
    midSkyColor: 0x7b7fa8,
    horizonColor: 0xf4a868,
    fogColor: 0xe6ac7c,
    fogDensity: 0.0052,
    sunColor: 0xffcc82,
    sunDiscColor: 0xfff4cf,
    sunHaloColor: 0xff9244,
    sunIntensity: 1.44,
    sunPosition: [11.5, 12.2, -43],
    skyFillColor: 0xa4c6f2,
    groundBounceColor: 0x667d47,
    fillIntensity: 0.6,
    environmentIntensity: 0.38,
    roadColor: 0x6e5c4a,
    pavementColor: 0xa69884,
    groundColor: 0x5b863e,
    exposure: 1.0,
  },
  snow: {
    zenithColor: 0x263f6e,
    midSkyColor: 0x68658c,
    horizonColor: 0xeba188,
    fogColor: 0xdca596,
    fogDensity: 0.0058,
    sunColor: 0xffccb0,
    sunDiscColor: 0xfff2d6,
    sunHaloColor: 0xf27d5c,
    sunIntensity: 1.32,
    sunPosition: [-12.5, 12.0, -43],
    skyFillColor: 0x98bee8,
    groundBounceColor: 0x8ea6c2,
    fillIntensity: 0.62,
    environmentIntensity: 0.4,
    roadColor: 0x5d6875,
    pavementColor: 0x9aa9b8,
    groundColor: 0xd6e2ee,
    exposure: 1.0,
  },
};

export interface SkyAndFogHandle {
  skyMesh: THREE.Mesh;
  cloudGroup: THREE.Group;
  sunDirection: THREE.Vector3;
  update: (dt: number, playerPos: Vec3, reducedMotion: boolean) => void;
  dispose: () => void;
}

const CLOUD_COLORS: Record<MapMood, { top: number; base: number }> = {
  urban: { top: 0xffdfc4, base: 0xd98f70 },
  countryside: { top: 0xfff0d9, base: 0xe6ad84 },
  snow: { top: 0xfce4dc, base: 0xc299a8 },
};

interface CloudPuffSpec {
  cloudIndex: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  sx: number;
  sy: number;
  sz: number;
}

interface CloudClusterState {
  x: number;
  z: number;
  baseY: number;
  speed: number;
  phase: number;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vLocalDirection;
  void main() {
    vLocalDirection = normalize(position);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDirection;
  uniform vec3 uSunDiscColor;
  uniform vec3 uSunHaloColor;
  varying vec3 vLocalDirection;

  void main() {
    vec3 dir = normalize(vLocalDirection);
    float h = clamp(dir.y, 0.0, 1.0);

    // Three-stop twilight-to-sunset vertical gradient
    vec3 lowToMid = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.34, h));
    vec3 skyColor = mix(lowToMid, uZenithColor, smoothstep(0.24, 0.85, h));

    // Azimuthal sunset glow concentrated along the horizon beneath the setting sun
    float sunDot = dot(dir, normalize(uSunDirection));
    float sunPosDot = max(sunDot, 0.0);
    float horizonBand = exp(-abs(dir.y - 0.06) * 5.2);
    float sunsetBelt = pow(sunPosDot, 3.0) * horizonBand * 0.55;
    skyColor = mix(skyColor, uSunHaloColor, clamp(sunsetBelt, 0.0, 0.72));

    // Broad warm atmospheric corona + tight solar bloom around setting sun disc
    float outerHalo = pow(sunPosDot, 10.0) * 0.46;
    float innerGlow = pow(sunPosDot, 58.0) * 0.85;
    skyColor += uSunHaloColor * outerHalo + uSunDiscColor * innerGlow;

    // Stylized unmistakable low-poly setting sun orb sitting cleanly above horizon ridges
    float sunDisc = smoothstep(0.9922, 0.9952, sunDot);
    skyColor = mix(skyColor, uSunDiscColor * 1.18, sunDisc);

    // Subtle below-horizon ground haze blend
    float below = smoothstep(0.0, -0.18, dir.y);
    skyColor = mix(skyColor, uHorizonColor * 0.72, below);

    gl_FragColor = vec4(skyColor, 1.0);
  }
`;

export function createSkyAndFog(scene: THREE.Scene, mood: MapMood): SkyAndFogHandle {
  const palette = MAP_PALETTES[mood];
  const sunDirection = new THREE.Vector3(...palette.sunPosition).normalize();

  scene.background = new THREE.Color(palette.fogColor);
  scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);

  const geometry = new THREE.SphereGeometry(160, 28, 18);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(palette.zenithColor) },
      uMidSkyColor: { value: new THREE.Color(palette.midSkyColor) },
      uHorizonColor: { value: new THREE.Color(palette.horizonColor) },
      uSunDirection: { value: sunDirection.clone() },
      uSunDiscColor: { value: new THREE.Color(palette.sunDiscColor) },
      uSunHaloColor: { value: new THREE.Color(palette.sunHaloColor) },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });

  const skyMesh = new THREE.Mesh(geometry, material);
  skyMesh.name = `sky-${mood}`;
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Drifting low-poly 3D clouds batched into 2 InstancedMeshes (2 draw calls total!)
  const cloudGroup = new THREE.Group();
  cloudGroup.name = `clouds-${mood}`;
  const cloudColors = CLOUD_COLORS[mood];
  const cloudTopMat = new THREE.MeshStandardMaterial({
    color: cloudColors.top,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.9,
  });
  const cloudBaseMat = new THREE.MeshStandardMaterial({
    color: cloudColors.base,
    roughness: 0.98,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.86,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 0);

  const clusters: CloudClusterState[] = [];
  const topPuffs: CloudPuffSpec[] = [];
  const basePuffs: CloudPuffSpec[] = [];
  const cloudCount = 18;

  for (let i = 0; i < cloudCount; i += 1) {
    const seed = (i * 197 + 31) % 997;
    const x = -96 + ((seed * 17) % 192);
    const z = -96 + ((seed * 29 + i * 43) % 192);
    const y = 30 + (seed % 16);
    const scaleBase = 2.6 + (seed % 5) * 0.55;
    const puffCount = 3 + (i % 3);

    clusters.push({
      x,
      z,
      baseY: y,
      speed: 0.65 + (seed % 12) * 0.09,
      phase: seed * 0.13,
    });

    for (let p = 0; p < puffCount; p += 1) {
      const spec: CloudPuffSpec = {
        cloudIndex: i,
        offsetX: (p - (puffCount - 1) / 2) * scaleBase * 0.95,
        offsetY: p === Math.floor(puffCount / 2) ? 0.62 : -0.16,
        offsetZ: (((p * 13 + i) % 5) - 2) * 0.7,
        sx: scaleBase * (0.9 + (p % 3) * 0.28),
        sy: scaleBase * (0.4 + (p === 1 ? 0.15 : 0)),
        sz: scaleBase * (0.78 + ((p + 1) % 2) * 0.25),
      };
      if (p % 2 === 0) {
        topPuffs.push(spec);
      } else {
        basePuffs.push(spec);
      }
    }
  }

  const topInst = new THREE.InstancedMesh(puffGeo, cloudTopMat, topPuffs.length);
  const baseInst = new THREE.InstancedMesh(puffGeo, cloudBaseMat, basePuffs.length);
  topInst.frustumCulled = false;
  baseInst.frustumCulled = false;
  cloudGroup.add(topInst, baseInst);
  scene.add(cloudGroup);

  const dummy = new THREE.Object3D();
  let cloudElapsed = 0;

  const syncCloudMatrices = (): void => {
    for (let i = 0; i < topPuffs.length; i += 1) {
      const pf = topPuffs[i];
      const cl = clusters[pf.cloudIndex];
      const bob = Math.sin(cloudElapsed * 0.4 + cl.phase) * 0.35;
      dummy.position.set(cl.x + pf.offsetX, cl.baseY + bob + pf.offsetY, cl.z + pf.offsetZ);
      dummy.scale.set(pf.sx, pf.sy, pf.sz);
      dummy.updateMatrix();
      topInst.setMatrixAt(i, dummy.matrix);
    }
    topInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < basePuffs.length; i += 1) {
      const pf = basePuffs[i];
      const cl = clusters[pf.cloudIndex];
      const bob = Math.sin(cloudElapsed * 0.4 + cl.phase) * 0.35;
      dummy.position.set(cl.x + pf.offsetX, cl.baseY + bob + pf.offsetY, cl.z + pf.offsetZ);
      dummy.scale.set(pf.sx, pf.sy, pf.sz);
      dummy.updateMatrix();
      baseInst.setMatrixAt(i, dummy.matrix);
    }
    baseInst.instanceMatrix.needsUpdate = true;
  };
  syncCloudMatrices();

  return {
    skyMesh,
    cloudGroup,
    sunDirection,
    update: (dt: number, playerPos: Vec3, reducedMotion: boolean): void => {
      // Anchor sky dome around player so the setting sun remains fixed on the infinite horizon
      skyMesh.position.set(playerPos.x, 0, playerPos.z);
      if (reducedMotion) {
        return;
      }
      cloudElapsed += dt;
      for (const c of clusters) {
        c.x += c.speed * dt;
        if (c.x > 105) {
          c.x = -105;
        }
      }
      syncCloudMatrices();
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
