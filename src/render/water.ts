import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export interface ReflectivePondHandle {
  group: THREE.Group;
  update: (elapsedSeconds: number) => void;
  dispose: () => void;
}

export function createReflectivePond(centerX: number, centerZ: number, radius = 9.0): ReflectivePondHandle {
  const group = new THREE.Group();
  group.name = 'countryside-reflective-pond';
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

  // True planar water reflection using Three.js Reflector (per PLAN.md Graphics rule)
  const waterGeo = trackGeo(new THREE.CircleGeometry(radius, 32));
  const reflector = new Reflector(waterGeo, {
    clipBias: 0.003,
    textureWidth: 512,
    textureHeight: 512,
    color: 0x689eb5,
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0.04;
  reflector.name = 'pond-reflector';
  group.add(reflector);

  // Mud/sand shore rim around the pond
  const shoreGeo = trackGeo(new THREE.RingGeometry(radius - 0.1, radius + 1.3, 32));
  shoreGeo.rotateX(-Math.PI / 2);
  const shoreMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9b8c72,
      roughness: 0.92,
      flatShading: true,
    }),
  );
  const shore = new THREE.Mesh(shoreGeo, shoreMat);
  shore.position.y = 0.025;
  shore.receiveShadow = true;
  group.add(shore);

  // Low-poly shore stones
  const stoneGeo = trackGeo(new THREE.DodecahedronGeometry(0.65, 0));
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7c7f82, roughness: 0.88, flatShading: true }),
  );
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.15;
    const dist = radius + 0.35 + (i % 2) * 0.45;
    const rock = new THREE.Mesh(stoneGeo, stoneMat);
    rock.position.set(Math.cos(a) * dist, 0.22, Math.sin(a) * dist);
    rock.scale.set(0.8 + (i % 3) * 0.35, 0.55 + (i % 2) * 0.3, 0.9);
    rock.rotation.y = a;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }

  // Gently bobbing lily pads
  const padGeo = trackGeo(new THREE.CylinderGeometry(0.58, 0.58, 0.04, 10));
  const padMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x458044, roughness: 0.78, flatShading: true }),
  );
  const lilyPads: Array<{ mesh: THREE.Mesh; phase: number }> = [];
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
    pad.position.set(ox, 0.07, oz);
    pad.rotation.y = i * 1.1;
    pad.scale.setScalar(0.8 + (i % 3) * 0.18);
    group.add(pad);
    lilyPads.push({ mesh: pad, phase: i * 0.9 });
  }

  // Low-poly cattail reeds along the far edge
  const reedGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.07, 1.35, 5));
  const reedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x5c7d3c, roughness: 0.88, flatShading: true }),
  );
  const tipGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 6));
  const tipMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x633f24, roughness: 0.9, flatShading: true }),
  );
  for (let i = 0; i < 12; i += 1) {
    const a = 0.25 + (i / 12) * Math.PI * 1.1;
    const dist = radius + 0.15;
    const reed = new THREE.Mesh(reedGeo, reedMat);
    reed.position.set(Math.cos(a) * dist, 0.65, Math.sin(a) * dist);
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.y = 0.55;
    reed.add(tip);
    group.add(reed);
  }

  return {
    group,
    update: (elapsedSeconds: number): void => {
      for (const pad of lilyPads) {
        pad.mesh.position.y = 0.07 + Math.sin(elapsedSeconds * 1.5 + pad.phase) * 0.015;
      }
    },
    dispose: (): void => {
      reflector.dispose();
      for (const g of geometries) {
        g.dispose();
      }
      for (const m of materials) {
        m.dispose();
      }
    },
  };
}
