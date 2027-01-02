import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export const QUATERNIUS_MODEL_MANIFEST = {
  // Urban buildings (Quaternius Buildings Pack)
  'q-building-1-small': '/models/urban-quaternius/buildings/building-1-small.glb',
  'q-building-1-large': '/models/urban-quaternius/buildings/building-1-large.glb',
  'q-building-2-small': '/models/urban-quaternius/buildings/building-2-small.glb',
  'q-building-2-large': '/models/urban-quaternius/buildings/building-2-large.glb',
  'q-building-3-small': '/models/urban-quaternius/buildings/building-3-small.glb',
  'q-building-3-large': '/models/urban-quaternius/buildings/building-3-large.glb',
  'q-building-4': '/models/urban-quaternius/buildings/building-4.glb',
  'q-house-1': '/models/urban-quaternius/buildings/house-1.glb',
  'q-house-2': '/models/urban-quaternius/buildings/house-2.glb',

  // Urban street cobblestones, lights & signs (Quaternius Medieval Village & Modular Streets Packs)
  'q-path-straight': '/models/urban-quaternius/streets/path-straight.glb',
  'q-path-square': '/models/urban-quaternius/streets/path-square.glb',
  'q-floor-modular': '/models/urban-quaternius/streets/floor-modular.glb',
  'q-streetlight-single': '/models/urban-quaternius/streets/streetlight-single.glb',
  'q-streetlight-double': '/models/urban-quaternius/streets/streetlight-double.glb',
  'q-traffic-light': '/models/urban-quaternius/streets/traffic-light.glb',
  'q-sign-stop': '/models/urban-quaternius/streets/sign-stop.glb',
  'q-sign-no-parking': '/models/urban-quaternius/streets/sign-no-parking.glb',

  // Urban props & park foliage (Quaternius Medieval Village, Survival & Simple Nature Packs)
  'q-bench-1': '/models/urban-quaternius/props/bench-1.glb',
  'q-bench-2': '/models/urban-quaternius/props/bench-2.glb',
  'q-crate': '/models/urban-quaternius/props/crate.glb',
  'q-barrel': '/models/urban-quaternius/props/barrel.glb',
  'q-bags': '/models/urban-quaternius/props/bags.glb',
  'q-market-stand': '/models/urban-quaternius/props/market-stand.glb',
  'q-cart': '/models/urban-quaternius/props/cart.glb',
  'q-well': '/models/urban-quaternius/props/well.glb',
  'q-fence': '/models/urban-quaternius/props/fence.glb',
  'q-rock-1': '/models/urban-quaternius/props/rock-1.glb',
  'q-trashcan': '/models/urban-quaternius/props/trashcan.glb',
  'q-tree-1': '/models/urban-quaternius/props/tree-1.glb',
  'q-tree-2': '/models/urban-quaternius/props/tree-2.glb',
  'q-tree-3': '/models/urban-quaternius/props/tree-3.glb',
  'q-bush-1': '/models/urban-quaternius/props/bush-1.glb',

  // Biome buildings, landmarks, nature, crops & horizon vistas (Quaternius CC0)
  'q-mill': '/models/biomes/mill.glb',
  'q-stable': '/models/biomes/stable.glb',
  'q-house-m1': '/models/biomes/house-m1.glb',
  'q-house-m2': '/models/biomes/house-m2.glb',
  'q-house-m3': '/models/biomes/house-m3.glb',
  'q-house-m4': '/models/biomes/house-m4.glb',
  'q-inn': '/models/biomes/inn.glb',
  'q-blacksmith': '/models/biomes/blacksmith.glb',
  'q-bell-tower': '/models/biomes/bell-tower.glb',
  'q-gazebo': '/models/biomes/gazebo.glb',
  'q-market-stand-2': '/models/biomes/market-stand-2.glb',
  'q-watchtower': '/models/biomes/watchtower.glb',
  'q-wall-gate': '/models/biomes/wall-gate.glb',
  'q-banner': '/models/biomes/banner.glb',
  'q-town-center': '/models/biomes/town-center.glb',
  'q-windmill-distant': '/models/biomes/windmill-distant.glb',
  'q-hay': '/models/biomes/hay.glb',
  'q-bonfire': '/models/biomes/bonfire.glb',
  'q-tent': '/models/biomes/tent.glb',
  'q-boat': '/models/biomes/boat.glb',
  'q-logs': '/models/biomes/logs.glb',
  'q-wheat': '/models/biomes/wheat.glb',
  'q-pumpkin': '/models/biomes/pumpkin.glb',
  'q-tree-common-1': '/models/biomes/tree-common-1.glb',
  'q-tree-common-2': '/models/biomes/tree-common-2.glb',
  'q-tree-autumn-1': '/models/biomes/tree-autumn-1.glb',
  'q-tree-birch-1': '/models/biomes/tree-birch-1.glb',
  'q-tree-pine-1': '/models/biomes/tree-pine-1.glb',
  'q-tree-pine-2': '/models/biomes/tree-pine-2.glb',
  'q-tree-pine-snow-1': '/models/biomes/tree-pine-snow-1.glb',
  'q-tree-pine-snow-2': '/models/biomes/tree-pine-snow-2.glb',
  'q-tree-birch-snow-1': '/models/biomes/tree-birch-snow-1.glb',
  'q-bush-snow-1': '/models/biomes/bush-snow-1.glb',
  'q-rock-moss-1': '/models/biomes/rock-moss-1.glb',
  'q-rock-moss-2': '/models/biomes/rock-moss-2.glb',
  'q-rock-snow-1': '/models/biomes/rock-snow-1.glb',
  'q-rock-snow-2': '/models/biomes/rock-snow-2.glb',
  'q-flowers': '/models/biomes/flowers.glb',
  'q-lilypad': '/models/biomes/lilypad.glb',
  'q-mountain-group-1': '/models/biomes/mountain-group-1.glb',
  'q-mountain-group-2': '/models/biomes/mountain-group-2.glb',
  'q-mountain-single': '/models/biomes/mountain-single.glb',
  'q-willow-1': '/models/biomes/willow-1.glb',
  'q-willow-2': '/models/biomes/willow-2.glb',
  'q-willow-dead-1': '/models/biomes/willow-dead-1.glb',
  'q-willow-dead-2': '/models/biomes/willow-dead-2.glb',
  'q-tree-dead-1': '/models/biomes/tree-dead-1.glb',
  'q-stump-moss': '/models/biomes/stump-moss.glb',
  'q-log-moss': '/models/biomes/log-moss.glb',
  'q-swamp-fern-1': '/models/biomes/swamp-fern-1.glb',
  'q-swamp-fern-2': '/models/biomes/swamp-fern-2.glb',
  'q-torch-fire': '/models/biomes/torch-fire.glb',
  'q-skull': '/models/biomes/skull.glb',

  // RPG chests, crystals & loot pickups (Quaternius RPG Items Pack)
  'q-chest-closed': '/models/items/chest-closed.glb',
  'q-chest-open': '/models/items/chest-open.glb',
  'q-chest-gold': '/models/items/chest-gold.glb',
  'q-crystal': '/models/items/crystal.glb',
  'q-coin': '/models/items/coin.glb',
  'q-heart': '/models/items/heart.glb',
  'q-crown': '/models/items/crown.glb',

  // Player Knight hero & weapons/shield
  'q-knight-hero': '/models/player/knight-hero.glb',
  'q-helmet-1': '/models/player/helmet-1.glb',
  'q-shoulder-pads': '/models/player/shoulder-pads.glb',
  'q-shield-heater': '/models/player/shield-heater.glb',
  'q-sword': '/models/player/sword.glb',
  'q-short-sword': '/models/player/short-sword.glb',
  'q-claymore': '/models/player/claymore.glb',
  'q-axe-double': '/models/player/axe-double.glb',
  'q-spear': '/models/player/spear.glb',
  'q-bow-wooden': '/models/player/bow-wooden.glb',
  'q-assault-rifle': '/models/player/assault-rifle.glb',
  'q-throwing-hatchet': '/models/player/throwing-hatchet.glb',

  // All biome enemies & bosses (Quaternius Modular Characters, Animals, Enemies & Mech Packs)
  'q-villager-a': '/models/enemies/villager-a.glb',
  'q-villager-b': '/models/enemies/villager-b.glb',
  'q-villager-woman': '/models/enemies/villager-woman.glb',
  'q-stray-dog-husky': '/models/enemies/stray-dog-husky.glb',
  'q-stray-dog-shiba': '/models/enemies/stray-dog-shiba.glb',
  'q-wolf': '/models/enemies/wolf.glb',
  'q-wild-boar': '/models/enemies/wild-boar.glb',
  'q-crow': '/models/enemies/crow.glb',
  'q-farmer': '/models/enemies/farmer.glb',
  'q-adventurer-man': '/models/enemies/adventurer-man.glb',
  'q-adventurer-woman': '/models/enemies/adventurer-woman.glb',
  'q-witch': '/models/enemies/witch.glb',
  'q-king': '/models/enemies/king.glb',
  'q-thrower': '/models/enemies/thrower.glb',
  'q-weaponized-villager': '/models/enemies/weaponized-villager.glb',
  'q-weapon-club': '/models/enemies/weapon-club.glb',
  'q-weapon-dagger': '/models/enemies/weapon-dagger.glb',
  'q-watchman': '/models/enemies/watchman.glb',
  'q-watchman-woman': '/models/enemies/watchman-woman.glb',
  'q-watchman-helmet': '/models/enemies/watchman-helmet.glb',
  'q-watchman-shield': '/models/enemies/watchman-shield.glb',
  'q-boss-iron-golem': '/models/enemies/boss-iron-golem.glb',
  'q-boss-butcher': '/models/enemies/boss-butcher.glb',
  'q-butcher-axe': '/models/enemies/butcher-axe.glb',
  'q-boss-harvest-golem': '/models/enemies/boss-harvest-golem.glb',
  'q-boss-yeti': '/models/enemies/boss-yeti.glb',
} as const;

