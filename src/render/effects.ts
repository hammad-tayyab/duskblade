import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import type { GraphicsSettings } from '../systems/storage';
import { MAP_PALETTES, type MapMood } from './sky';

export const BLOOM_DEFAULTS = {
  strength: 0.28,
  radius: 0.38,
  threshold: 1.22,
} as const;

export interface EffectsOptions {
  bloomEnabled: boolean;
  width: number;
  height: number;
  pixelRatio: number;
  mood?: MapMood;
  graphics?: Partial<GraphicsSettings>;
}

export interface PostEffects {
  render: () => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  setBloomEnabled: (enabled: boolean) => void;
  isBloomEnabled: () => boolean;
  setGraphicsSettings: (graphics: GraphicsSettings) => void;
  setMood: (mood: MapMood) => void;
  setSunDirection: (dir: THREE.Vector3) => void;
  setDashBlurIntensity: (amount: number) => void;
  setMotionBlurScale: (scale: number) => void;
  setRenderScale: (scale: number) => void;
  getRenderScale: () => number;
  setMenuVignette: (amount: number) => void;
  resetMotionHistory: () => void;
  getLastFrameStats: () => { calls: number; triangles: number };
  dispose: () => void;
}

interface ColorGradePreset {
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contrast: number;
}

const COLOR_GRADES: Record<MapMood, ColorGradePreset> = {
  urban: {
    lift: [0.014, 0.004, 0.024],
    gamma: [1.02, 0.99, 0.96],
    gain: [1.08, 1.0, 0.91],
    saturation: 1.14,
    contrast: 1.08,
  },
  countryside: {
    lift: [0.004, 0.012, 0.01],
    gamma: [1.02, 1.01, 0.97],
    gain: [1.07, 1.02, 0.9],
    saturation: 1.16,
    contrast: 1.06,
  },
  snow: {
    lift: [-0.008, 0.006, 0.032],
    gamma: [0.98, 1.0, 1.03],
    gain: [1.07, 0.99, 0.98],
    saturation: 1.1,
    contrast: 1.08,
  },
};

