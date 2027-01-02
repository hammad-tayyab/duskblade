import * as THREE from 'three';
import type { Vec3 } from '../systems/physics';

export type MapMood = 'urban' | 'countryside' | 'snow' | 'swamp';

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
    zenithColor: 0x358ee8,
    midSkyColor: 0x72bff8,
    horizonColor: 0xdaf0ff,
    fogColor: 0xdaf0ff,
    fogDensity: 0.001,
    sunColor: 0xfff8ea,
    sunDiscColor: 0xfffff8,
    sunHaloColor: 0xfff0cc,
    sunIntensity: 1.6,
    sunPosition: [28, 17, 22],
    skyFillColor: 0xb2c9e0,
    groundBounceColor: 0x6e6860,
    fillIntensity: 0.58,
    environmentIntensity: 0.16,
    roadColor: 0xb4ada0,
    pavementColor: 0xdcd4c6,
    groundColor: 0x629e3c,
    exposure: 1.0,
  },
  countryside: {
    zenithColor: 0x308ae6,
    midSkyColor: 0x6dbcf7,
    horizonColor: 0xdcf2ff,
    fogColor: 0xdcf2ff,
    fogDensity: 0.001,
    sunColor: 0xfff8eb,
    sunDiscColor: 0xfffff8,
    sunHaloColor: 0xfff0cc,
    sunIntensity: 1.6,
    sunPosition: [28, 17, 22],
    skyFillColor: 0xb4cce2,
    groundBounceColor: 0x687456,
    fillIntensity: 0.58,
    environmentIntensity: 0.16,
    roadColor: 0xad967a,
    pavementColor: 0xd6cbb8,
    groundColor: 0x5da038,
    exposure: 1.0,
  },
  snow: {
    zenithColor: 0x3b8ee8,
    midSkyColor: 0x7cc0f6,
    horizonColor: 0xe6f4ff,
    fogColor: 0xe6f4ff,
    fogDensity: 0.0013,
    sunColor: 0xfffdf8,
    sunDiscColor: 0xffffff,
    sunHaloColor: 0xf0f8ff,
    sunIntensity: 1.56,
    sunPosition: [-28, 17, 22],
    skyFillColor: 0xbad2e8,
    groundBounceColor: 0x8a9cae,
    fillIntensity: 0.58,
    environmentIntensity: 0.16,
    roadColor: 0x8a98a8,
    pavementColor: 0xc8d6e2,
    groundColor: 0xedf5fc,
    exposure: 1.0,
  },
  swamp: {
    zenithColor: 0x3b8ec4,
    midSkyColor: 0x7ac4b8,
    horizonColor: 0xd9f0e2,
    fogColor: 0xd9f0e2,
    fogDensity: 0.0017,
    sunColor: 0xfff8e6,
    sunDiscColor: 0xfffff4,
    sunHaloColor: 0xeef5cc,
    sunIntensity: 1.56,
    sunPosition: [28, 17, 22],
    skyFillColor: 0xaac8be,
    groundBounceColor: 0x596b4c,
    fillIntensity: 0.58,
    environmentIntensity: 0.16,
    roadColor: 0x876b4c,
    pavementColor: 0x9aa490,
    groundColor: 0x4c7a3a,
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

const CLOUD_COLORS: Record<MapMood, { top: number; base: number; rim: number }> = {
  urban: { top: 0xffffff, base: 0xd9e5f0, rim: 0xfffef8 },
  countryside: { top: 0xffffff, base: 0xdce7f2, rim: 0xfffef8 },
  snow: { top: 0xffffff, base: 0xd6e4f2, rim: 0xf7fbff },
  swamp: { top: 0xf8fff9, base: 0xcfdcd6, rim: 0xf4fae8 },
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

// Physical Rayleigh + Mie golden-hour atmospheric scattering with procedural wispy backlit clouds
const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDirection;
  uniform vec3 uSunDiscColor;
  uniform vec3 uSunHaloColor;
  uniform vec3 uCloudTop;
  uniform vec3 uCloudBase;
  uniform float uTime;
  uniform float uSunBoost;
  uniform float uShowClouds;
  varying vec3 vLocalDirection;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * valueNoise(p);
      p = rot * p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vLocalDirection);
    vec3 sunDir = normalize(uSunDirection);
    float h = clamp(dir.y, 0.0, 1.0);

    // Clean sunny daytime sky gradient: soft horizon mist -> bright mid sky -> clear azure zenith
    vec3 lowToMid = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.32, h));
    vec3 skyColor = mix(lowToMid, uZenithColor, smoothstep(0.2, 0.85, h));

    // Gentle daytime solar halo (matte-friendly, no blinding glare)
    float sunDot = dot(dir, sunDir);
    float mu = max(sunDot, 0.0);
    float broadHalo = pow(mu, 8.0) * 0.14;
    float tightHalo = pow(mu, 48.0) * 0.28;
    skyColor += uSunHaloColor * broadHalo + uSunDiscColor * tightHalo;

    // Clean crisp daytime sun disc (non-blinding)
    float sunDisc = smoothstep(0.9962, 0.9978, sunDot);
    skyColor = mix(skyColor, uSunDiscColor * (1.08 + 0.08 * uSunBoost), sunDisc);

    // Subtle wispy white daytime clouds
    if (uShowClouds > 0.5 && dir.y > 0.02) {
      vec2 cloudUv = dir.xz / (dir.y + 0.2) * 0.68 + vec2(uTime * 0.01, uTime * 0.003);
      float c1 = fbm(cloudUv);
      float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.006, 0.0));
      float density = smoothstep(0.5, 0.8, c1 * 0.72 + c2 * 0.34);
      density *= smoothstep(0.02, 0.18, dir.y) * smoothstep(0.95, 0.38, h);

      vec3 cColor = mix(uCloudBase, uCloudTop, smoothstep(0.35, 0.82, c2 + mu * 0.15));
      skyColor = mix(skyColor, cColor, density * 0.55);
    }

    // Soft bright ground bounce beneath horizon for clean non-glare IBL
    float below = smoothstep(0.02, -0.22, dir.y);
    skyColor = mix(skyColor, uHorizonColor * 0.88, below);

    gl_FragColor = vec4(skyColor, 1.0);
  }