export type QuaterniusModelId = keyof typeof QUATERNIUS_MODEL_MANIFEST;

export interface TemplateBounds {
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  minY: number;
  centerX: number;
  centerZ: number;
}

interface CachedTemplate {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  bounds: TemplateBounds;
}

export interface MaterialColorOptions {
  materialColorOverrides?: Readonly<Record<string, number>>;
  colorMultiply?: number;
  allMaterialColor?: number;
}

export interface StaticInstantiateOptions extends MaterialColorOptions {
  targetHeight?: number;
  fitFootprint?: { maxWidth: number; maxDepth: number; maxHeight?: number };
  cloneMaterials?: boolean;
}

export interface TileGridPlacement {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotY?: number;
  colorTint?: number;
}

export interface UniformInstancedPlacement {
  x: number;
  y: number;
  z: number;
  targetHeight: number;
  rotY?: number;
  scaleXZ?: number;
  colorTint?: number;
}

export interface InstancedTileGridOptions extends MaterialColorOptions {
  name?: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
  roughness?: number;
  envMapIntensity?: number;
  flatShading?: boolean;
}

export interface InstancedTileGridResult {
  group: THREE.Group;
  materials: THREE.Material[];
}

export interface CharacterInstance {
  group: THREE.Group;
  model: THREE.Object3D;
  animations: readonly THREE.AnimationClip[];
  materials: THREE.MeshStandardMaterial[];
  scaleFactor: number;
}

interface CapturedBone {
  bone: THREE.Object3D;
  restLocalQuat: THREE.Quaternion;
  parentRestInRoot: THREE.Quaternion;
  parentRestInRootInv: THREE.Quaternion;
}

const _tmpRootQuat = new THREE.Quaternion();
const _tmpRootQuatInv = new THREE.Quaternion();
const _tmpParentWorldQuat = new THREE.Quaternion();
const _tmpDeltaRoot = new THREE.Quaternion();
const _tmpLocalDelta = new THREE.Quaternion();
const _tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpWorldScale = new THREE.Vector3();

function normalizeBoneKey(name: string): string {
  return name.replace(/[._\s-]/g, '').toLowerCase();
}

/**
 * Animates rigged Quaternius modular humanoids (T-pose exports with no embedded clips)
 * by applying rotations in character-root space (+Z forward, +Y up, +X left).
 */
export class ProceduralRigAnimator {
  private readonly bones = new Map<string, CapturedBone>();

  public constructor(rootGroup: THREE.Object3D, model: THREE.Object3D) {
    rootGroup.updateMatrixWorld(true);
    rootGroup.getWorldQuaternion(_tmpRootQuat);
    _tmpRootQuatInv.copy(_tmpRootQuat).invert();

    const wanted = new Set(
      [
        'Torso',
        'Chest',
        'Head',
        'UpperArm.L',
        'UpperArm.R',
        'LowerArm.L',
        'LowerArm.R',
        'UpperLeg.L',
        'UpperLeg.R',
        'LowerLeg.L',
        'LowerLeg.R',
      ].map(normalizeBoneKey),
    );

    model.traverse((obj) => {
      const key = normalizeBoneKey(obj.name);
      if (!wanted.has(key) || !obj.parent || this.bones.has(key)) {
        return;
      }
      obj.parent.getWorldQuaternion(_tmpParentWorldQuat);
      const parentInRoot = _tmpRootQuatInv.clone().multiply(_tmpParentWorldQuat);
      this.bones.set(key, {
        bone: obj,
        restLocalQuat: obj.quaternion.clone(),
        parentRestInRoot: parentInRoot,
        parentRestInRootInv: parentInRoot.clone().invert(),
      });
    });
  }