// Pass 1: Screen-Space Ambient Occlusion (SSAO) + Volumetric Height Fog + Screen-Space God Rays
const ATMOSPHERE_SSAO_SHADER = {
  uniforms: {
    tScene: { value: null },
    tDepth: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uProjectionInverse: { value: new THREE.Matrix4() },
    uViewProjectionInverse: { value: new THREE.Matrix4() },
    uCameraPos: { value: new THREE.Vector3() },
    uSunDirection: { value: new THREE.Vector3(-0.12, 0.24, -0.96).normalize() },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.65) },
    uSunVisible: { value: 0.0 },
    uFogColor: { value: new THREE.Color(0xe09668) },
    uSunColor: { value: new THREE.Color(0xffc078) },
    uSsaoEnabled: { value: 1.0 },
    uVolumetricsEnabled: { value: 1.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tScene;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform mat4 uProjectionInverse;
    uniform mat4 uViewProjectionInverse;
    uniform vec3 uCameraPos;
    uniform vec3 uSunDirection;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisible;
    uniform vec3 uFogColor;
    uniform vec3 uSunColor;
    uniform float uSsaoEnabled;
    uniform float uVolumetricsEnabled;
    uniform float uTime;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 viewPosFromDepth(vec2 uv, float depth) {
      vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      vec4 view = uProjectionInverse * clip;
      return view.xyz / max(0.0001, view.w);
    }

    vec3 worldPosFromDepth(vec2 uv, float depth) {
      vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
      vec4 world = uViewProjectionInverse * clip;
      return world.xyz / max(0.0001, world.w);
    }

    void main() {
      vec3 color = texture2D(tScene, vUv).rgb;
      float rawDepth = texture2D(tDepth, vUv).r;
      bool isSky = rawDepth >= 0.9992;

      // 1. Screen-Space Ambient Occlusion (rotated 6-sample hemisphere kernel — fast & smooth)
      if (uSsaoEnabled > 0.5 && !isSky) {
        vec3 vp = viewPosFromDepth(vUv, rawDepth);
        float distFromCam = length(vp);
        if (distFromCam < 62.0) {
          vec3 dpdx = dFdx(vp);
          vec3 dpdy = dFdy(vp);
          vec3 vn = normalize(cross(dpdx, dpdy));
          float angle = hash12(vUv * uResolution) * 6.28318;
          mat2 rot = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));

          float occlusion = 0.0;
          float radius = clamp(0.65 / max(1.0, distFromCam * 0.18), 0.004, 0.022);
          float worldRadius = 0.9;
          vec2 offsets[6];
          offsets[0] = vec2(0.28, 0.14);
          offsets[1] = vec2(-0.36, 0.3);
          offsets[2] = vec2(0.2, -0.46);
          offsets[3] = vec2(-0.52, -0.22);
          offsets[4] = vec2(0.7, 0.36);
          offsets[5] = vec2(-0.26, 0.74);

          for (int i = 0; i < 6; i++) {
            vec2 sUv = clamp(vUv + rot * offsets[i] * radius, vec2(0.002), vec2(0.998));
            float sDepth = texture2D(tDepth, sUv).r;
            if (sDepth < 0.9992) {
              vec3 svp = viewPosFromDepth(sUv, sDepth);
              vec3 diff = svp - vp;
              float len = length(diff);
              if (len > 0.02 && len < worldRadius * 2.2) {
                float rangeCheck = smoothstep(worldRadius * 2.2, 0.05, len);
                float facing = max(0.0, dot(vn, diff / len) - 0.18);
                occlusion += facing * rangeCheck;
              }
            }
          }
          float ao = 1.0 - clamp(occlusion * 0.17, 0.0, 0.38);
          color *= mix(1.0, ao, smoothstep(62.0, 24.0, distFromCam));
        }
      }

      // 2. Volumetric Height Mist + Sun Mie Inscattering Fog
      if (uVolumetricsEnabled > 0.5) {
        if (!isSky) {
          vec3 wp = worldPosFromDepth(vUv, rawDepth);
          vec3 toFrag = wp - uCameraPos;
          float dist = length(toFrag);
          vec3 viewDir = toFrag / max(0.001, dist);
          float heightFalloff = exp(-max(0.0, wp.y + 0.5) * 0.22);
          float mist = (1.0 - exp(-dist * 0.0085)) * heightFalloff * 0.32;
          float mie = pow(max(0.0, dot(viewDir, normalize(uSunDirection))), 4.0);
          vec3 fogTint = mix(uFogColor, uSunColor, mie * 0.55);
          color = mix(color, fogTint, clamp(mist, 0.0, 0.42));
        }

        // 3. Screen-Space Volumetric Light Shafts (12-tap jittered golden-hour God Rays)
        if (uSunVisible > 0.01) {
          vec2 deltaUv = (vUv - uSunScreenPos) * (0.8 / 12.0);
          vec2 sampleUv = vUv;
          float jitter = hash12(vUv * uResolution + fract(uTime));
          sampleUv -= deltaUv * jitter * 0.65;
          float decay = 1.0;
          float shafts = 0.0;
          for (int i = 0; i < 12; i++) {
            sampleUv -= deltaUv;
            if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) {
              break;
            }
            float sd = texture2D(tDepth, sampleUv).r;
            float skyMask = smoothstep(0.9985, 0.9996, sd);
            if (skyMask > 0.01) {
              vec3 sc = texture2D(tScene, sampleUv).rgb;
              float lum = dot(sc, vec3(0.299, 0.587, 0.114));
              shafts += skyMask * smoothstep(0.58, 1.85, lum) * decay;
            }
            decay *= 0.91;
          }
          color += uSunColor * (shafts / 12.0) * 0.28 * uSunVisible;
        }
      }

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

