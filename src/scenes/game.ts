import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  getMapForStage,
  loadUrbanStreetLayout,
  type ArenaBounds,
  type BossArchetype,
  type GameData,
  type MapId,
  type StreetModelPlacement,
  type UrbanStreetLayout,
  type WeaponEntry,
} from '../data';
import {
  ButcherController,
  ButcherVisual,
  IronGolemController,
  IronGolemVisual,
  type ButcherStats,
  type IronGolemStats,
} from '../entities/boss';
import {
  DynamicBossController,
  DynamicBossVisual,
  type DynamicBossId,
} from '../entities/dynamic-boss';
import { ChestManager, type ActiveChestInfo } from '../entities/chest';
import {
  createVillagerSharedAssets,
  VillagerController,
  VillagerVisual,
  type UrbanEnemyArchetypeId,
  type VillagerSharedAssets,
  type VillagerStats,
} from '../entities/enemy';
import { HazardManager } from '../entities/hazard';
import { PickupManager } from '../entities/pickup';
import { PlayerController, PlayerVisual } from '../entities/player';
import { ProjectileManager, type PlayerProjectileKind } from '../entities/projectile';
import { loadModelRegistry, type LoadedModelRegistry } from '../render/assets';
import {
  ChainLightningEffect,
  DamageNumberOverlay,
  DashTrailPool,
  HitParticlePool,
  ImpactRingPool,
  MuzzleFlashEffect,
  PunchArcEffect,
} from '../render/combat-fx';
import { createPostEffects, type PostEffects } from '../render/effects';
import { createLightingRig, createRadialLightPoolMaterial, type LightingRig } from '../render/lights';
import {
  addLowPolyHorizonVista,
  addTerracedPlatform,
  buildInstancedMesh,
  createFacetedRockGeometry,
  createGrassTuftGeometry,
  createStylizedSurfaceTexture,
  createWildflowerClusterGeometry,
  perturbGeometry,
  toFlatFaceted,
  type InstancedPlacement,
} from '../render/lowpoly';
import { buildCountrysideMap, buildSnowMap, type MapBuildResult } from '../render/maps';
import { createAtmosphericParticles, type AtmosphericParticlesHandle } from '../render/particles';
import {
  applyFoliageSSS,
  createPbrTextureSet,
  type PbrTextureSet,
} from '../render/pbr-materials';
import { createSkyAndFog, MAP_PALETTES, type SkyAndFogHandle } from '../render/sky';
import { createVolumetricBeams, type VolumetricBeamsHandle } from '../render/volumetrics';
import { createPlanarReflectionSurface, type PlanarReflectionHandle } from '../render/water';
import { DeathOverlay } from './death';
import { MainMenuOverlay, type MenuMapChoice } from './menu';
import { VictoryOverlay } from './victory';
import { SoundEngine, type SoundEffect } from '../systems/audio';
import {
  getTimedChestCost,
  ItemInventory,
  rollChestItem,
  TimedChestTimer,
  type ChestKind,
} from '../systems/chests';
import { computeKnockback, isTargetInMeleeArc } from '../systems/combat';
import { OrbitCameraRig } from '../systems/camera';
import { scaleEnemyStats } from '../systems/difficulty';
import { DesktopInput } from '../systems/input';
import { createSeededRng, rollEnemyDrops, type Rng } from '../systems/loot';
import { initPhysics, PhysicsWorld, type Vec3 } from '../systems/physics';
import {
  computeCharacterMilestoneBonuses,
  WeaponProgression,
} from '../systems/progression';
import {
  DEFAULT_GRAPHICS_SETTINGS,
  DEFAULT_SETTINGS,
  loadGraphicsSettings,
  loadSaveData,
  recordRunProgress,
  saveGraphicsSettings,
  saveSettings,
  type GameSettings,
  type GraphicsSettings,
  type SavedProgress,
} from '../systems/storage';
import { computeStageComposition, WaveManager } from '../systems/waves';
import { AMMO_DISPLAY_NAMES, WeaponLoadout } from '../systems/weapons';
import { XpTracker } from '../systems/xp';
import { HudOverlay } from '../ui/hud';
import { createSvgIcon } from '../ui/icons';
import { PauseOverlay } from '../ui/pause';
import {
  requestMobileFullscreenLandscape,
  TouchControlsOverlay,
} from '../ui/touch-controls';

export type GameMode = 'menu' | 'playing' | 'paused' | 'dead' | 'victory';

export interface GameSceneOptions {
  container: HTMLElement;
  gameData: GameData;
  shadowsEnabled?: boolean;
  bloomEnabled?: boolean;
  initialSettings?: GameSettings;
  autoStart?: boolean;
}

interface ActiveVillager {
  id: number;
  controller: VillagerController;
  visual: VillagerVisual;
  wave: 1 | 2;
  isMinion: boolean;
}

type ActiveBoss =
  | { kind: 'iron_golem'; controller: IronGolemController; visual: IronGolemVisual; name: string }
  | { kind: 'butcher'; controller: ButcherController; visual: ButcherVisual; name: string }
  | { kind: 'dynamic'; controller: DynamicBossController; visual: DynamicBossVisual; name: string };

const VILLAGER_TUNICS = [0x8c563a, 0x5c6d48, 0x6f556f, 0x9c7242, 0x4d626e];
const PLAYABLE_WEAPON_IDS = [
  'fists',
  'melee',
  'bow',
  'battle_axe',
  'halberd',
  'greatsword',
  'frost_glaive',
  'sunblade',
] as const;

export class GameScene {
  private readonly container: HTMLElement;
  private readonly gameData: GameData;
  private readonly autoStart: boolean;
  private settings: GameSettings;
  private graphicsSettings: GraphicsSettings;
  private savedProgress: SavedProgress;
  private mode: GameMode = 'menu';
  private readonly sound: SoundEngine;
  private readonly abortController = new AbortController();
  private readonly livingPositionsScratch: Vec3[] = [];
  private readonly aimDirScratch = new THREE.Vector3();

  private scene: THREE.Scene | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private sky: SkyAndFogHandle | null = null;
  private lights: LightingRig | null = null;
  private effects: PostEffects | null = null;
  private atmosphericParticles: AtmosphericParticlesHandle | null = null;
  private volumetricBeams: VolumetricBeamsHandle | null = null;
  private urbanReflectors: PlanarReflectionHandle[] = [];
  private urbanPbrSets: PbrTextureSet[] = [];
  private wasPlayerGrounded = true;
  private footstepTimer = 0;
  private readonly telemetryCache = new Map<string, string>();
  private emaFrameMs = 16.6;
  private slowFrameStreak = 0;
  private fastFrameStreak = 0;
  private modelRegistry: LoadedModelRegistry | null = null;
  private physics: PhysicsWorld | null = null;
  private input: DesktopInput | null = null;
  private cameraRig: OrbitCameraRig | null = null;
  private playerController: PlayerController | null = null;
  private playerVisual: PlayerVisual | null = null;
  private finialOrbMesh: THREE.Mesh | null = null;
  private crosshairEl: HTMLDivElement | null = null;
  private lockHintEl: HTMLDivElement | null = null;
  private hud: HudOverlay | null = null;
  private touchControls: TouchControlsOverlay | null = null;
  private pauseButtonEl: HTMLButtonElement | null = null;
  private mainMenuOverlay: MainMenuOverlay | null = null;
  private pauseOverlay: PauseOverlay | null = null;
  private deathOverlay: DeathOverlay | null = null;
  private victoryOverlay: VictoryOverlay | null = null;
  private hitParticles: HitParticlePool | null = null;
  private impactRings: ImpactRingPool | null = null;
  private dashTrail: DashTrailPool | null = null;
  private dashTrailTimer = 0;
  private punchArc: PunchArcEffect | null = null;
  private muzzleFlash: MuzzleFlashEffect | null = null;
  private chainLightning: ChainLightningEffect | null = null;
  private damageNumbers: DamageNumberOverlay | null = null;
  private villagerAssets: VillagerSharedAssets | null = null;
  private villagers: ActiveVillager[] = [];
  private activeBoss: ActiveBoss | null = null;
  private pickupManager: PickupManager | null = null;
  private chestManager: ChestManager | null = null;
  private projectileManager: ProjectileManager | null = null;
  private hazardManager: HazardManager | null = null;
  private waveManager: WaveManager | null = null;
  private xpTracker: XpTracker | null = null;
  private readonly itemInventory = new ItemInventory();
  private readonly weaponProgression = new WeaponProgression();
  private readonly weaponLoadout = new WeaponLoadout();
  private timedChestTimer: TimedChestTimer | null = null;
  private rng: Rng = createSeededRng(1);
  private urbanStreetLayout: UrbanStreetLayout | null = null;
  private currentMapId: MapId = 'urban';
  private selectedMapChoice: MenuMapChoice = 'campaign';
  private selectedStartStage = 1;
  private activeMapGroup: THREE.Group | null = null;
  private activeMapColliders: RAPIER.Collider[] = [];
  private activeMapHandle: MapBuildResult | null = null;
  private arenaBounds: ArenaBounds | null = null;
  private villagerSpawns: Array<[number, number]> = [];
  private enemyBaseStats = new Map<UrbanEnemyArchetypeId, VillagerStats>();
  private bossConfigs = new Map<string, BossArchetype>();
  private ironGolemBaseStats: IronGolemStats | null = null;
  private ironGolemName = 'Iron Golem';
  private butcherBaseStats: ButcherStats | null = null;
  private butcherName = 'Butcher';
  private weaponEntries = new Map<string, WeaponEntry>();

  private villagersKilled = 0;
  private villagerSpawnIndex = 0;
  private nextEnemyId = 1;
  private gold = 0;
  private stagesCleared = 0;
  private bossSpawnedThisStage = false;
  private bossDefeatedThisStage = false;
  private appliedMilestoneTier = 0;
  private victoryShown = false;
  private godMode = false;
  private lastKillPosition: Vec3 = { x: 0, y: 0, z: -4 };
  private restartCount = 0;
  private lastViewportWidth = 1;
  private lastViewportHeight = 1;
  private comboCount = 0;
  private comboTimer = 0;
  private hitStopRemaining = 0;
  private baseFov = 70;
  private currentFov = 70;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private elapsedSeconds = 0;
  private lastReportedSteps = -1;
  private lastCameraDistance = 0;
  private lastCameraY = 0;
  private reducedMotion = false;
  private disposed = false;

  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableMaterials: THREE.Material[] = [];
  private disposableTextures: THREE.Texture[] = [];

  private readonly onResizeBound: () => void;