  public setBoneRootEuler(name: string, rx: number, ry: number, rz: number): void {
    const entry = this.bones.get(normalizeBoneKey(name));
    if (!entry) {
      return;
    }
    _tmpEuler.set(rx, ry, rz, 'YXZ');
    _tmpDeltaRoot.setFromEuler(_tmpEuler);
    _tmpLocalDelta
      .copy(entry.parentRestInRootInv)
      .multiply(_tmpDeltaRoot)
      .multiply(entry.parentRestInRoot);
    entry.bone.quaternion.copy(_tmpLocalDelta).multiply(entry.restLocalQuat);
  }
}

/**
 * Attaches a normalized static GLB prop (sized in world meters) to a named bone on a character rig,
 * automatically compensating for armature scale (e.g. FBX 100x roots) and aligning to root orientation.
 */
export function attachPropToBone(
  rootGroup: THREE.Object3D,
  model: THREE.Object3D,
  boneName: string,
  prop: THREE.Object3D,
  options?: {
    offsetMeters?: [number, number, number];
    eulerRad?: [number, number, number];
  },
): THREE.Group | null {
  const targetKey = normalizeBoneKey(boneName);
  let targetBone: THREE.Object3D | null = null;
  model.traverse((obj) => {
    if (!targetBone && normalizeBoneKey(obj.name) === targetKey) {
      targetBone = obj;
    }
  });
  if (!targetBone) {
    return null;
  }

  rootGroup.updateMatrixWorld(true);
  rootGroup.getWorldQuaternion(_tmpRootQuat);
  const boneObj = targetBone as THREE.Object3D;
  boneObj.getWorldQuaternion(_tmpParentWorldQuat);
  boneObj.getWorldScale(_tmpWorldScale);

  const avgScale = Math.max(0.0001, (_tmpWorldScale.x + _tmpWorldScale.y + _tmpWorldScale.z) / 3);
  const invScale = 1 / avgScale;

  // Holder neutralizes bone rest rotation so eulerRad & offsetMeters are in clean character space (+Z forward, +Y up)
  const holder = new THREE.Group();
  holder.name = `attach-${boneName}`;
  holder.quaternion.copy(_tmpParentWorldQuat).invert().multiply(_tmpRootQuat);
  holder.scale.setScalar(invScale);

  if (options?.offsetMeters) {
    prop.position.set(
      options.offsetMeters[0],
      options.offsetMeters[1],
      options.offsetMeters[2],
    );
  }
  if (options?.eulerRad) {
    prop.rotation.set(options.eulerRad[0], options.eulerRad[1], options.eulerRad[2]);
  }
  holder.add(prop);
  boneObj.add(holder);
  return holder;
}

export function setMaterialsEmissive(
  materials: readonly THREE.MeshStandardMaterial[],
  hex: number,
  intensity: number,
): void {
  for (const mat of materials) {
    if (mat.emissiveIntensity === intensity && mat.emissive.getHex() === hex) {
      continue;
    }
    mat.emissive.setHex(hex);
    mat.emissiveIntensity = intensity;
  }
}

export interface QuaterniusAssetRegistry {
  readonly loadedCount: number;
  has(id: QuaterniusModelId): boolean;
  getBounds(id: QuaterniusModelId): Readonly<TemplateBounds> | null;
  instantiateStatic(id: QuaterniusModelId, options?: StaticInstantiateOptions): THREE.Group | null;
  instantiateInstancedGrid(
    id: QuaterniusModelId,
    placements: readonly TileGridPlacement[],
    options?: InstancedTileGridOptions,
  ): InstancedTileGridResult | null;
  instantiateInstancedUniform(
    id: QuaterniusModelId,
    placements: readonly UniformInstancedPlacement[],
    options?: InstancedTileGridOptions,
  ): InstancedTileGridResult | null;
  instantiateCharacter(
    id: QuaterniusModelId,
    targetHeight: number,
    colorOptions?: MaterialColorOptions,
  ): CharacterInstance | null;
  dispose(): void;
}

interface MergedPaletteMeta {
  materialNames: string[];
  defaultRgb: Float32Array;
  vertexMaterialSlot: Uint16Array;
  baseVertexColor?: Float32Array;
}

const ANIMATED_STATIC_SUBTREES = new Set<string>(['Mill_Blades']);

function getSolidMergeMaterialKey(mat: THREE.Material): string | null {
  if (!(mat instanceof THREE.MeshStandardMaterial)) {
    return null;
  }
  if (
    mat.map ||
    mat.normalMap ||
    mat.roughnessMap ||
    mat.metalnessMap ||
    mat.emissiveMap ||
    mat.aoMap ||
    mat.alphaMap
  ) {
    return null;
  }
  if (mat.transparent || mat.alphaTest > 0 || mat.opacity < 0.999) {
    return null;
  }
  if (mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0) {
    return null;
  }
  return `${mat.side}|${mat.flatShading ? 1 : 0}|${Math.round(mat.roughness * 100)}|${Math.round(mat.metalness * 100)}|${Math.round(mat.envMapIntensity * 100)}`;
}

function isMergeableMeshGeometry(geo: THREE.BufferGeometry | undefined): boolean {
  if (!geo) {
    return false;
  }
  const pos = geo.getAttribute('position');
  if (!pos || pos.itemSize !== 3 || pos.count <= 0) {
    return false;
  }
  if (geo.morphAttributes && Object.keys(geo.morphAttributes).length > 0) {
    return false;
  }
  return true;
}