`;

function buildSkyMaterial(mood: MapMood, sunBoost: number, showClouds: boolean): THREE.ShaderMaterial {
  const palette = MAP_PALETTES[mood];
  const cloudColors = CLOUD_COLORS[mood];
  const sunDirection = new THREE.Vector3(...palette.sunPosition).normalize();
  return new THREE.ShaderMaterial({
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
      uCloudTop: { value: new THREE.Color(cloudColors.top) },
      uCloudBase: { value: new THREE.Color(cloudColors.base) },
      uTime: { value: 0 },
      uSunBoost: { value: sunBoost },
      uShowClouds: { value: showClouds ? 1.0 : 0.0 },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
  });
}

/**
 * Generates a dedicated HDR sky-dome scene representing the active biome's golden-hour sky.
 * Passed into PMREMGenerator.fromScene() to bake realistic golden-hour HDRI environment reflections.
 */
export function createGoldenHourHdriScene(mood: MapMood): THREE.Scene {
  const hdriScene = new THREE.Scene();
  hdriScene.name = `hdri-scene-${mood}`;

  const geo = new THREE.SphereGeometry(24, 32, 20);
  const mat = buildSkyMaterial(mood, 0.85, false);
  const dome = new THREE.Mesh(geo, mat);
  dome.name = `hdri-dome-${mood}`;
  hdriScene.add(dome);

  // Warm ground bounce disc inside the HDRI scene so undersides of metallic armor catch golden earth light
  const palette = MAP_PALETTES[mood];
  const groundGeo = new THREE.CircleGeometry(23, 24);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.groundBounceColor),
    side: THREE.DoubleSide,
  });
  const groundDisc = new THREE.Mesh(groundGeo, groundMat);
  groundDisc.position.y = -4;
  hdriScene.add(groundDisc);

  hdriScene.userData.disposeHdri = (): void => {
    geo.dispose();
    mat.dispose();
    groundGeo.dispose();
    groundMat.dispose();
  };
  return hdriScene;
}

export function createSkyAndFog(scene: THREE.Scene, mood: MapMood): SkyAndFogHandle {
  const palette = MAP_PALETTES[mood];
  const sunDirection = new THREE.Vector3(...palette.sunPosition).normalize();

  scene.background = new THREE.Color(palette.fogColor);
  scene.fog = new THREE.FogExp2(palette.fogColor, palette.fogDensity);

  const geometry = new THREE.SphereGeometry(185, 48, 32);
  const material = buildSkyMaterial(mood, 1.0, true);

  const skyMesh = new THREE.Mesh(geometry, material);
  skyMesh.name = `sky-${mood}`;
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Sculpted faceted puffy low-poly clouds layered across two sky altitudes (matching menu backdrop)
  const cloudGroup = new THREE.Group();
  cloudGroup.name = `clouds-${mood}`;
  const cloudColors = CLOUD_COLORS[mood];
  const cloudTopMat = new THREE.MeshStandardMaterial({
    color: cloudColors.top,
    emissive: cloudColors.top,
    emissiveIntensity: 0.36,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.96,
  });
  const cloudBaseMat = new THREE.MeshStandardMaterial({
    color: cloudColors.base,
    emissive: cloudColors.top,
    emissiveIntensity: 0.22,
    roughness: 0.96,
    metalness: 0,
    flatShading: true,
    transparent: true,
    opacity: 0.92,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);

  const clusters: CloudClusterState[] = [];
  const topPuffs: CloudPuffSpec[] = [];
  const basePuffs: CloudPuffSpec[] = [];
  const cloudCount = 24;

  for (let i = 0; i < cloudCount; i += 1) {
    const seed = (i * 197 + 31) % 997;
    const isHighBank = i >= 14;
    const x = -132 + ((seed * 19 + i * 23) % 264);
    const z = -132 + ((seed * 29 + i * 47) % 264);
    const y = isHighBank ? 46 + (seed % 16) : 31 + (seed % 12);
    const scaleBase = isHighBank ? 4.4 + (seed % 5) * 0.85 : 3.0 + (seed % 5) * 0.65;
    const puffCount = 4 + (i % 3);

    clusters.push({
      x,
      z,
      baseY: y,
      speed: (isHighBank ? 0.38 : 0.65) + (seed % 11) * 0.07,
      phase: seed * 0.13,
    });

    for (let p = 0; p < puffCount; p += 1) {
      const centerIdx = (puffCount - 1) / 2;
      const distFromCenter = Math.abs(p - centerIdx);
      const isCrown = distFromCenter < 0.7;
      const spec: CloudPuffSpec = {
        cloudIndex: i,
        offsetX: (p - centerIdx) * scaleBase * 0.86,
        offsetY: isCrown ? scaleBase * 0.28 : -scaleBase * 0.06,
        offsetZ: (((p * 13 + i) % 5) - 2) * scaleBase * 0.22,
        sx: scaleBase * (isCrown ? 1.18 : 0.85 + (p % 2) * 0.22),
        sy: scaleBase * (isCrown ? 0.64 : 0.44),
        sz: scaleBase * (0.86 + ((p + 1) % 2) * 0.24),
      };
      if (isCrown || p % 2 === 0) {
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
  let cloudSyncAccum = 0;

  const syncCloudMatrices = (): void => {
    for (let i = 0; i < topPuffs.length; i += 1) {
      const pf = topPuffs[i];
      const cl = clusters[pf.cloudIndex];
      const bob = Math.sin(cloudElapsed * 0.35 + cl.phase) * 0.3;
      dummy.position.set(cl.x + pf.offsetX, cl.baseY + bob + pf.offsetY, cl.z + pf.offsetZ);
      dummy.scale.set(pf.sx, pf.sy, pf.sz);
      dummy.updateMatrix();
      topInst.setMatrixAt(i, dummy.matrix);
    }
    topInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < basePuffs.length; i += 1) {
      const pf = basePuffs[i];
      const cl = clusters[pf.cloudIndex];
      const bob = Math.sin(cloudElapsed * 0.35 + cl.phase) * 0.3;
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
      skyMesh.position.set(playerPos.x, 0, playerPos.z);
      if (reducedMotion) {
        return;
      }
      cloudElapsed += dt;
      material.uniforms.uTime.value = cloudElapsed;
      cloudSyncAccum += dt;
      if (cloudSyncAccum >= 0.05) {
        const step = cloudSyncAccum;
        cloudSyncAccum = 0;
        for (const c of clusters) {
          c.x += c.speed * step;
          if (c.x > 112) {
            c.x = -112;
          }
        }
        syncCloudMatrices();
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
