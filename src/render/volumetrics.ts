import * as THREE from 'three';
import { MAP_PALETTES, type MapMood } from './sky';

export interface VolumetricBeamsHandle {
  group: THREE.Group;
  update: (elapsedSeconds: number) => void;
  setVisible: (enabled: boolean) => void;
  dispose: () => void;
}

const VOL_BEAM_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const VOL_BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  void main() {
    // Soft Fresnel radial edge fade eliminates any hard cone geometry silhouette
    float rim = pow(clamp(abs(dot(vNormalView, vViewDir)), 0.0, 1.0), 1.85);
    // Smooth top-to-bottom fade along cone length
    float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
    // Subtle shimmering atmospheric dust modulation
    float shimmer = 0.88 + 0.12 * sin(vUv.y * 14.0 - uTime * 1.4 + vUv.x * 6.283);
    float alpha = rim * vertical * shimmer * uIntensity;
    gl_FragColor = vec4(uColor * alpha, alpha);
  }
`;

function createVolumetricConeMaterial(colorHex: number, intensity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
    },
    vertexShader: VOL_BEAM_VERTEX,
    fragmentShader: VOL_BEAM_FRAGMENT,
  });
}

/**
 * Adds soft additive 3D volumetric golden-hour sun shafts slicing diagonally across the vista
 * plus glowing atmospheric light cones descending from lamps/lanterns.
 */
export function createVolumetricBeams(
  mood: MapMood,
  lampPositions: ReadonlyArray<[number, number, number]>,
): VolumetricBeamsHandle {
  const group = new THREE.Group();
  group.name = `volumetric-beams-${mood}`;

  const palette = MAP_PALETTES[mood];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.ShaderMaterial[] = [];

  // 1. Diagonal golden-hour sun shaft curtains framing the vista
  const sunShaftMat = createVolumetricConeMaterial(
    mood === 'snow' ? 0xffdcc8 : palette.sunColor,
    mood === 'snow' ? 0.11 : 0.13,
  );
  materials.push(sunShaftMat);
  const sunShaftGeo = new THREE.CylinderGeometry(2.8, 7.6, 46, 20, 1, true);
  geometries.push(sunShaftGeo);

  const sunDir = new THREE.Vector3(...palette.sunPosition).normalize();
  const shaftSpots: Array<[number, number, number, number]> = [
    [-12, 13, -18, 1.0],
    [8, 14, -22, 1.15],
    [22, 12, -12, 0.9],
  ];
  for (const [sx, sy, sz, sc] of shaftSpots) {
    const shaft = new THREE.Mesh(sunShaftGeo, sunShaftMat);
    shaft.position.set(sx, sy, sz);
    shaft.scale.setScalar(sc);
    // Align cylinder axis directly along sunlight ray direction
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir);
    shaft.renderOrder = 2;
    group.add(shaft);
  }

  // 2. Soft descending volumetric lantern / street-lamp light cones
  if (lampPositions.length > 0) {
    const lampMat = createVolumetricConeMaterial(0xffbc68, 0.16);
    materials.push(lampMat);
    const lampConeGeo = new THREE.CylinderGeometry(0.18, 2.35, 3.9, 16, 1, true);
    geometries.push(lampConeGeo);

    for (const [lx, ly, lz] of lampPositions) {
      const cone = new THREE.Mesh(lampConeGeo, lampMat);
      cone.position.set(lx, Math.max(1.8, ly - 1.95), lz);
      cone.renderOrder = 2;
      group.add(cone);
    }
  }

  return {
    group,
    update: (elapsedSeconds: number): void => {
      for (const m of materials) {
        m.uniforms.uTime.value = elapsedSeconds;
      }
    },
    setVisible: (enabled: boolean): void => {
      group.visible = enabled;
    },
    dispose: (): void => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