function buildMergedSolidGeometry(
  meshes: readonly THREE.Mesh[],
  refMatrixWorld: THREE.Matrix4,
  isSkinned: boolean,
): THREE.BufferGeometry {
  const refWorldInv = refMatrixWorld.clone().invert();
  let totalVerts = 0;
  let totalIndices = 0;
  let hasSourceColor = false;

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position');
    totalVerts += pos.count;
    totalIndices += geo.index ? geo.index.count : pos.count;
    if (geo.getAttribute('color')) {
      hasSourceColor = true;
    }
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const baseVertexColor = hasSourceColor ? new Float32Array(totalVerts * 3) : undefined;
  const vertexMaterialSlot = new Uint16Array(totalVerts);
  const skinIndices = isSkinned ? new Uint16Array(totalVerts * 4) : null;
  const skinWeights = isSkinned ? new Float32Array(totalVerts * 4) : null;
  const indices =
    totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

  const materialNames: string[] = [];
  const defaultRgbList: number[] = [];
  const slotByKey = new Map<string, number>();

  const rel = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  let vertOffset = 0;
  let indexOffset = 0;

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const matName = mat.name || '';
    const slotKey = `${matName}|${mat.color.getHex()}`;
    let slot = slotByKey.get(slotKey);
    if (slot === undefined) {
      slot = materialNames.length;
      slotByKey.set(slotKey, slot);
      materialNames.push(matName);
      defaultRgbList.push(mat.color.r, mat.color.g, mat.color.b);
    }

    rel.multiplyMatrices(refWorldInv, mesh.matrixWorld);
    normalMat.getNormalMatrix(rel);
    const flipWinding = rel.determinant() < 0;

    const posAttr = geo.getAttribute('position');
    const normAttr = geo.getAttribute('normal');
    const colorAttr = geo.getAttribute('color');
    const skinIdxAttr = isSkinned ? geo.getAttribute('skinIndex') : null;
    const skinWgtAttr = isSkinned ? geo.getAttribute('skinWeight') : null;

    const r = mat.color.r;
    const g = mat.color.g;
    const b = mat.color.b;

    for (let i = 0; i < posAttr.count; i += 1) {
      const dst = vertOffset + i;
      const dst3 = dst * 3;

      vPos.fromBufferAttribute(posAttr, i).applyMatrix4(rel);
      positions[dst3] = vPos.x;
      positions[dst3 + 1] = vPos.y;
      positions[dst3 + 2] = vPos.z;

      if (normAttr) {
        vNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
        normals[dst3] = vNorm.x;
        normals[dst3 + 1] = vNorm.y;
        normals[dst3 + 2] = vNorm.z;
      } else {
        normals[dst3] = 0;
        normals[dst3 + 1] = 1;
        normals[dst3 + 2] = 0;
      }

      if (baseVertexColor) {
        const cr = colorAttr ? colorAttr.getX(i) : 1;
        const cg = colorAttr ? colorAttr.getY(i) : 1;
        const cb = colorAttr ? colorAttr.getZ(i) : 1;
        baseVertexColor[dst3] = cr;
        baseVertexColor[dst3 + 1] = cg;
        baseVertexColor[dst3 + 2] = cb;
        colors[dst3] = r * cr;
        colors[dst3 + 1] = g * cg;
        colors[dst3 + 2] = b * cb;
      } else {
        colors[dst3] = r;
        colors[dst3 + 1] = g;
        colors[dst3 + 2] = b;
      }

      vertexMaterialSlot[dst] = slot;

      if (skinIndices && skinWeights && skinIdxAttr && skinWgtAttr) {
        const dst4 = dst * 4;
        skinIndices[dst4] = skinIdxAttr.getX(i);
        skinIndices[dst4 + 1] = skinIdxAttr.getY(i);
        skinIndices[dst4 + 2] = skinIdxAttr.getZ(i);
        skinIndices[dst4 + 3] = skinIdxAttr.getW(i);
        skinWeights[dst4] = skinWgtAttr.getX(i);
        skinWeights[dst4 + 1] = skinWgtAttr.getY(i);
        skinWeights[dst4 + 2] = skinWgtAttr.getZ(i);
        skinWeights[dst4 + 3] = skinWgtAttr.getW(i);
      }
    }

    if (geo.index) {
      const srcIdx = geo.index;
      for (let i = 0; i < srcIdx.count; i += 3) {
        if (flipWinding && i + 2 < srcIdx.count) {
          indices[indexOffset] = srcIdx.getX(i) + vertOffset;
          indices[indexOffset + 1] = srcIdx.getX(i + 2) + vertOffset;
          indices[indexOffset + 2] = srcIdx.getX(i + 1) + vertOffset;
          indexOffset += 3;
        } else {
          const rem = Math.min(3, srcIdx.count - i);
          for (let k = 0; k < rem; k += 1) {
            indices[indexOffset++] = srcIdx.getX(i + k) + vertOffset;
          }
        }
      }
    } else {
      for (let i = 0; i < posAttr.count; i += 3) {
        if (flipWinding && i + 2 < posAttr.count) {
          indices[indexOffset] = i + vertOffset;
          indices[indexOffset + 1] = i + 2 + vertOffset;
          indices[indexOffset + 2] = i + 1 + vertOffset;
          indexOffset += 3;
        } else {
          const rem = Math.min(3, posAttr.count - i);
          for (let k = 0; k < rem; k += 1) {
            indices[indexOffset++] = i + k + vertOffset;
          }
        }
      }
    }

    vertOffset += posAttr.count;
  }

  const mergedGeo = new THREE.BufferGeometry();
  mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  mergedGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (skinIndices && skinWeights) {
    mergedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    mergedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  }
  mergedGeo.setIndex(new THREE.BufferAttribute(indices, 1));
  mergedGeo.computeBoundingBox();
  mergedGeo.computeBoundingSphere();

  const palette: MergedPaletteMeta = {
    materialNames,
    defaultRgb: new Float32Array(defaultRgbList),
    vertexMaterialSlot,
    baseVertexColor,
  };
  mergedGeo.userData.mergedPalette = palette;
  return mergedGeo;
}

function isSkinnedCompatible(ref: THREE.SkinnedMesh, candidate: THREE.SkinnedMesh): boolean {
  if (ref.bindMode !== 'attached' || candidate.bindMode !== 'attached') {
    return false;
  }
  const refSkel = ref.skeleton;
  const candSkel = candidate.skeleton;
  if (!refSkel || !candSkel || refSkel.bones.length !== candSkel.bones.length) {
    return false;
  }
  for (let i = 0; i < refSkel.bones.length; i += 1) {
    if (refSkel.bones[i] !== candSkel.bones[i]) {
      return false;
    }
  }
  const rel = ref.matrixWorld.clone().invert().multiply(candidate.matrixWorld);
  const mRef = new THREE.Matrix4();
  const mCand = new THREE.Matrix4();
  for (let i = 0; i < refSkel.bones.length; i += 1) {
    mRef.copy(refSkel.boneInverses[i]).multiply(ref.bindMatrix).multiply(rel);
    mCand.copy(candSkel.boneInverses[i]).multiply(candidate.bindMatrix);
    for (let k = 0; k < 16; k += 1) {
      if (Math.abs(mRef.elements[k] - mCand.elements[k]) > 1e-3) {
        return false;
      }
    }
  }
  return true;
}

