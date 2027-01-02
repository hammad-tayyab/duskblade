import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelManifestEntry } from '../data';
import { createPbrTextureSet, type PbrTextureSet } from './pbr-materials';

export class ModelLoadError extends Error {
  public readonly modelId: string;
  public readonly path: string;

  public constructor(modelId: string, path: string, cause?: unknown) {
    const detail = cause instanceof Error ? cause.message : cause ? String(cause) : 'Unknown error';
    super(`Failed to load model "${modelId}" from ${path}: ${detail}`);
    this.name = 'ModelLoadError';
    this.modelId = modelId;
    this.path = path;
  }
}

export interface LoadedModelRegistry {
  readonly expectedCount: number;
  readonly loadedCount: number;
  instantiate(modelId: string): THREE.Object3D;
  dispose(): void;
}

function normalizeModelMaterials(
  root: THREE.Object3D,
  sharedMicroPbr: PbrTextureSet | null,
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }
    obj.castShadow = true;
    obj.receiveShadow = true;

    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of materials) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        // Keep painted Kenney surfaces rich under golden-hour HDRI + ACES exposure 1.0
        mat.roughness = Math.max(mat.roughness, 0.62);
        mat.metalness = Math.min(mat.metalness, 0.22);
        if (sharedMicroPbr) {
          if (!mat.roughnessMap) {
            mat.roughnessMap = sharedMicroPbr.roughnessMap;
          }
          if (!mat.aoMap) {
            mat.aoMap = sharedMicroPbr.aoMap;
            mat.aoMapIntensity = 0.55;
          }
          if (!mat.bumpMap) {
            mat.bumpMap = sharedMicroPbr.bumpMap;
            mat.bumpScale = 0.016;
          }
        }
        mat.needsUpdate = true;
      }
    }
  });
}

function collectDisposableResources(
  roots: Iterable<THREE.Object3D>,
): {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  textures: Set<THREE.Texture>;
} {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  for (const root of roots) {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) {
        return;
      }
      geometries.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        materials.add(mat);
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.map) textures.add(mat.map);
          if (mat.normalMap) textures.add(mat.normalMap);
          if (mat.roughnessMap) textures.add(mat.roughnessMap);
          if (mat.metalnessMap) textures.add(mat.metalnessMap);
          if (mat.emissiveMap) textures.add(mat.emissiveMap);
          if (mat.aoMap) textures.add(mat.aoMap);
        }
      }
    });
  }

  return { geometries, materials, textures };
}

function loadSingleGltf(
  loader: GLTFLoader,
  entry: ModelManifestEntry,
  sharedMicroPbr: PbrTextureSet | null,
  signal?: AbortSignal,
): Promise<THREE.Object3D> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Model loading aborted', 'AbortError'));
  }

  return new Promise<THREE.Object3D>((resolve, reject) => {
    const onAbort = (): void => {
      reject(new DOMException('Model loading aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    loader.load(
      entry.path,
      (gltf) => {
        signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) {
          reject(new DOMException('Model loading aborted', 'AbortError'));
          return;
        }
        normalizeModelMaterials(gltf.scene, sharedMicroPbr);
        resolve(gltf.scene);
      },
      undefined,
      (error) => {
        signal?.removeEventListener('abort', onAbort);
        reject(new ModelLoadError(entry.id, entry.path, error));
      },
    );
  });
}

export async function loadModelRegistry(
  manifest: readonly ModelManifestEntry[],
  signal?: AbortSignal,
): Promise<LoadedModelRegistry> {
  const loader = new GLTFLoader();
  const templates = new Map<string, THREE.Object3D>();
  const sharedMicroPbr = createPbrTextureSet('stone', 2, 2);
  let disposed = false;

  const results = await Promise.all(
    manifest.map(async (entry) => {
      const scene = await loadSingleGltf(loader, entry, sharedMicroPbr, signal);
      return { id: entry.id, scene };
    }),
  );

  for (const { id, scene } of results) {
    templates.set(id, scene);
  }

  return {
    expectedCount: manifest.length,
    loadedCount: templates.size,
    instantiate(modelId: string): THREE.Object3D {
      if (disposed) {
        throw new Error('ModelRegistry has already been disposed.');
      }
      const template = templates.get(modelId);
      if (!template) {
        throw new ModelLoadError(modelId, '<unknown>', 'Model id not found in registry');
      }
      return template.clone(true);
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      const { geometries, materials, textures } = collectDisposableResources(templates.values());
      for (const tex of textures) {
        tex.dispose();
      }
      sharedMicroPbr?.dispose();
      for (const mat of materials) {
        mat.dispose();
      }
      for (const geo of geometries) {
        geo.dispose();
      }
      templates.clear();
    },
  };
}
