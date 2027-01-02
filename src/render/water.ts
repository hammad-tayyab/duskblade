import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { applyFoliageSSS } from './pbr-materials';
import { MAP_PALETTES, type MapMood } from './sky';

export interface PlanarReflectionOptions {
  geometry: THREE.BufferGeometry;
  colorHex?: number;
  waterTintHex?: number;
  mood?: MapMood;
  distortionScale?: number;
  fresnelPower?: number;
  frostiness?: number;
  textureSize?: number;
  maxDistance?: number;
  name?: string;
}

export interface PlanarReflectionHandle {
  mesh: Reflector;
  update: (elapsedSeconds: number) => void;
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

const PLANAR_WATER_SHADER = {
  name: 'DuskbladePlanarWaterShader',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.12, 0.24, -0.96).normalize() },
    uSunColor: { value: new THREE.Color(0xffc980) },
    uWaterTint: { value: new THREE.Color(0x1f495e) },
    uDistortion: { value: 0.014 },
    uFresnelPower: { value: 2.8 },
    uFrostiness: { value: 0.0 },
    uFogColor: { value: new THREE.Color(0xe09668) },
    uFogDensity: { value: 0.0052 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUvProj;
    varying vec3 vWorldPos;
    varying vec2 vLocalUv;
    void main() {
      vLocalUv = uv;
      vUvProj = textureMatrix * vec4(position, 1.0);
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uWaterTint;
    uniform float uDistortion;
    uniform float uFresnelPower;
    uniform float uFrostiness;
    uniform vec3 uFogColor;
    uniform float uFogDensity;

    varying vec4 vUvProj;
    varying vec3 vWorldPos;
    varying vec2 vLocalUv;

    void main() {
      vec2 p = vWorldPos.xz;
      float t = uTime;

      // Dual-octave animated ripple normal perturbation
      float w1 = sin(p.x * 1.45 + t * 1.35 + cos(p.y * 1.15 - t * 0.9));
      float w2 = cos(p.y * 2.15 - t * 1.65 + sin(p.x * 1.7 + t * 1.1));
      float w3 = sin((p.x + p.y) * 3.1 + t * 2.0);
      float rippleAtten = 1.0 - uFrostiness * 0.85;
      vec2 grad = vec2(w1 + w3 * 0.45, w2 - w3 * 0.45) * rippleAtten;
      vec3 N = normalize(vec3(grad.x * 0.06, 1.0, grad.y * 0.06));

      // Projectively fetch distorted planar reflection texture (clamped below HDR bloom threshold)
      vec4 projUv = vUvProj;
      projUv.xy += grad * uDistortion * projUv.w;
      vec3 refl = min(texture2DProj(tDiffuse, projUv).rgb, vec3(0.95)) * color;

      // Schlick Fresnel blend between deep tinted water & mirror-like golden-hour sky reflection
      vec3 V = normalize(cameraPosition - vWorldPos);
      float ndv = clamp(dot(N, V), 0.0, 1.0);
      float fresnel = mix(0.28, 0.96, pow(1.0 - ndv, uFresnelPower));
      vec3 baseWater = mix(uWaterTint, vec3(0.76, 0.89, 0.97), uFrostiness * 0.45);
      vec3 finalColor = mix(baseWater, refl, fresnel);

      // Subtle crystalline ice hairline shimmer when frosted
      if (uFrostiness > 0.01) {
        float crack = smoothstep(0.92, 0.99, abs(sin(p.x * 0.95 + sin(p.y * 0.7)) * cos(p.y * 1.05)));
        finalColor = mix(finalColor, vec3(0.92, 0.97, 1.0), crack * uFrostiness * 0.65);
      }

      // Restrained golden-hour sun specular sheen across water ripples (never blows out into bloom)
      vec3 L = normalize(uSunDir);
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0), mix(140.0, 36.0, uFrostiness));
      finalColor += uSunColor * spec * (0.35 - uFrostiness * 0.14);
      finalColor = min(finalColor, vec3(0.98));

      // Match scene exponential distance fog cleanly
      float dist = length(cameraPosition - vWorldPos);
      float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
      finalColor = mix(finalColor, uFogColor, clamp(fogFactor, 0.0, 1.0));

      gl_FragColor = vec4(finalColor, 1.0);
    }
  `,
};

let nextReflectorPhase = 0;

/**
 * Creates a true planar reflection surface (water pond, plaza fountain pool, rain puddle, or frozen glacier pond)
 * with animated ripple distortion, Schlick Fresnel reflections, and golden-hour sun speculars.
 */
export function createPlanarReflectionSurface(
  options: PlanarReflectionOptions,
): PlanarReflectionHandle {
  const mood = options.mood ?? 'countryside';
  const palette = MAP_PALETTES[mood];
  const textureSize = options.textureSize ?? 256;
  const maxDistanceSq = (options.maxDistance ?? 46) ** 2;

  const reflector = new Reflector(options.geometry, {
    clipBias: 0.004,
    textureWidth: textureSize,
    textureHeight: textureSize,
    color: options.colorHex ?? 0xbad6e8,
    multisample: 0,
    shader: PLANAR_WATER_SHADER,
  });

  // Stagger & throttle planar reflection updates (20 Hz per pond, max 1 pond/frame in multi-pond maps)
  const origBeforeRender = reflector.onBeforeRender.bind(reflector);
  const worldPosScratch = new THREE.Vector3();
  let frameCounter = nextReflectorPhase++;
  let hasRenderedOnce = false;
  reflector.onBeforeRender = (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    group: THREE.Group,
  ): void => {
    reflector.getWorldPosition(worldPosScratch);
    if (hasRenderedOnce && camera.position.distanceToSquared(worldPosScratch) > maxDistanceSq) {
      return;
    }
    frameCounter += 1;
    if (hasRenderedOnce && frameCounter % 3 !== 0) {
      return;
    }
    hasRenderedOnce = true;
    origBeforeRender(renderer, scene, camera, geometry, material, group);
  };

  const mat = reflector.material as THREE.ShaderMaterial;
  mat.uniforms.uSunDir.value.set(...palette.sunPosition).normalize();
  mat.uniforms.uSunColor.value.setHex(palette.sunColor);
  mat.uniforms.uWaterTint.value.setHex(options.waterTintHex ?? 0x244f66);
  mat.uniforms.uDistortion.value = options.distortionScale ?? 0.015;
  mat.uniforms.uFresnelPower.value = options.fresnelPower ?? 2.6;
  mat.uniforms.uFrostiness.value = options.frostiness ?? 0.0;
  mat.uniforms.uFogColor.value.setHex(palette.fogColor);
  mat.uniforms.uFogDensity.value = palette.fogDensity;

  reflector.rotation.x = -Math.PI / 2;
  reflector.name = options.name ?? 'planar-reflector';

  return {
    mesh: reflector,
    update: (elapsedSeconds: number): void => {
      mat.uniforms.uTime.value = elapsedSeconds;
    },
    setEnabled: (enabled: boolean): void => {
      reflector.visible = enabled;
    },
    dispose: (): void => {
      reflector.dispose();
    },
  };
}

export interface ReflectivePondHandle {
  group: THREE.Group;
  update: (elapsedSeconds: number) => void;
  setReflectionsEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

export function createReflectivePond(
  centerX: number,
  centerZ: number,
  radius = 9.0,
  mood: MapMood = 'countryside',
  frostiness = 0,
): ReflectivePondHandle {
  const group = new THREE.Group();
  group.name = `${mood}-reflective-pond`;
  group.position.set(centerX, 0, centerZ);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // True Fresnel planar water/ice reflection using upgraded Reflector + matte fallback disc beneath
  const waterGeo = trackGeo(new THREE.CircleGeometry(radius, 48));
  const baseWaterColor =
    frostiness > 0 ? 0x9ac0da : mood === 'swamp' ? 0x1e574e : 0x265f75;
  const fallbackDisc = new THREE.Mesh(
    waterGeo,
    trackMat(
      new THREE.MeshStandardMaterial({
        color: baseWaterColor,
        roughness: frostiness > 0 ? 0.48 : 0.62,
        metalness: 0.04,
      }),
    ),
  );
  fallbackDisc.rotation.x = -Math.PI / 2;
  fallbackDisc.position.y = 0.036;
  fallbackDisc.receiveShadow = true;
  group.add(fallbackDisc);

  const planar = createPlanarReflectionSurface({
    geometry: waterGeo,
    colorHex: frostiness > 0 ? 0xd2ecff : mood === 'swamp' ? 0x9ec8bc : 0xc0dce8,
    waterTintHex: frostiness > 0 ? 0x5c8eb2 : mood === 'swamp' ? 0x194740 : 0x1d4a5e,
    mood,
    distortionScale: frostiness > 0 ? 0.004 : 0.016,
    fresnelPower: frostiness > 0 ? 2.1 : 2.5,
    frostiness,
    textureSize: 256,
    name: `${mood}-pond-reflector`,
  });
  planar.mesh.position.y = 0.045;
  group.add(planar.mesh);

  // Smooth sculpted shore rim
  const shoreGeo = trackGeo(new THREE.RingGeometry(radius - 0.12, radius + 1.35, 48));
  shoreGeo.rotateX(-Math.PI / 2);
  const shoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: frostiness > 0 ? 0xc2d4e6 : 0x9b8c72,
      roughness: frostiness > 0 ? 0.72 : 0.88,
    }),
  );
  const shore = new THREE.Mesh(shoreGeo, shoreMat);
  shore.position.y = 0.025;
  shore.receiveShadow = true;
  group.add(shore);

  // High-poly smooth shore boulders batched into 1 InstancedMesh (16 draw calls -> 1!)
  const stoneGeo = trackGeo(new THREE.IcosahedronGeometry(0.66, 2));
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: frostiness > 0 ? 0x8ea6bf : 0x7c7f82,
      roughness: frostiness > 0 ? 0.42 : 0.78,
      metalness: frostiness > 0 ? 0.18 : 0.04,
    }),
  );
  const rockDummy = new THREE.Object3D();
  const rockInst = new THREE.InstancedMesh(stoneGeo, stoneMat, 16);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.14;
    const dist = radius + 0.35 + (i % 2) * 0.45;
    rockDummy.position.set(Math.cos(a) * dist, 0.2, Math.sin(a) * dist);
    rockDummy.scale.set(0.85 + (i % 3) * 0.32, 0.52 + (i % 2) * 0.26, 0.92);
    rockDummy.rotation.set(0, a, 0);
    rockDummy.updateMatrix();
    rockInst.setMatrixAt(i, rockDummy.matrix);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  rockInst.computeBoundingBox();
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  const lilyPads: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  if (frostiness <= 0.05) {
    // Translucent SSS lily pads + batched instanced cattail reeds (28 reed meshes -> 2 InstancedMeshes!)
    const padGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.56, 0.045, 20));
    const padMat = trackMat(
      applyFoliageSSS(
        new THREE.MeshStandardMaterial({ color: 0x458544, roughness: 0.42 }),
        0x9fe05a,
      ),
    );
    const padOffsets: Array<[number, number]> = [
      [-3.2, 2.8],
      [-2.1, 3.6],
      [3.8, -2.5],
      [2.6, -3.4],
      [0.5, 4.4],
      [-4.1, -1.8],
    ];
    for (let i = 0; i < padOffsets.length; i += 1) {
      const [ox, oz] = padOffsets[i];
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(ox, 0.075, oz);
      pad.rotation.y = i * 1.1;
      pad.scale.setScalar(0.8 + (i % 3) * 0.18);
      pad.userData.dynamicTransform = true;
      group.add(pad);
      lilyPads.push({ mesh: pad, phase: i * 0.9 });
    }

    const reedGeo = trackGeo(new THREE.CylinderGeometry(0.045, 0.07, 1.38, 10));
    const reedMat = trackMat(
      applyFoliageSSS(
        new THREE.MeshStandardMaterial({ color: 0x5c7d3c, roughness: 0.72 }),
        0xb4dc6a,
      ),
    );
    const tipGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 12));
    const tipMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x633f24, roughness: 0.86 }),
    );
    const reedInst = new THREE.InstancedMesh(reedGeo, reedMat, 14);
    const tipInst = new THREE.InstancedMesh(tipGeo, tipMat, 14);
    for (let i = 0; i < 14; i += 1) {
      const a = 0.25 + (i / 14) * Math.PI * 1.15;
      const dist = radius + 0.15;
      const rx = Math.cos(a) * dist;
      const rz = Math.sin(a) * dist;
      rockDummy.position.set(rx, 0.65, rz);
      rockDummy.rotation.set(0, 0, 0);
      rockDummy.scale.set(1, 1, 1);
      rockDummy.updateMatrix();
      reedInst.setMatrixAt(i, rockDummy.matrix);
      rockDummy.position.set(rx, 1.2, rz);
      rockDummy.updateMatrix();
      tipInst.setMatrixAt(i, rockDummy.matrix);
    }
    reedInst.instanceMatrix.needsUpdate = true;
    reedInst.computeBoundingBox();
    reedInst.computeBoundingSphere();
    tipInst.instanceMatrix.needsUpdate = true;
    tipInst.computeBoundingBox();
    tipInst.computeBoundingSphere();
    group.add(reedInst, tipInst);
  }

  return {
    group,
    update: (elapsedSeconds: number): void => {
      planar.update(elapsedSeconds);
      for (const pad of lilyPads) {
        pad.mesh.position.y = 0.075 + Math.sin(elapsedSeconds * 1.45 + pad.phase) * 0.016;
      }
    },
    setReflectionsEnabled: (enabled: boolean): void => {
      planar.setEnabled(enabled);
    },
    dispose: (): void => {
      planar.dispose();
      for (const g of geometries) {
        g.dispose();
      }
      for (const m of materials) {
        m.dispose();
      }
    },
  };
}