function pruneEmptyNonAnimatedGroups(root: THREE.Object3D, protectedNodes: ReadonlySet<THREE.Object3D>): void {
  const prune = (node: THREE.Object3D): void => {
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      const child = node.children[i];
      prune(child);
      if (
        child.children.length === 0 &&
        !(child instanceof THREE.Mesh) &&
        !(child instanceof THREE.Bone) &&
        !protectedNodes.has(child) &&
        !ANIMATED_STATIC_SUBTREES.has(child.name)
      ) {
        node.remove(child);
      }
    }
  };
  prune(root);
}

/**
 * Collapses untextured solid-color multi-primitive GLB meshes (both static buildings/props/trees
 * and rigged SkinnedMesh characters) into single vertex-colored meshes at load time, slashing
 * draw calls by 5x-16x with zero visual change while preserving named material color overrides
 * and animated sub-nodes (e.g. windmill blades).
 */
export function mergeSolidColorPrimitives(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);

  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const staticMeshes: THREE.Mesh[] = [];
  const protectedNodes = new Set<THREE.Object3D>();

  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      skinnedMeshes.push(obj);
      for (const bone of obj.skeleton?.bones ?? []) {
        protectedNodes.add(bone);
      }
    } else if (obj instanceof THREE.Mesh && !(obj instanceof THREE.InstancedMesh)) {
      staticMeshes.push(obj);
    }
  });

  const obsoleteGeos = new Set<THREE.BufferGeometry>();
  const obsoleteMats = new Set<THREE.Material>();
  let didMerge = false;

  // 1. Merge compatible solid-color SkinnedMesh primitives sharing the same skeleton
  if (skinnedMeshes.length >= 2) {
    const clusters: Array<{ key: string; meshes: THREE.SkinnedMesh[] }> = [];
    for (const sm of skinnedMeshes) {
      if (Array.isArray(sm.material) || !isMergeableMeshGeometry(sm.geometry)) {
        continue;
      }
      if (!sm.geometry.getAttribute('skinIndex') || !sm.geometry.getAttribute('skinWeight')) {
        continue;
      }
      const key = getSolidMergeMaterialKey(sm.material);
      if (!key) {
        continue;
      }
      let placed = false;
      for (const cluster of clusters) {
        if (cluster.key === key && isSkinnedCompatible(cluster.meshes[0], sm)) {
          cluster.meshes.push(sm);
          placed = true;
          break;
        }
      }
      if (!placed) {
        clusters.push({ key, meshes: [sm] });
      }
    }

    for (const cluster of clusters) {
      if (cluster.meshes.length < 2) {
        continue;
      }
      const ref = cluster.meshes[0];
      const refMat = ref.material as THREE.MeshStandardMaterial;
      const mergedGeo = buildMergedSolidGeometry(cluster.meshes, ref.matrixWorld, true);
      const mergedMat = refMat.clone();
      mergedMat.name = 'merged-skinned';
      mergedMat.color.setHex(0xffffff);
      mergedMat.vertexColors = true;
      mergedMat.needsUpdate = true;

      for (const sm of cluster.meshes) {
        obsoleteGeos.add(sm.geometry);
        obsoleteMats.add(sm.material as THREE.Material);
      }

      ref.geometry = mergedGeo;
      ref.material = mergedMat;
      ref.castShadow = cluster.meshes.some((m) => m.castShadow);
      ref.receiveShadow = cluster.meshes.some((m) => m.receiveShadow);
      ref.frustumCulled = false;

      for (let i = 1; i < cluster.meshes.length; i += 1) {
        const dup = cluster.meshes[i];
        dup.parent?.remove(dup);
      }
      didMerge = true;
    }
  }

  // 2. Merge solid-color static meshes (keeping animated subtrees like Mill_Blades isolated)
  if (staticMeshes.length >= 2 && skinnedMeshes.length === 0) {
    const findBucketRoot = (mesh: THREE.Mesh): THREE.Object3D => {
      let cur: THREE.Object3D | null = mesh;
      while (cur && cur !== root) {
        if (ANIMATED_STATIC_SUBTREES.has(cur.name)) {
          return cur;
        }
        cur = cur.parent;
      }
      return root;
    };

    const buckets = new Map<THREE.Object3D, Map<string, THREE.Mesh[]>>();
    for (const mesh of staticMeshes) {
      if (Array.isArray(mesh.material) || !isMergeableMeshGeometry(mesh.geometry)) {
        continue;
      }
      const key = getSolidMergeMaterialKey(mesh.material);
      if (!key) {
        continue;
      }
      const bucketRoot = findBucketRoot(mesh);
      let byKey = buckets.get(bucketRoot);
      if (!byKey) {
        byKey = new Map();
        buckets.set(bucketRoot, byKey);
      }
      let list = byKey.get(key);
      if (!list) {
        list = [];
        byKey.set(key, list);
      }
      list.push(mesh);
    }

    for (const [bucketRoot, byKey] of buckets) {
      for (const meshes of byKey.values()) {
        if (meshes.length < 2) {
          continue;
        }
        const firstMat = meshes[0].material as THREE.MeshStandardMaterial;
        const mergedGeo = buildMergedSolidGeometry(meshes, bucketRoot.matrixWorld, false);
        const mergedMat = firstMat.clone();
        mergedMat.name = 'merged-solid';
        mergedMat.color.setHex(0xffffff);
        mergedMat.vertexColors = true;
        mergedMat.needsUpdate = true;

        const mergedMesh = new THREE.Mesh(mergedGeo, mergedMat);
        mergedMesh.name =
          bucketRoot === root ? 'merged-static' : `${bucketRoot.name}-merged`;
        mergedMesh.castShadow = meshes.some((m) => m.castShadow);
        mergedMesh.receiveShadow = meshes.some((m) => m.receiveShadow);
        mergedMesh.frustumCulled = true;
        bucketRoot.add(mergedMesh);

        for (const m of meshes) {
          obsoleteGeos.add(m.geometry);
          obsoleteMats.add(m.material as THREE.Material);
          m.parent?.remove(m);
        }
        didMerge = true;
      }
    }
  }

  if (didMerge) {
    pruneEmptyNonAnimatedGroups(root, protectedNodes);

    // Only dispose geometries/materials no longer referenced by any live mesh in root
    const liveGeos = new Set<THREE.BufferGeometry>();
    const liveMats = new Set<THREE.Material>();
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) {
        return;
      }
      liveGeos.add(obj.geometry);
      const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of ms) {
        liveMats.add(m);
      }
    });
    for (const geo of obsoleteGeos) {
      if (!liveGeos.has(geo)) {
        geo.dispose();
      }
    }
    for (const mat of obsoleteMats) {
      if (!liveMats.has(mat)) {
        mat.dispose();
      }
    }
    root.updateMatrixWorld(true);
  }
}