// Pass 3: Camera/Dash Velocity Motion Blur + Per-Biome Cinematic Color Grade + Vignette + Dither
const MOTION_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uViewProjectionInverse: { value: new THREE.Matrix4() },
    uPrevViewProjection: { value: new THREE.Matrix4() },
    uMotionBlurEnabled: { value: 1.0 },
    uMotionBlurScale: { value: 1.0 },
    uDashBlur: { value: 0.0 },
    uColorGradeEnabled: { value: 1.0 },
    uLift: { value: new THREE.Vector3(0.014, 0.004, 0.024) },
    uGamma: { value: new THREE.Vector3(1.02, 0.99, 0.96) },
    uGain: { value: new THREE.Vector3(1.08, 1.0, 0.91) },
    uSaturation: { value: 1.14 },
    uContrast: { value: 1.08 },
    uVignette: { value: 0.28 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 uViewProjectionInverse;
    uniform mat4 uPrevViewProjection;
    uniform float uMotionBlurEnabled;
    uniform float uMotionBlurScale;
    uniform float uDashBlur;
    uniform float uColorGradeEnabled;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    varying vec2 vUv;

    float ditherHash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
    }

    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;

      // 1. Velocity-based camera + radial dash motion blur (4-tap fast blur, masked off sky)
      if (uMotionBlurEnabled > 0.5 && uMotionBlurScale > 0.01) {
        float depth = texture2D(tDepth, vUv).r;
        vec2 vel = vec2(0.0);
        if (depth < 0.999) {
          vec4 clip = vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 world = uViewProjectionInverse * clip;
          vec4 prevClip = uPrevViewProjection * world;
          vec2 prevUv = (prevClip.xy / max(0.0001, prevClip.w)) * 0.5 + 0.5;
          vel = (vUv - prevUv) * 0.22 * uMotionBlurScale;
        }
        // Radial speed blur during high-velocity dash
        vec2 radial = (vUv - vec2(0.5)) * uDashBlur * 0.022;
        vec2 blurDir = clamp(vel + radial, vec2(-0.016), vec2(0.016));
        float mag = length(blurDir);
        if (mag > 0.0011) {
          vec3 accum = color;
          float totalW = 1.0;
          for (int i = 1; i <= 4; i++) {
            float t = float(i) / 4.0;
            float w = 1.0 - t * 0.55;
            accum += texture2D(tDiffuse, clamp(vUv - blurDir * t, vec2(0.001), vec2(0.999))).rgb * w;
            totalW += w;
          }
          color = accum / totalW;
        }
      }

      // 2. Per-biome cinematic 3-way Lift / Gamma / Gain + S-curve micro-contrast + Saturation
      if (uColorGradeEnabled > 0.5) {
        vec3 graded = max(vec3(0.0), color);
        graded = graded * uGain + uLift * (1.0 - clamp(graded, 0.0, 1.0));
        graded = pow(max(graded, vec3(0.0001)), vec3(1.0) / max(uGamma, vec3(0.1)));
        // Filmic contrast centered around mid-gray
        graded = max(vec3(0.0), (graded - 0.18) * uContrast + 0.18);
        // Vibrance-aware saturation
        float lum = dot(graded, vec3(0.2126, 0.7152, 0.0722));
        graded = mix(vec3(lum), graded, uSaturation);
        color = max(vec3(0.0), graded);
      }

      // Subtle atmospheric framing vignette + anti-banding dither
      vec2 vc = vUv - 0.5;
      float vig = smoothstep(0.32, 0.92, length(vc));
      color *= 1.0 - vig * uVignette;
      color += ditherHash(vUv * 1024.0) * 0.0025;

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export function createPostEffects(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: EffectsOptions,
): PostEffects {
  let bloomEnabled = options.bloomEnabled;
  let graphics: GraphicsSettings = {
    ssao: options.graphics?.ssao ?? true,
    volumetrics: options.graphics?.volumetrics ?? true,
    motionBlur: options.graphics?.motionBlur ?? true,
    colorGrade: options.graphics?.colorGrade ?? true,
    planarReflections: options.graphics?.planarReflections ?? true,
  };
  let currentMood: MapMood = options.mood ?? 'urban';
  let lastCalls = 0;
  let lastTriangles = 0;
  let hasPrevMatrix = false;
  let elapsed = 0;
  let renderScale = 1.0;
  let baseWidth = Math.max(1, options.width);
  let baseHeight = Math.max(1, options.height);
  let basePixelRatio = options.pixelRatio;
  const computeTargetDims = (): { rtW: number; rtH: number; effPr: number } => {
    const effPr = Math.max(0.5, basePixelRatio * renderScale);
    return {
      rtW: Math.max(1, Math.floor(baseWidth * effPr)),
      rtH: Math.max(1, Math.floor(baseHeight * effPr)),
      effPr,
    };
  };
  const initDims = computeTargetDims();
  const rtW = initDims.rtW;
  const rtH = initDims.rtH;

  renderer.info.autoReset = false;

  // Single HDR scene render target with hardware depth texture (shared by SSAO, God Rays, Fog, Motion Blur)
  const depthTexture = new THREE.DepthTexture(rtW, rtH, THREE.UnsignedIntType);
  depthTexture.minFilter = THREE.NearestFilter;
  depthTexture.magFilter = THREE.NearestFilter;
  const sceneTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
    type: THREE.HalfFloatType,
    samples: 0,
    depthBuffer: true,
    depthTexture,
  });

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(initDims.effPr);
  composer.setSize(baseWidth, baseHeight);

  // Pass 1: SSAO + Volumetric Height Fog + Screen-Space God Rays
  // Pass '' as textureID so EffectComposer never overwrites our tScene HDR target with empty readBuffer
  const atmospherePass = new ShaderPass(ATMOSPHERE_SSAO_SHADER, '');
  atmospherePass.uniforms.tScene.value = sceneTarget.texture;
  atmospherePass.uniforms.tDepth.value = depthTexture;
  atmospherePass.uniforms.uResolution.value.set(rtW, rtH);
  composer.addPass(atmospherePass);

  // Pass 2: Half-resolution HDR Emissive Bloom (4x less GPU fillrate, silkier halo)
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, rtW >> 1), Math.max(1, rtH >> 1)),
    BLOOM_DEFAULTS.strength,
    BLOOM_DEFAULTS.radius,
    BLOOM_DEFAULTS.threshold,
  );
  bloomPass.enabled = bloomEnabled;
  composer.addPass(bloomPass);

  const applyTargetsSize = (): void => {
    const dims = computeTargetDims();
    sceneTarget.setSize(dims.rtW, dims.rtH);
    composer.setPixelRatio(dims.effPr);
    composer.setSize(baseWidth, baseHeight);
    bloomPass.resolution.set(Math.max(1, dims.rtW >> 1), Math.max(1, dims.rtH >> 1));
    atmospherePass.uniforms.uResolution.value.set(dims.rtW, dims.rtH);
    fxaaPass.uniforms.resolution.value.set(1 / dims.rtW, 1 / dims.rtH);
  };

  // Pass 3: Camera/Dash Velocity Motion Blur + Cinematic Color Grading + Vignette
  const motionGradePass = new ShaderPass(MOTION_GRADE_SHADER);
  motionGradePass.uniforms.tDepth.value = depthTexture;
  composer.addPass(motionGradePass);

  // Pass 4: ACESFilmic Tone Mapping & Linear -> sRGB
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Pass 5: Crisp post-tonemap FXAA edge smoothing
  const fxaaPass = new ShaderPass(FXAAShader);
  fxaaPass.uniforms.resolution.value.set(1 / rtW, 1 / rtH);
  composer.addPass(fxaaPass);

  const sunDir = new THREE.Vector3(...MAP_PALETTES[currentMood].sunPosition).normalize();
  const sunWorldPos = new THREE.Vector3();
  const sunProj = new THREE.Vector3();
  const camForward = new THREE.Vector3();
  const vpMatrix = new THREE.Matrix4();
  const vpInverse = new THREE.Matrix4();
  const prevVpMatrix = new THREE.Matrix4();

  const applyMoodUniforms = (mood: MapMood): void => {
    const palette = MAP_PALETTES[mood];
    const grade = COLOR_GRADES[mood];
    sunDir.set(...palette.sunPosition).normalize();
    atmospherePass.uniforms.uSunDirection.value.copy(sunDir);
    atmospherePass.uniforms.uFogColor.value.setHex(palette.fogColor);
    atmospherePass.uniforms.uSunColor.value.setHex(palette.sunColor);

    motionGradePass.uniforms.uLift.value.set(...grade.lift);
    motionGradePass.uniforms.uGamma.value.set(...grade.gamma);
    motionGradePass.uniforms.uGain.value.set(...grade.gain);
    motionGradePass.uniforms.uSaturation.value = grade.saturation;
    motionGradePass.uniforms.uContrast.value = grade.contrast;
  };
  applyMoodUniforms(currentMood);

  const syncToggleUniforms = (): void => {
    bloomPass.enabled = bloomEnabled;
    atmospherePass.uniforms.uSsaoEnabled.value = graphics.ssao ? 1.0 : 0.0;
    atmospherePass.uniforms.uVolumetricsEnabled.value = graphics.volumetrics ? 1.0 : 0.0;
    motionGradePass.uniforms.uMotionBlurEnabled.value = graphics.motionBlur ? 1.0 : 0.0;
    motionGradePass.uniforms.uColorGradeEnabled.value = graphics.colorGrade ? 1.0 : 0.0;
  };
  syncToggleUniforms();

  const anyPostEnabled = (): boolean =>
    bloomEnabled ||
    graphics.ssao ||
    graphics.volumetrics ||
    graphics.motionBlur ||
    graphics.colorGrade;

  return {
    render: (): void => {
      renderer.info.reset();
      if (!anyPostEnabled()) {
        renderer.render(scene, camera);
        lastCalls = renderer.info.render.calls;
        lastTriangles = renderer.info.render.triangles;
        hasPrevMatrix = false;
        return;
      }

      elapsed += 0.016;
      camera.updateMatrixWorld();

      // Render full 3D scene ONCE into HDR + depth render target
      renderer.setRenderTarget(sceneTarget);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);

      // Feed camera matrices to SSAO, height fog, god rays & velocity motion blur
      vpMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      vpInverse.copy(vpMatrix).invert();
      atmospherePass.uniforms.uProjectionInverse.value.copy(camera.projectionMatrixInverse);
      atmospherePass.uniforms.uViewProjectionInverse.value.copy(vpInverse);
      atmospherePass.uniforms.uCameraPos.value.copy(camera.position);
      atmospherePass.uniforms.uTime.value = elapsed;

      // Project distant sun into screen UV for crepuscular god rays
      camera.getWorldDirection(camForward);
      const sunDot = camForward.dot(sunDir);
      sunWorldPos.copy(camera.position).addScaledVector(sunDir, 200);
      sunProj.copy(sunWorldPos).project(camera);
      atmospherePass.uniforms.uSunScreenPos.value.set(
        sunProj.x * 0.5 + 0.5,
        sunProj.y * 0.5 + 0.5,
      );
      atmospherePass.uniforms.uSunVisible.value = THREE.MathUtils.smoothstep(sunDot, 0.05, 0.55);

      // Motion blur reprojection matrix
      motionGradePass.uniforms.uViewProjectionInverse.value.copy(vpInverse);
      if (!hasPrevMatrix) {
        prevVpMatrix.copy(vpMatrix);
        hasPrevMatrix = true;
      }
      motionGradePass.uniforms.uPrevViewProjection.value.copy(prevVpMatrix);

      composer.render();

      prevVpMatrix.copy(vpMatrix);
      lastCalls = renderer.info.render.calls;
      lastTriangles = renderer.info.render.triangles;
    },
    resize: (width: number, height: number, pixelRatio: number): void => {
      baseWidth = Math.max(1, width);
      baseHeight = Math.max(1, height);
      basePixelRatio = pixelRatio;
      applyTargetsSize();
    },
    setBloomEnabled: (enabled: boolean): void => {
      bloomEnabled = enabled;
      syncToggleUniforms();
    },
    isBloomEnabled: (): boolean => bloomEnabled,
    setGraphicsSettings: (next: GraphicsSettings): void => {
      graphics = { ...next };
      syncToggleUniforms();
    },
    setMood: (mood: MapMood): void => {
      currentMood = mood;
      applyMoodUniforms(mood);
      hasPrevMatrix = false;
    },
    setSunDirection: (dir: THREE.Vector3): void => {
      sunDir.copy(dir).normalize();
      atmospherePass.uniforms.uSunDirection.value.copy(sunDir);
    },
    setDashBlurIntensity: (amount: number): void => {
      motionGradePass.uniforms.uDashBlur.value = Math.max(0, Math.min(1, amount));
    },
    setMotionBlurScale: (scale: number): void => {
      motionGradePass.uniforms.uMotionBlurScale.value = Math.max(0, Math.min(1, scale));
    },
    setRenderScale: (scale: number): void => {
      const clamped = Math.max(0.6, Math.min(1.0, scale));
      if (Math.abs(clamped - renderScale) < 0.02) {
        return;
      }
      renderScale = clamped;
      applyTargetsSize();
    },
    getRenderScale: (): number => renderScale,
    setMenuVignette: (amount: number): void => {
      motionGradePass.uniforms.uVignette.value = Math.max(0, Math.min(0.85, amount));
    },
    resetMotionHistory: (): void => {
      hasPrevMatrix = false;
    },
    getLastFrameStats: (): { calls: number; triangles: number } => ({
      calls: lastCalls,
      triangles: lastTriangles,
    }),
    dispose: (): void => {
      renderer.info.autoReset = true;
      depthTexture.dispose();
      sceneTarget.dispose();
      atmospherePass.dispose();
      bloomPass.dispose();
      motionGradePass.dispose();
      outputPass.dispose();
      fxaaPass.dispose();
      composer.dispose();
    },
  };
}