  public constructor(options: GameSceneOptions) {
    this.container = options.container;
    this.gameData = options.gameData;
    this.savedProgress = loadSaveData();
    this.graphicsSettings = loadGraphicsSettings();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...this.savedProgress.settings,
      ...options.initialSettings,
      shadows: options.initialSettings?.shadows ?? options.shadowsEnabled ?? this.savedProgress.settings.shadows,
      bloom: options.initialSettings?.bloom ?? options.bloomEnabled ?? this.savedProgress.settings.bloom,
    };
    this.autoStart = options.autoStart ?? false;
    this.sound = new SoundEngine(this.settings.sound, this.settings.volume);
    this.onResizeBound = (): void => {
      this.handleResize();
    };
  }

  public async start(): Promise<void> {
    if (this.disposed) {
      return;
    }

    const urbanStreetLayout = loadUrbanStreetLayout();

    this.container.dataset.scene = 'game';
    this.container.dataset.rendererReady = 'false';
    this.container.dataset.physicsReady = 'false';
    this.container.dataset.rapierSteps = '0';
    this.container.dataset.pointerLocked = 'false';
    this.container.dataset.modelsExpected = String(urbanStreetLayout.models.length);
    this.container.dataset.modelsLoaded = '0';
    this.container.dataset.modelsReady = 'false';

    const urbanMap = this.gameData.stages.maps.find((m) => m.id === 'urban');
    if (!urbanMap) {
      throw new Error('Missing urban map configuration in stages.json.');
    }
    const arenaBounds = urbanMap.arenaBounds;
    const cameraRules = this.gameData.stages.camera;
    const fistsEntry = this.gameData.weapons.weapons.find((w) => w.id === 'fists');
    const villagerEntry = this.gameData.enemies.maps.urban.basic.find((e) => e.id === 'villager');
    const strayDogEntry = this.gameData.enemies.maps.urban.basic.find((e) => e.id === 'stray_dog');
    const throwerEntry = this.gameData.enemies.maps.urban.basic.find((e) => e.id === 'thrower');
    const weaponizedEntry = this.gameData.enemies.maps.urban.elite.find(
      (e) => e.id === 'weaponized_villager',
    );
    const watchmanEntry = this.gameData.enemies.maps.urban.elite.find((e) => e.id === 'watchman');
    const ironGolemEntry = this.gameData.enemies.maps.urban.bosses.find((b) => b.id === 'iron_golem');
    const butcherEntry = this.gameData.enemies.maps.urban.bosses.find((b) => b.id === 'butcher');

    if (!fistsEntry?.arcDeg) {
      throw new Error('Missing fists combat stats in weapons.json.');
    }
    if (
      !villagerEntry?.maxHp ||
      !strayDogEntry?.maxHp ||
      !throwerEntry?.maxHp ||
      !weaponizedEntry?.maxHp ||
      !watchmanEntry?.maxHp ||
      !ironGolemEntry?.maxHp ||
      !butcherEntry?.maxHp
    ) {
      throw new Error('Missing urban enemy/boss stats in enemies.json.');
    }

    this.urbanStreetLayout = urbanStreetLayout;
    this.arenaBounds = arenaBounds;
    this.villagerSpawns = urbanStreetLayout.sprint3VillagerSpawns;
    for (const w of this.gameData.weapons.weapons) {
      this.weaponEntries.set(w.id, w);
    }

    const addArchetype = (
      id: UrbanEnemyArchetypeId,
      e: typeof villagerEntry,
    ): void => {
      this.enemyBaseStats.set(id, {
        maxHp: e.maxHp ?? 45,
        moveSpeed: e.moveSpeed ?? 3.4,
        damage: e.damage ?? 8,
        attackRange: e.attackRange ?? 1.7,
        attackWindupSeconds: e.attackWindupSeconds ?? 0.38,
        attackCooldownSeconds: e.attackCooldownSeconds ?? 1.4,
        knockback: e.knockback ?? 4.5,
        colliderRadius: e.colliderRadius ?? 0.42,
        colliderHalfHeight: e.colliderHalfHeight ?? 0.42,
        preferredRange: e.preferredRange,
        projectileSpeed: e.projectileSpeed,
        projectileGravity: e.projectileGravity,
        frontBlockArcDeg: e.frontBlockArcDeg,
        frontBlockDamageMultiplier: e.frontBlockDamageMultiplier,
        chargeSpeed: e.chargeSpeed,
        chargeWindupSeconds: e.chargeWindupSeconds,
        chargeDurationSeconds: e.chargeDurationSeconds,
        chargeCooldownSeconds: e.chargeCooldownSeconds,
        trapCooldownSeconds: e.trapCooldownSeconds,
        trapRadius: e.trapRadius,
        trapSlowMultiplier: e.trapSlowMultiplier,
        trapSlowDurationSeconds: e.trapSlowDurationSeconds,
        ambushTriggerRadius: e.ambushTriggerRadius,
        chillSlowMultiplier: e.chillSlowMultiplier,
        chillDurationSeconds: e.chillDurationSeconds,
        bombRadius: e.bombRadius,
        bombFuseSeconds: e.bombFuseSeconds,
      });
    };

    for (const mapId of ['urban', 'countryside', 'snow'] as const) {
      const roster = this.gameData.enemies.maps[mapId];
      for (const e of [...roster.basic, ...roster.elite]) {
        addArchetype(e.id as UrbanEnemyArchetypeId, e);
      }
      for (const b of roster.bosses) {
        this.bossConfigs.set(b.id, b);
      }
    }

    // Minion profiles summoned by Harvest Golem & Bandit Chief
    this.enemyBaseStats.set('crow', {
      maxHp: 22,
      moveSpeed: 6.2,
      damage: 8,
      attackRange: 1.5,
      attackWindupSeconds: 0.25,
      attackCooldownSeconds: 1.0,
      knockback: 3.0,
      colliderRadius: 0.32,
      colliderHalfHeight: 0.25,
    });
    this.enemyBaseStats.set('bandit_rider', {
      maxHp: 62,
      moveSpeed: 6.0,
      damage: 14,
      attackRange: 1.9,
      attackWindupSeconds: 0.32,
      attackCooldownSeconds: 1.15,
      knockback: 5.5,
      colliderRadius: 0.44,
      colliderHalfHeight: 0.44,
    });

    this.ironGolemName = ironGolemEntry.name;
    this.ironGolemBaseStats = {
      maxHp: ironGolemEntry.maxHp,
      moveSpeed: ironGolemEntry.moveSpeed!,
      damage: ironGolemEntry.damage!,
      attackRange: ironGolemEntry.attackRange!,
      attackWindupSeconds: ironGolemEntry.attackWindupSeconds!,
      attackCooldownSeconds: ironGolemEntry.attackCooldownSeconds!,
      knockback: ironGolemEntry.knockback!,
      colliderRadius: ironGolemEntry.colliderRadius!,
      colliderHalfHeight: ironGolemEntry.colliderHalfHeight!,
      slamDamage: ironGolemEntry.slamDamage!,
      slamRadius: ironGolemEntry.slamRadius!,
      slamWindupSeconds: ironGolemEntry.slamWindupSeconds!,
      slamRecoverSeconds: ironGolemEntry.slamRecoverSeconds!,
      slamCooldownSeconds: ironGolemEntry.slamCooldownSeconds!,
      slamJumpClearanceY: ironGolemEntry.slamJumpClearanceY!,
    };

    this.butcherName = butcherEntry.name;
    this.butcherBaseStats = {
      maxHp: butcherEntry.maxHp,
      moveSpeed: butcherEntry.moveSpeed!,
      damage: butcherEntry.damage!,
      attackRange: butcherEntry.attackRange!,
      attackWindupSeconds: butcherEntry.attackWindupSeconds!,
      attackCooldownSeconds: butcherEntry.attackCooldownSeconds!,
      knockback: butcherEntry.knockback!,
      colliderRadius: butcherEntry.colliderRadius!,
      colliderHalfHeight: butcherEntry.colliderHalfHeight!,
      chargeDamage: butcherEntry.chargeDamage!,
      chargeSpeed: butcherEntry.chargeSpeed!,
      chargeWindupSeconds: butcherEntry.chargeWindupSeconds!,
      chargeDurationSeconds: butcherEntry.chargeDurationSeconds!,
      chargeCooldownSeconds: butcherEntry.chargeCooldownSeconds!,
      chargeRecoverSeconds: butcherEntry.chargeRecoverSeconds!,
      spinRadius: butcherEntry.spinRadius!,
      spinTickDamage: butcherEntry.spinTickDamage!,
      spinTickIntervalSeconds: butcherEntry.spinTickIntervalSeconds!,
      spinWindupSeconds: butcherEntry.spinWindupSeconds!,
      spinDurationSeconds: butcherEntry.spinDurationSeconds!,
      spinCooldownSeconds: butcherEntry.spinCooldownSeconds!,
      spinRecoverSeconds: butcherEntry.spinRecoverSeconds!,
    };

    const seedParam = new URLSearchParams(window.location.search).get('seed');
    const parsedSeed = seedParam !== null ? Number.parseInt(seedParam, 10) : Number.NaN;
    this.rng = createSeededRng(Number.isFinite(parsedSeed) ? parsedSeed : Date.now() >>> 0);

    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.lastViewportWidth = width;
    this.lastViewportHeight = height;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    this.container.replaceChildren(renderer.domElement);
    this.renderer = renderer;

    const { crosshair, lockHint } = this.createOverlayElements();
    this.crosshairEl = crosshair;
    this.lockHintEl = lockHint;
    this.container.append(crosshair, lockHint);

    this.hud = new HudOverlay(this.container);
    this.pauseButtonEl = document.createElement('button');
    this.pauseButtonEl.id = 'hud-pause-button';
    this.pauseButtonEl.type = 'button';
    this.pauseButtonEl.className = 'hud-pause-btn';
    this.pauseButtonEl.setAttribute('aria-label', 'Pause game');
    this.pauseButtonEl.append(createSvgIcon('pause', 'ui-icon hud-pause-icon'));
    const pauseText = document.createElement('span');
    pauseText.textContent = 'Pause';
    const pauseKey = document.createElement('kbd');
    pauseKey.className = 'ui-keycap hud-pause-key';
    pauseKey.textContent = 'P';
    this.pauseButtonEl.append(pauseText, pauseKey);
    this.pauseButtonEl.addEventListener('click', () => {
      this.openPauseMenu();
    });
    this.container.append(this.pauseButtonEl);

    this.damageNumbers = new DamageNumberOverlay(this.container);
    this.mainMenuOverlay = new MainMenuOverlay(this.container, {
      onPlay: (selection) => {
        this.sound.unlock();
        this.selectedMapChoice = selection.mapChoice;
        this.selectedStartStage = selection.startStage;
        this.startNewRunFromMenu();
      },
      onSelectMap: (choice) => {
        this.selectedMapChoice = choice;
        const previewStage = this.xpTracker?.getSnapshot().stage ?? 1;
        this.switchMapIfNeeded(previewStage, true);
      },
      onOpenSettings: () => {
        this.sound.unlock();
        this.container.dataset.settingsFromMenu = 'true';
        this.mainMenuOverlay?.hide();
        this.pauseOverlay?.show('settings_only', this.settings, this.graphicsSettings);
        this.syncTelemetry();
      },
      onUiHover: () => {
        this.sound.play('ui_hover');
      },
      onUiClick: () => {
        this.sound.unlock();
        this.sound.play('ui_click');
      },
    });
    this.pauseOverlay = new PauseOverlay(this.container, {
      onResume: () => {
        this.resumeFromPause();
      },
      onRestart: () => {
        this.pauseOverlay?.hide();
        this.restart();
      },
      onMainMenu: () => {
        this.returnToMainMenu();
      },
      onBackFromSettings: () => {
        this.container.dataset.settingsFromMenu = 'false';
        this.pauseOverlay?.hide();
        this.mainMenuOverlay?.show(this.savedProgress);
        this.syncTelemetry();
      },
      onSettingsChange: (next) => {
        this.applySettings(next);
      },
      onGraphicsChange: (next) => {
        this.applyGraphicsSettings(next);
      },
      onUiHover: () => {
        this.sound.play('ui_hover');
      },
      onUiClick: () => {
        this.sound.unlock();
        this.sound.play('ui_click');
      },
    });
    this.deathOverlay = new DeathOverlay(
      this.container,
      () => {
        this.restart();
      },
      {
        onMainMenu: () => {
          this.returnToMainMenu();
        },
        onUiHover: () => {
          this.sound.play('ui_hover');
        },
        onUiClick: () => {
          this.sound.unlock();
          this.sound.play('ui_click');
        },
      },
    );
    this.victoryOverlay = new VictoryOverlay(
      this.container,
      () => {
        this.restart();
      },
      {
        onMainMenu: () => {
          this.returnToMainMenu();
        },
        onUiHover: () => {
          this.sound.play('ui_hover');
        },
        onUiClick: () => {
          this.sound.unlock();
          this.sound.play('ui_click');
        },
      },
    );

    const scene = new THREE.Scene();
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(cameraRules.fov, width / height, 0.1, 360);
    this.camera = camera;
    this.baseFov = cameraRules.fov;
    this.currentFov = cameraRules.fov;

    this.sky = createSkyAndFog(scene, 'urban');
    this.lights = createLightingRig(scene, renderer, 'urban', {
      shadowsEnabled: this.settings.shadows,
    });
    this.lights.updateSunTarget({ x: 0, y: 0, z: 0 });

    const disablePost =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('bloom') === '0' &&
      new URLSearchParams(window.location.search).get('shadows') === '0';
    const initialGraphics: GraphicsSettings = disablePost
      ? {
          ssao: false,
          volumetrics: false,
          motionBlur: false,
          colorGrade: false,
          planarReflections: false,
        }
      : this.graphicsSettings;
    this.graphicsSettings = { ...DEFAULT_GRAPHICS_SETTINGS, ...initialGraphics };

    this.effects = createPostEffects(renderer, scene, camera, {
      bloomEnabled: this.settings.bloom,
      width,
      height,
      pixelRatio,
      mood: 'urban',
      graphics: this.graphicsSettings,
    });
    this.effects.setMenuVignette(this.autoStart ? 0.24 : 0.42);
    this.rebuildBiomeAtmosphere('urban');

    const [rapier, registry] = await Promise.all([
      initPhysics(),
      loadModelRegistry(urbanStreetLayout.models, this.abortController.signal),
    ]);
    if (this.disposed) {
      registry.dispose();
      return;
    }

    this.modelRegistry = registry;
    this.container.dataset.modelsLoaded = String(registry.loadedCount);
    this.container.dataset.modelsReady = 'true';

    this.physics = new PhysicsWorld(rapier);
    const urbanGroup = new THREE.Group();
    urbanGroup.name = 'map-urban';
    const urbanColliders: RAPIER.Collider[] = [];
    const physicsProxy = {
      addStaticCuboid: (h: Vec3, p: Vec3): RAPIER.Collider => {
        const c = this.physics!.addStaticCuboid(h, p);
        urbanColliders.push(c);
        return c;
      },
    } as PhysicsWorld;
    this.buildFinishedUrbanTown(
      urbanGroup as unknown as THREE.Scene,
      physicsProxy,
      arenaBounds,
      urbanStreetLayout,
      registry,
    );
    scene.add(urbanGroup);
    this.activeMapGroup = urbanGroup;
    this.activeMapColliders = urbanColliders;
    this.currentMapId = 'urban';

    // Sync Rapier broad-phase scene queries before first player tick & camera raycast
    this.physics.syncQueries();

    this.playerController = new PlayerController({
      physics: this.physics,
      rules: this.gameData.stages.player,
      arenaBounds,
      spawn: { x: 0, z: 0 },
    });
    this.playerVisual = new PlayerVisual();
    scene.add(this.playerVisual.root);

    this.hitParticles = new HitParticlePool();
    scene.add(this.hitParticles.group);

    this.impactRings = new ImpactRingPool();
    scene.add(this.impactRings.group);

    this.dashTrail = new DashTrailPool();
    scene.add(this.dashTrail.group);

    this.punchArc = new PunchArcEffect(fistsEntry.arcDeg);
    scene.add(this.punchArc.mesh);

    this.muzzleFlash = new MuzzleFlashEffect();
    scene.add(this.muzzleFlash.mesh);

    this.chainLightning = new ChainLightningEffect();
    scene.add(this.chainLightning.group);

    this.itemInventory.reset(
      this.gameData.items.medkitStartCount ?? 2,
      this.gameData.items.medkitHealAmount ?? 45,
    );

    this.villagerAssets = createVillagerSharedAssets();
    this.pickupManager = new PickupManager(this.gameData.stages.pickups, arenaBounds);
    scene.add(this.pickupManager.group);

    this.chestManager = new ChestManager(arenaBounds);
    scene.add(this.chestManager.group);

    this.projectileManager = new ProjectileManager();
    scene.add(this.projectileManager.group);

    this.hazardManager = new HazardManager();
    scene.add(this.hazardManager.group);

    this.timedChestTimer = new TimedChestTimer(this.gameData.items.timedChest.intervalSeconds);
    this.waveManager = new WaveManager({
      spawnPoints: this.villagerSpawns,
      spawnIntervalSeconds: this.gameData.stages.combat.spawnIntervalSeconds,
      minSpawnDistance: this.gameData.stages.combat.minSpawnDistance,
      wave2DelayAfterClearSeconds: this.gameData.stages.wave2DelayAfterClearSeconds,
      wave2ForcedStartSeconds: this.gameData.stages.wave2ForcedStartSeconds,
      difficulty: this.gameData.stages.difficulty,
      burstWaveSpawn: false,
    });
    this.xpTracker = new XpTracker(
      this.getStageRequiredXp(1),
      this.gameData.stages.totalStages,
    );
    this.startStage(1);
    this.syncHud();

    this.cameraRig = new OrbitCameraRig({
      rules: cameraRules,
      initialYaw: 0,
      initialFocus: { x: 0, y: cameraRules.pivotHeight, z: 0 },
    });
    this.cameraRig.setScreenShakeEnabled(this.settings.screenShake);
    const initialCam = this.cameraRig.update(
      0,
      this.playerController.getPosition(),
      this.physics,
      this.playerController.getCollider(),
      true,
    );
    camera.position.set(initialCam.position.x, initialCam.position.y, initialCam.position.z);
    camera.lookAt(initialCam.lookAt.x, initialCam.lookAt.y, initialCam.lookAt.z);
    this.lastCameraDistance = initialCam.distance;
    this.lastCameraY = initialCam.position.y;

    this.input = new DesktopInput(renderer.domElement);
    this.touchControls = new TouchControlsOverlay(this.container, {
      onMove: (forward, strafe) => this.input?.setTouchMove(forward, strafe),
      onLook: (dx, dy) => this.input?.addLookDelta(dx, dy),
      onAttackHeld: (held) => this.input?.setTouchAttackHeld(held),
      onJump: () => this.input?.triggerJump(),
      onDash: () => this.input?.triggerDash(),
      onMedkit: () => this.input?.triggerMedkit(),
      onInteract: () => this.input?.triggerInteract(),
      onSelectWeaponSlot: (slotIndex) => this.input?.triggerWeaponSlot(slotIndex),
      onTouchModeChange: (enabled) => this.input?.setTouchMode(enabled),
    });
    this.input.setTouchMode(this.touchControls.isEnabled());

    if (this.autoStart) {
      this.mode = 'playing';
      this.mainMenuOverlay?.hide();
    } else {
      this.mode = 'menu';
      this.mainMenuOverlay?.show(this.savedProgress);
    }

    this.syncTelemetry();

    this.container.dataset.rendererReady = 'true';
    this.container.dataset.physicsReady = 'true';

    window.addEventListener('resize', this.onResizeBound);

    this.lastTimestamp = performance.now();
    this.renderFrame(this.lastTimestamp);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.abortController.abort();

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    window.removeEventListener('resize', this.onResizeBound);

    this.touchControls?.dispose();
    this.touchControls = null;

    this.input?.dispose();
    this.input = null;

    this.playerVisual?.dispose();
    this.playerVisual = null;

    this.playerController?.dispose();
    this.playerController = null;

    this.crosshairEl?.remove();
    this.crosshairEl = null;

    this.lockHintEl?.remove();
    this.lockHintEl = null;

    this.hud?.dispose();
    this.hud = null;

    this.pauseButtonEl?.remove();
    this.pauseButtonEl = null;

    this.mainMenuOverlay?.dispose();
    this.mainMenuOverlay = null;

    this.pauseOverlay?.dispose();
    this.pauseOverlay = null;

    this.deathOverlay?.dispose();
    this.deathOverlay = null;

    this.victoryOverlay?.dispose();
    this.victoryOverlay = null;

    this.sound.dispose();

    this.damageNumbers?.dispose();
    this.damageNumbers = null;

    this.pickupManager?.dispose();
    this.pickupManager = null;

    this.chestManager?.dispose();
    this.chestManager = null;

    this.projectileManager?.dispose();
    this.projectileManager = null;

    this.hazardManager?.dispose();
    this.hazardManager = null;

    this.activeMapHandle?.dispose();
    this.activeMapHandle = null;
    this.activeMapGroup = null;
    this.activeMapColliders = [];

    this.atmosphericParticles?.dispose();
    this.atmosphericParticles = null;
    this.volumetricBeams?.dispose();
    this.volumetricBeams = null;
    this.disposeUrbanAtmosphere();

    this.clearBoss();
    this.clearVillagers();
    this.timedChestTimer = null;
    this.waveManager = null;
    this.xpTracker = null;
    this.villagerAssets?.dispose();
    this.villagerAssets = null;

    this.hitParticles?.dispose();
    this.hitParticles = null;

    this.impactRings?.dispose();
    this.impactRings = null;

    this.dashTrail?.dispose();
    this.dashTrail = null;

    this.punchArc?.dispose();
    this.punchArc = null;

    this.muzzleFlash?.dispose();
    this.muzzleFlash = null;

    this.chainLightning?.dispose();
    this.chainLightning = null;

    for (const geometry of this.disposableGeometries) {
      geometry.dispose();
    }
    this.disposableGeometries = [];

    for (const material of this.disposableMaterials) {
      material.dispose();
    }
    this.disposableMaterials = [];

    for (const texture of this.disposableTextures) {
      texture.dispose();
    }
    this.disposableTextures = [];

    this.modelRegistry?.dispose();
    this.modelRegistry = null;

    this.effects?.dispose();
    this.effects = null;

    this.lights?.dispose();
    this.lights = null;

    this.sky?.dispose();
    this.sky = null;

    this.physics?.dispose();
    this.physics = null;

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.camera = null;
    this.cameraRig = null;
    this.finialOrbMesh = null;
    this.scene = null;
  }

  private createOverlayElements(): {
    crosshair: HTMLDivElement;
    lockHint: HTMLDivElement;
  } {
    const crosshair = document.createElement('div');
    crosshair.className = 'crosshair';
    crosshair.setAttribute('aria-hidden', 'true');
    crosshair.innerHTML =
      '<span class="ch-arm ch-top"></span>' +
      '<span class="ch-arm ch-bottom"></span>' +
      '<span class="ch-arm ch-left"></span>' +
      '<span class="ch-arm ch-right"></span>' +
      '<span class="ch-dot"></span>';

    const lockHint = document.createElement('div');
    lockHint.className = 'lock-hint';
    lockHint.textContent =
      'Click to look · WASD · Space jump · Shift dash · LMB/F attack · M medkit · E chest · 1-8 weapons';

    return { crosshair, lockHint };
  }

  private getActiveWeaponEntry(): WeaponEntry {
    const activeId = this.weaponProgression.getActiveWeaponId();
    return this.weaponEntries.get(activeId) ?? this.weaponEntries.get('fists')!;
  }

  private getStageRequiredXp(stage: number): number {
    const mapOverride =
      this.selectedMapChoice === 'campaign' ? undefined : this.selectedMapChoice;
    const comp = computeStageComposition(stage, this.gameData.stages.difficulty, mapOverride);
    return (
      comp.totalBasic * this.gameData.enemies.drops.basic.xp +
      comp.totalElite * this.gameData.enemies.drops.elite.xp
    );
  }

  private getActiveMapConfig(stage: number): { id: MapId; name: string; arenaBounds: ArenaBounds } {
    if (this.selectedMapChoice !== 'campaign') {
      const found = this.gameData.stages.maps.find((m) => m.id === this.selectedMapChoice);
      if (found) {
        return found;
      }
    }
    return getMapForStage(stage, this.gameData.stages);
  }

  private isBossStage(stage: number): boolean {
    return this.gameData.stages.bossStages.includes(stage);
  }

  private switchMapIfNeeded(stage: number, silent = false): void {
    if (!this.scene || !this.renderer || !this.physics || !this.modelRegistry) {
      return;
    }
    const targetMap = this.getActiveMapConfig(stage);
    if (targetMap.id === this.currentMapId) {
      return;
    }

    // Tear down old map meshes & static Rapier colliders
    if (this.activeMapGroup) {
      this.scene.remove(this.activeMapGroup);
    }
    this.activeMapHandle?.dispose();
    this.activeMapHandle = null;
    this.disposeUrbanAtmosphere();
    for (const col of this.activeMapColliders) {
      this.physics.removeStaticCollider(col);
    }
    this.activeMapColliders = [];
    this.finialOrbMesh = null;

    // Rebuild sky, fog, HDRI lighting palette, volumetrics & particles for new map mood
    this.sky?.dispose();
    this.lights?.dispose();
    this.sky = createSkyAndFog(this.scene, targetMap.id);
    this.lights = createLightingRig(this.scene, this.renderer, targetMap.id, {
      shadowsEnabled: this.settings.shadows,
    });
    this.lights.updateSunTarget({ x: 0, y: 0, z: 0 });
    this.effects?.setMood(targetMap.id);
    this.effects?.setSunDirection(this.lights.sunDirection);
    this.effects?.resetMotionHistory();
    this.sound.setBiomeMood(targetMap.id);
    this.rebuildBiomeAtmosphere(targetMap.id);

    const bounds = targetMap.arenaBounds;
    if (targetMap.id === 'urban' && this.urbanStreetLayout) {
      const urbanGroup = new THREE.Group();
      urbanGroup.name = 'map-urban';
      const urbanColliders: RAPIER.Collider[] = [];
      const proxy = {
        addStaticCuboid: (h: Vec3, p: Vec3): RAPIER.Collider => {
          const c = this.physics!.addStaticCuboid(h, p);
          urbanColliders.push(c);
          return c;
        },
      } as PhysicsWorld;
      this.buildFinishedUrbanTown(
        urbanGroup as unknown as THREE.Scene,
        proxy,
        bounds,
        this.urbanStreetLayout,
        this.modelRegistry,
      );
      this.scene.add(urbanGroup);
      this.activeMapGroup = urbanGroup;
      this.activeMapColliders = urbanColliders;
      this.villagerSpawns = this.urbanStreetLayout.sprint3VillagerSpawns;
    } else if (targetMap.id === 'countryside') {
      const built = buildCountrysideMap(this.physics, bounds);
      built.setReflectionsEnabled?.(this.graphicsSettings.planarReflections);
      this.scene.add(built.group);
      this.activeMapHandle = built;
      this.activeMapGroup = built.group;
      this.activeMapColliders = built.staticColliders;
      this.villagerSpawns = built.spawnPoints;
    } else {
      const built = buildSnowMap(this.physics, bounds);
      built.setReflectionsEnabled?.(this.graphicsSettings.planarReflections);
      this.scene.add(built.group);
      this.activeMapHandle = built;
      this.activeMapGroup = built.group;
      this.activeMapColliders = built.staticColliders;
      this.villagerSpawns = built.spawnPoints;
    }

    this.currentMapId = targetMap.id;
    this.arenaBounds = bounds;
    this.playerController?.setArenaBounds(bounds);
    this.pickupManager?.setArenaBounds(bounds);
    this.chestManager?.setArenaBounds(bounds);
    this.waveManager?.setSpawnPoints(this.villagerSpawns);
    // Preserve player HP & milestone Max HP across biome switches (Stages 13 & 25)
    this.playerController?.teleportTo({ x: 0, z: 0 });
    this.physics.syncQueries();
    if (!silent) {
      this.hud?.showBanner(`Entering ${targetMap.name}`, 'stage');
    }
  }

  private startStage(stage: number): void {
    this.switchMapIfNeeded(stage);
    this.clearVillagers();
    this.clearBoss();
    this.pickupManager?.clear();
    this.projectileManager?.clear();
    this.hazardManager?.clear();
    this.chestManager?.removeTimedChests();
    this.bossSpawnedThisStage = false;
    this.bossDefeatedThisStage = false;
    const mapOverride =
      this.selectedMapChoice === 'campaign' ? undefined : this.selectedMapChoice;
    this.waveManager?.startStage(stage, mapOverride);
    this.lastKillPosition = { x: 0, y: 0, z: -4 };

    // Apply character milestone power spike every 5 levels (+25 Max HP, +15% character damage)
    const milestone = computeCharacterMilestoneBonuses(stage, this.gameData.stages.player);
    if (milestone.tier > this.appliedMilestoneTier && this.playerController) {
      const gainedTiers = milestone.tier - this.appliedMilestoneTier;
      const hpGain = gainedTiers * (this.gameData.stages.player.milestoneMaxHpBonus ?? 25);
      this.appliedMilestoneTier = milestone.tier;
      this.playerController.increaseMaxHp(hpGain);
      const pPos = this.playerController.getPosition();
      this.damageNumbers?.spawn(
        { x: pPos.x, y: pPos.y + 2.4, z: pPos.z },
        `+${hpGain} MAX HP`,
        'heal',
      );
      this.hud?.showBanner(
        `Level ${stage} Power Spike: +${hpGain} Max HP · +${Math.round(gainedTiers * (this.gameData.stages.player.milestoneDamageBonusPct ?? 0.15) * 100)}% Damage!`,
        'weapon',
      );
    }
  }

  private spawnEnemy(
    sx: number,
    sz: number,
    wave: 1 | 2,
    archetypeId: UrbanEnemyArchetypeId,
    tier: 'basic' | 'elite',
    isMinion = false,
  ): void {
    if (!this.physics || !this.scene || !this.arenaBounds || !this.villagerAssets) {
      return;
    }
    const base = this.enemyBaseStats.get(archetypeId);
    if (!base) {
      return;
    }
    const stage = this.xpTracker?.getSnapshot().stage ?? 1;
    const scaled = scaleEnemyStats(
      base.maxHp,
      base.damage,
      stage,
      this.gameData.stages.difficulty,
    );
    const stats: VillagerStats = {
      ...base,
      maxHp: scaled.maxHp,
      damage: scaled.damage,
    };
    const colorIdx = this.villagerSpawnIndex % VILLAGER_TUNICS.length;
    this.villagerSpawnIndex += 1;
    const controller = new VillagerController(
      this.physics,
      stats,
      this.arenaBounds,
      { x: sx, z: sz },
      archetypeId,
      tier,
    );
    const visual = new VillagerVisual(
      this.villagerAssets,
      VILLAGER_TUNICS[colorIdx],
      archetypeId,
      stage,
    );
    this.scene.add(visual.root);
    const id = this.nextEnemyId;
    this.nextEnemyId += 1;
    this.villagers.push({ id, controller, visual, wave, isMinion });
  }

  private spawnStageBoss(stage: number): void {
    if (
      !this.physics ||
      !this.scene ||
      !this.arenaBounds ||
      !this.playerController ||
      this.bossSpawnedThisStage
    ) {
      return;
    }
    const pPos = this.playerController.getPosition();
    const spawnPt = this.pickDistantPoint(pPos, 16);

    if (stage === 10 && this.butcherBaseStats) {
      const controller = new ButcherController(
        this.physics,
        this.butcherBaseStats,
        this.arenaBounds,
        { x: spawnPt[0], z: spawnPt[1] },
      );
      const visual = new ButcherVisual(this.butcherBaseStats.spinRadius);
      this.scene.add(visual.root);
      this.activeBoss = { kind: 'butcher', controller, visual, name: this.butcherName };
      this.bossSpawnedThisStage = true;
    this.sound.play('boss_spawn');
    this.cameraRig?.addShake(0.35);
    this.hud?.showBanner(`Boss Approaching: ${this.butcherName}!`, 'boss');
      return;
    }

    const dynamicMap: Record<number, DynamicBossId> = {
      15: 'harvest_golem',
      20: 'bandit_chief',
      25: 'yeti',
      30: 'frost_golem',
      35: 'warlord',
    };
    const dynId = dynamicMap[stage];
    if (dynId) {
      const cfg = this.bossConfigs.get(dynId);
      if (cfg) {
        const controller = new DynamicBossController(
          this.physics,
          dynId,
          cfg,
          this.arenaBounds,
          { x: spawnPt[0], z: spawnPt[1] },
        );
        const visual = new DynamicBossVisual(
          dynId,
          cfg.slamRadius ?? 6.2,
          cfg.spinRadius ?? 4.6,
        );
        this.scene.add(visual.root);
        this.activeBoss = { kind: 'dynamic', controller, visual, name: cfg.name };
        this.bossSpawnedThisStage = true;
        this.sound.play('boss_spawn');
        this.cameraRig?.addShake(0.35);
        this.hud?.showBanner(`Boss Approaching: ${cfg.name}!`, 'boss');
        return;
      }
    }

    if (this.ironGolemBaseStats) {
      const controller = new IronGolemController(
        this.physics,
        this.ironGolemBaseStats,
        this.arenaBounds,
        { x: spawnPt[0], z: spawnPt[1] },
      );
      const visual = new IronGolemVisual(this.ironGolemBaseStats.slamRadius);
      this.scene.add(visual.root);
      this.activeBoss = { kind: 'iron_golem', controller, visual, name: this.ironGolemName };
      this.bossSpawnedThisStage = true;
      this.sound.play('boss_spawn');
      this.cameraRig?.addShake(0.35);
      this.hud?.showBanner(`Boss Approaching: ${this.ironGolemName}!`, 'boss');
    }
  }

  private clearBoss(): void {
    if (!this.activeBoss) {
      return;
    }
    this.scene?.remove(this.activeBoss.visual.root);
    this.activeBoss.visual.dispose();
    this.activeBoss.controller.dispose();
    this.activeBoss = null;
  }

  private clearVillagers(): void {
    for (const v of this.villagers) {
      this.scene?.remove(v.visual.root);
      v.visual.dispose();
      v.controller.dispose();
    }
    this.villagers = [];
  }

  private pickDistantPoint(playerPos: Vec3, minDist: number): [number, number] {
    if (this.villagerSpawns.length === 0) {
      return [0, -18];
    }
    const startIdx = Math.floor(this.rng() * this.villagerSpawns.length);
    let best = this.villagerSpawns[startIdx];
    let bestDist = -1;
    for (let i = 0; i < this.villagerSpawns.length; i += 1) {
      const pt = this.villagerSpawns[(startIdx + i) % this.villagerSpawns.length];
      const d = Math.hypot(pt[0] - playerPos.x, pt[1] - playerPos.z);
      if (d > bestDist) {
        bestDist = d;
        best = pt;
      }
      if (d >= minDist) {
        return pt;
      }
    }
    return best;
  }

  private spawnChestAt(kind: ChestKind, position: Vec3): void {
    if (!this.chestManager) {
      return;
    }
    const stage = this.xpTracker?.getSnapshot().stage ?? 1;
    const cost =
      kind === 'timed'
        ? getTimedChestCost(stage, this.gameData.items.timedChest)
        : 0;
    this.chestManager.spawnChest(kind, position, cost);
    if (kind === 'wave') {
      this.hud?.showBanner('Wave Chest Spawned (Free)', 'item');
    } else if (kind === 'timed') {
      this.hud?.showBanner(`Timed Chest Spawned (${cost}g)`, 'item');
    } else {
      this.hud?.showBanner('Boss Chest Spawned (Free Rare/Epic)', 'boss');
    }
  }

  private tryOpenNearestChest(): void {
    if (!this.chestManager || !this.playerController || !this.playerController.isAlive()) {
      return;
    }
    const nearest = this.chestManager.findNearestInteractable(
      this.playerController.getPosition(),
      this.gameData.stages.chests.interactRadius,
    );
    if (!nearest) {
      return;
    }
    if (this.gold < nearest.cost) {
      this.hud?.showBanner(`Need ${nearest.cost}g to open`, 'debug');
      return;
    }
    const opened = this.chestManager.openChest(nearest.id);
    if (!opened) {
      return;
    }
    this.gold -= opened.cost;
    this.sound.play('chest_open');
    const item = rollChestItem(this.gameData.items, opened.kind, this.rng);
    const added = this.itemInventory.addItem(item);
    if (added.maxHpBonus > 0) {
      this.playerController.increaseMaxHp(added.maxHpBonus);
      const pPos = this.playerController.getPosition();
      this.damageNumbers?.spawn(
        { x: pPos.x, y: pPos.y + 2.35, z: pPos.z },
        `+${added.maxHpBonus} Max HP`,
        'heal',
      );
    }
    if (added.immediateHeal > 0) {
      const restored = this.playerController.heal(added.immediateHeal);
      if (restored > 0) {
        const pPos = this.playerController.getPosition();
        this.damageNumbers?.spawn(
          { x: pPos.x, y: pPos.y + 2.3, z: pPos.z },
          `+${Math.round(restored)} HP`,
          'heal',
        );
      }
    }
    this.hitParticles?.burst({ x: opened.position.x, y: 0.9, z: opened.position.z }, 0xffd27d, 10);
    const rarityLabel = item.rarity.charAt(0).toUpperCase() + item.rarity.slice(1);
    if (added.medkitAdded) {
      this.hud?.showBanner(
        `+1 Pocket Medkit (Press M · ${this.itemInventory.getMedkitCharges()} ready)`,
        'item',
      );
    } else {
      this.hud?.showBanner(`+ ${item.name} (${rarityLabel})`, 'item');
    }
    this.tryAdvanceStageIfReady();
  }

  private tryAdvanceStageIfReady(): void {
    if (!this.xpTracker || !this.waveManager || !this.chestManager) {
      return;
    }
    const stage = this.xpTracker.getSnapshot().stage;
    const waveStatus = this.waveManager.getStatus();
    const unopenedWave = this.chestManager.getUnopenedCount('wave');
    const unopenedBoss = this.chestManager.getUnopenedCount('boss');

    if (this.isBossStage(stage)) {
      if (
        this.xpTracker.isStageBarFilled() &&
        !this.bossSpawnedThisStage &&
        !this.bossDefeatedThisStage
      ) {
        this.spawnStageBoss(stage);
        return;
      }
      if (!this.bossDefeatedThisStage || unopenedWave > 0 || unopenedBoss > 0) {
        return;
      }
    } else if (
      !this.xpTracker.isStageBarFilled() ||
      waveStatus.phase !== 'stage_waves_cleared' ||
      unopenedWave > 0
    ) {
      return;
    }

    if (stage >= this.gameData.stages.totalStages) {
      this.triggerVictory();
      return;
    }

    const cleared = this.xpTracker.commitStageClear(
      (nextStage) => this.getStageRequiredXp(nextStage),
      this.isBossStage(stage),
    );
    this.stagesCleared += 1;
    // Award +1 Pocket Medkit after every cleared level so players can heal into their larger HP pool
    this.itemInventory.addMedkit(1);
    if (this.playerController) {
      const pPos = this.playerController.getPosition();
      this.impactRings?.spawn(pPos, 0x46f7dc, {
        startScale: 0.4,
        endScale: 4.5,
        life: 0.48,
        opacity: 0.8,
      });
      this.hitParticles?.burst({ x: pPos.x, y: pPos.y + 1.2, z: pPos.z }, 0xffd854, 16, 1.2);
      this.damageNumbers?.spawn(
        { x: pPos.x, y: pPos.y + 2.6, z: pPos.z },
        '+1 MEDKIT [M]',
        'heal',
      );
    }
    this.savedProgress = recordRunProgress(cleared.stage, this.villagersKilled, false);
    this.sound.play('stage_clear');
    this.startStage(cleared.stage);
    if (cleared.clearedStage !== null) {
      this.hud?.showStageBanner(cleared.clearedStage, cleared.playerLevel);
    }
  }

  private triggerVictory(): void {
    if (this.victoryShown) {
      return;
    }
    this.victoryShown = true;
    this.mode = 'victory';
    this.stagesCleared = this.gameData.stages.totalStages;
    this.savedProgress = recordRunProgress(
      this.gameData.stages.totalStages,
      this.villagersKilled,
      true,
    );
    this.sound.play('victory');
    this.input?.releasePointerLock();
    this.touchControls?.resetAllTouches();
    this.victoryOverlay?.show({
      kills: this.villagersKilled,
      gold: this.gold,
      itemsCollected: this.itemInventory.getTotalItemsCollected(),
      elapsedSeconds: this.elapsedSeconds,
    });
  }

  private applySettings(next: GameSettings): void {
    this.settings = { ...next };
    this.lights?.setShadowsEnabled(next.shadows);
    this.effects?.setBloomEnabled(next.bloom);
    this.cameraRig?.setScreenShakeEnabled(next.screenShake);
    this.sound.setEnabled(next.sound);
    this.sound.setVolume(next.volume);
    this.savedProgress = saveSettings(next);
    this.syncTelemetry();
  }

  private applyGraphicsSettings(next: GraphicsSettings): void {
    this.graphicsSettings = { ...next };
    this.effects?.setGraphicsSettings(next);
    this.volumetricBeams?.setVisible(next.volumetrics);
    this.activeMapHandle?.setReflectionsEnabled?.(next.planarReflections);
    for (const r of this.urbanReflectors) {
      r.setEnabled(next.planarReflections);
    }
    saveGraphicsSettings(next);
    this.syncTelemetry();
  }

  private disposeUrbanAtmosphere(): void {
    for (const r of this.urbanReflectors) {
      r.dispose();
    }
    this.urbanReflectors = [];
    for (const s of this.urbanPbrSets) {
      s.dispose();
    }
    this.urbanPbrSets = [];
  }

  private rebuildBiomeAtmosphere(mood: MapId): void {
    if (!this.scene) {
      return;
    }
    if (this.atmosphericParticles) {
      this.scene.remove(this.atmosphericParticles.group);
      this.atmosphericParticles.dispose();
      this.atmosphericParticles = null;
    }
    if (this.volumetricBeams) {
      this.scene.remove(this.volumetricBeams.group);
      this.volumetricBeams.dispose();
      this.volumetricBeams = null;
    }

    const particles = createAtmosphericParticles(mood);
    this.scene.add(particles.group);
    this.atmosphericParticles = particles;

    const lampPositions: Array<[number, number, number]> =
      mood === 'urban'
        ? [
            [-5.2, 4.1, -12],
            [5.2, 4.1, -12],
            [-5.2, 4.1, 12],
            [5.2, 4.1, 12],
            [-24.5, 3.1, -24.5],
          ]
        : mood === 'countryside'
          ? [
              [-4.8, 3.0, -12],
              [4.8, 3.0, 12],
              [-15, 3.0, -4.8],
              [15, 3.0, -4.8],
            ]
          : [
              [-4.8, 3.0, -12],
              [4.8, 3.0, 12],
              [-15, 3.0, -4.8],
              [15, 3.0, -4.8],
            ];
    const beams = createVolumetricBeams(mood, lampPositions);
    beams.setVisible(this.graphicsSettings.volumetrics);
    this.scene.add(beams.group);
    this.volumetricBeams = beams;
  }

  private startNewRunFromMenu(): void {
    if (this.touchControls?.isEnabled()) {
      requestMobileFullscreenLandscape();
    }
    this.container.dataset.settingsFromMenu = 'false';
    this.mainMenuOverlay?.hide();
    this.pauseOverlay?.hide();
    this.effects?.setMenuVignette(0.22);
    this.effects?.resetMotionHistory();
    this.restart();
    this.mode = 'playing';
    this.syncTelemetry();
  }

  private openPauseMenu(): void {
    if (this.mode !== 'playing') {
      return;
    }
    this.mode = 'paused';
    this.input?.releasePointerLock();
    this.touchControls?.resetAllTouches();
    this.pauseOverlay?.show('pause', this.settings, this.graphicsSettings);
    this.syncTelemetry();
  }

  private resumeFromPause(): void {
    if (this.mode !== 'paused') {
      return;
    }
    this.pauseOverlay?.hide();
    this.mode = 'playing';
    this.lastTimestamp = performance.now();
    this.syncTelemetry();
  }

  private returnToMainMenu(): void {
    this.pauseOverlay?.hide();
    this.deathOverlay?.hide();
    this.victoryOverlay?.hide();
    this.input?.releasePointerLock();
    this.restart();
    this.mode = 'menu';
    this.mainMenuOverlay?.show(this.savedProgress);
    this.syncTelemetry();
  }

  private getStageGateHint(): string | null {
    if (!this.xpTracker || !this.waveManager || !this.chestManager) {
      return null;
    }
    const stage = this.xpTracker.getSnapshot().stage;
    const unopenedWave = this.chestManager.getUnopenedCount('wave');
    const unopenedBoss = this.chestManager.getUnopenedCount('boss');

    if (this.isBossStage(stage)) {
      if (this.activeBoss?.controller.isAlive()) {
        return `Defeat ${this.activeBoss.name}!`;
      }
      if (unopenedBoss > 0) {
        return 'Open Boss Chest to advance';
      }
    }
    if (this.waveManager.getStatus().phase === 'stage_waves_cleared' && unopenedWave > 0) {
      return `Open Wave Chest${unopenedWave > 1 ? 's' : ''} to advance`;
    }
    return null;
  }

  private formatInteractPrompt(chest: ActiveChestInfo | null): { label: string; affordable: boolean } | null {
    if (!chest) {
      return null;
    }
    const kindName =
      chest.kind === 'wave' ? 'Wave Chest' : chest.kind === 'boss' ? 'Boss Chest' : 'Timed Chest';
    const costLabel = chest.cost > 0 ? `${chest.cost}g` : 'Free';
    return {
      label: `Press E — Open ${kindName} (${costLabel})`,
      affordable: this.gold >= chest.cost,
    };
  }

  private syncHud(): void {
    if (!this.hud || !this.playerController || !this.waveManager || !this.xpTracker) {
      return;
    }
    const activeWeapon = this.getActiveWeaponEntry();
    const itemMods = this.itemInventory.getModifiers(this.gameData.items);
    const maxAmmo = this.weaponLoadout.getMaxAmmo(activeWeapon, itemMods.ammoCapacityMultiplier);
    const curAmmo = this.weaponLoadout.getAmmo(activeWeapon.ammoDrop);
    const ammoLabel =
      activeWeapon.ammoDrop === null || curAmmo === null
        ? '∞'
        : `${curAmmo} / ${maxAmmo} ${AMMO_DISPLAY_NAMES[activeWeapon.ammoDrop]}`;
    const ammoLow = curAmmo !== null && maxAmmo > 0 && curAmmo <= Math.ceil(maxAmmo * 0.25);

    const nearestChest = this.chestManager?.findNearestInteractable(
      this.playerController.getPosition(),
      this.gameData.stages.chests.interactRadius,
    ) ?? null;
    const bossInfo =
      this.activeBoss && this.activeBoss.controller.isAlive()
        ? {
            name: this.activeBoss.name,
            hp: this.activeBoss.controller.getHp(),
            maxHp: this.activeBoss.controller.getMaxHp(),
            phase:
              this.activeBoss.kind === 'dynamic' && this.activeBoss.controller.bossId === 'warlord'
                ? this.activeBoss.controller.getPhase()
                : undefined,
          }
        : null;
    const mapRange = this.getActiveMapConfig(this.xpTracker.getSnapshot().stage);

    const interactPrompt = this.formatInteractPrompt(nearestChest);
    const unlockedIds = this.weaponProgression.getUnlockedIds();
    const curHp = this.playerController.getHp();
    const maxHp = this.playerController.getMaxHp();
    const medkitCharges = this.itemInventory.getMedkitCharges();
    const dashProgress = this.playerController.getDashCooldownProgress();

    this.hud.update({
      hp: curHp,
      maxHp,
      gold: this.gold,
      mapName: mapRange.name,
      mapId: mapRange.id,
      weaponName: activeWeapon.name,
      activeWeaponId: activeWeapon.id,
      unlockedWeaponIds: unlockedIds,
      ammoLabel,
      ammoLow,
      dashCooldownProgress: dashProgress,
      medkitCharges,
      slowed: this.playerController.getSlowMultiplier() < 0.99,
      wave: this.waveManager.getStatus(),
      xp: this.xpTracker.getSnapshot(),
      timedChestCountdownSeconds: this.timedChestTimer?.getRemainingSeconds() ?? 0,
      interactPrompt,
      boss: bossInfo,
      items: this.itemInventory.getCounts(),
      reviveCharges: this.itemInventory.getReviveCharges(),
      godMode: this.godMode,
      stageGateHint: this.getStageGateHint(),
      comboCount: this.comboCount,
    });

    this.touchControls?.sync({
      activeWeaponId: activeWeapon.id,
      unlockedWeaponIds: unlockedIds,
      medkitCharges,
      lowHp: maxHp > 0 && curHp / maxHp < 0.4,
      dashCooldownProgress: dashProgress,
      interactPrompt,
    });
  }

  private restart(): void {
    if (!this.playerController || !this.cameraRig || !this.physics) {
      return;
    }
    this.restartCount += 1;
    this.villagersKilled = 0;
    this.villagerSpawnIndex = 0;
    this.gold = 0;
    this.stagesCleared = 0;
    this.victoryShown = false;
    this.godMode = false;
    this.mode = 'playing';
    this.elapsedSeconds = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.hitStopRemaining = 0;
    this.deathOverlay?.hide();
    this.victoryOverlay?.hide();
    this.pauseOverlay?.hide();
    this.mainMenuOverlay?.hide();
    this.hud?.clearBanner();
    this.hitParticles?.clear();
    this.impactRings?.clear();
    this.dashTrail?.clear();
    this.dashTrailTimer = 0;
    this.punchArc?.clear();
    this.muzzleFlash?.clear();
    this.chainLightning?.clear();
    this.damageNumbers?.clear();
    this.pickupManager?.clear();
    this.projectileManager?.clear();
    this.hazardManager?.clear();
    this.chestManager?.clear();
    this.clearBoss();
    this.clearVillagers();
    this.itemInventory.reset(
      this.gameData.items.medkitStartCount ?? 2,
      this.gameData.items.medkitHealAmount ?? 45,
    );
    this.weaponProgression.reset();
    this.weaponLoadout.reset();
    const startStage = this.selectedStartStage;
    const startMilestone = computeCharacterMilestoneBonuses(startStage, this.gameData.stages.player);
    this.appliedMilestoneTier = startMilestone.tier;
    if (startStage > 1) {
      this.weaponProgression.unlockForStartingStage(startStage, this.gameData.weapons.weapons);
      for (const id of this.weaponProgression.getUnlockedIds()) {
        const w = this.weaponEntries.get(id);
        if (w) {
          this.weaponLoadout.refillWeaponAmmo(w, 1);
        }
      }
    }
    this.timedChestTimer?.reset();
    // Start fresh run with exact stage-tier Max HP: 1-5=100, 6-10=125, 11-15=150, 16-20=175, etc.
    this.playerController.reset(
      { x: 0, z: 0 },
      this.gameData.stages.player.maxHp + startMilestone.maxHpBonus,
    );
    this.cameraRig = new OrbitCameraRig({
      rules: this.gameData.stages.camera,
      initialYaw: 0,
      initialFocus: { x: 0, y: this.gameData.stages.camera.pivotHeight, z: 0 },
    });
    this.cameraRig.setScreenShakeEnabled(this.settings.screenShake);
    this.xpTracker?.resetToStage(startStage, this.getStageRequiredXp(startStage));
    this.startStage(startStage);
    this.physics.syncQueries();
    this.syncHud();
    this.syncTelemetry();
  }

  private buildFinishedUrbanTown(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    bounds: ArenaBounds,
    layout: UrbanStreetLayout,
    registry: LoadedModelRegistry,
  ): void {
    const palette = MAP_PALETTES.urban;
    const width = bounds.halfWidth * 2;
    const depth = bounds.halfDepth * 2;

    // Outer ground apron extending smoothly into the golden-hour fog
    const apronMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width + 120, 0.8, depth + 120)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0x4b5c3c,
          roughness: 0.94,
          metalness: 0.02,
          flatShading: true,
        }),
      ),
    );
    apronMesh.position.set(0, -0.45, 0);
    apronMesh.receiveShadow = true;
    scene.add(apronMesh);

    // 1. Distinct ground colour (full PBR grass maps with roughness, AO & bump)
    const grassPbr = createPbrTextureSet('urban_grass', 22, 22);
    const asphaltPbr = createPbrTextureSet('asphalt', 16, 16);
    const pavementPbr = createPbrTextureSet('pavement', 14, 14);
    const terracePbr = createPbrTextureSet('grass', 3, 3);
    for (const set of [grassPbr, asphaltPbr, pavementPbr, terracePbr]) {
      if (set) {
        this.urbanPbrSets.push(set);
      }
    }
    const urbanGrassTex = grassPbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('urban_grass', 22, 22));
    const urbanAsphaltTex = asphaltPbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('asphalt', 16, 16));
    const urbanPavementTex = pavementPbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('pavement', 14, 14));
    const urbanTerraceGrassTex = terracePbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('grass', 3, 3));

    const groundMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width, 1, depth)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: urbanGrassTex ? 0xf2faec : palette.groundColor,
          map: urbanGrassTex,
          roughnessMap: grassPbr?.roughnessMap,
          aoMap: grassPbr?.aoMap,
          aoMapIntensity: 0.55,
          bumpMap: grassPbr?.bumpMap,
          bumpScale: 0.032,
          roughness: 0.88,
          metalness: 0.02,
        }),
      ),
    );
    groundMesh.position.set(0, -0.5, 0);
    groundMesh.receiveShadow = true;
    groundMesh.name = 'urban-arena-ground';
    scene.add(groundMesh);
    physics.addStaticCuboid(
      { x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth },
      { x: 0, y: -0.5, z: 0 },
    );

    // 2. Distinct pavement & rain-slicked damp asphalt PBR surfaces
    const pavementMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: urbanPavementTex ? 0xf7f2ea : palette.pavementColor,
        map: urbanPavementTex,
        roughnessMap: pavementPbr?.roughnessMap,
        aoMap: pavementPbr?.aoMap,
        aoMapIntensity: 0.62,
        bumpMap: pavementPbr?.bumpMap,
        bumpScale: 0.036,
        roughness: 0.78,
        metalness: 0.04,
      }),
    );
    const roadMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: urbanAsphaltTex ? 0xe8ebf0 : palette.roadColor,
        map: urbanAsphaltTex,
        roughnessMap: asphaltPbr?.roughnessMap,
        aoMap: asphaltPbr?.aoMap,
        aoMapIntensity: 0.65,
        bumpMap: asphaltPbr?.bumpMap,
        bumpScale: 0.03,
        roughness: 0.62,
        metalness: 0.14,
      }),
    );

    // Single hero planar reflection puddle on the golden-hour boulevard (256px, half-rate throttled)
    const boulevardPuddleGeo = this.trackGeometry(new THREE.CircleGeometry(3.4, 32));
    const boulevardPuddle = createPlanarReflectionSurface({
      geometry: boulevardPuddleGeo,
      colorHex: 0xc2d8e8,
      waterTintHex: 0x26323e,
      mood: 'urban',
      distortionScale: 0.008,
      fresnelPower: 2.3,
      textureSize: 256,
      maxDistance: 46,
      name: 'urban-boulevard-reflector',
    });
    boulevardPuddle.mesh.position.set(0, 0.036, -8.5);
    boulevardPuddle.setEnabled(this.graphicsSettings.planarReflections);
    scene.add(boulevardPuddle.mesh);
    this.urbanReflectors.push(boulevardPuddle);

    // Distant SE plaza pool uses free Golden-Hour HDRI environment gloss (saves an entire extra scene pass)
    const plazaPoolGeo = this.trackGeometry(new THREE.CircleGeometry(4.2, 32));
    plazaPoolGeo.rotateX(-Math.PI / 2);
    const plazaPoolMesh = new THREE.Mesh(
      plazaPoolGeo,
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0x2c5c75,
          metalness: 0.25,
          roughness: 0.08,
          envMapIntensity: 2.2,
        }),
      ),
    );
    plazaPoolMesh.position.set(24.5, 0.04, 24.5);
    plazaPoolMesh.receiveShadow = true;
    plazaPoolMesh.name = 'urban-plaza-pool';
    scene.add(plazaPoolMesh);
    const curbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x9b9080,
        roughness: 0.86,
        metalness: 0.04,
        flatShading: true,
      }),
    );
    const paintMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xb5aa98,
        roughness: 0.88,
        metalness: 0.02,
        flatShading: true,
      }),
    );

    const addFlatSlab = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      name?: string,
    ): void => {
      const mesh = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(w, h, d)), mat);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      if (name) {
        mesh.name = name;
      }
      scene.add(mesh);
    };

    // Central boulevard & cross avenue pavements (width 11.8 flanking 7.0 roads)
    addFlatSlab(0, 0.01, 0, 11.8, 0.02, depth - 0.2, pavementMat, 'urban-pavement-ns');
    addFlatSlab(0, 0.011, 0, width - 0.2, 0.02, 11.8, pavementMat, 'urban-pavement-ew');

    // Outer ring road pavements at ±40 (width 10.0 flanking 6.0 roads)
    addFlatSlab(0, 0.009, -40, 90.0, 0.02, 10.0, pavementMat);
    addFlatSlab(0, 0.009, 40, 90.0, 0.02, 10.0, pavementMat);
    addFlatSlab(-40, 0.009, 0, 10.0, 0.02, 90.0, pavementMat);
    addFlatSlab(40, 0.009, 0, 10.0, 0.02, 90.0, pavementMat);

    // Market square & fountain plaza stone paving
    addFlatSlab(24.5, 0.012, -24.5, 16.5, 0.02, 16.5, pavementMat);
    addFlatSlab(24.5, 0.012, 24.5, 17.0, 0.02, 17.0, pavementMat);
    // Park cross garden paths
    addFlatSlab(-24.5, 0.012, -24.5, 16.0, 0.02, 3.2, pavementMat);
    addFlatSlab(-24.5, 0.012, -24.5, 3.2, 0.02, 16.0, pavementMat);

    // 3. Distinct road colour (dark charcoal asphalt)
    addFlatSlab(0, 0.02, 0, 7.0, 0.02, depth - 0.2, roadMat, 'urban-road-ns');
    addFlatSlab(0, 0.021, 0, width - 0.2, 0.02, 7.0, roadMat, 'urban-road-ew');

    addFlatSlab(0, 0.018, -40, 86.0, 0.02, 6.0, roadMat);
    addFlatSlab(0, 0.018, 40, 86.0, 0.02, 6.0, roadMat);
    addFlatSlab(-40, 0.018, 0, 6.0, 0.02, 86.0, roadMat);
    addFlatSlab(40, 0.018, 0, 6.0, 0.02, 86.0, roadMat);

    // Center lane dashes & zebra crosswalks batched via InstancedMesh (4 draw calls total)
    const addInstancedBoxes = (
      geo: THREE.BufferGeometry,
      positions: ReadonlyArray<[number, number, number]>,
      name: string,
    ): void => {
      if (positions.length === 0) {
        return;
      }
      const instanced = new THREE.InstancedMesh(geo, paintMat, positions.length);
      instanced.name = name;
      instanced.receiveShadow = true;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < positions.length; i += 1) {
        dummy.position.set(positions[i][0], positions[i][1], positions[i][2]);
        dummy.updateMatrix();
        instanced.setMatrixAt(i, dummy.matrix);
      }
      instanced.instanceMatrix.needsUpdate = true;
      scene.add(instanced);
    };

    const nsDashPositions: Array<[number, number, number]> = [];
    const ewDashPositions: Array<[number, number, number]> = [];
    for (let d = -54; d <= 54; d += 4.5) {
      if (Math.abs(d) > 6 && Math.abs(Math.abs(d) - 40) > 6) {
        nsDashPositions.push([0, 0.032, d]);
        ewDashPositions.push([d, 0.032, 0]);
      }
      if (Math.abs(d) > 6 && Math.abs(d) < 35) {
        for (const r of [-40, 40]) {
          ewDashPositions.push([d, 0.03, r]);
          nsDashPositions.push([r, 0.03, d]);
        }
      }
    }
    addInstancedBoxes(
      this.trackGeometry(new THREE.BoxGeometry(0.18, 0.008, 1.8)),
      nsDashPositions,
      'road-dashes-ns',
    );
    addInstancedBoxes(
      this.trackGeometry(new THREE.BoxGeometry(1.8, 0.008, 0.18)),
      ewDashPositions,
      'road-dashes-ew',
    );

    const cwPositionsNS: Array<[number, number, number]> = [];
    const cwPositionsEW: Array<[number, number, number]> = [];
    const junctions: Array<[number, number]> = [
      [0, 0],
      [0, -40],
      [0, 40],
      [-40, 0],
      [40, 0],
    ];
    for (const [jx, jz] of junctions) {
      for (const s of [-1, 1]) {
        for (let lane = -2.4; lane <= 2.45; lane += 0.96) {
          cwPositionsNS.push([jx + lane, 0.033, jz + s * 4.5]);
          cwPositionsEW.push([jx + s * 4.5, 0.033, jz + lane]);
        }
      }
    }
    addInstancedBoxes(
      this.trackGeometry(new THREE.BoxGeometry(0.45, 0.008, 1.35)),
      cwPositionsNS,
      'crosswalks-ns',
    );
    addInstancedBoxes(
      this.trackGeometry(new THREE.BoxGeometry(1.35, 0.008, 0.45)),
      cwPositionsEW,
      'crosswalks-ew',
    );

    // Outer boundary curb visuals + tall Rapier wall colliders (prevents escape & camera clip)
    const wallThickness = 2;
    const colliderHeight = 14;
    const curbH = 0.65;
    const wallSpecs: Array<{
      name: string;
      pos: [number, number, number];
      visualSize: [number, number, number];
      colliderHalf: [number, number, number];
    }> = [
      {
        name: 'wall-north',
        pos: [0, 0, -(bounds.halfDepth + wallThickness / 2)],
        visualSize: [width + wallThickness * 2, curbH, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-south',
        pos: [0, 0, bounds.halfDepth + wallThickness / 2],
        visualSize: [width + wallThickness * 2, curbH, wallThickness],
        colliderHalf: [bounds.halfWidth + wallThickness, colliderHeight / 2, wallThickness / 2],
      },
      {
        name: 'wall-west',
        pos: [-(bounds.halfWidth + wallThickness / 2), 0, 0],
        visualSize: [wallThickness, curbH, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
      {
        name: 'wall-east',
        pos: [bounds.halfWidth + wallThickness / 2, 0, 0],
        visualSize: [wallThickness, curbH, depth],
        colliderHalf: [wallThickness / 2, colliderHeight / 2, bounds.halfDepth],
      },
    ];
    for (const wall of wallSpecs) {
      const curb = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(...wall.visualSize)),
        curbMat,
      );
      curb.position.set(wall.pos[0], curbH / 2, wall.pos[2]);
      curb.castShadow = true;
      curb.receiveShadow = true;
      curb.name = wall.name;
      scene.add(curb);

      physics.addStaticCuboid(
        { x: wall.colliderHalf[0], y: wall.colliderHalf[1], z: wall.colliderHalf[2] },
        { x: wall.pos[0], y: colliderHeight / 2, z: wall.pos[2] },
      );
    }

    // Instantiate all Kenney CC0 .glb models with exact mesh-derived colliders
    const streetGroup = new THREE.Group();
    streetGroup.name = 'urban-street-models';
    scene.add(streetGroup);

    const tempBox = new THREE.Box3();
    const tempSize = new THREE.Vector3();
    const tempCenter = new THREE.Vector3();

    for (const placement of layout.placements) {
      const instance = registry.instantiate(placement.modelId);
      instance.name = placement.id;
      instance.position.set(...placement.position);
      instance.rotation.y = (placement.rotationYDeg * Math.PI) / 180;
      instance.scale.setScalar(placement.scale);
      streetGroup.add(instance);

      if (placement.collider) {
        this.addPlacementCollider(physics, instance, placement, tempBox, tempSize, tempCenter);
      }
    }

    // Metallic reflection finial floating above the SE plaza fountain
    const finialOrb = new THREE.Mesh(
      this.trackGeometry(new THREE.IcosahedronGeometry(0.75, 1)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0xd8dce3,
          metalness: 0.92,
          roughness: 0.16,
          envMapIntensity: 2.2,
          flatShading: true,
        }),
      ),
    );
    finialOrb.position.set(24.5, 3.85, 24.5);
    finialOrb.castShadow = true;
    finialOrb.name = 'metal-reflection-probe';
    scene.add(finialOrb);
    this.finialOrbMesh = finialOrb;

    // Distant sculpted low-poly dusk hills, skyline ridges & treeline framing the town horizon
    addLowPolyHorizonVista(
      scene,
      'urban',
      bounds,
      (g) => this.trackGeometry(g),
      (m) => this.trackMaterial(m),
    );

    // Creative District Landmarks (shared materials, zero Sprint 3+ gameplay mechanics)
    this.addParkGazebo(scene, physics, -24.5, -24.5);
    this.addUrbanParkNature(scene);
    // Climbable raised stone viewing terraces (Megabonk verticality in open park & SW lot)
    const terraceWallMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7b756d, roughness: 0.9, flatShading: true }),
    );
    const terraceTopMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: urbanTerraceGrassTex ? 0xf2ffe8 : 0x5f8f47,
        map: urbanTerraceGrassTex,
        roughness: 0.88,
        flatShading: true,
      }),
    );
    addTerracedPlatform(
      scene,
      {
        x: -24.5,
        z: 21.0,
        width: 6.0,
        depth: 5.2,
        height: 1.65,
        rampSide: 'north',
        cliffMat: terraceWallMat,
        topMat: terraceTopMat,
        stepMat: curbMat,
        addCollider: (h, p) => physics.addStaticCuboid(h, p),
      },
      (g) => this.trackGeometry(g),
    );
    addTerracedPlatform(
      scene,
      {
        x: -17.5,
        z: -17.5,
        width: 5.2,
        depth: 4.8,
        height: 1.45,
        rampSide: 'east',
        cliffMat: terraceWallMat,
        topMat: terraceTopMat,
        stepMat: curbMat,
        addCollider: (h, p) => physics.addStaticCuboid(h, p),
      },
      (g) => this.trackGeometry(g),
    );
    this.addMarketSquare(scene, physics, 24.5, -24.5);
    this.addWaterTower(scene, physics, 32.5, 31.5);
    this.addBusStopShelter(scene, physics, 4.9, 17.5);
    this.addParkedCars(scene, physics);
    this.addUrbanStreetDetails(scene, physics);

    // Street lamps batched via InstancedMesh & HDR amber lanterns (lamp-only bloom)
    this.addStreetLamps(scene, physics, layout.streetLamps);

    // Styled low-poly street furniture (slatted benches, stone planters w/ shrubs, trimmed crates)
    const furnitureTrimMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b3530, roughness: 0.78, flatShading: true }),
    );
    const furnitureBushMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4c8742, roughness: 0.88, flatShading: true }),
    );
    const planterBushGeo = this.trackGeometry(
      perturbGeometry(new THREE.DodecahedronGeometry(0.42, 0), 0.16, 15, 0.82),
    );
    const furnitureMatCache = new Map<string, THREE.MeshStandardMaterial>();
    for (const item of layout.streetFurniture) {
      let mat = furnitureMatCache.get(item.color);
      if (!mat) {
        mat = this.trackMaterial(
          new THREE.MeshStandardMaterial({
            color: item.color,
            roughness: 0.84,
            metalness: 0.04,
            flatShading: true,
          }),
        );
        furnitureMatCache.set(item.color, mat);
      }

      const [w, h, d] = item.size;
      const [fx, fz] = item.position;
      const fg = new THREE.Group();
      fg.position.set(fx, 0, fz);
      fg.name = item.id;

      if (item.id.includes('bench')) {
        // Slatted low-poly park bench with dark iron legs & backrest
        const seat = new THREE.Mesh(
          this.trackGeometry(new THREE.BoxGeometry(w, h * 0.24, d)),
          mat,
        );
        seat.position.y = h * 0.72;
        seat.castShadow = true;
        seat.receiveShadow = true;
        const legGeo = this.trackGeometry(
          toFlatFaceted(new THREE.CylinderGeometry(0.06, 0.08, h * 0.7, 5)),
        );
        const legOffset = (w >= d ? w : d) * 0.36;
        for (const s of [-1, 1]) {
          const leg = new THREE.Mesh(legGeo, furnitureTrimMat);
          leg.position.set(w >= d ? s * legOffset : 0, h * 0.35, w >= d ? 0 : s * legOffset);
          leg.castShadow = true;
          fg.add(leg);
        }
        fg.add(seat);
      } else if (item.id.includes('planter')) {
        // Tapered stone planter rim with organic faceted shrubs
        const rim = new THREE.Mesh(
          this.trackGeometry(new THREE.BoxGeometry(w, h * 0.78, d)),
          mat,
        );
        rim.position.y = h * 0.39;
        rim.castShadow = true;
        rim.receiveShadow = true;
        const cap = new THREE.Mesh(
          this.trackGeometry(new THREE.BoxGeometry(w + 0.14, h * 0.16, d + 0.14)),
          furnitureTrimMat,
        );
        cap.position.y = h * 0.82;
        const bush = new THREE.Mesh(planterBushGeo, furnitureBushMat);
        bush.position.y = h + 0.22;
        bush.scale.set(Math.max(0.75, w * 0.42), 0.9, Math.max(0.75, d * 0.42));
        bush.castShadow = true;
        fg.add(rim, cap, bush);
      } else {
        // Chamfered timber crate / barrel cluster with dark trim rim
        const body = new THREE.Mesh(
          this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(Math.min(w, d) * 0.52, Math.min(w, d) * 0.56, h, 6))),
          mat,
        );
        body.scale.set(w / Math.min(w, d) * 0.92, 1, d / Math.min(w, d) * 0.92);
        body.position.y = h * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        const band = new THREE.Mesh(
          this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(Math.min(w, d) * 0.55, Math.min(w, d) * 0.55, h * 0.16, 6))),
          furnitureTrimMat,
        );
        band.scale.copy(body.scale);
        band.position.y = h * 0.74;
        fg.add(body, band);
      }
      scene.add(fg);

      if (item.collider) {
        physics.addStaticCuboid(
          { x: w / 2, y: h / 2, z: d / 2 },
          { x: fx, y: h / 2, z: fz },
        );
      }
    }
  }

  private addPlacementCollider(
    physics: PhysicsWorld,
    instance: THREE.Object3D,
    placement: StreetModelPlacement,
    tempBox: THREE.Box3,
    tempSize: THREE.Vector3,
    tempCenter: THREE.Vector3,
  ): void {
    const spec = placement.collider;
    if (!spec) {
      return;
    }
    const mode = spec.mode ?? 'box';

    if (mode === 'box' && spec.halfExtents) {
      physics.addStaticCuboid(
        { x: spec.halfExtents[0], y: spec.halfExtents[1], z: spec.halfExtents[2] },
        { x: placement.position[0], y: spec.offsetY ?? spec.halfExtents[1], z: placement.position[2] },
      );
      return;
    }

    if (mode === 'fountain') {
      // Exact jumpable circular/square fountain basin in the center of the tile
      const r = placement.scale * 0.28;
      const h = 0.72;
      physics.addStaticCuboid(
        { x: r, y: h / 2, z: r },
        { x: placement.position[0], y: h / 2, z: placement.position[2] },
      );
      // Center spout pillar
      physics.addStaticCuboid(
        { x: 0.42, y: 1.4, z: 0.42 },
        { x: placement.position[0], y: 1.4, z: placement.position[2] },
      );
      return;
    }

    if (mode === 'tree_grove') {
      // Tight central tree trunk cluster so players can walk freely on outer grass
      const half = placement.scale * 0.16;
      physics.addStaticCuboid(
        { x: half, y: 2.2, z: half },
        { x: placement.position[0], y: 2.2, z: placement.position[2] },
      );
      return;
    }

    // mode === 'mesh': derive tight exact world-space AABB from actual rendered GLB geometry
    instance.updateMatrixWorld(true);
    tempBox.setFromObject(instance);
    tempBox.getSize(tempSize);
    tempBox.getCenter(tempCenter);

    const inset = spec.insetXZ ?? 0.5;
    const hx = Math.max(0.5, tempSize.x / 2 - inset);
    const hy = Math.max(0.5, tempSize.y / 2);
    const hz = Math.max(0.5, tempSize.z / 2 - inset);
    physics.addStaticCuboid(
      { x: hx, y: hy, z: hz },
      { x: tempCenter.x, y: tempCenter.y, z: tempCenter.z },
    );
  }

  private addParkGazebo(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7c5132, roughness: 0.85, flatShading: true }),
    );
    const roofMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xb55a3c, roughness: 0.82, flatShading: true }),
    );

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.name = 'park-gazebo';

    // Jumpable raised octagonal deck (y = 0.42)
    const deck = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(3.2, 3.35, 0.42, 8)),
      woodMat,
    );
    deck.position.y = 0.21;
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);
    physics.addStaticCuboid({ x: 2.5, y: 0.21, z: 2.5 }, { x, y: 0.21, z });

    const pillarGeo = this.trackGeometry(new THREE.BoxGeometry(0.24, 2.8, 0.24));
    for (const sx of [-1.85, 1.85]) {
      for (const sz of [-1.85, 1.85]) {
        const pillar = new THREE.Mesh(pillarGeo, woodMat);
        pillar.position.set(sx, 1.82, sz);
        pillar.castShadow = true;
        group.add(pillar);
        physics.addStaticCuboid({ x: 0.14, y: 1.4, z: 0.14 }, { x: x + sx, y: 1.82, z: z + sz });
      }
    }

    const roof = new THREE.Mesh(
      this.trackGeometry(new THREE.ConeGeometry(4.0, 1.85, 8)),
      roofMat,
    );
    roof.position.y = 4.1;
    roof.rotation.y = Math.PI / 8;
    roof.castShadow = true;
    roof.receiveShadow = true;
    group.add(roof);

    // Warm hanging gazebo lantern (HDR amber > 1.25 bloom)
    const lanternMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe4ad,
        emissive: 0xffa63d,
        emissiveIntensity: 3.0,
        roughness: 0.3,
        flatShading: true,
      }),
    );
    const lantern = new THREE.Mesh(
      this.trackGeometry(new THREE.OctahedronGeometry(0.26, 0)),
      lanternMat,
    );
    lantern.position.y = 2.95;
    group.add(lantern);

    // Smooth radial warm gradient glow on the gazebo deck and ground
    const gPoolGeo = this.trackGeometry(new THREE.PlaneGeometry(8.5, 8.5));
    gPoolGeo.rotateX(-Math.PI / 2);
    const gPool = new THREE.Mesh(
      gPoolGeo,
      this.trackMaterial(createRadialLightPoolMaterial(0xffb45a, 0.22)),
    );
    gPool.position.y = 0.44;
    group.add(gPool);

    scene.add(group);
  }

  private addUrbanParkNature(scene: THREE.Scene): void {
    // Lush faceted park grass tufts, wildflowers, mossy boulders & branching trees in NW Park (Instanced)
    const grassGeo = this.trackGeometry(createGrassTuftGeometry(0.55, 0.2));
    const grassMat = this.trackMaterial(
      applyFoliageSSS(
        new THREE.MeshStandardMaterial({ color: 0x628c45, roughness: 0.72 }),
        0xaad65c,
      ),
    );
    const grassSpots: InstancedPlacement[] = [];
    for (let i = 0; i < 120; i += 1) {
      const seed = (i * 89 + 29) % 997;
      const gx = -34 + ((seed * 31) % 21);
      const gz = -34 + ((seed * 47 + i * 13) % 21);
      // Keep park paths and gazebo clear
      if (Math.abs(gx + 24.5) < 2.2 || Math.abs(gz + 24.5) < 2.2) continue;
      if (Math.hypot(gx + 24.5, gz + 24.5) < 4.4) continue;
      const sc = 0.78 + (seed % 4) * 0.14;
      grassSpots.push({ x: gx, y: 0, z: gz, rotY: seed * 0.6, scaleX: sc, scaleY: sc, scaleZ: sc });
    }
    scene.add(buildInstancedMesh(grassGeo, grassMat, grassSpots, { name: 'urban-park-grass' }));

    const wfGeo = this.trackGeometry(createWildflowerClusterGeometry());
    const wfPalette = [0xa27be8, 0xf6f4ee, 0xf2c84b];
    for (let c = 0; c < wfPalette.length; c += 1) {
      const mat = this.trackMaterial(
        new THREE.MeshStandardMaterial({ color: wfPalette[c], roughness: 0.8, flatShading: true }),
      );
      const spots: InstancedPlacement[] = [];
      for (let i = 0; i < 18; i += 1) {
        const seed = (c * 211 + i * 67 + 11) % 997;
        const fx = -34 + ((seed * 29) % 20);
        const fz = -34 + ((seed * 53 + c * 17) % 20);
        if (Math.abs(fx + 24.5) < 2.3 || Math.abs(fz + 24.5) < 2.3) continue;
        if (Math.hypot(fx + 24.5, fz + 24.5) < 4.5) continue;
        spots.push({ x: fx, y: 0, z: fz, rotY: seed * 0.8, scaleX: 0.9, scaleY: 0.9, scaleZ: 0.9 });
      }
      scene.add(buildInstancedMesh(wfGeo, mat, spots));
    }

    const rockGeo = this.trackGeometry(createFacetedRockGeometry(0.68, 0, 23, 0.72));
    const rockMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7b8075, roughness: 0.92, flatShading: true }),
    );
    const parkRocks: InstancedPlacement[] = [
      { x: -31.5, y: 0.34, z: -18.5, rotY: 0.5, scaleX: 1.2, scaleY: 0.85, scaleZ: 1.0 },
      { x: -18.2, y: 0.32, z: -31.2, rotY: 1.4, scaleX: 1.05, scaleY: 0.8, scaleZ: 1.15 },
      { x: -31.8, y: 0.3, z: -30.5, rotY: 2.1, scaleX: 0.95, scaleY: 0.78, scaleZ: 0.95 },
      { x: -18.6, y: 0.3, z: -18.8, rotY: 0.9, scaleX: 1.1, scaleY: 0.75, scaleZ: 1.0 },
    ];
    scene.add(buildInstancedMesh(rockGeo, rockMat, parkRocks, { castShadow: true, receiveShadow: true }));

    // Sculpted branching low-poly trees framing the park corners
    const trunkGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.22, 0.38, 2.7, 6)));
    const foliageGeo = this.trackGeometry(
      perturbGeometry(new THREE.DodecahedronGeometry(1.55, 0), 0.16, 11, 0.88),
    );
    const barkMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x6f4a2d, roughness: 0.88, flatShading: true }),
    );
    const leafMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4d823b, roughness: 0.88, flatShading: true }),
    );
    const leafAutumnMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xd4943f, roughness: 0.86, flatShading: true }),
    );
    const parkTrees: Array<[number, number, boolean]> = [
      [-32.5, -17.0, false],
      [-17.2, -32.2, true],
      [-32.4, -32.2, false],
      [-17.2, -17.4, true],
    ];
    const tSpots: InstancedPlacement[] = [];
    const gLeafSpots: InstancedPlacement[] = [];
    const aLeafSpots: InstancedPlacement[] = [];
    for (let i = 0; i < parkTrees.length; i += 1) {
      const [tx, tz, autumn] = parkTrees[i];
      tSpots.push({ x: tx, y: 1.35, z: tz, rotY: i * 1.2 });
      const target = autumn ? aLeafSpots : gLeafSpots;
      target.push({ x: tx, y: 3.65, z: tz, rotY: i * 0.8 });
      target.push({ x: tx + 0.85, y: 3.1, z: tz + 0.55, rotY: i + 1.1, scaleX: 0.68, scaleY: 0.68, scaleZ: 0.68 });
      target.push({ x: tx - 0.8, y: 3.0, z: tz - 0.5, rotY: i + 2.2, scaleX: 0.64, scaleY: 0.64, scaleZ: 0.64 });
    }
    scene.add(
      buildInstancedMesh(trunkGeo, barkMat, tSpots, { castShadow: true, receiveShadow: true }),
      buildInstancedMesh(foliageGeo, leafMat, gLeafSpots, { castShadow: true, receiveShadow: true }),
      buildInstancedMesh(foliageGeo, leafAutumnMat, aLeafSpots, { castShadow: true, receiveShadow: true }),
    );
  }

  private addUrbanStreetDetails(scene: THREE.Scene, physics: PhysicsWorld): void {
    const hydrantMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xc93a32, roughness: 0.48, metalness: 0.25, flatShading: true }),
    );
    const mailboxMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x2f5a8f, roughness: 0.45, metalness: 0.32, flatShading: true }),
    );
    const ironMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.55, metalness: 0.5, flatShading: true }),
    );
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7c5332, roughness: 0.85, flatShading: true }),
    );
    const leafMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4b8a42, roughness: 0.88, flatShading: true }),
    );
    const flowerA = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xe66a78, roughness: 0.82, flatShading: true }),
    );
    const flowerB = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xf2c249, roughness: 0.82, flatShading: true }),
    );
    const umbrellaA = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xc84b3c, roughness: 0.84, flatShading: true }),
    );
    const umbrellaB = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3a7a78, roughness: 0.84, flatShading: true }),
    );
    const tableMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xe8dfd0, roughness: 0.72, flatShading: true }),
    );

    // Fire hydrants along main boulevard corners
    const hydBodyGeo = this.trackGeometry(new THREE.CylinderGeometry(0.16, 0.2, 0.72, 7));
    const hydCapGeo = this.trackGeometry(new THREE.SphereGeometry(0.17, 7, 5));
    const hydNozGeo = this.trackGeometry(new THREE.BoxGeometry(0.46, 0.14, 0.14));
    for (const [hx, hz] of [[-5.1, 7.6], [5.1, -7.6], [-5.1, -18.5], [18.5, 5.1]]) {
      const h = new THREE.Group();
      h.position.set(hx, 0, hz);
      const b = new THREE.Mesh(hydBodyGeo, hydrantMat);
      b.position.y = 0.36;
      b.castShadow = true;
      const c = new THREE.Mesh(hydCapGeo, hydrantMat);
      c.position.y = 0.72;
      const n = new THREE.Mesh(hydNozGeo, ironMat);
      n.position.y = 0.5;
      h.add(b, c, n);
      scene.add(h);
    }

    // Blue street mailboxes
    const boxBodyGeo = this.trackGeometry(new THREE.BoxGeometry(0.56, 0.92, 0.56));
    const boxTopGeo = this.trackGeometry(new THREE.CylinderGeometry(0.28, 0.28, 0.56, 8));
    boxTopGeo.rotateZ(Math.PI / 2);
    for (const [mx, mz] of [[5.2, 10.5], [-10.5, -5.2]]) {
      const m = new THREE.Group();
      m.position.set(mx, 0, mz);
      const body = new THREE.Mesh(boxBodyGeo, mailboxMat);
      body.position.y = 0.46;
      body.castShadow = true;
      const top = new THREE.Mesh(boxTopGeo, mailboxMat);
      top.position.y = 0.92;
      m.add(body, top);
      scene.add(m);
      physics.addStaticCuboid({ x: 0.32, y: 0.55, z: 0.32 }, { x: mx, y: 0.55, z: mz });
    }

    // Sidewalk wooden flower planters with blooms
    const pBaseGeo = this.trackGeometry(new THREE.BoxGeometry(1.5, 0.62, 0.8));
    const pBushGeo = this.trackGeometry(new THREE.DodecahedronGeometry(0.36, 0));
    const pBloomGeo = this.trackGeometry(new THREE.DodecahedronGeometry(0.18, 0));
    const planterSpots: Array<[number, number, number]> = [
      [-5.2, -10.5, Math.PI / 2],
      [5.2, 13.5, Math.PI / 2],
      [-13.5, 5.2, 0],
      [13.5, -5.2, 0],
      [20.5, 19.5, 0],
      [28.5, 19.5, 0],
    ];
    for (let i = 0; i < planterSpots.length; i += 1) {
      const [px, pz, rot] = planterSpots[i];
      const pg = new THREE.Group();
      pg.position.set(px, 0, pz);
      pg.rotation.y = rot;
      const base = new THREE.Mesh(pBaseGeo, woodMat);
      base.position.y = 0.31;
      base.castShadow = true;
      for (const dx of [-0.38, 0, 0.38]) {
        const bush = new THREE.Mesh(pBushGeo, leafMat);
        bush.position.set(dx, 0.78, 0);
        const bloom = new THREE.Mesh(pBloomGeo, (i + (dx > 0 ? 1 : 0)) % 2 === 0 ? flowerA : flowerB);
        bloom.position.set(dx, 1.05, 0.08);
        pg.add(bush, bloom);
      }
      pg.add(base);
      scene.add(pg);
    }

    // Sidewalk bistro café tables with umbrellas near the Market & Plaza
    const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.06, 0.07, 2.35, 6));
    const topGeo = this.trackGeometry(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 10));
    const umbGeo = this.trackGeometry(new THREE.ConeGeometry(1.55, 0.65, 8));
    const cafeSpots: Array<[number, number]> = [
      [19.2, -17.8], [26.8, -17.8], [19.5, 28.2],
    ];
    for (let i = 0; i < cafeSpots.length; i += 1) {
      const [cx, cz] = cafeSpots[i];
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
      const pole = new THREE.Mesh(poleGeo, ironMat);
      pole.position.y = 1.18;
      const top = new THREE.Mesh(topGeo, tableMat);
      top.position.y = 0.82;
      top.castShadow = true;
      const umb = new THREE.Mesh(umbGeo, i % 2 === 0 ? umbrellaA : umbrellaB);
      umb.position.y = 2.48;
      umb.castShadow = true;
      g.add(pole, top, umb);
      scene.add(g);
      physics.addStaticCuboid({ x: 0.75, y: 0.5, z: 0.75 }, { x: cx, y: 0.5, z: cz });
    }

    // Sidewalk safety bollards around the central intersection
    const bollardGeo = this.trackGeometry(new THREE.CylinderGeometry(0.11, 0.13, 0.82, 7));
    for (const bx of [-4.6, 4.6]) {
      for (const bz of [-4.6, 4.6]) {
        const b = new THREE.Mesh(bollardGeo, ironMat);
        b.position.set(bx, 0.41, bz);
        b.castShadow = true;
        scene.add(b);
      }
    }
  }

  private addMarketSquare(scene: THREE.Scene, physics: PhysicsWorld, cx: number, cz: number): void {
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x8a5d3b, roughness: 0.86, flatShading: true }),
    );
    const poleMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.65, metalness: 0.4, flatShading: true }),
    );
    const bulbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe4ad,
        emissive: 0xffa63d,
        emissiveIntensity: 3.2,
        roughness: 0.3,
        flatShading: true,
      }),
    );

    const counterGeo = this.trackGeometry(new THREE.BoxGeometry(3.0, 0.88, 1.2));
    const canopyGeo = this.trackGeometry(new THREE.BoxGeometry(3.4, 0.18, 2.2));
    const stallPostGeo = this.trackGeometry(new THREE.BoxGeometry(0.14, 2.4, 0.14));

    const stalls: Array<{ dx: number; dz: number; rotY: number; color: number }> = [
      { dx: -4.2, dz: -3.2, rotY: 0, color: 0xc85242 },
      { dx: 1.8, dz: -3.2, rotY: 0, color: 0x3a827d },
      { dx: -4.2, dz: 3.2, rotY: Math.PI, color: 0xd9a13b },
      { dx: 1.8, dz: 3.2, rotY: Math.PI, color: 0x6f5b9e },
    ];

    for (const s of stalls) {
      const g = new THREE.Group();
      g.position.set(cx + s.dx, 0, cz + s.dz);
      g.rotation.y = s.rotY;

      const counter = new THREE.Mesh(counterGeo, woodMat);
      counter.position.y = 0.44;
      counter.castShadow = true;
      counter.receiveShadow = true;
      g.add(counter);

      const canopyMat = this.trackMaterial(
        new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.85, flatShading: true }),
      );
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(0, 2.42, 0.1);
      canopy.rotation.x = 0.14;
      canopy.castShadow = true;
      canopy.receiveShadow = true;
      g.add(canopy);

      for (const px of [-1.42, 1.42]) {
        const post = new THREE.Mesh(stallPostGeo, woodMat);
        post.position.set(px, 1.2, -0.45);
        post.castShadow = true;
        g.add(post);
      }

      scene.add(g);
      // Exact jumpable market counter collider
      physics.addStaticCuboid({ x: 1.5, y: 0.44, z: 0.6 }, { x: cx + s.dx, y: 0.44, z: cz + s.dz });
    }

    // Cozy warm festoon string lights overhead across the market
    const bulbGeo = this.trackGeometry(new THREE.OctahedronGeometry(0.14, 0));
    const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 6));
    for (const px of [-6.2, 4.2]) {
      for (const pz of [-5.2, 5.2]) {
        const p = new THREE.Mesh(poleGeo, poleMat);
        p.position.set(cx + px, 1.9, cz + pz);
        p.castShadow = true;
        scene.add(p);
      }
    }
    for (let t = 0; t <= 6; t += 1) {
      const f = t / 6;
      const bx = cx - 6.2 + f * 10.4;
      const sag = Math.sin(f * Math.PI) * 0.45;
      for (const pz of [-5.2, 0, 5.2]) {
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.set(bx, 3.65 - sag, cz + pz);
        scene.add(bulb);
      }
    }

    // Soft ambient warm gradient pool under market festoon lights
    const marketPoolGeo = this.trackGeometry(new THREE.PlaneGeometry(13.5, 13.5));
    marketPoolGeo.rotateX(-Math.PI / 2);
    const marketPool = new THREE.Mesh(
      marketPoolGeo,
      this.trackMaterial(createRadialLightPoolMaterial(0xffb866, 0.14)),
    );
    marketPool.position.set(cx - 1.0, 0.04, cz);
    scene.add(marketPool);
  }

  private addWaterTower(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const legMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4b4642, roughness: 0.72, metalness: 0.4, flatShading: true }),
    );
    const tankMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9b5a44, roughness: 0.86, flatShading: true }),
    );
    const capMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.65, metalness: 0.5, flatShading: true }),
    );

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.name = 'urban-water-tower';

    const legGeo = this.trackGeometry(new THREE.BoxGeometry(0.32, 6.4, 0.32));
    for (const sx of [-1.25, 1.25]) {
      for (const sz of [-1.25, 1.25]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(sx, 3.2, sz);
        leg.castShadow = true;
        group.add(leg);
      }
    }

    const tank = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(2.1, 2.1, 3.6, 10)),
      tankMat,
    );
    tank.position.y = 8.1;
    tank.castShadow = true;
    tank.receiveShadow = true;
    group.add(tank);

    const roof = new THREE.Mesh(
      this.trackGeometry(new THREE.ConeGeometry(2.45, 1.6, 10)),
      capMat,
    );
    roof.position.y = 10.65;
    roof.castShadow = true;
    group.add(roof);

    scene.add(group);
    physics.addStaticCuboid({ x: 1.5, y: 3.5, z: 1.5 }, { x, y: 3.5, z });
  }

  private addBusStopShelter(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const metalMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b4450, metalness: 0.55, roughness: 0.45, flatShading: true }),
    );
    const roofMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xd07c3c, roughness: 0.78, flatShading: true }),
    );
    const glassMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xaad4ec,
        transparent: true,
        opacity: 0.35,
        roughness: 0.15,
        metalness: 0.2,
      }),
    );

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.name = 'bus-stop-shelter';

    const backPanel = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.12, 2.2, 3.2)),
      glassMat,
    );
    backPanel.position.set(0.6, 1.15, 0);
    group.add(backPanel);

    const roof = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(1.7, 0.16, 3.5)),
      roofMat,
    );
    roof.position.set(0.15, 2.38, 0);
    roof.castShadow = true;
    group.add(roof);

    const bench = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(0.55, 0.5, 2.2)),
      metalMat,
    );
    bench.position.set(0.28, 0.25, 0);
    bench.castShadow = true;
    bench.receiveShadow = true;
    group.add(bench);

    for (const pz of [-1.5, 1.5]) {
      const post = new THREE.Mesh(
        this.trackGeometry(new THREE.BoxGeometry(0.12, 2.35, 0.12)),
        metalMat,
      );
      post.position.set(0.65, 1.18, pz);
      post.castShadow = true;
      group.add(post);
    }

    scene.add(group);
    // Exact jumpable bench & back panel colliders
    physics.addStaticCuboid({ x: 0.28, y: 0.25, z: 1.1 }, { x: x + 0.28, y: 0.25, z });
    physics.addStaticCuboid({ x: 0.08, y: 1.15, z: 1.6 }, { x: x + 0.6, y: 1.15, z });
  }

  private addParkedCars(scene: THREE.Scene, physics: PhysicsWorld): void {
    const wheelMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.9, flatShading: true }),
    );
    const glassMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x6f97b3, roughness: 0.22, metalness: 0.38, flatShading: true }),
    );
    const bumperMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x383c42, roughness: 0.65, metalness: 0.35, flatShading: true }),
    );
    const headLightMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xfff0c2,
        emissive: 0xffd27a,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        flatShading: true,
      }),
    );
    const tailLightMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xff5a4a,
        emissive: 0xd9362b,
        emissiveIntensity: 0.85,
        roughness: 0.3,
        flatShading: true,
      }),
    );

    // Tapered low-poly sloped car chassis & angled-windshield cabin (non-blocky!)
    const chassisGeo = this.trackGeometry(
      toFlatFaceted(new THREE.CylinderGeometry(0.95, 1.08, 3.85, 6)),
    );
    chassisGeo.rotateX(Math.PI / 2);
    chassisGeo.scale(0.92, 0.38, 1.0);

    const cabinGeo = this.trackGeometry(
      toFlatFaceted(new THREE.CylinderGeometry(0.68, 0.92, 1.95, 6)),
    );
    cabinGeo.rotateX(Math.PI / 2);
    cabinGeo.scale(0.86, 0.38, 1.0);

    const bumperGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.14, 0.16, 1.72, 6)));
    bumperGeo.rotateZ(Math.PI / 2);
    const lampGeo = this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.12, 0)));
    const wheelGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.35, 0.35, 0.26, 8)));
    wheelGeo.rotateZ(Math.PI / 2);

    const cars: Array<{ x: number; z: number; rotY: number; color: number }> = [
      { x: -2.0, z: 22.0, rotY: 0, color: 0xd9a938 }, // Yellow taxi on Central Blvd
      { x: 2.0, z: -20.0, rotY: Math.PI, color: 0xc24943 }, // Red sedan
      { x: -23.0, z: -38.4, rotY: Math.PI / 2, color: 0x3b76a8 }, // Blue car on North Ring
      { x: 21.0, z: 38.4, rotY: -Math.PI / 2, color: 0xd9d4c7 }, // Cream car on South Ring
    ];

    for (const car of cars) {
      const group = new THREE.Group();
      group.position.set(car.x, 0, car.z);
      group.rotation.y = car.rotY;

      const bodyMat = this.trackMaterial(
        new THREE.MeshStandardMaterial({ color: car.color, roughness: 0.56, metalness: 0.14, flatShading: true }),
      );
      const body = new THREE.Mesh(chassisGeo, bodyMat);
      body.position.y = 0.64;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      const cabin = new THREE.Mesh(cabinGeo, glassMat);
      cabin.position.set(0, 1.15, -0.18);
      cabin.castShadow = true;
      group.add(cabin);

      const roofCap = new THREE.Mesh(cabinGeo, bodyMat);
      roofCap.position.set(0, 1.38, -0.2);
      roofCap.scale.set(0.84, 0.24, 0.84);
      roofCap.castShadow = true;
      group.add(roofCap);

      const frontBump = new THREE.Mesh(bumperGeo, bumperMat);
      frontBump.position.set(0, 0.44, 1.92);
      const rearBump = new THREE.Mesh(bumperGeo, bumperMat);
      rearBump.position.set(0, 0.44, -1.92);
      group.add(frontBump, rearBump);

      for (const lx of [-0.62, 0.62]) {
        const hl = new THREE.Mesh(lampGeo, headLightMat);
        hl.position.set(lx, 0.68, 1.88);
        const tl = new THREE.Mesh(lampGeo, tailLightMat);
        tl.position.set(lx, 0.68, -1.88);
        group.add(hl, tl);
      }

      for (const wx of [-0.9, 0.9]) {
        for (const wz of [-1.18, 1.18]) {
          const wheel = new THREE.Mesh(wheelGeo, wheelMat);
          wheel.position.set(wx, 0.35, wz);
          wheel.castShadow = true;
          group.add(wheel);
        }
      }

      scene.add(group);

      // Exact rotated-axis collider matching car footprint (jumpable onto hood/roof!)
      const isEW = Math.abs(Math.sin(car.rotY)) > 0.5;
      physics.addStaticCuboid(
        { x: isEW ? 1.9 : 0.95, y: 0.72, z: isEW ? 0.95 : 1.9 },
        { x: car.x, y: 0.72, z: car.z },
      );
    }
  }

  private addStreetLamps(
    scene: THREE.Scene,
    physics: PhysicsWorld,
    lamps: UrbanStreetLayout['streetLamps'],
  ): void {
    const poleMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x353230,
        metalness: 0.72,
        roughness: 0.45,
        flatShading: true,
      }),
    );
    // HDR emissive lantern (> 1.25 threshold) so bloom applies to lamps only
    const lanternMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xffe4b3,
        emissive: 0xffa63d,
        emissiveIntensity: 3.5,
        roughness: 0.25,
        metalness: 0.0,
        flatShading: true,
      }),
    );
    const poolMat = this.trackMaterial(createRadialLightPoolMaterial(0xffb45a, 0.28));

    const baseGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.18, 0.24, 0.52, 6)));
    const poleGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.075, 0.1, 3.6, 6)));
    const lanternGeo = this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.32, 0)));
    const capGeo = this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.42, 0.28, 6)));
    const poolGeo = this.trackGeometry(new THREE.PlaneGeometry(9.2, 9.2));
    poolGeo.rotateX(-Math.PI / 2);

    // Batch all 16+ street lamps into 5 InstancedMeshes (saves 75+ draw calls!)
    const baseSpots: InstancedPlacement[] = [];
    const poleSpots: InstancedPlacement[] = [];
    const lanternSpots: InstancedPlacement[] = [];
    const capSpots: InstancedPlacement[] = [];
    const poolSpots: InstancedPlacement[] = [];

    for (const lamp of lamps) {
      const [x, z] = lamp.position;
      baseSpots.push({ x, y: 0.26, z });
      poleSpots.push({ x, y: 2.05, z });
      lanternSpots.push({ x, y: 4.05, z });
      capSpots.push({ x, y: 4.42, z });
      poolSpots.push({ x, y: 0.04, z });
      physics.addStaticCuboid({ x: 0.2, y: 2.0, z: 0.2 }, { x, y: 2.0, z });
    }

    scene.add(
      buildInstancedMesh(baseGeo, poleMat, baseSpots, { castShadow: true, receiveShadow: true }),
      buildInstancedMesh(poleGeo, poleMat, poleSpots, { castShadow: true }),
      buildInstancedMesh(lanternGeo, lanternMat, lanternSpots),
      buildInstancedMesh(capGeo, poleMat, capSpots, { castShadow: true }),
      buildInstancedMesh(poolGeo, poolMat, poolSpots),
    );
  }

  private renderFrame(timestamp: number): void {
    if (
      this.disposed ||
      !this.physics ||
      !this.effects ||
      !this.camera ||
      !this.input ||
      !this.cameraRig ||
      !this.playerController ||
      !this.playerVisual
    ) {
      return;
    }

    const rawDeltaMs = Math.max(0, timestamp - this.lastTimestamp);
    const deltaSeconds = Math.min(0.1, rawDeltaMs / 1000);
    this.lastTimestamp = timestamp;
    this.elapsedSeconds += deltaSeconds;

    // Zero-flicker adaptive resolution scaling for integrated / low-end GPUs
    if (this.mode !== 'paused' && rawDeltaMs > 1 && rawDeltaMs < 200) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + rawDeltaMs * 0.08;
      if (this.emaFrameMs > 24.5) {
        this.slowFrameStreak += 1;
        this.fastFrameStreak = 0;
        if (this.slowFrameStreak >= 45) {
          const cur = this.effects.getRenderScale();
          const next = cur > 0.85 ? 0.8 : 0.65;
          if (next < cur) {
            this.effects.setRenderScale(next);
          }
          this.slowFrameStreak = 0;
        }
      } else if (this.emaFrameMs < 13.5) {
        this.fastFrameStreak += 1;
        this.slowFrameStreak = 0;
        if (this.fastFrameStreak >= 90) {
          const cur = this.effects.getRenderScale();
          const next = cur < 0.75 ? 0.8 : 1.0;
          if (next > cur) {
            this.effects.setRenderScale(next);
          }
          this.fastFrameStreak = 0;
        }
      } else {
        this.slowFrameStreak = 0;
        this.fastFrameStreak = 0;
      }
    }

    const mouseDelta = this.input.consumeMouseDelta();
    if (mouseDelta.x !== 0 || mouseDelta.y !== 0) {
      this.cameraRig.applyMouseDelta(mouseDelta.x, mouseDelta.y);
    }

    const moveInput = this.input.getRawMoveInput();
    const cameraYaw = this.cameraRig.getYaw();
    let jumpPending = this.input.consumeJumpRequest();
    let dashPending = this.input.consumeDashRequest();
    let attackPending = this.input.consumeAttackRequest() || this.input.isAttackHeld();
    const interactPending = this.input.consumeInteractRequest();
    const medkitPending = this.input.consumeMedkitRequest();
    const debugSkipPending = this.input.consumeDebugSkipStageRequest();
    const debugWeaponPending = this.input.consumeDebugGiveWeaponRequest();
    const debugGodPending = this.input.consumeDebugGodModeRequest();
    const weaponSlotPending = this.input.consumeWeaponSlotRequest();
    const restartPending = this.input.consumeRestartRequest();

    const pausePending = this.input.consumePauseRequest();
    if (pausePending) {
      if (this.mode === 'playing') {
        this.openPauseMenu();
      } else if (this.mode === 'paused') {
        this.resumeFromPause();
      }
    }

    if (this.mode === 'menu' || this.mode === 'paused') {
      if (this.renderer) {
        this.renderer.shadowMap.autoUpdate = this.mode !== 'paused';
      }
      // Keep the Main Menu vista razor sharp (no camera-sway motion blur)
      this.effects.setMotionBlurScale(0);
      if (this.mode === 'menu') {
        // Everpath-inspired heroic foreground silhouette gazing out over the golden-hour vista
        this.playerVisual.setMenuShowcasePose(this.elapsedSeconds, 'melee');
        const isCompactLandscape =
          this.lastViewportWidth <= 960 && this.lastViewportHeight <= 540;
        const swayX = this.reducedMotion
          ? 0
          : Math.sin(this.elapsedSeconds * 0.35) * (isCompactLandscape ? 0.16 : 0.28);
        const swayY = this.reducedMotion ? 0 : Math.sin(this.elapsedSeconds * 0.26) * 0.06;
        if (isCompactLandscape) {
          this.camera.position.set(1.85 + swayX, 1.72 + swayY, 4.4);
          this.camera.lookAt(0.4, 1.9, -18.0);
        } else {
          this.camera.position.set(2.15 + swayX, 1.85 + swayY, 4.8);
          this.camera.lookAt(0.35, 2.25, -24.0);
        }
        this.effects.setMenuVignette(0.42);
      }
      this.sky?.update(deltaSeconds, { x: 0, y: 0, z: 0 }, this.reducedMotion);
      this.lights?.updateSunTarget({ x: 0, y: 0, z: 0 });
      this.atmosphericParticles?.update(deltaSeconds, this.elapsedSeconds, { x: 0, y: 0, z: 0 }, this.reducedMotion);
      this.volumetricBeams?.update(this.elapsedSeconds);
      for (const r of this.urbanReflectors) {
        r.update(this.elapsedSeconds);
      }
      this.activeMapHandle?.update(deltaSeconds, this.elapsedSeconds, { x: 0, y: 0, z: 0 }, this.reducedMotion);
      this.syncTelemetry();
      this.effects.render();
      this.rafId = requestAnimationFrame((nextTimestamp: number) => {
        this.renderFrame(nextTimestamp);
      });
      return;
    }

    if (restartPending && (!this.playerController.isAlive() || this.victoryShown)) {
      this.restart();
    }

    if (this.victoryShown) {
      this.syncTelemetry();
      this.effects.render();
      this.rafId = requestAnimationFrame((nextTimestamp: number) => {
        this.renderFrame(nextTimestamp);
      });
      return;
    }

    const itemMods = this.itemInventory.getModifiers(this.gameData.items);

    if (this.playerController.isAlive()) {
      if (debugGodPending) {
        this.godMode = !this.godMode;
        this.hud?.showBanner(`God Mode: ${this.godMode ? 'ON' : 'OFF'}`, 'debug');
      }
      if (weaponSlotPending !== null && weaponSlotPending < PLAYABLE_WEAPON_IDS.length) {
        const slotId = PLAYABLE_WEAPON_IDS[weaponSlotPending];
        if (this.weaponProgression.selectWeapon(slotId)) {
          this.weaponLoadout.clearDepletedFallback();
          const entry = this.weaponEntries.get(slotId);
          this.hud?.showBanner(`Weapon: ${entry?.name ?? slotId}`, 'weapon');
        }
      }
      if (debugWeaponPending) {
        const res = this.weaponProgression.grantNextAvailableWeapon(
          this.gameData.weapons.weapons,
          PLAYABLE_WEAPON_IDS,
        );
        if (res.weaponId) {
          const entry = this.weaponEntries.get(res.weaponId);
          if (entry && entry.ammoDrop !== null) {
            const cur = this.weaponLoadout.getAmmo(entry.ammoDrop) ?? 0;
            if (res.unlocked || cur === 0) {
              this.weaponLoadout.refillWeaponAmmo(entry, itemMods.ammoCapacityMultiplier);
            }
          }
          this.weaponLoadout.clearDepletedFallback();
          this.hud?.showBanner(`Weapon: ${res.weaponName ?? res.weaponId}`, 'weapon');
        }
      }
      if (debugSkipPending && this.xpTracker) {
        const curStage = this.xpTracker.getSnapshot().stage;
        if (this.isBossStage(curStage)) {
          const unlocked = this.weaponProgression.unlockAfterBossStage(
            curStage,
            this.gameData.weapons.weapons,
          );
          if (unlocked.unlocked && unlocked.unlockedWeaponIds.length > 0) {
            for (const uid of unlocked.unlockedWeaponIds) {
              const entry = this.weaponEntries.get(uid);
              if (entry && entry.ammoDrop !== null) {
                this.weaponLoadout.refillWeaponAmmo(entry, itemMods.ammoCapacityMultiplier);
              }
            }
            this.hud?.showBanner(
              `Unlocked: ${unlocked.unlockedWeaponNames.join(' & ')}!`,
              'weapon',
            );
          }
        }
        if (curStage >= this.gameData.stages.totalStages) {
          this.triggerVictory();
        } else {
          const skipped = this.xpTracker.commitStageClear(
            (nextStage) => this.getStageRequiredXp(nextStage),
            true,
          );
          this.stagesCleared += 1;
          this.startStage(skipped.stage);
          this.hud?.showBanner(`Skipped to Stage ${skipped.stage}`, 'debug');
        }
      }
      if (interactPending) {
        this.tryOpenNearestChest();
      }
      if (medkitPending) {
        const kits = this.itemInventory.getMedkitCharges();
        if (kits <= 0) {
          this.hud?.showBanner('No Pocket Medkits left', 'debug');
        } else if (this.playerController.getHp() >= this.playerController.getMaxHp()) {
          this.hud?.showBanner('HP is already full', 'debug');
        } else {
          const healAmt = this.itemInventory.consumeMedkit() ?? 45;
          const restored = this.playerController.heal(healAmt);
          const pPos = this.playerController.getPosition();
          this.sound.play('pickup_heal');
          this.hitParticles?.burst({ x: pPos.x, y: pPos.y + 1.1, z: pPos.z }, 0x4ee088, 12);
          this.damageNumbers?.spawn(
            { x: pPos.x, y: pPos.y + 2.35, z: pPos.z },
            `+${Math.round(restored)} HP`,
            'heal',
          );
          this.hud?.showBanner(
            `Used Medkit (+${Math.round(restored)} HP · ${this.itemInventory.getMedkitCharges()} left)`,
            'item',
          );
        }
      }
    }

    const combatRules = this.gameData.stages.combat;
    let activeWeapon = this.getActiveWeaponEntry();
    const isBerserk =
      itemMods.lowHpDamageBonus > 0 &&
      this.playerController.getHp() / Math.max(1, this.playerController.getMaxHp()) < 0.5;
    const curStageForBonus = this.xpTracker?.getSnapshot().stage ?? 1;
    const milestoneBonus = computeCharacterMilestoneBonuses(
      curStageForBonus,
      this.gameData.stages.player,
    );
    const effectiveCooldown = (activeWeapon.cooldownSeconds ?? 0.32) / itemMods.attackSpeedMultiplier;
    const effectiveDamage = Math.round(
      (activeWeapon.damage ?? 25) *
        milestoneBonus.damageMultiplier *
        itemMods.weaponDamageMultiplier *
        (isBerserk ? 1 + itemMods.lowHpDamageBonus : 1),
    );
    const effectiveMoveSpeedMult = itemMods.moveSpeedMultiplier + (isBerserk ? 0.15 : 0);

    const applyEnemyDamage = (
      v: ActiveVillager,
      amount: number,
      attackerOrigin: Vec3,
      kbX: number,
      kbZ: number,
      allowProcs = true,
    ): void => {
      if (!v.controller.isAlive()) {
        return;
      }
      const isCrit = allowProcs && itemMods.critChance > 0 && this.rng() < itemMods.critChance;
      const finalAmount = isCrit ? Math.round(amount * 2) : amount;
      const vPos = v.controller.getPosition();
      const hit = v.controller.takeDirectionalDamage(
        finalAmount,
        attackerOrigin,
        kbX,
        kbZ,
        combatRules.hitFlashSeconds,
      );
      this.hitParticles?.burst(
        { x: vPos.x, y: 1.05, z: vPos.z },
        hit.blockedByShield ? 0xb8c7d9 : isCrit ? 0xffcf3d : 0xffd27d,
        hit.blockedByShield ? 5 : isCrit ? 15 : 9,
        isCrit ? 1.35 : 1.0,
      );
      if (!hit.blockedByShield && hit.applied > 0) {
        this.comboCount += 1;
        this.comboTimer = 3.8;
        if (isCrit) {
          this.impactRings?.spawn(vPos, 0xffcf33, {
            startScale: 0.3,
            endScale: 2.15,
            life: 0.26,
            opacity: 0.8,
          });
          this.cameraRig?.addShake(0.14);
          if (!this.reducedMotion) {
            this.hitStopRemaining = Math.max(this.hitStopRemaining, 0.032);
          }
        }
      }
      this.sound.play(hit.blockedByShield ? 'block' : 'hit');
      this.damageNumbers?.spawn(
        { x: vPos.x, y: 1.85, z: vPos.z },
        hit.blockedByShield
          ? `${hit.applied} BLK`
          : isCrit
            ? `★ ${hit.applied}!`
            : `${hit.applied}`,
        hit.blockedByShield ? 'blocked' : isCrit ? 'crit' : 'enemy',
      );
      if (allowProcs && itemMods.chainLightningDamage > 0) {
        let chained = 0;
        for (const other of this.villagers) {
          if (chained >= 2 || other.id === v.id || !other.controller.isAlive()) {
            continue;
          }
          const oPos = other.controller.getPosition();
          if (Math.hypot(oPos.x - vPos.x, oPos.z - vPos.z) <= 7.5) {
            chained += 1;
            this.chainLightning?.trigger(
              { x: vPos.x, y: 1.15, z: vPos.z },
              { x: oPos.x, y: 1.15, z: oPos.z },
            );
            this.hitParticles?.burst({ x: oPos.x, y: 1.15, z: oPos.z }, 0x74e8ff, 6);
            applyEnemyDamage(other, itemMods.chainLightningDamage, vPos, 0, 0, false);
          }
        }
      }
      if (hit.died) {
        this.villagersKilled += 1;
        this.impactRings?.spawn(vPos, 0xff8c42, {
          startScale: 0.35,
          endScale: 2.45,
          life: 0.3,
          opacity: 0.72,
        });
        this.hitParticles?.burst({ x: vPos.x, y: 1.0, z: vPos.z }, 0xffb85c, 12, 1.25);
        this.cameraRig?.addShake(0.16);
        this.lastKillPosition = { x: vPos.x, y: 0, z: vPos.z };
        if (!v.isMinion) {
          this.waveManager?.notifyEnemyKilled(v.wave, v.controller.getArchetypeId());
        }
        if (itemMods.lifestealOnKill > 0 && this.playerController) {
          const healed = this.playerController.heal(itemMods.lifestealOnKill);
          if (healed > 0) {
            const pPos = this.playerController.getPosition();
            this.damageNumbers?.spawn(
              { x: pPos.x, y: pPos.y + 2.2, z: pPos.z },
              `+${Math.round(healed)} HP`,
              'heal',
            );
          }
        }
        const curW = this.getActiveWeaponEntry();
        const drops = rollEnemyDrops({
          tier: v.controller.getTier(),
          dropsTable: this.gameData.enemies.drops,
          baseHealDropChance: this.gameData.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: curW.healDropMultiplier,
          rng: this.rng,
          weaponAmmoDrop: curW.ammoDrop,
          weaponAmmoDropAmount: curW.ammoDropAmount,
          killNumber: this.villagersKilled,
          healDropEveryNKills: this.gameData.stages.player.healDropEveryNKills ?? 5,
        });
        this.pickupManager?.spawnDrops(
          vPos,
          drops,
          this.gameData.stages.pickups.healRestoreHp,
          this.rng,
        );
      }
    };

    const applyBossDamage = (amount: number, kbX: number, kbZ: number): void => {
      if (!this.activeBoss?.controller.isAlive()) {
        return;
      }
      const bPos = this.activeBoss.controller.getPosition();
      const hit = this.activeBoss.controller.takeDamage(
        amount,
        kbX,
        kbZ,
        combatRules.hitFlashSeconds,
      );
      this.hitParticles?.burst({ x: bPos.x, y: 1.6, z: bPos.z }, 0xffb35c, 11, 1.15);
      if (hit.applied > 0) {
        this.comboCount += 1;
        this.comboTimer = 3.8;
      }
      this.sound.play('hit');
      this.damageNumbers?.spawn({ x: bPos.x, y: 3.1, z: bPos.z }, `${hit.applied}`, 'enemy');
      if (hit.died) {
        this.bossDefeatedThisStage = true;
        this.impactRings?.spawn(bPos, 0xffcf3d, {
          startScale: 0.6,
          endScale: 5.5,
          life: 0.52,
          opacity: 0.9,
        });
        this.hitParticles?.burst({ x: bPos.x, y: 1.8, z: bPos.z }, 0xffd854, 24, 1.5);
        this.cameraRig?.addShake(0.45);
        if (!this.reducedMotion) {
          this.hitStopRemaining = Math.max(this.hitStopRemaining, 0.055);
        }
        this.lastKillPosition = { x: bPos.x, y: 0, z: bPos.z };
        const curW = this.getActiveWeaponEntry();
        const bossDrops = rollEnemyDrops({
          tier: 'boss',
          dropsTable: this.gameData.enemies.drops,
          baseHealDropChance: this.gameData.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: curW.healDropMultiplier,
          rng: this.rng,
          weaponAmmoDrop: curW.ammoDrop,
          weaponAmmoDropAmount: curW.ammoDropAmount,
        });
        this.pickupManager?.spawnDrops(
          bPos,
          bossDrops,
          this.gameData.stages.pickups.healRestoreHp,
          this.rng,
        );
        this.spawnChestAt('boss', bPos);
        const stage = this.xpTracker?.getSnapshot().stage ?? 5;
        const unlock = this.weaponProgression.unlockAfterBossStage(
          stage,
          this.gameData.weapons.weapons,
        );
        if (unlock.unlocked && unlock.unlockedWeaponIds.length > 0) {
          for (const uid of unlock.unlockedWeaponIds) {
            const entry = this.weaponEntries.get(uid);
            if (entry && entry.ammoDrop !== null) {
              this.weaponLoadout.refillWeaponAmmo(entry, itemMods.ammoCapacityMultiplier);
            }
          }
          this.hud?.showBanner(
            `Unlocked: ${unlock.unlockedWeaponNames.join(' & ')}!`,
            'weapon',
          );
        }
      }
    };

    const applyPlayerHit = (
      amount: number,
      kbX: number,
      kbZ: number,
      pPos: Vec3,
    ): void => {
      if (!this.playerController || !this.playerController.isAlive()) {
        return;
      }
      const dmg = this.playerController.takeDamage(
        amount,
        kbX,
        kbZ,
        combatRules.playerHitInvulnerabilitySeconds,
        combatRules.hitFlashSeconds,
        {
          damageReduction: itemMods.damageTakenReduction,
          godMode: this.godMode,
          reviveCallback: () => this.itemInventory.consumeRevive(),
        },
      );
      if (dmg.revived) {
        this.hitParticles?.burst({ x: pPos.x, y: pPos.y + 1.2, z: pPos.z }, 0xffe066, 14);
        this.damageNumbers?.spawn(
          { x: pPos.x, y: pPos.y + 2.2, z: pPos.z },
          'SECOND WIND!',
          'revive',
        );
        this.hud?.showBanner('Second Wind Triggered!', 'item');
      } else if (dmg.blockedByInvulnerability) {
        this.damageNumbers?.spawn(
          { x: pPos.x, y: pPos.y + 2.0, z: pPos.z },
          this.godMode ? 'GOD' : 'DODGE',
          'dodge',
        );
      } else if (dmg.applied > 0) {
        this.sound.play('player_hurt');
        this.cameraRig?.addShake(0.42);
        this.hitParticles?.burst({ x: pPos.x, y: pPos.y + 1.1, z: pPos.z }, 0xff5a4e, 8);
        this.damageNumbers?.spawn(
          { x: pPos.x, y: pPos.y + 2.0, z: pPos.z },
          `-${dmg.applied}`,
          'player',
        );
        if (dmg.died) {
          this.mode = 'dead';
          this.savedProgress = recordRunProgress(
            this.xpTracker?.getSnapshot().stage ?? 1,
            this.villagersKilled,
            false,
          );
          this.sound.play('death');
          this.input?.releasePointerLock();
          this.deathOverlay?.show(
            this.villagersKilled,
            this.xpTracker?.getSnapshot().stage ?? 1,
            this.gold,
          );
        }
      }
    };

    const aimDirVec = this.aimDirScratch;

    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - deltaSeconds);
      this.effects.render();
      this.rafId = requestAnimationFrame((nextTimestamp: number) => {
        this.renderFrame(nextTimestamp);
      });
      return;
    }

    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - deltaSeconds);
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
      }
    }

    this.physics.step(deltaSeconds, (fixedDt: number) => {
      if (!this.playerController) {
        return;
      }
      if (jumpPending && this.playerController.isGrounded()) {
        this.sound.play('jump');
        this.impactRings?.spawn(this.playerController.getPosition(), 0xf2e6d0, {
          startScale: 0.22,
          endScale: 1.2,
          life: 0.22,
          opacity: 0.48,
        });
      }
      if (dashPending && this.playerController.getDashCooldownRemaining() <= 0) {
        this.sound.play('dash');
        const dp = this.playerController.getPosition();
        this.impactRings?.spawn(dp, 0xffcf6b, {
          startScale: 0.32,
          endScale: 1.9,
          life: 0.26,
          opacity: 0.68,
        });
        this.hitParticles?.burst({ x: dp.x, y: dp.y + 0.45, z: dp.z }, 0xffd27d, 8, 0.85);
      }
      this.playerController.updateFixed(fixedDt, {
        forwardInput: moveInput.forward,
        strafeInput: moveInput.strafe,
        cameraYaw,
        jumpRequested: jumpPending,
        dashRequested: dashPending,
        speedMultiplier: effectiveMoveSpeedMult,
        dashCooldownMultiplier: itemMods.dashCooldownMultiplier,
      });
      jumpPending = false;
      dashPending = false;

      // Player attack (all 7 weapons: Fists/Melee arcs or Ranged projectiles + ammo fallback)
      const shouldAttack = attackPending || Boolean(this.input?.isAttackHeld());
      if (shouldAttack && this.playerController.isAlive()) {
        activeWeapon = this.getActiveWeaponEntry();
        const isRanged = activeWeapon.fireMode === 'projectile';
        const attack = this.playerController.tryTriggerFistsAttack(cameraYaw, {
          cooldownSeconds: effectiveCooldown,
        });

        if (attack.triggered) {
          const pPos = this.playerController.getPosition();
          const soundMap: Record<string, SoundEffect> = {
            fists: 'punch',
            melee: 'melee',
            bow: 'bow',
            battle_axe: 'melee',
            halberd: 'melee',
            greatsword: 'melee',
            frost_glaive: 'melee',
            sunblade: 'melee',
          };
          this.sound.play(soundMap[activeWeapon.id] ?? 'melee');
          if (
            activeWeapon.id === 'greatsword' ||
            activeWeapon.id === 'frost_glaive' ||
            activeWeapon.id === 'sunblade'
          ) {
            this.cameraRig?.addShake(0.18);
          }

          if (isRanged && this.projectileManager && this.camera && this.physics) {
            const shot = this.weaponLoadout.consumeShot(
              activeWeapon,
              this.gameData.weapons.emptyAmmoFallback,
            );
            if (shot.fired) {
              this.camera.getWorldDirection(aimDirVec);
              const range = activeWeapon.range ?? 40;
              const camPos = this.camera.position;
              const worldAimHit = this.physics.castRay(
                { x: camPos.x, y: camPos.y, z: camPos.z },
                { x: aimDirVec.x, y: aimDirVec.y, z: aimDirVec.z },
                range + 10,
                this.playerController.getCollider(),
              );
              const dist = worldAimHit ? Math.max(4, worldAimHit.timeOfImpact) : range + 6;
              const targetX = camPos.x + aimDirVec.x * dist;
              const targetY = camPos.y + aimDirVec.y * dist;
              const targetZ = camPos.z + aimDirVec.z * dist;

              const muzzleOrigin: Vec3 = {
                x: pPos.x + attack.dirX * 0.65,
                y: pPos.y + 1.25,
                z: pPos.z + attack.dirZ * 0.65,
              };
              const baseDx = targetX - muzzleOrigin.x;
              const baseDy = targetY - muzzleOrigin.y;
              const baseDz = targetZ - muzzleOrigin.z;
              const baseLen = Math.hypot(baseDx, baseDy, baseDz);
              const ndx = baseLen > 1e-4 ? baseDx / baseLen : attack.dirX;
              const ndy = baseLen > 1e-4 ? baseDy / baseLen : 0;
              const ndz = baseLen > 1e-4 ? baseDz / baseLen : attack.dirZ;

              const pellets = Math.max(1, activeWeapon.pellets ?? 1);
              const spreadRad = ((activeWeapon.spreadDeg ?? 0) * Math.PI) / 180;
              const kind: PlayerProjectileKind =
                activeWeapon.id === 'bow'
                  ? 'arrow'
                  : activeWeapon.id === 'shotgun'
                    ? 'pellet'
                    : activeWeapon.id === 'rpg'
                      ? 'rocket'
                      : 'bullet';

              for (let p = 0; p < pellets; p += 1) {
                const yawSpread = (this.rng() - 0.5) * spreadRad;
                const pitchSpread = (this.rng() - 0.5) * spreadRad * 0.55;
                const cosY = Math.cos(yawSpread);
                const sinY = Math.sin(yawSpread);
                const sdx = ndx * cosY - ndz * sinY;
                const sdz = ndx * sinY + ndz * cosY;
                const sdy = ndy + pitchSpread;

                this.projectileManager.spawnPlayerProjectile({
                  origin: muzzleOrigin,
                  dir: { x: sdx, y: sdy, z: sdz },
                  speed: activeWeapon.projectileSpeed ?? 42,
                  maxRange: range,
                  damage: effectiveDamage,
                  knockback: activeWeapon.knockback ?? 5,
                  pierce: activeWeapon.pierce ?? 1,
                  blastRadius: activeWeapon.blastRadius ?? 0,
                  kind,
                });
              }

              if (activeWeapon.id !== 'bow') {
                this.muzzleFlash?.trigger(
                  muzzleOrigin,
                  activeWeapon.id === 'rpg' ? 0xff8c42 : 0xffd27d,
                  activeWeapon.id === 'shotgun' || activeWeapon.id === 'rpg' ? 0.72 : 0.45,
                );
              }
            }

            if (shot.fellBackToMelee) {
              const bestMeleeId = this.weaponProgression.getBestUnlockedMeleeId(
                this.gameData.weapons.weapons,
              );
              this.weaponProgression.forceFallbackWeapon(bestMeleeId);
              const mEntry = this.weaponEntries.get(bestMeleeId);
              this.hud?.showBanner(
                `Out of Arrows — Switched to ${mEntry?.name ?? 'Melee'}`,
                'weapon',
              );
            }
          } else {
            const range = activeWeapon.range ?? 3.8;
            const arcDeg = activeWeapon.arcDeg ?? 135;
            const kbStrength = activeWeapon.knockback ?? 6.5;
            const slashColorMap: Record<string, number> = {
              fists: 0xffe4a8,
              melee: 0xd9ebff,
              battle_axe: 0xf5c16c,
              halberd: 0xffe07d,
              greatsword: 0x7fd8ff,
              frost_glaive: 0xa6efff,
              sunblade: 0xff8c42,
            };
            this.punchArc?.trigger(
              pPos,
              attack.dirX,
              attack.dirZ,
              range,
              attack.hand,
              slashColorMap[activeWeapon.id] ?? 0xd9ebff,
            );
            for (const v of this.villagers) {
              if (!v.controller.isAlive()) {
                continue;
              }
              const vPos = v.controller.getPosition();
              if (
                isTargetInMeleeArc(
                  pPos,
                  { x: attack.dirX, z: attack.dirZ },
                  vPos,
                  v.controller.getRadius(),
                  range,
                  arcDeg,
                )
              ) {
                const kb = computeKnockback(pPos, vPos, kbStrength);
                applyEnemyDamage(v, effectiveDamage, pPos, kb.x, kb.z);
              }
            }
            if (this.activeBoss?.controller.isAlive()) {
              const bPos = this.activeBoss.controller.getPosition();
              if (
                isTargetInMeleeArc(
                  pPos,
                  { x: attack.dirX, z: attack.dirZ },
                  bPos,
                  this.activeBoss.controller.getRadius(),
                  range,
                  arcDeg,
                )
              ) {
                const kb = computeKnockback(pPos, bPos, kbStrength);
                applyBossDamage(effectiveDamage, kb.x, kb.z);
              }
            }
          }
        }
      }
      attackPending = false;

      // Enemy AI update & strikes (including Thrower rock lobbing)
      const pPos = this.playerController.getPosition();
      const pAlive = this.playerController.isAlive();
      const livingPositions = this.livingPositionsScratch;
      livingPositions.length = 0;
      for (const v of this.villagers) {
        if (v.controller.isAlive()) {
          livingPositions.push(v.controller.getPosition());
        }
      }

      for (let i = this.villagers.length - 1; i >= 0; i -= 1) {
        const v = this.villagers[i];
        const strike = v.controller.updateFixed(fixedDt, pPos, pAlive, livingPositions);
        if (!v.controller.isAlive() && v.controller.getDeathTimer() >= 1.4) {
          this.scene?.remove(v.visual.root);
          v.visual.dispose();
          v.controller.dispose();
          this.villagers.splice(i, 1);
          continue;
        }
        if (strike && this.playerController.isAlive()) {
          if (strike.spawnTrap && this.hazardManager) {
            this.hazardManager.spawnSlowTrap(
              strike.spawnTrap.position,
              strike.spawnTrap.radius,
              strike.spawnTrap.damage,
              strike.spawnTrap.slowMultiplier,
              strike.spawnTrap.slowDuration,
            );
          } else if (strike.spawnBomb && this.hazardManager) {
            this.hazardManager.spawnBombTelegraph(
              strike.spawnBomb.position,
              strike.spawnBomb.radius,
              strike.spawnBomb.fuseSeconds,
              strike.spawnBomb.damage,
            );
          } else if (strike.projectile && this.projectileManager) {
            this.projectileManager.spawnEnemyRock({
              origin: strike.projectile.origin,
              velocity: strike.projectile.velocity,
              gravity: strike.projectile.gravity,
              damage: strike.damage,
              knockback: Math.hypot(strike.knockbackX, strike.knockbackZ),
              colorHex: strike.projectile.colorHex,
              chillSlowMultiplier: strike.projectile.chillSlowMultiplier,
              chillDurationSeconds: strike.projectile.chillDurationSeconds,
            });
          } else {
            applyPlayerHit(strike.damage, strike.knockbackX, strike.knockbackZ, pPos);
          }
        }
      }

      // Update projectiles (arrows, bullets, pellets, rockets, enemy rocks)
      if (this.projectileManager && this.physics) {
        const projTargets = this.villagers
          .filter((v) => v.controller.isAlive())
          .map((v) => ({
            id: v.id,
            position: v.controller.getPosition(),
            radius: v.controller.getRadius(),
            height: v.controller.getArchetypeId() === 'stray_dog' ? 0.85 : 1.75,
          }));
        const bossTarget =
          this.activeBoss && this.activeBoss.controller.isAlive()
            ? {
                id: 999999,
                position: this.activeBoss.controller.getPosition(),
                radius: this.activeBoss.controller.getRadius(),
                height: 2.8,
              }
            : null;
        const projRes = this.projectileManager.update(
          fixedDt,
          this.physics,
          projTargets,
          bossTarget,
          pPos,
          this.gameData.stages.player.colliderRadius,
          pAlive,
        );
        for (const exp of projRes.explosions) {
          this.sound.play('explosion');
          this.cameraRig?.addShake(0.55);
          this.hitParticles?.burst(
            { x: exp.position.x, y: Math.max(0.4, exp.position.y), z: exp.position.z },
            0xff8c3b,
            16,
          );
        }
        for (const eHit of projRes.enemyHits) {
          const v = this.villagers.find((x) => x.id === eHit.targetId);
          if (v) {
            applyEnemyDamage(v, eHit.damage, eHit.attackerOrigin, eHit.knockbackX, eHit.knockbackZ);
          }
        }
        for (const bHit of projRes.bossHits) {
          applyBossDamage(bHit.damage, bHit.knockbackX, bHit.knockbackZ);
        }
        for (const pHit of projRes.playerHits) {
          if (pHit.chillSlowMultiplier && pHit.chillDurationSeconds) {
            this.playerController.applySlow(pHit.chillSlowMultiplier, pHit.chillDurationSeconds);
          }
          applyPlayerHit(pHit.damage, pHit.knockbackX, pHit.knockbackZ, pPos);
        }
      }

      // Ground hazards (Hunter slow traps, Frost zones, Avalanche bomb blasts)
      if (this.hazardManager) {
        const hRes = this.hazardManager.update(fixedDt, pPos, pAlive);
        for (const det of hRes.detonations) {
          this.hitParticles?.burst(det.position, 0xff924a, 14);
        }
        for (const ev of hRes.playerDamageEvents) {
          if (ev.slowMultiplier && ev.slowDuration) {
            this.playerController.applySlow(ev.slowMultiplier, ev.slowDuration);
          }
          applyPlayerHit(ev.damage, ev.knockbackX, ev.knockbackZ, pPos);
        }
      }

      // Boss update (all 7 bosses: Iron Golem, Butcher, Harvest Golem, Bandit Chief, Yeti, Frost Golem, Warlord)
      if (this.activeBoss) {
        if (this.activeBoss.kind === 'iron_golem') {
          const bossEvent = this.activeBoss.controller.updateFixed(fixedDt, pPos, pAlive);
          if (bossEvent) {
            if (bossEvent.type === 'slam') {
              this.activeBoss.visual.triggerShockwave();
              this.sound.play('explosion');
              this.cameraRig?.addShake(0.5);
              this.hitParticles?.burst(
                { x: bossEvent.origin.x, y: 0.35, z: bossEvent.origin.z },
                0xff9c4a,
                14,
              );
            }
            if (bossEvent.hitPlayer) {
              applyPlayerHit(bossEvent.damage, bossEvent.knockbackX, bossEvent.knockbackZ, pPos);
            }
          }
        } else if (this.activeBoss.kind === 'butcher') {
          const bossEvent = this.activeBoss.controller.updateFixed(fixedDt, pPos, pAlive);
          if (bossEvent && bossEvent.hitPlayer) {
            applyPlayerHit(bossEvent.damage, bossEvent.knockbackX, bossEvent.knockbackZ, pPos);
          }
        } else {
          const bossEvent = this.activeBoss.controller.updateFixed(fixedDt, pPos, pAlive);
          if (bossEvent) {
            if (bossEvent.phaseChanged) {
              this.hud?.showBanner(
                `${this.activeBoss.name} Enters Phase ${bossEvent.phaseChanged}!`,
                'boss',
              );
            }
            if (bossEvent.type === 'slam' || bossEvent.type === 'freeze') {
              this.activeBoss.visual.triggerShockwave();
              this.hitParticles?.burst(
                { x: bossEvent.origin.x, y: 0.4, z: bossEvent.origin.z },
                bossEvent.type === 'freeze' ? 0x80d8ff : 0xff9c4a,
                14,
              );
            }
            if (bossEvent.freezeZone && this.hazardManager) {
              this.hazardManager.spawnFrostZone(
                bossEvent.freezeZone.position,
                bossEvent.freezeZone.radius,
                bossEvent.freezeZone.durationSeconds,
                8,
                0.58,
              );
            }
            if (bossEvent.summon) {
              for (let s = 0; s < bossEvent.summon.count; s += 1) {
                const ang = (s / bossEvent.summon.count) * Math.PI * 2;
                this.spawnEnemy(
                  bossEvent.origin.x + Math.cos(ang) * 3.2,
                  bossEvent.origin.z + Math.sin(ang) * 3.2,
                  2,
                  bossEvent.summon.archetypeId,
                  'basic',
                  true,
                );
              }
            }
            if (bossEvent.projectiles && this.projectileManager) {
              for (const pr of bossEvent.projectiles) {
                this.projectileManager.spawnEnemyRock({
                  origin: pr.origin,
                  velocity: pr.velocity,
                  gravity: pr.gravity,
                  damage: bossEvent.damage,
                  knockback: 4.5,
                  colorHex: pr.colorHex,
                  chillSlowMultiplier: pr.chillSlowMultiplier,
                  chillDurationSeconds: pr.chillDurationSeconds,
                });
              }
            }
            if (bossEvent.hitPlayer) {
              applyPlayerHit(bossEvent.damage, bossEvent.knockbackX, bossEvent.knockbackZ, pPos);
            }
          }
        }
        if (
          !this.activeBoss.controller.isAlive() &&
          this.activeBoss.controller.getDeathTimer() >= 1.6
        ) {
          this.clearBoss();
        }
      }

      // Timed chest timer runs continuously across stages
      if (pAlive && this.timedChestTimer?.tick(fixedDt, false)) {
        const pt = this.pickDistantPoint(pPos, 10);
        this.spawnChestAt('timed', { x: pt[0], y: 0, z: pt[1] });
      }

      // Advance wave manager (2 waves + elites + wave chests)
      if (this.waveManager && pAlive) {
        const waveTick = this.waveManager.update(fixedDt, pPos);
        for (const spawn of waveTick.spawned) {
          this.spawnEnemy(
            spawn.spawnPoint[0],
            spawn.spawnPoint[1],
            spawn.wave,
            spawn.archetypeId,
            spawn.tier,
          );
        }
        if (waveTick.wave1ClearedNow) {
          this.spawnChestAt('wave', this.lastKillPosition);
        }
        if (waveTick.wave2ClearedNow) {
          this.spawnChestAt('wave', {
            x: this.lastKillPosition.x + 1.8,
            y: 0,
            z: this.lastKillPosition.z,
          });
        }
      }

      // Update & collect 3D pickups (gold, XP, small heals, ammo)
      if (this.pickupManager && pAlive && this.waveManager) {
        const waveStatus = this.waveManager.getStatus();
        const needsHeal = this.playerController.getHp() < this.playerController.getMaxHp();
        const pickupResult = this.pickupManager.update(
          fixedDt,
          pPos,
          true,
          needsHeal,
          waveStatus.phase === 'stage_waves_cleared',
          itemMods.pickupRadiusMultiplier,
          itemMods.magnetRadiusMultiplier,
        );

        if (pickupResult.goldCollected > 0) {
          this.gold += pickupResult.goldCollected;
          this.sound.play('pickup_coin');
          this.damageNumbers?.spawn(
            { x: pPos.x, y: pPos.y + 2.15, z: pPos.z },
            `+${pickupResult.goldCollected}g`,
            'gold',
          );
        }

        if (pickupResult.ammoCollected.length > 0) {
          this.sound.play('pickup_ammo');
          for (const drop of pickupResult.ammoCollected) {
            const addedRes = this.weaponLoadout.addAmmo(
              drop.type,
              drop.amount,
              this.gameData.weapons.weapons,
              itemMods.ammoCapacityMultiplier,
              this.weaponProgression.getActiveWeaponId(),
            );
            if (addedRes.added > 0) {
              this.damageNumbers?.spawn(
                { x: pPos.x, y: pPos.y + 2.45, z: pPos.z },
                `+${addedRes.added} ${AMMO_DISPLAY_NAMES[drop.type]}`,
                'ammo',
              );
            }
            if (addedRes.restoredWeaponId) {
              this.weaponProgression.selectWeapon(addedRes.restoredWeaponId);
              const wEntry = this.weaponEntries.get(addedRes.restoredWeaponId);
              this.hud?.showBanner(`Re-equipped ${wEntry?.name ?? addedRes.restoredWeaponId}`, 'weapon');
            }
          }
        }

        if (pickupResult.healCollected > 0) {
          const restored = this.playerController.heal(pickupResult.healCollected);
          if (restored > 0) {
            this.sound.play('pickup_heal');
            this.hitParticles?.burst({ x: pPos.x, y: pPos.y + 1.1, z: pPos.z }, 0x57de72, 6);
            this.damageNumbers?.spawn(
              { x: pPos.x, y: pPos.y + 2.35, z: pPos.z },
              `+${Math.round(restored)} HP`,
              'heal',
            );
          }
        }

        if (pickupResult.xpCollected > 0 && this.xpTracker) {
          this.sound.play('pickup_xp');
          this.damageNumbers?.spawn(
            { x: pPos.x, y: pPos.y + 2.0, z: pPos.z },
            `+${pickupResult.xpCollected} XP`,
            'xp',
          );
          this.xpTracker.recordXp(pickupResult.xpCollected);
        }

        this.tryAdvanceStageIfReady();
      }
    });

    const steps = this.physics.getStepCount();
    if (steps !== this.lastReportedSteps) {
      this.lastReportedSteps = steps;
      this.container.dataset.rapierSteps = String(steps);
    }

    const playerPos = this.playerController.getPosition();
    let groundShadowY = playerPos.y;
    if (!this.playerController.isGrounded()) {
      const hit = this.physics.castRay(
        { x: playerPos.x, y: playerPos.y + 0.5, z: playerPos.z },
        { x: 0, y: -1, z: 0 },
        30,
        this.playerController.getCollider(),
      );
      groundShadowY = hit ? Math.max(0, playerPos.y + 0.5 - hit.timeOfImpact) : 0;
    }
    this.playerVisual.sync(
      this.playerController,
      deltaSeconds,
      groundShadowY,
      this.weaponProgression.getActiveWeaponId(),
    );

    for (const v of this.villagers) {
      v.visual.sync(v.controller, deltaSeconds, this.camera);
    }
    if (this.activeBoss) {
      if (this.activeBoss.kind === 'iron_golem') {
        this.activeBoss.visual.sync(this.activeBoss.controller, deltaSeconds);
      } else if (this.activeBoss.kind === 'butcher') {
        this.activeBoss.visual.sync(this.activeBoss.controller, deltaSeconds);
      } else {
        this.activeBoss.visual.sync(this.activeBoss.controller, deltaSeconds);
      }
    }
    this.sky?.update(deltaSeconds, playerPos, this.reducedMotion);
    this.atmosphericParticles?.update(deltaSeconds, this.elapsedSeconds, playerPos, this.reducedMotion);
    this.volumetricBeams?.update(this.elapsedSeconds);
    for (const r of this.urbanReflectors) {
      r.update(this.elapsedSeconds);
    }
    this.activeMapHandle?.update(deltaSeconds, this.elapsedSeconds, playerPos, this.reducedMotion);
    this.chestManager?.update(deltaSeconds);

    // Subtle grounded foley audio for player footsteps & jump landings
    const isGroundedNow = this.playerController.isGrounded();
    if (!this.wasPlayerGrounded && isGroundedNow && this.playerController.isAlive()) {
      this.sound.play('land');
    }
    this.wasPlayerGrounded = isGroundedNow;
    if (isGroundedNow && this.playerController.isMoving() && !this.playerController.isDashing() && this.playerController.isAlive()) {
      this.footstepTimer -= deltaSeconds;
      if (this.footstepTimer <= 0) {
        this.sound.play('footstep');
        this.footstepTimer = 0.29;
      }
    } else {
      this.footstepTimer = 0.08;
    }

    if (this.renderer && !this.renderer.shadowMap.autoUpdate) {
      this.renderer.shadowMap.autoUpdate = true;
    }
    // Drive radial motion blur during high-velocity dashes & gameplay turns
    this.effects.setMotionBlurScale(1.0);
    this.effects.setDashBlurIntensity(this.playerController.isDashing() ? 0.95 : 0.0);
    this.effects.setMenuVignette(0.22);

    this.hitParticles?.update(deltaSeconds);
    this.impactRings?.update(deltaSeconds);
    if (this.playerController.isDashing() && !this.reducedMotion) {
      this.dashTrailTimer -= deltaSeconds;
      if (this.dashTrailTimer <= 0) {
        this.dashTrail?.spawn(playerPos, this.playerController.getFacingYaw());
        this.dashTrailTimer = 0.045;
      }
    } else {
      this.dashTrailTimer = 0;
    }
    this.dashTrail?.update(deltaSeconds);
    this.punchArc?.update(deltaSeconds);
    this.muzzleFlash?.update(deltaSeconds);
    this.chainLightning?.update(deltaSeconds);
    this.damageNumbers?.update(
      deltaSeconds,
      this.camera,
      this.lastViewportWidth,
      this.lastViewportHeight,
    );
    this.hud?.tick(deltaSeconds);
    this.syncHud();

    if (this.finialOrbMesh && !this.reducedMotion) {
      this.finialOrbMesh.rotation.y = this.elapsedSeconds * 0.6;
      this.finialOrbMesh.position.y = 3.85 + Math.sin(this.elapsedSeconds * 1.6) * 0.14;
    }

    const camResult = this.cameraRig.update(
      deltaSeconds,
      playerPos,
      this.physics,
      this.playerController.getCollider(),
      this.reducedMotion,
    );
    this.camera.position.set(camResult.position.x, camResult.position.y, camResult.position.z);
    this.camera.lookAt(camResult.lookAt.x, camResult.lookAt.y, camResult.lookAt.z);
    this.lastCameraDistance = camResult.distance;
    this.lastCameraY = camResult.position.y;

    // Dynamic Megabonk Dash FOV speed kick (70° -> 78.5° during dash, springs back cleanly)
    const targetFov =
      !this.reducedMotion && this.playerController.isDashing() ? this.baseFov + 8.5 : this.baseFov;
    const nextFov = this.currentFov + (targetFov - this.currentFov) * (1 - Math.exp(-14 * deltaSeconds));
    if (Math.abs(nextFov - this.currentFov) > 0.02) {
      this.currentFov = nextFov;
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.lights) {
      this.lights.updateSunTarget(playerPos);
    }

    this.syncTelemetry();
    this.effects.render();

    this.rafId = requestAnimationFrame((nextTimestamp: number) => {
      this.renderFrame(nextTimestamp);
    });
  }

  private syncTelemetry(): void {
    if (!this.playerController || !this.cameraRig) {
      return;
    }
    const setDs = (key: string, value: string): void => {
      if (this.telemetryCache.get(key) === value) {
        return;
      }
      this.telemetryCache.set(key, value);
      this.container.dataset[key] = value;
    };
    const pos = this.playerController.getPosition();
    setDs('playerX', pos.x.toFixed(3));
    setDs('playerY', pos.y.toFixed(3));
    setDs('playerZ', pos.z.toFixed(3));
    setDs('playerGrounded', String(this.playerController.isGrounded()));
    setDs('playerDashing', String(this.playerController.isDashing()));
    setDs('playerInvulnerable', String(this.playerController.isInvulnerable()));
    setDs('playerInBounds', String(this.playerController.isInsideBounds()));
    setDs('cameraYaw', this.cameraRig.getYaw().toFixed(3));
    setDs('cameraPitch', this.cameraRig.getPitchDeg().toFixed(2));
    setDs('cameraDistance', this.lastCameraDistance.toFixed(3));
    setDs('cameraY', this.lastCameraY.toFixed(3));
    setDs('pointerLocked', String(this.input?.isPointerLocked() ?? false));
    setDs('playerHp', String(Math.ceil(this.playerController.getHp())));
    setDs('playerAlive', String(this.playerController.isAlive()));
    let aliveEnemies = 0;
    for (const v of this.villagers) {
      if (v.controller.isAlive()) {
        aliveEnemies += 1;
      }
    }
    setDs('enemiesAlive', String(aliveEnemies));
    const waveStatus = this.waveManager?.getStatus();
    const xpSnapshot = this.xpTracker?.getSnapshot();
    setDs(
      'enemiesSpawned',
      String(waveStatus ? waveStatus.totalEnemiesInStage - waveStatus.totalQueued : 0),
    );
    setDs('enemiesKilled', String(this.villagersKilled));
    setDs('stage', String(xpSnapshot?.stage ?? 1));
    setDs('playerLevel', String(xpSnapshot?.playerLevel ?? 1));
    setDs('wave', String(waveStatus?.currentWave ?? 1));
    setDs('wavePhase', waveStatus?.phase ?? 'wave1');
    setDs('stageXp', String(Math.floor(xpSnapshot?.currentXp ?? 0)));
    setDs('stageXpTarget', String(Math.floor(xpSnapshot?.requiredXp ?? 0)));
    setDs('gold', String(this.gold));
    setDs('stagesCleared', String(this.stagesCleared));
    setDs('pickupsActive', String(this.pickupManager?.getActiveCount() ?? 0));
    setDs('unopenedWaveChests', String(this.chestManager?.getUnopenedCount('wave') ?? 0));
    setDs('unopenedBossChests', String(this.chestManager?.getUnopenedCount('boss') ?? 0));
    setDs('timedChestsActive', String(this.chestManager?.getUnopenedCount('timed') ?? 0));
    setDs('itemsCollected', String(this.itemInventory.getTotalItemsCollected()));
    setDs('activeWeapon', this.weaponProgression.getActiveWeaponId());
    setDs('mapId', this.currentMapId);
    setDs('bossAlive', String(this.activeBoss?.controller.isAlive() ?? false));
    setDs('godMode', String(this.godMode));
    setDs('deathScreen', String(this.deathOverlay?.isVisible() ?? false));
    setDs('victoryScreen', String(this.victoryOverlay?.isVisible() ?? false));
    setDs('menuScreen', String(this.mainMenuOverlay?.isVisible() ?? false));
    setDs('pauseScreen', String(this.pauseOverlay?.isVisible() ?? false));
    setDs('bestStage', String(this.savedProgress.bestStage));
    setDs('shadowsEnabled', String(this.settings.shadows));
    setDs('bloomEnabled', String(this.settings.bloom));
    setDs('screenShakeEnabled', String(this.settings.screenShake));
    setDs('soundEnabled', String(this.settings.sound));
    setDs('restartCount', String(this.restartCount));
    if (this.effects) {
      const stats = this.effects.getLastFrameStats();
      setDs('drawCalls', String(stats.calls));
      setDs('triangles', String(stats.triangles));
    }
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer || !this.camera || !this.effects) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.lastViewportWidth = width;
    this.lastViewportHeight = height;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.effects.resize(width, height, pixelRatio);
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.disposableGeometries.push(geometry);
    return geometry;
  }

  private trackMaterial<T extends THREE.Material>(material: T): T {
    this.disposableMaterials.push(material);
    return material;
  }

  private trackTexture(texture: THREE.Texture | null): THREE.Texture | undefined {
    if (!texture) {
      return undefined;
    }
    this.disposableTextures.push(texture);
    return texture;
  }
}