function buildColorOptionsKey(options: MaterialColorOptions): string {
  const parts: string[] = [];
  if (options.allMaterialColor !== undefined) {
    parts.push(`all:${options.allMaterialColor}`);
  }
  if (options.colorMultiply !== undefined) {
    parts.push(`mul:${options.colorMultiply}`);
  }
  if (options.materialColorOverrides) {
    const keys = Object.keys(options.materialColorOverrides).sort();
    for (const k of keys) {
      parts.push(`${k}:${options.materialColorOverrides[k]}`);
    }
  }
  return parts.join('|');
}

function createOverriddenMergedGeometry(
  baseGeo: THREE.BufferGeometry,
  palette: MergedPaletteMeta,
  options: MaterialColorOptions,
): THREE.BufferGeometry {
  const slotCount = palette.materialNames.length;
  const resolvedRgb = new Float32Array(slotCount * 3);
  const tmpColor = new THREE.Color();
  const mulColor = options.colorMultiply !== undefined ? new THREE.Color(options.colorMultiply) : null;

  for (let s = 0; s < slotCount; s += 1) {
    if (options.allMaterialColor !== undefined) {
      tmpColor.setHex(options.allMaterialColor);
    } else {
      const ov = options.materialColorOverrides?.[palette.materialNames[s]];
      if (ov !== undefined) {
        tmpColor.setHex(ov);
      } else {
        tmpColor.setRGB(
          palette.defaultRgb[s * 3],
          palette.defaultRgb[s * 3 + 1],
          palette.defaultRgb[s * 3 + 2],
        );
      }
    }
    if (mulColor) {
      tmpColor.multiply(mulColor);
    }
    resolvedRgb[s * 3] = tmpColor.r;
    resolvedRgb[s * 3 + 1] = tmpColor.g;
    resolvedRgb[s * 3 + 2] = tmpColor.b;
  }

  const vertCount = palette.vertexMaterialSlot.length;
  const colors = new Float32Array(vertCount * 3);
  const baseVc = palette.baseVertexColor;
  const slots = palette.vertexMaterialSlot;
  if (baseVc) {
    for (let i = 0; i < vertCount; i += 1) {
      const s3 = slots[i] * 3;
      const i3 = i * 3;
      colors[i3] = resolvedRgb[s3] * baseVc[i3];
      colors[i3 + 1] = resolvedRgb[s3 + 1] * baseVc[i3 + 1];
      colors[i3 + 2] = resolvedRgb[s3 + 2] * baseVc[i3 + 2];
    }
  } else {
    for (let i = 0; i < vertCount; i += 1) {
      const s3 = slots[i] * 3;
      const i3 = i * 3;
      colors[i3] = resolvedRgb[s3];
      colors[i3 + 1] = resolvedRgb[s3 + 1];
      colors[i3 + 2] = resolvedRgb[s3 + 2];
    }
  }

  // Shallow-share all non-color vertex buffers & indices (zero extra position/normal/skin VRAM!)
  const next = new THREE.BufferGeometry();
  for (const attrName of Object.keys(baseGeo.attributes)) {
    if (attrName === 'color') {
      continue;
    }
    next.setAttribute(attrName, baseGeo.attributes[attrName]);
  }
  next.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (baseGeo.index) {
    next.setIndex(baseGeo.index);
  }
  if (baseGeo.boundingBox) {
    next.boundingBox = baseGeo.boundingBox.clone();
  }
  if (baseGeo.boundingSphere) {
    next.boundingSphere = baseGeo.boundingSphere.clone();
  }
  next.userData.mergedPalette = palette;
  return next;
}

function normalizeTemplateMaterials(root: THREE.Object3D, preserveMetal = false): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }
    obj.castShadow = true;
    obj.receiveShadow = true;
    // Only SkinnedMesh needs frustumCulled=false (bones deform outside bind-pose bounds).
    // Keeping static meshes frustum-culled eliminates 2x-3x off-screen main & shadow draw calls!
    obj.frustumCulled = !(obj instanceof THREE.SkinnedMesh);
    if (!obj.geometry.boundingSphere) {
      obj.geometry.computeBoundingSphere();
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.name === 'Snow') {
          mat.color.setHex(0xeef5fc);
        } else if (mat.name === 'Green' && !mat.map) {
          mat.color.setHex(0x528838);
        } else if (mat.name === 'LightWood' && !mat.map) {
          mat.color.setHex(0x7c5434);
        } else if (mat.name === 'Celing' && !mat.map) {
          mat.color.setHex(0x5c473b);
        } else if (mat.name === 'Banner' && !mat.map) {
          mat.color.setHex(0xb83634);
        } else if (mat.name === 'LightRock' && !mat.map) {
          mat.color.setHex(0xb2beca);
        } else if (mat.name === 'DarkRock' && !mat.map) {
          mat.color.setHex(0x6e7b8a);
        }
        if (!preserveMetal) {
          mat.roughness = Math.max(mat.roughness, 0.92);
          mat.metalness = 0.0;
          mat.envMapIntensity = 0.16;
        } else {
          mat.roughness = Math.max(mat.roughness, 0.74);
          mat.metalness = Math.min(mat.metalness, 0.18);
          mat.envMapIntensity = 0.24;
        }
        mat.needsUpdate = true;
      }
    }
  });
}

function computeTemplateBounds(root: THREE.Object3D): CachedTemplate['bounds'] {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (box.isEmpty()) {
    return { sizeX: 1, sizeY: 1, sizeZ: 1, minY: 0, centerX: 0, centerZ: 0 };
  }
  box.getSize(size);
  box.getCenter(center);
  return {
    sizeX: Math.max(0.001, size.x),
    sizeY: Math.max(0.001, size.y),
    sizeZ: Math.max(0.001, size.z),
    minY: box.min.y,
    centerX: center.x,
    centerZ: center.z,
  };
}

function cloneObjectMaterials(root: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const clonedList: THREE.MeshStandardMaterial[] = [];
  const map = new Map<THREE.Material, THREE.Material>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m: THREE.Material) => {
        const cached = map.get(m);
        if (cached) {
          return cached;
        }
        const clonedMat = m.clone();
        map.set(m, clonedMat);
        if (clonedMat instanceof THREE.MeshStandardMaterial) {
          clonedList.push(clonedMat);
        }
        return clonedMat;
      });
    } else if (obj.material) {
      const srcMat: THREE.Material = obj.material;
      let next = map.get(srcMat);
      if (!next) {
        next = srcMat.clone();
        map.set(srcMat, next);
        if (next instanceof THREE.MeshStandardMaterial) {
          clonedList.push(next);
        }
      }
      obj.material = next;
    }
  });

  return clonedList;
}

