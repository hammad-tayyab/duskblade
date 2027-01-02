import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  createFacetedRockGeometry,
  createSculptedHeadGeometry,
  createTaperedTorsoGeometry,
} from '../../src/render/lowpoly';
import { createAtmosphericParticles } from '../../src/render/particles';
import { applySubsurfaceScattering, createPbrTextureSet } from '../../src/render/pbr-materials';
import { createGoldenHourHdriScene } from '../../src/render/sky';
import { createPlanarReflectionSurface } from '../../src/render/water';
import { SoundEngine, type SoundEffect } from '../../src/systems/audio';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  DEFAULT_SETTINGS,
  GRAPHICS_STORAGE_KEY,
  loadGraphicsSettings,
  saveGraphicsSettings,
  type StorageLike,
} from '../../src/systems/storage';

function makeMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key: string): string | null => store.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      store.set(key, value);
    },
  };
}

describe('Next-level visual, audio & graphics settings upgrades', () => {
  it('generates smooth high-poly sculpted character and rock geometries', () => {
    const head = createSculptedHeadGeometry(0.24);
    const torso = createTaperedTorsoGeometry(0.32, 0.22, 0.68);
    const rock = createFacetedRockGeometry(1.0, 0, 7);

    expect(head.getAttribute('position').count).toBeGreaterThanOrEqual(400);
    expect(head.getAttribute('normal').count).toBe(head.getAttribute('position').count);
    expect(torso.getAttribute('position').count).toBeGreaterThanOrEqual(180);
    expect(rock.getAttribute('position').count).toBeGreaterThanOrEqual(120);

    head.dispose();
    torso.dispose();
    rock.dispose();
  });

  it('safely handles procedural PBR texture generation in headless Node and hooks SSS shader', () => {
    // Node has no document canvas; must return null safely
    expect(createPbrTextureSet('asphalt', 4, 4)).toBeNull();

    const mat = new THREE.MeshStandardMaterial({ color: 0xe6b58f });
    applySubsurfaceScattering(mat, { color: 0xff6d4d, scale: 0.72, power: 2.8 });
    expect(mat.userData.sssEnabled).toBe(true);
    expect(typeof mat.customProgramCacheKey).toBe('function');
    expect(mat.customProgramCacheKey?.()).toContain('duskblade-sss-v1-ff6d4d');
    mat.dispose();
  });

  it('builds disposable Golden-Hour HDRI scenes for all 4 biomes', () => {
    for (const mood of ['urban', 'countryside', 'snow', 'swamp'] as const) {
      const hdriScene = createGoldenHourHdriScene(mood);
      expect(hdriScene.name).toBe(`hdri-scene-${mood}`);
      expect(hdriScene.children.length).toBeGreaterThanOrEqual(2);
      const disposeHdri = hdriScene.userData.disposeHdri as (() => void) | undefined;
      expect(typeof disposeHdri).toBe('function');
      disposeHdri?.();
    }
  });

  it('persists GraphicsSettings independently without altering GameSettings contract', () => {
    expect(Object.keys(DEFAULT_SETTINGS).sort()).toEqual([
      'bloom',
      'screenShake',
      'shadows',
      'sound',
      'volume',
    ]);

    const store = makeMemoryStorage();
    expect(loadGraphicsSettings(store)).toEqual(DEFAULT_GRAPHICS_SETTINGS);

    store.setItem(GRAPHICS_STORAGE_KEY, '{broken');
    expect(loadGraphicsSettings(store)).toEqual(DEFAULT_GRAPHICS_SETTINGS);

    saveGraphicsSettings(
      {
        ssao: false,
        volumetrics: true,
        motionBlur: false,
        colorGrade: true,
        planarReflections: true,
      },
      store,
    );
    expect(loadGraphicsSettings(store)).toEqual({
      ssao: false,
      volumetrics: true,
      motionBlur: false,
      colorGrade: true,
      planarReflections: true,
    });
  });

  it('plays all 28 procedural audio cues including new foley & UI sounds and switches biome mood', () => {
    const engine = new SoundEngine(true, 0.6);
    engine.setBiomeMood('urban');
    engine.setBiomeMood('countryside');
    engine.setBiomeMood('snow');
    engine.setBiomeMood('swamp');

    const cues: SoundEffect[] = [
      'punch', 'melee', 'bow', 'pistol', 'shotgun', 'ar', 'rpg', 'explosion',
      'hit', 'block', 'player_hurt', 'dash', 'jump', 'footstep', 'land',
      'pickup_coin', 'pickup_xp', 'pickup_heal', 'pickup_ammo',
      'chest_open', 'chest_spawn', 'level_up', 'stage_clear',
      'boss_spawn', 'victory', 'death', 'ui_hover', 'ui_click',
    ];
    for (const cue of cues) {
      expect(() => engine.play(cue)).not.toThrow();
    }
    engine.dispose();
  });

  it('keeps atmospheric particle counts lean across all biomes and creates throttled planar reflectors', () => {
    for (const mood of ['urban', 'countryside', 'snow', 'swamp'] as const) {
      const particles = createAtmosphericParticles(mood);
      let totalPoints = 0;
      particles.group.traverse((obj) => {
        if (obj instanceof THREE.Points) {
          totalPoints += obj.geometry.getAttribute('position').count;
        }
      });
      expect(totalPoints).toBeLessThanOrEqual(160);
      particles.dispose();
    }

    const geo = new THREE.CircleGeometry(2, 16);
    const surf = createPlanarReflectionSurface({
      geometry: geo,
      mood: 'urban',
      maxDistance: 40,
    });
    expect(typeof surf.mesh.onBeforeRender).toBe('function');
    const frag = (surf.mesh.material as THREE.ShaderMaterial).fragmentShader;
    expect(frag).toContain('min(texture2DProj(tDiffuse, projUv).rgb, vec3(0.95))');
    expect(frag).toContain('min(finalColor, vec3(0.98))');
    surf.dispose();
    geo.dispose();
  });
});
