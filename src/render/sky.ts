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
    zenithColor: 0x24305a,
    midSkyColor: 0x714d6c,
    horizonColor: 0xf09252,
    fogColor: 0xe09668,
    fogDensity: 0.0052,
    sunColor: 0xffc078,
    sunDiscColor: 0xfff3cc,
    sunHaloColor: 0xff7b38,
    sunIntensity: 1.48,
    sunPosition: [-5.5, 11.2, -44],
    skyFillColor: 0x8fb0e3,
    groundBounceColor: 0x6b4e40,
    fillIntensity: 0.56,
    environmentIntensity: 0.42,
    roadColor: 0x383b40,
    pavementColor: 0xbfb4a4,
    groundColor: 0x5c7448,
    exposure: 1.0,
  },
  countryside: {
    zenithColor: 0x2e5c9e,
    midSkyColor: 0x847ca2,
    horizonColor: 0xf6aa64,
    fogColor: 0xe8ab79,
    fogDensity: 0.0054,
    sunColor: 0xffcc80,
    sunDiscColor: 0xfff6d6,
    sunHaloColor: 0xff9244,
    sunIntensity: 1.52,
    sunPosition: [11.5, 12.0, -43],
    skyFillColor: 0xa4c6f2,
    groundBounceColor: 0x667d47,
    fillIntensity: 0.58,
    environmentIntensity: 0.42,
    roadColor: 0x6e5c4a,
    pavementColor: 0xa69884,
    groundColor: 0x5b863e,
    exposure: 1.0,
  },
  snow: {
    zenithColor: 0x1e3562,
    midSkyColor: 0x675d8c,
    horizonColor: 0xefa082,
    fogColor: 0xdca596,
    fogDensity: 0.006,
    sunColor: 0xffcca8,
    sunDiscColor: 0xfff4db,
    sunHaloColor: 0xf27d5c,
    sunIntensity: 1.38,
    sunPosition: [-12.5, 11.8, -43],
    skyFillColor: 0x98bee8,
    groundBounceColor: 0x8ea6c2,
    fillIntensity: 0.6,
    environmentIntensity: 0.44,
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

const CLOUD_COLORS: Record<MapMood, { top: number; base: number; rim: number }> = {
  urban: { top: 0xffe4c4, base: 0x9c6d75, rim: 0xffa65e },
  countryside: { top: 0xfff2dc, base: 0xb98c84, rim: 0xffb86b },
  snow: { top: 0xfce6e0, base: 0x937c99, rim: 0xf7a278 },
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

    // Rayleigh-inspired vertical gradient from burnt apricot horizon -> dusk violet -> deep zenith
    vec3 lowToMid = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.34, h));
    vec3 skyColor = mix(lowToMid, uZenithColor, smoothstep(0.22, 0.86, h));

    // Subtle twilight stars in high zenith
    float starMask = smoothstep(0.45, 0.88, h) * smoothstep(0.996, 0.9994, hash21(floor(dir.xz / max(0.2, h) * 180.0)));
    skyColor += vec3(0.9, 0.93, 1.0) * starMask * 0.45 * (1.0 - max(0.0, dot(dir, sunDir)));

    // Henyey-Greenstein-inspired Mie forward scattering around the setting sun
    float sunDot = dot(dir, sunDir);
    float mu = max(sunDot, 0.0);
    float horizonBand = exp(-abs(dir.y - 0.05) * 4.8);
    float sunsetBelt = pow(mu, 2.4) * horizonBand * 0.68;
    skyColor = mix(skyColor, uSunHaloColor * 1.15, clamp(sunsetBelt, 0.0, 0.82));

    float broadMie = pow(mu, 6.0) * 0.42;
    float tightMie = pow(mu, 36.0) * 0.95;
    skyColor += uSunHaloColor * broadMie + uSunDiscColor * tightMie * (0.65 + 0.35 * uSunBoost);

    // Crisp HDR solar orb (> 2.0 luminance so Bloom & God Rays respond dramatically!)
    float sunDisc = smoothstep(0.9942, 0.9964, sunDot);
    skyColor = mix(skyColor, uSunDiscColor * (2.6 * uSunBoost), sunDisc);

    // Procedural wispy backlit golden-hour clouds stretched across the upper sky dome
    if (uShowClouds > 0.5 && dir.y > 0.015) {
      vec2 cloudUv = dir.xz / (dir.y + 0.16) * 0.72 + vec2(uTime * 0.012, uTime * 0.004);
      float c1 = fbm(cloudUv);
      float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.008, 0.0));
      float density = smoothstep(0.46, 0.78, c1 * 0.72 + c2 * 0.34);
      density *= smoothstep(0.015, 0.18, dir.y) * smoothstep(0.95, 0.38, h);

      float silverLining = pow(mu, 6.0) * (1.0 - density * 0.45);
      vec3 cColor = mix(uCloudBase, uCloudTop, smoothstep(0.35, 0.82, c2 + mu * 0.35));
      cColor += uSunDiscColor * silverLining * 0.95;
      skyColor = mix(skyColor, cColor, density * 0.68);
    }

    // Smooth atmospheric ground bounce beneath the horizon (crucial for PMREM IBL!)
    float below = smoothstep(0.02, -0.22, dir.y);
    skyColor = mix(skyColor, uHorizonColor * 0.48, below);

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
  const mat = buildSkyMaterial(mood, 3.8, true);
  const dome = new THREE.Mesh(geo, mat);
  dome.name = `hdri-dome-${mood}`;
  hdriScene.add(dome);

  // Warm ground bounce disc inside the HDRI scene so undersides of metallic armor catch golden earth light
  const palette = MAP_PALETTES[mood];
  const groundGeo = new THREE.CircleGeometry(23, 24);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(palette.groundBounceColor).multiplyScalar(0.85),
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

  // Smooth high-poly drifting 3D sunlit clouds layered in front of procedural sky wisps
  const cloudGroup = new THREE.Group();
  cloudGroup.name = `clouds-${mood}`;
  const cloudColors = CLOUD_COLORS[mood];
  const cloudTopMat = new THREE.MeshStandardMaterial({
    color: cloudColors.top,
    emissive: cloudColors.rim,
    emissiveIntensity: 0.16,
    roughness: 0.94,
    metalness: 0,
    transparent: true,
    opacity: 0.86,
  });
  const cloudBaseMat = new THREE.MeshStandardMaterial({
    color: cloudColors.base,
    roughness: 0.98,
    metalness: 0,
    transparent: true,
    opacity: 0.82,
  });
  const puffGeo = new THREE.SphereGeometry(1, 16, 12);

  const clusters: CloudClusterState[] = [];
  const topPuffs: CloudPuffSpec[] = [];
  const basePuffs: CloudPuffSpec[] = [];
  const cloudCount = 16;

  for (let i = 0; i < cloudCount; i += 1) {
    const seed = (i * 197 + 31) % 997;
    const x = -104 + ((seed * 17) % 208);
    const z = -104 + ((seed * 29 + i * 43) % 208);
    const y = 32 + (seed % 15);
    const scaleBase = 2.8 + (seed % 5) * 0.6;
    const puffCount = 3 + (i % 3);

    clusters.push({
      x,
      z,
      baseY: y,
      speed: 0.55 + (seed % 12) * 0.08,
      phase: seed * 0.13,
    });

    for (let p = 0; p < puffCount; p += 1) {
      const spec: CloudPuffSpec = {
        cloudIndex: i,
        offsetX: (p - (puffCount - 1) / 2) * scaleBase * 0.95,
        offsetY: p === Math.floor(puffCount / 2) ? 0.65 : -0.15,
        offsetZ: (((p * 13 + i) % 5) - 2) * 0.72,
        sx: scaleBase * (0.95 + (p % 3) * 0.28),
        sy: scaleBase * (0.42 + (p === 1 ? 0.14 : 0)),
        sz: scaleBase * (0.8 + ((p + 1) % 2) * 0.25),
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
      for (const c of clusters) {
        c.x += c.speed * dt;
        if (c.x > 112) {
          c.x = -112;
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