function loadGltf(
  loader: GLTFLoader,
  url: string,
  signal?: AbortSignal,
): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    loader.load(
      url,
      (gltf) => {
        signal?.removeEventListener('abort', onAbort);
        resolve({ scene: gltf.scene, animations: gltf.animations ?? [] });
      },
      undefined,
      (err) => {
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

const METALLIC_IDS = new Set<string>([
  'q-knight-hero',
  'q-helmet-1',
  'q-shoulder-pads',
  'q-shield-heater',
  'q-sword',
  'q-short-sword',
  'q-claymore',
  'q-axe-double',
  'q-spear',
  'q-assault-rifle',
  'q-throwing-hatchet',
  'q-weapon-dagger',
  'q-watchman-helmet',
  'q-watchman-shield',
  'q-boss-iron-golem',
  'q-boss-harvest-golem',
  'q-boss-yeti',
  'q-butcher-axe',
  'q-coin',
  'q-crown',
  'q-crystal',
  'q-chest-closed',
  'q-chest-open',
  'q-chest-gold',
]);

export async function loadQuaterniusAssetRegistry(
  signal?: AbortSignal,
): Promise<QuaterniusAssetRegistry> {
  const loader = new GLTFLoader();
  const templates = new Map<QuaterniusModelId, CachedTemplate>();
  const overriddenGeoCache = new Map<string, THREE.BufferGeometry>();
  let disposed = false;

  const getOverriddenMergedGeometry = (
    baseGeo: THREE.BufferGeometry,
    options: MaterialColorOptions,
  ): THREE.BufferGeometry => {
    const palette = baseGeo.userData?.mergedPalette as MergedPaletteMeta | undefined;
    if (!palette) {
      return baseGeo;
    }
    const sig = buildColorOptionsKey(options);
    if (!sig) {
      return baseGeo;
    }
    const cacheKey = `${baseGeo.uuid}|${sig}`;
    const cached = overriddenGeoCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const created = createOverriddenMergedGeometry(baseGeo, palette, options);
    overriddenGeoCache.set(cacheKey, created);
    return created;
  };

  const applyColorOptionsToObject = (
    root: THREE.Object3D,
    options: MaterialColorOptions,
  ): void => {
    const hasOverrides = Boolean(options.materialColorOverrides);
    const hasAll = options.allMaterialColor !== undefined;
    const hasMul = options.colorMultiply !== undefined;
    if (!hasOverrides && !hasAll && !hasMul) {
      return;
    }
    const mulColor = hasMul ? new THREE.Color(options.colorMultiply!) : null;
    const visitedMaterials = new Set<THREE.Material>();

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) {
        return;
      }
      if (obj.geometry.userData?.mergedPalette) {
        obj.geometry = getOverriddenMergedGeometry(obj.geometry, options);
        return;
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial) || visitedMaterials.has(m)) {
          continue;
        }
        visitedMaterials.add(m);
        if (hasAll) {
          m.color.setHex(options.allMaterialColor!);
        } else if (hasOverrides) {
          const ov = options.materialColorOverrides![m.name];
          if (ov !== undefined) {
            m.color.setHex(ov);
          }
        }
        if (mulColor) {
          m.color.multiply(mulColor);
        }
        m.needsUpdate = true;
      }
    });
  };

  const entries = Object.entries(QUATERNIUS_MODEL_MANIFEST) as Array<[QuaterniusModelId, string]>;
  const results = await Promise.allSettled(
    entries.map(async ([id, path]) => {
      const gltf = await loadGltf(loader, path, signal);
      normalizeTemplateMaterials(gltf.scene, METALLIC_IDS.has(id));
      mergeSolidColorPrimitives(gltf.scene);
      const bounds = computeTemplateBounds(gltf.scene);
      return { id, scene: gltf.scene, animations: gltf.animations, bounds };
    }),
  );

  for (const res of results) {
    if (res.status === 'fulfilled') {
      templates.set(res.value.id, {
        scene: res.value.scene,
        animations: res.value.animations,
        bounds: res.value.bounds,
      });
    }
  }

  const registry: QuaterniusAssetRegistry = {
    get loadedCount(): number {
      return templates.size;
    },

    has(id: QuaterniusModelId): boolean {
      return !disposed && templates.has(id);
    },

    getBounds(id: QuaterniusModelId): Readonly<TemplateBounds> | null {
      if (disposed) {
        return null;
      }
      return templates.get(id)?.bounds ?? null;
    },

    instantiateStatic(
      id: QuaterniusModelId,
      options?: StaticInstantiateOptions,
    ): THREE.Group | null {
      if (disposed) {
        return null;
      }
      const tpl = templates.get(id);
      if (!tpl) {
        return null;
      }
      const cloned = tpl.scene.clone(true);
      const hasColorChanges = Boolean(
        options?.materialColorOverrides ||
          options?.colorMultiply !== undefined ||
          options?.allMaterialColor !== undefined,
      );
      if (options?.cloneMaterials || hasColorChanges) {
        cloneObjectMaterials(cloned);
        if (hasColorChanges && options) {
          applyColorOptionsToObject(cloned, options);
        }
      }

      let scale = 1;
      if (options?.fitFootprint) {
        const { maxWidth, maxDepth, maxHeight } = options.fitFootprint;
        const sx = maxWidth / tpl.bounds.sizeX;
        const sz = maxDepth / tpl.bounds.sizeZ;
        scale = Math.min(sx, sz);
        if (maxHeight !== undefined) {
          scale = Math.min(scale, maxHeight / tpl.bounds.sizeY);
        }
      } else if (options?.targetHeight !== undefined) {
        scale = options.targetHeight / tpl.bounds.sizeY;
      }

      cloned.scale.multiplyScalar(scale);
      cloned.position.set(
        -tpl.bounds.centerX * scale,
        -tpl.bounds.minY * scale,
        -tpl.bounds.centerZ * scale,
      );

      const wrapper = new THREE.Group();
      wrapper.name = id;
      wrapper.add(cloned);
      return wrapper;
    },

    instantiateInstancedGrid(
      id: QuaterniusModelId,
      placements: readonly TileGridPlacement[],
      options?: InstancedTileGridOptions,
    ): InstancedTileGridResult | null {
      if (disposed || placements.length === 0) {
        return null;
      }
      const tpl = templates.get(id);
      if (!tpl) {
        return null;
      }

      tpl.scene.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      tpl.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          meshes.push(obj);
        }
      });
      if (meshes.length === 0) {
        return null;
      }

      const group = new THREE.Group();
      group.name = options?.name ?? `${id}-grid`;
      const clonedMaterials: THREE.Material[] = [];

      const invTranslate = new THREE.Matrix4().makeTranslation(
        -tpl.bounds.centerX,
        -tpl.bounds.minY,
        -tpl.bounds.centerZ,
      );
      const invScale = new THREE.Matrix4().makeScale(
        1 / tpl.bounds.sizeX,
        1 / tpl.bounds.sizeY,
        1 / tpl.bounds.sizeZ,
      );
      const normMatrix = new THREE.Matrix4().multiplyMatrices(invScale, invTranslate);

      const placementMat = new THREE.Matrix4();
      const rotMat = new THREE.Matrix4();
      const scaleMat = new THREE.Matrix4();
      const posMat = new THREE.Matrix4();
      const unitMeshMat = new THREE.Matrix4();
      const finalMat = new THREE.Matrix4();
      const tmpColor = new THREE.Color();

      const hasColorChanges = Boolean(
        options?.materialColorOverrides ||
          options?.colorMultiply !== undefined ||
          options?.allMaterialColor !== undefined,
      );
      const mulColor =
        options?.colorMultiply !== undefined ? new THREE.Color(options.colorMultiply) : null;

      const cloneMat = (src: THREE.Material, isMergedVertexColor: boolean): THREE.Material => {
        const next = src.clone();
        if (next instanceof THREE.MeshStandardMaterial) {
          if (!isMergedVertexColor) {
            if (options?.allMaterialColor !== undefined) {
              next.color.setHex(options.allMaterialColor);
            } else {
              const overrideHex = options?.materialColorOverrides?.[next.name];
              if (overrideHex !== undefined) {
                next.color.setHex(overrideHex);
              }
            }
            if (mulColor) {
              next.color.multiply(mulColor);
            }
          }
          next.roughness = options?.roughness ?? 0.94;
          next.metalness = 0.0;
          next.envMapIntensity = options?.envMapIntensity ?? 0.14;
          if (options?.flatShading !== undefined) {
            next.flatShading = options.flatShading;
          } else {
            next.flatShading = true;
          }
          next.needsUpdate = true;
        }
        clonedMaterials.push(next);
        return next;
      };

      for (const mesh of meshes) {
        const isMerged = Boolean(mesh.geometry.userData?.mergedPalette);
        const geo =
          isMerged && hasColorChanges && options
            ? getOverriddenMergedGeometry(mesh.geometry, options)
            : mesh.geometry;
        const mat: THREE.Material | THREE.Material[] = Array.isArray(mesh.material)
          ? mesh.material.map((m) => cloneMat(m, isMerged))
          : cloneMat(mesh.material, isMerged);

        unitMeshMat.multiplyMatrices(normMatrix, mesh.matrixWorld);
        const inst = new THREE.InstancedMesh(geo, mat, placements.length);
        inst.castShadow = options?.castShadow ?? false;
        inst.receiveShadow = options?.receiveShadow ?? true;
        inst.frustumCulled = true;

        let hasTint = false;
        for (let i = 0; i < placements.length; i += 1) {
          const p = placements[i];
          posMat.makeTranslation(p.x, p.y, p.z);
          rotMat.makeRotationY(p.rotY ?? 0);
          scaleMat.makeScale(p.width, p.height, p.depth);
          placementMat.copy(posMat).multiply(rotMat).multiply(scaleMat);
          finalMat.multiplyMatrices(placementMat, unitMeshMat);
          inst.setMatrixAt(i, finalMat);
          if (p.colorTint !== undefined) {
            inst.setColorAt(i, tmpColor.setHex(p.colorTint));
            hasTint = true;
          }
        }
        inst.instanceMatrix.needsUpdate = true;
        if (hasTint && inst.instanceColor) {
          inst.instanceColor.needsUpdate = true;
        }
        inst.computeBoundingBox();
        inst.computeBoundingSphere();
        group.add(inst);
      }

      return { group, materials: clonedMaterials };
    },

    instantiateInstancedUniform(
      id: QuaterniusModelId,
      placements: readonly UniformInstancedPlacement[],
      options?: InstancedTileGridOptions,
    ): InstancedTileGridResult | null {
      if (disposed || placements.length === 0) {
        return null;
      }
      const tpl = templates.get(id);
      if (!tpl) {
        return null;
      }
      const tilePlacements: TileGridPlacement[] = placements.map((p) => {
        const s = p.targetHeight / tpl.bounds.sizeY;
        const xzMult = p.scaleXZ ?? 1;
        return {
          x: p.x,
          y: p.y,
          z: p.z,
          width: tpl.bounds.sizeX * s * xzMult,
          depth: tpl.bounds.sizeZ * s * xzMult,
          height: p.targetHeight,
          rotY: p.rotY,
          colorTint: p.colorTint,
        };
      });
      return registry.instantiateInstancedGrid(id, tilePlacements, options);
    },

    instantiateCharacter(
      id: QuaterniusModelId,
      targetHeight: number,
      colorOptions?: MaterialColorOptions,
    ): CharacterInstance | null {
      if (disposed) {
        return null;
      }
      const tpl = templates.get(id);
      if (!tpl) {
        return null;
      }
      const cloned = SkeletonUtils.clone(tpl.scene);
      const materials = cloneObjectMaterials(cloned);
      if (colorOptions) {
        applyColorOptionsToObject(cloned, colorOptions);
      }
      const scaleFactor = targetHeight / tpl.bounds.sizeY;

      cloned.scale.multiplyScalar(scaleFactor);
      cloned.position.set(
        -tpl.bounds.centerX * scaleFactor,
        -tpl.bounds.minY * scaleFactor,
        -tpl.bounds.centerZ * scaleFactor,
      );

      const group = new THREE.Group();
      group.name = `${id}-char`;
      group.add(cloned);

      return {
        group,
        model: cloned,
        animations: tpl.animations,
        materials,
        scaleFactor,
      };
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      const geometries = new Set<THREE.BufferGeometry>(overriddenGeoCache.values());
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();

      for (const tpl of templates.values()) {
        tpl.scene.traverse((obj) => {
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

      for (const tex of textures) tex.dispose();
      for (const mat of materials) mat.dispose();
      for (const geo of geometries) geo.dispose();
      overriddenGeoCache.clear();
      templates.clear();
    },
  };
  return registry;
}
