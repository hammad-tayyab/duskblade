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
import {
  ProjectileManager,
  type PlayerProjectileKind,
  type ProjectileEnemyTarget,
} from '../entities/projectile';
import { loadModelRegistry, type LoadedModelRegistry } from '../render/assets';
import {
  loadQuaterniusAssetRegistry,
  type QuaterniusAssetRegistry,
  type QuaterniusModelId,
  type TileGridPlacement,
  type UniformInstancedPlacement,
} from '../render/quaternius-assets';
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
  freezeStaticTransforms,
  perturbGeometry,
  toFlatFaceted,
  type HorizonVistaHandle,
  type InstancedPlacement,
} from '../render/lowpoly';
import {
  buildCountrysideMap,
  buildSnowMap,
  buildSwampMap,
  type MapBuildResult,
} from '../render/maps';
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
import { MemeAudioSystem } from '../systems/meme-audio';
import { BackgroundMusicSystem } from '../systems/music';
import {
  getTimedChestCost,
  ItemInventory,
  rollChestItem,
  TimedChestTimer,
  type ChestKind,
} from '../systems/chests';
import {
  computeKnockback,
  isTargetInMeleeArc,
  isThrowingEnemyArchetype,
  selectClosestAutoTarget,
  selectHatchetTarget,
  type AutoTargetCandidate,
} from '../systems/combat';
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
  computeResolutionPixelRatio,
  DEFAULT_GRAPHICS_SETTINGS,
  DEFAULT_SETTINGS,
  loadGraphicsSettings,
  loadResolutionPreset,
  loadSaveData,
  recordRunProgress,
  saveGraphicsSettings,
  saveResolutionPreset,
  saveSettings,
  type GameSettings,
  type GraphicsSettings,
  type ResolutionPreset,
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
  | { id: number; kind: 'iron_golem'; controller: IronGolemController; visual: IronGolemVisual; name: string }
  | { id: number; kind: 'butcher'; controller: ButcherController; visual: ButcherVisual; name: string }
  | { id: number; kind: 'dynamic'; controller: DynamicBossController; visual: DynamicBossVisual; name: string };

const VILLAGER_TUNICS = [0x8c563a, 0x5c6d48, 0x6f556f, 0x9c7242, 0x4d626e];
const SWAMP_REVIVED_BOSS_IDS = [
  'iron_golem',
  'butcher',
  'harvest_golem',
  'bandit_chief',
  'yeti',
  'frost_golem',
  'warlord',
] as const;
const PLAYABLE_WEAPON_IDS = [
  'fists',
  'melee',
  'bow',
  'battle_axe',
  'halberd',
  'greatsword',
  'frost_glaive',
  'sunblade',
  'ar',
] as const;

export class GameScene {
  private readonly container: HTMLElement;
  private readonly gameData: GameData;
  private readonly autoStart: boolean;
  private settings: GameSettings;
  private graphicsSettings: GraphicsSettings;
  private resolutionPreset: ResolutionPreset;
  private savedProgress: SavedProgress;
  private mode: GameMode = 'menu';
  private readonly sound: SoundEngine;
  private readonly memes: MemeAudioSystem;
  private readonly music: BackgroundMusicSystem;
  private readonly abortController = new AbortController();
  private readonly livingPositionsScratch: Vec3[] = [];
  private readonly aimDirScratch = new THREE.Vector3();
  private readonly autoTargetsScratch: AutoTargetCandidate[] = [];
  private readonly projEnemyTargetsScratch: ProjectileEnemyTarget[] = [];
  private readonly projBossTargetsScratch: ProjectileEnemyTarget[] = [];
  private lastContinuousTelemetryAt = -1;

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
  private quaterniusRegistry: QuaterniusAssetRegistry | null = null;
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
  private activeBosses: ActiveBoss[] = [];
  private nextBossId = 1;
  private focusedBossId: number | null = null;
  private swampBossesTotal = 0;
  private swampBossesDefeated = 0;
  private swampCrateTimer = 0;
  private throwableUnlocked = false;
  private throwableCooldown = 0;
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
  private urbanVista: HorizonVistaHandle | null = null;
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
    this.resolutionPreset = loadResolutionPreset();
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...this.savedProgress.settings,
      ...options.initialSettings,
      shadows: options.initialSettings?.shadows ?? options.shadowsEnabled ?? this.savedProgress.settings.shadows,
      bloom: options.initialSettings?.bloom ?? options.bloomEnabled ?? this.savedProgress.settings.bloom,
    };
    this.autoStart = options.autoStart ?? false;
    this.sound = new SoundEngine(this.settings.sound, this.settings.volume);
    this.memes = new MemeAudioSystem({
      enabled: this.settings.sound,
      volume: this.settings.volume,
    });
    this.music = new BackgroundMusicSystem({
      enabled: this.settings.sound,
      volume: this.settings.volume,
    });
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
    const pixelRatio = computeResolutionPixelRatio(
      this.resolutionPreset,
      height,
      window.devicePixelRatio || 1,
    );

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
        this.memes.unlock();
        this.selectedMapChoice = selection.mapChoice;
        this.selectedStartStage = selection.startStage;
        this.startNewRunFromMenu();
        this.music.unlock();
      },
      onSelectMap: (choice) => {
        this.selectedMapChoice = choice;
        const previewStage = this.xpTracker?.getSnapshot().stage ?? 1;
        this.switchMapIfNeeded(previewStage, true);
      },
      onDrawerChange: (drawer) => {
        if (drawer !== 'none' && this.container.dataset.settingsFromMenu === 'true') {
          this.container.dataset.settingsFromMenu = 'false';
          this.pauseOverlay?.hide();
          this.mainMenuOverlay?.setSettingsOpen(false);
          this.syncTelemetry();
        }
      },
      onOpenSettings: () => {
        this.sound.unlock();
        this.memes.unlock();
        this.music.unlock();
        if (this.container.dataset.settingsFromMenu === 'true' && this.pauseOverlay?.isVisible()) {
          this.container.dataset.settingsFromMenu = 'false';
          this.pauseOverlay?.hide();
          this.mainMenuOverlay?.setSettingsOpen(false);
          this.syncTelemetry();
          return;
        }
        this.container.dataset.settingsFromMenu = 'true';
        this.mainMenuOverlay?.setSettingsOpen(true);
        this.pauseOverlay?.show(
          'settings_only',
          this.settings,
          this.graphicsSettings,
          this.resolutionPreset,
        );
        this.syncTelemetry();
      },
      onUiHover: () => {
        this.sound.play('ui_hover');
      },
      onUiClick: () => {
        this.sound.unlock();
        this.memes.unlock();
        this.music.unlock();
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
        this.mainMenuOverlay?.setSettingsOpen(false);
        if (!this.mainMenuOverlay?.isVisible()) {
          this.mainMenuOverlay?.show(this.savedProgress);
        }
        this.syncTelemetry();
      },
      onSettingsChange: (next) => {
        this.applySettings(next);
      },
      onGraphicsChange: (next) => {
        this.applyGraphicsSettings(next);
      },
      onResolutionChange: (next) => {
        this.applyResolutionPreset(next);
      },
      onUiHover: () => {
        this.sound.play('ui_hover');
      },
      onUiClick: () => {
        this.sound.unlock();
        this.memes.unlock();
        this.music.unlock();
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
          this.memes.unlock();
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
          this.memes.unlock();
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
    this.effects.setMenuVignette(0.0);
    this.rebuildBiomeAtmosphere('urban');

    const [rapier, registry, quaternius] = await Promise.all([
      initPhysics(),
      loadModelRegistry(urbanStreetLayout.models, this.abortController.signal),
      loadQuaterniusAssetRegistry(this.abortController.signal),
    ]);
    if (this.disposed) {
      registry.dispose();
      quaternius.dispose();
      return;
    }

    this.modelRegistry = registry;
    this.quaterniusRegistry = quaternius;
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
    freezeStaticTransforms(urbanGroup);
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
    this.playerVisual = new PlayerVisual(this.quaterniusRegistry);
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
    this.pickupManager = new PickupManager(
      this.gameData.stages.pickups,
      arenaBounds,
      this.quaterniusRegistry,
    );
    scene.add(this.pickupManager.group);

    this.chestManager = new ChestManager(arenaBounds, this.quaterniusRegistry);
    scene.add(this.chestManager.group);

    this.projectileManager = new ProjectileManager(this.quaterniusRegistry);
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
      onThrow: () => this.input?.triggerThrow(),
      onInteract: () => this.input?.triggerInteract(),
      onSelectWeaponSlot: (slotIndex) => this.input?.triggerWeaponSlot(slotIndex),
      onTouchModeChange: (enabled) => this.input?.setTouchMode(enabled),
    });
    this.input.setTouchMode(this.touchControls.isEnabled());

    if (this.autoStart) {
      this.mode = 'playing';
      this.mainMenuOverlay?.hide();
      this.music.setMode('gameplay');
    } else {
      this.mode = 'menu';
      this.mainMenuOverlay?.show(this.savedProgress);
      this.music.setMode('menu');
    }

    this.syncTelemetry();

    this.container.dataset.rendererReady = 'true';
    this.container.dataset.physicsReady = 'true';

    window.addEventListener('resize', this.onResizeBound);
    const unlockMedia = (): void => {
      this.sound.unlock();
      this.memes.unlock();
      this.music.unlock();
    };
    window.addEventListener('pointerdown', unlockMedia, {
      once: true,
      signal: this.abortController.signal,
    });
    window.addEventListener('keydown', unlockMedia, {
      once: true,
      signal: this.abortController.signal,
    });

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
    this.memes.dispose();
    this.music.dispose();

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
    this.urbanVista = null;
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

    this.quaterniusRegistry?.dispose();
    this.quaterniusRegistry = null;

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
      'Click to look · WASD · Space jump · Shift dash · LMB/F attack · Q hatchet · M medkit · E chest · 1-9 weapons';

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
    this.urbanVista = null;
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
      freezeStaticTransforms(urbanGroup);
      this.scene.add(urbanGroup);
      this.activeMapGroup = urbanGroup;
      this.activeMapColliders = urbanColliders;
      this.villagerSpawns = this.urbanStreetLayout.sprint3VillagerSpawns;
    } else if (targetMap.id === 'countryside') {
      const built = buildCountrysideMap(this.physics, bounds, this.quaterniusRegistry);
      built.setReflectionsEnabled?.(this.graphicsSettings.planarReflections);
      this.scene.add(built.group);
      this.activeMapHandle = built;
      this.activeMapGroup = built.group;
      this.activeMapColliders = built.staticColliders;
      this.villagerSpawns = built.spawnPoints;
    } else if (targetMap.id === 'swamp') {
      const built = buildSwampMap(this.physics, bounds, this.quaterniusRegistry);
      built.setReflectionsEnabled?.(this.graphicsSettings.planarReflections);
      this.scene.add(built.group);
      this.activeMapHandle = built;
      this.activeMapGroup = built.group;
      this.activeMapColliders = built.staticColliders;
      this.villagerSpawns = built.spawnPoints;
    } else {
      const built = buildSnowMap(this.physics, bounds, this.quaterniusRegistry);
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

  private isSwampEncounter(): boolean {
    return this.currentMapId === 'swamp';
  }

  private getAliveBossCount(): number {
    let count = 0;
    for (const b of this.activeBosses) {
      if (b.controller.isAlive()) {
        count += 1;
      }
    }
    return count;
  }

  private getPrimaryActiveBoss(): ActiveBoss | null {
    if (this.focusedBossId !== null) {
      const focused = this.activeBosses.find(
        (b) => b.id === this.focusedBossId && b.controller.isAlive(),
      );
      if (focused) {
        return focused;
      }
    }
    const pPos = this.playerController?.getPosition();
    let closest: ActiveBoss | null = null;
    let closestDistSq = Number.POSITIVE_INFINITY;
    for (const b of this.activeBosses) {
      if (!b.controller.isAlive()) {
        continue;
      }
      if (!pPos) {
        return b;
      }
      const bp = b.controller.getPosition();
      const dSq = (bp.x - pPos.x) ** 2 + (bp.z - pPos.z) ** 2;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closest = b;
      }
    }
    return closest;
  }

  private createBossById(bossId: string, spawnPt: [number, number]): ActiveBoss | null {
    if (!this.physics || !this.scene || !this.arenaBounds) {
      return null;
    }
    const id = this.nextBossId;
    this.nextBossId += 1;
    if (bossId === 'iron_golem' && this.ironGolemBaseStats) {
      const controller = new IronGolemController(
        this.physics,
        this.ironGolemBaseStats,
        this.arenaBounds,
        { x: spawnPt[0], z: spawnPt[1] },
      );
      const visual = new IronGolemVisual(this.ironGolemBaseStats.slamRadius, this.quaterniusRegistry);
      this.scene.add(visual.root);
      return { id, kind: 'iron_golem', controller, visual, name: this.ironGolemName };
    }
    if (bossId === 'butcher' && this.butcherBaseStats) {
      const controller = new ButcherController(
        this.physics,
        this.butcherBaseStats,
        this.arenaBounds,
        { x: spawnPt[0], z: spawnPt[1] },
      );
      const visual = new ButcherVisual(this.butcherBaseStats.spinRadius, this.quaterniusRegistry);
      this.scene.add(visual.root);
      return { id, kind: 'butcher', controller, visual, name: this.butcherName };
    }
    const cfg = this.bossConfigs.get(bossId);
    if (cfg) {
      const dynId = bossId as DynamicBossId;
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
        this.quaterniusRegistry,
      );
      this.scene.add(visual.root);
      return { id, kind: 'dynamic', controller, visual, name: cfg.name };
    }
    return null;
  }

  private spawnSwampRevivedBosses(): void {
    if (!this.physics || !this.scene || !this.arenaBounds) {
      return;
    }
    const fallbackShrines: Array<[number, number]> = [
      [0, -34],
      [29, -18],
      [29, 18],
      [0, 34],
      [-29, 18],
      [-29, -18],
      [0, -18],
    ];
    for (let i = 0; i < SWAMP_REVIVED_BOSS_IDS.length; i += 1) {
      const bossId = SWAMP_REVIVED_BOSS_IDS[i];
      const pt = this.villagerSpawns[i] ?? fallbackShrines[i];
      const created = this.createBossById(bossId, pt);
      if (created) {
        this.activeBosses.push(created);
      }
    }
    this.swampBossesTotal = this.activeBosses.length;
    this.swampBossesDefeated = 0;
    this.focusedBossId = this.activeBosses[0]?.id ?? null;
    this.bossSpawnedThisStage = true;
    this.bossDefeatedThisStage = false;
    this.swampCrateTimer = 18;

    // Place 2 starter wooden Ammo Crates near the central sanctuary for AR & Q Hatchet refills
    if (this.pickupManager) {
      const arEntry = this.weaponEntries.get('ar');
      const arUnlocked = this.weaponProgression.getUnlockedIds().includes('ar');
      if (arUnlocked && arEntry && arEntry.ammoDrop) {
        this.pickupManager.spawnAmmoCrate(
          { x: -5.5, y: 0, z: -5.5 },
          arEntry.ammoDrop,
          arEntry.ammoDropAmount ?? 24,
          this.rng,
        );
      } else {
        this.pickupManager.spawnAmmoCrate({ x: -5.5, y: 0, z: -5.5 }, 'arrows', 12, this.rng);
      }
      this.pickupManager.spawnAmmoCrate(
        { x: 5.5, y: 0, z: -5.5 },
        this.throwableUnlocked ? 'hatchets' : 'arrows',
        this.throwableUnlocked ? this.gameData.weapons.throwable.crateRefillAmount : 12,
        this.rng,
      );
    }

    this.sound.play('boss_spawn');
    this.cameraRig?.addShake(0.45);
    this.hud?.showBanner('THE SWAMP — All 7 Fallen Bosses Have Revived!', 'boss');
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
    this.swampBossesTotal = 0;
    this.swampBossesDefeated = 0;
    this.focusedBossId = null;
    this.swampCrateTimer = 0;
    const mapOverride =
      this.selectedMapChoice === 'campaign' ? undefined : this.selectedMapChoice;
    this.waveManager?.startStage(stage, mapOverride);
    this.lastKillPosition = { x: 0, y: 0, z: -4 };

    // Unlock Level 10 Q Throwing Hatchet on reaching unlock stage
    const throwCfg = this.gameData.weapons.throwable;
    if (!this.throwableUnlocked && stage >= throwCfg.unlockStage) {
      this.throwableUnlocked = true;
      const itemMods = this.itemInventory.getModifiers(this.gameData.items);
      this.weaponLoadout.refillThrowable(throwCfg.baseMaxAmmo, itemMods.ammoCapacityMultiplier);
      if (!this.isSwampEncounter()) {
        this.hud?.showBanner(
          `Unlocked: ${throwCfg.name} [Q] (${this.weaponLoadout.getThrowableAmmo()} charges)!`,
          'weapon',
        );
      }
    }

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
      if (!this.isSwampEncounter()) {
        this.hud?.showBanner(
          `Level ${stage} Power Spike: +${hpGain} Max HP · +${Math.round(gainedTiers * (this.gameData.stages.player.milestoneDamageBonusPct ?? 0.15) * 100)}% Damage!`,
          'weapon',
        );
      }
    }

    // Final Swamp stage revives all 7 fallen bosses simultaneously
    if (this.isSwampEncounter()) {
      this.spawnSwampRevivedBosses();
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
      this.quaterniusRegistry,
      this.villagerSpawnIndex,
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
    if (this.isSwampEncounter()) {
      this.spawnSwampRevivedBosses();
      return;
    }
    const pPos = this.playerController.getPosition();
    const spawnPt = this.pickDistantPoint(pPos, 16);

    const stageToBossId: Record<number, string> = {
      5: 'iron_golem',
      10: 'butcher',
      15: 'harvest_golem',
      20: 'bandit_chief',
      25: 'yeti',
      30: 'frost_golem',
      35: 'warlord',
    };
    const bossId = stageToBossId[stage] ?? 'iron_golem';
    const created = this.createBossById(bossId, spawnPt);
    if (!created) {
      return;
    }
    this.activeBosses.push(created);
    this.focusedBossId = created.id;
    this.bossSpawnedThisStage = true;
    this.sound.play('boss_spawn');
    this.cameraRig?.addShake(0.35);
    this.hud?.showBanner(`Boss Approaching: ${created.name}!`, 'boss');
  }

  private clearBoss(): void {
    for (const b of this.activeBosses) {
      this.scene?.remove(b.visual.root);
      b.visual.dispose();
      b.controller.dispose();
    }
    this.activeBosses = [];
    this.focusedBossId = null;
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
    // Opening chests also refills Q Throwing Hatchets & tops up AR rounds if unlocked
    const itemMods = this.itemInventory.getModifiers(this.gameData.items);
    if (this.throwableUnlocked) {
      const throwCfg = this.gameData.weapons.throwable;
      const addedThrow = this.weaponLoadout.addThrowableAmmo(
        throwCfg.chestRefillAmount,
        throwCfg.baseMaxAmmo,
        itemMods.ammoCapacityMultiplier,
      );
      if (addedThrow.added > 0) {
        const pPos = this.playerController.getPosition();
        this.damageNumbers?.spawn(
          { x: pPos.x, y: pPos.y + 2.65, z: pPos.z },
          `+${addedThrow.added} Hatchets`,
          'ammo',
        );
      }
    }
    if (this.weaponProgression.getUnlockedIds().includes('ar')) {
      const arEntry = this.weaponEntries.get('ar');
      if (arEntry && arEntry.ammoDrop) {
        const arAdd = this.weaponLoadout.addAmmo(
          arEntry.ammoDrop,
          arEntry.ammoDropAmount ?? 24,
          this.gameData.weapons.weapons,
          itemMods.ammoCapacityMultiplier,
          this.weaponProgression.getActiveWeaponId(),
        );
        if (arAdd.added > 0) {
          const pPos = this.playerController.getPosition();
          this.damageNumbers?.spawn(
            { x: pPos.x, y: pPos.y + 2.9, z: pPos.z },
            `+${arAdd.added} Rifle rounds`,
            'ammo',
          );
        }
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
    if (this.isSwampEncounter()) {
      if (this.swampBossesTotal > 0 && this.bossDefeatedThisStage && this.getAliveBossCount() === 0) {
        this.triggerVictory();
      }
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
    this.memes.onVictory(false);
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
    this.music.setMode('none');
    this.memes.onVictory(true);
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
    this.memes.setEnabled(next.sound);
    this.memes.setVolume(next.volume);
    this.music.setEnabled(next.sound);
    this.music.setVolume(next.volume);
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

  private applyResolutionPreset(next: ResolutionPreset): void {
    this.resolutionPreset = saveResolutionPreset(next);
    if (this.effects) {
      this.effects.setRenderScale(1.0);
    }
    this.slowFrameStreak = 0;
    this.fastFrameStreak = 0;
    this.handleResize();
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
          : mood === 'swamp'
            ? [
                [-12, 3.2, -12],
                [12, 3.2, -12],
                [-12, 3.2, 12],
                [12, 3.2, 12],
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
    this.effects?.setMenuVignette(0.0);
    this.effects?.resetMotionHistory();
    this.restart('playing');
    this.mode = 'playing';
    this.syncTelemetry();
  }

  private openPauseMenu(): void {
    if (this.mode !== 'playing') {
      return;
    }
    this.mode = 'paused';
    this.memes.setPaused(true);
    this.music.setPaused(true);
    this.input?.releasePointerLock();
    this.touchControls?.resetAllTouches();
    this.pauseOverlay?.show(
      'pause',
      this.settings,
      this.graphicsSettings,
      this.resolutionPreset,
    );
    this.syncTelemetry();
  }

  private resumeFromPause(): void {
    if (this.mode !== 'paused') {
      return;
    }
    this.pauseOverlay?.hide();
    this.mode = 'playing';
    this.memes.setPaused(false);
    this.music.setPaused(false);
    this.lastTimestamp = performance.now();
    this.syncTelemetry();
  }

  private returnToMainMenu(): void {
    this.pauseOverlay?.hide();
    this.deathOverlay?.hide();
    this.victoryOverlay?.hide();
    this.memes.stopAll();
    this.input?.releasePointerLock();
    this.restart('menu');
    this.mode = 'menu';
    this.mainMenuOverlay?.show(this.savedProgress);
    this.syncTelemetry();
  }

  private getStageGateHint(): string | null {
    if (!this.xpTracker || !this.waveManager || !this.chestManager) {
      return null;
    }
    if (this.isSwampEncounter()) {
      const alive = this.getAliveBossCount();
      if (alive > 0) {
        return `Swamp · ${alive} / ${this.swampBossesTotal} Bosses Left`;
      }
      return 'Swamp Cleared!';
    }
    const stage = this.xpTracker.getSnapshot().stage;
    const unopenedWave = this.chestManager.getUnopenedCount('wave');
    const unopenedBoss = this.chestManager.getUnopenedCount('boss');

    if (this.isBossStage(stage)) {
      const primary = this.getPrimaryActiveBoss();
      if (primary) {
        return `Defeat ${primary.name}!`;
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
    const compactAmmoName =
      activeWeapon.ammoDrop === 'rifle_rounds'
        ? 'RDS'
        : activeWeapon.ammoDrop === 'arrows'
          ? 'ARW'
          : activeWeapon.ammoDrop !== null
            ? AMMO_DISPLAY_NAMES[activeWeapon.ammoDrop]
            : '';
    const ammoLabel =
      activeWeapon.ammoDrop === null || curAmmo === null
        ? '∞'
        : `${curAmmo} / ${maxAmmo} ${compactAmmoName}`;
    const ammoLow = curAmmo !== null && maxAmmo > 0 && curAmmo <= Math.ceil(maxAmmo * 0.25);

    const nearestChest = this.chestManager?.findNearestInteractable(
      this.playerController.getPosition(),
      this.gameData.stages.chests.interactRadius,
    ) ?? null;
    const primaryBoss = this.getPrimaryActiveBoss();
    const aliveBossCount = this.getAliveBossCount();
    const bossInfo = primaryBoss
      ? {
          name: primaryBoss.name,
          hp: primaryBoss.controller.getHp(),
          maxHp: primaryBoss.controller.getMaxHp(),
          phase:
            primaryBoss.kind === 'dynamic' && primaryBoss.controller.bossId === 'warlord'
              ? primaryBoss.controller.getPhase()
              : undefined,
          remainingCount: this.swampBossesTotal > 1 ? aliveBossCount : undefined,
          totalCount: this.swampBossesTotal > 1 ? this.swampBossesTotal : undefined,
        }
      : null;
    const mapRange = this.getActiveMapConfig(this.xpTracker.getSnapshot().stage);

    const interactPrompt = this.formatInteractPrompt(nearestChest);
    const unlockedIds = this.weaponProgression.getUnlockedIds();
    const curHp = this.playerController.getHp();
    const maxHp = this.playerController.getMaxHp();
    const medkitCharges = this.itemInventory.getMedkitCharges();
    const dashProgress = this.playerController.getDashCooldownProgress();
    const throwCfg = this.gameData.weapons.throwable;
    const throwMax = this.weaponLoadout.getThrowableMaxAmmo(
      throwCfg.baseMaxAmmo,
      itemMods.ammoCapacityMultiplier,
    );
    const throwCharges = this.weaponLoadout.getThrowableAmmo();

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
      throwableUnlocked: this.throwableUnlocked,
      throwableCharges: throwCharges,
      throwableMax: throwMax,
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
      throwableUnlocked: this.throwableUnlocked,
      throwableCharges: throwCharges,
      lowHp: maxHp > 0 && curHp / maxHp < 0.4,
      dashCooldownProgress: dashProgress,
      interactPrompt,
    });
  }

  private restart(targetMode: 'playing' | 'menu' = 'playing'): void {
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
    this.mode = targetMode;
    this.elapsedSeconds = 0;
    this.comboCount = 0;
    this.comboTimer = 0;
    this.hitStopRemaining = 0;
    this.memes.setPaused(false);
    this.memes.stopAll();
    this.music.setPaused(false);
    this.music.setCoffinDuck(0, true);
    this.music.setMode(targetMode === 'menu' ? 'menu' : 'gameplay');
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
    this.throwableUnlocked = false;
    this.throwableCooldown = 0;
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
    const throwCfg = this.gameData.weapons.throwable;
    if (startStage >= throwCfg.unlockStage) {
      this.throwableUnlocked = true;
      this.weaponLoadout.refillThrowable(throwCfg.baseMaxAmmo, 1);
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
          color: 0x568c36,
          roughness: 0.95,
          metalness: 0.0,
          flatShading: true,
        }),
      ),
    );
    apronMesh.position.set(0, -0.45, 0);
    apronMesh.receiveShadow = true;
    scene.add(apronMesh);

    // 1. Rich sunlit meadow grass, warm cobblestone mortar bed & limestone sidewalks
    const grassPbr = createPbrTextureSet('urban_grass', 22, 22);
    const cobblePbr = createPbrTextureSet('cobble', 18, 18);
    const pavementPbr = createPbrTextureSet('pavement', 14, 14);
    const terracePbr = createPbrTextureSet('grass', 3, 3);
    for (const set of [grassPbr, cobblePbr, pavementPbr, terracePbr]) {
      if (set) {
        this.urbanPbrSets.push(set);
      }
    }
    const urbanGrassTex = grassPbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('urban_grass', 22, 22));
    const urbanCobbleTex = cobblePbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('cobble', 18, 18));
    const urbanPavementTex = pavementPbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('pavement', 14, 14));
    const urbanTerraceGrassTex = terracePbr?.map ?? this.trackTexture(createStylizedSurfaceTexture('grass', 3, 3));

    const groundMesh = new THREE.Mesh(
      this.trackGeometry(new THREE.BoxGeometry(width, 1, depth)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: urbanGrassTex ? 0xffffff : palette.groundColor,
          map: urbanGrassTex,
          aoMap: grassPbr?.aoMap,
          aoMapIntensity: 0.25,
          bumpMap: grassPbr?.bumpMap,
          bumpScale: 0.018,
          roughness: 0.96,
          metalness: 0.0,
          envMapIntensity: 0.14,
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

    // 2. Warm sunlit European limestone sidewalks & cobblestone mortar bed (matching menu backdrop)
    const pavementMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: urbanPavementTex ? 0xf6f1e8 : palette.pavementColor,
        map: urbanPavementTex,
        aoMap: pavementPbr?.aoMap,
        aoMapIntensity: 0.28,
        bumpMap: pavementPbr?.bumpMap,
        bumpScale: 0.018,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.14,
      }),
    );
    const roadMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: urbanCobbleTex ? 0xeae4da : palette.roadColor,
        map: urbanCobbleTex,
        aoMap: cobblePbr?.aoMap,
        aoMapIntensity: 0.42,
        bumpMap: cobblePbr?.bumpMap,
        bumpScale: 0.025,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.14,
      }),
    );

    // Raised beveled stone curb material framing every cobblestone boulevard
    const curbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xc2b9ab,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.14,
        flatShading: true,
      }),
    );

    // Single hero planar reflection pool tucked in the SE plaza courtyard off the main street
    const plazaPoolGeo = this.trackGeometry(new THREE.CircleGeometry(4.2, 32));
    const plazaPool = createPlanarReflectionSurface({
      geometry: plazaPoolGeo,
      colorHex: 0xbdd8ec,
      waterTintHex: 0x1e4054,
      mood: 'urban',
      distortionScale: 0.01,
      fresnelPower: 2.5,
      textureSize: 256,
      maxDistance: 46,
      name: 'urban-plaza-reflector',
    });
    plazaPool.mesh.position.set(24.5, 0.06, 24.5);
    plazaPool.setEnabled(this.graphicsSettings.planarReflections);
    scene.add(plazaPool.mesh);
    this.urbanReflectors.push(plazaPool);

    const plazaRimGeo = this.trackGeometry(new THREE.RingGeometry(4.15, 4.65, 32));
    plazaRimGeo.rotateX(-Math.PI / 2);
    const plazaRimMesh = new THREE.Mesh(plazaRimGeo, curbMat);
    plazaRimMesh.position.set(24.5, 0.068, 24.5);
    plazaRimMesh.receiveShadow = true;
    plazaRimMesh.name = 'urban-plaza-rim';
    scene.add(plazaRimMesh);

    const addFlatSlab = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      name?: string,
      castShadow = false,
    ): void => {
      const mesh = new THREE.Mesh(this.trackGeometry(new THREE.BoxGeometry(w, h, d)), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      if (name) {
        mesh.name = name;
      }
      scene.add(mesh);
    };

    // Raised warm limestone sidewalks flanking the cobblestone boulevards (top y = 0.056m)
    const swH = 0.056;
    const swY = swH / 2;
    const nsSwSegments: ReadonlyArray<[number, number]> = [
      [-51.25, 16.5],
      [-20.25, 33.5],
      [20.25, 33.5],
      [51.25, 16.5],
    ];
    for (const sx of [-4.7, 4.7]) {
      for (const [cz, len] of nsSwSegments) {
        addFlatSlab(
          sx,
          swY,
          cz,
          2.4,
          swH,
          len,
          pavementMat,
          sx < 0 && cz === -20.25 ? 'urban-pavement-ns' : undefined,
        );
      }
    }
    const ewSwSegments: ReadonlyArray<[number, number]> = [
      [-51.25, 16.5],
      [-21.45, 31.1],
      [21.45, 31.1],
      [51.25, 16.5],
    ];
    for (const sz of [-4.7, 4.7]) {
      for (const [cx, len] of ewSwSegments) {
        addFlatSlab(
          cx,
          swY,
          sz,
          len,
          swH,
          2.4,
          pavementMat,
          sz < 0 && cx === -21.45 ? 'urban-pavement-ew' : undefined,
        );
      }
    }

    // Outer ring road raised sidewalks (width 2.0 flanking 6.0 ring roads at ±40)
    for (const rz of [-44.0, 44.0]) {
      addFlatSlab(-24.25, swY, rz, 41.5, swH, 2.0, pavementMat);
      addFlatSlab(24.25, swY, rz, 41.5, swH, 2.0, pavementMat);
    }
    for (const rz of [-36.0, 36.0]) {
      addFlatSlab(-21.45, swY, rz, 31.1, swH, 2.0, pavementMat);
      addFlatSlab(21.45, swY, rz, 31.1, swH, 2.0, pavementMat);
    }
    for (const rx of [-44.0, 44.0]) {
      addFlatSlab(rx, swY, -23.25, 2.0, swH, 39.5, pavementMat);
      addFlatSlab(rx, swY, 23.25, 2.0, swH, 39.5, pavementMat);
    }
    for (const rx of [-36.0, 36.0]) {
      addFlatSlab(rx, swY, -20.45, 2.0, swH, 29.1, pavementMat);
      addFlatSlab(rx, swY, 20.45, 2.0, swH, 29.1, pavementMat);
    }

    // Crisp 3D beveled stone curbstones lining both sides of the main cobblestone boulevards (batched 16 -> 1)
    const curbRailH = 0.074;
    const curbRailY = curbRailH / 2;
    const curbUnitGeo = this.trackGeometry(new THREE.BoxGeometry(1, 1, 1));
    const curbRailSpots: InstancedPlacement[] = [];
    for (const sx of [-3.64, 3.64]) {
      for (const [cz, len] of nsSwSegments) {
        curbRailSpots.push({ x: sx, y: curbRailY, z: cz, scaleX: 0.28, scaleY: curbRailH, scaleZ: len });
      }
    }
    for (const sz of [-3.64, 3.64]) {
      for (const [cx, len] of ewSwSegments) {
        curbRailSpots.push({ x: cx, y: curbRailY, z: sz, scaleX: len, scaleY: curbRailH, scaleZ: 0.28 });
      }
    }
    scene.add(
      buildInstancedMesh(curbUnitGeo, curbMat, curbRailSpots, {
        castShadow: true,
        receiveShadow: true,
        name: 'urban-curbstones',
      }),
    );

    // Market square, fountain plaza & NW park garden paved bases
    addFlatSlab(24.5, 0.012, -24.5, 16.5, 0.024, 16.5, pavementMat);
    addFlatSlab(24.5, 0.012, 24.5, 17.0, 0.024, 17.0, pavementMat);
    addFlatSlab(-24.5, 0.012, -24.5, 16.0, 0.024, 3.2, pavementMat);
    addFlatSlab(-24.5, 0.012, -24.5, 3.2, 0.024, 16.0, pavementMat);

    // 3. Cobblestone mortar bed under all streets (top y = 0.022m)
    addFlatSlab(0, 0.011, 0, 7.0, 0.022, depth - 0.2, roadMat, 'urban-road-ns');
    addFlatSlab(0, 0.0115, 0, width - 0.2, 0.022, 7.0, roadMat, 'urban-road-ew');
    addFlatSlab(0, 0.01, -40, 86.0, 0.02, 6.0, roadMat);
    addFlatSlab(0, 0.01, 40, 86.0, 0.02, 6.0, roadMat);
    addFlatSlab(-40, 0.01, 0, 6.0, 0.02, 86.0, roadMat);
    addFlatSlab(40, 0.01, 0, 6.0, 0.02, 86.0, roadMat);

    // 4. Real 3D Quaternius modular cobblestone road tiles (InstancedMesh — matching menu backdrop)
    if (this.quaterniusRegistry) {
      const straightTiles: TileGridPlacement[] = [];
      const squareTiles: TileGridPlacement[] = [];
      const stoneTints = [0xffffff, 0xf5f2eb, 0xeee9e0, 0xfaf8f3];
      let tileCounter = 0;
      const nextTint = (): number => stoneTints[tileCounter++ % stoneTints.length];

      const pushRun = (
        axis: 'ns' | 'ew',
        fixedCoord: number,
        start: number,
        end: number,
        roadW: number,
        count: number,
      ): void => {
        const segLen = (end - start) / count;
        const halfCol = roadW * 0.25;
        const colW = roadW * 0.5;
        for (let i = 0; i < count; i += 1) {
          const mid = start + (i + 0.5) * segLen;
          for (const side of [-1, 1]) {
            const flip = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? 0 : Math.PI;
            if (axis === 'ns') {
              straightTiles.push({
                x: fixedCoord + side * halfCol,
                y: 0.018,
                z: mid,
                width: colW,
                depth: segLen,
                height: 0.018,
                rotY: flip,
                colorTint: nextTint(),
              });
            } else {
              straightTiles.push({
                x: mid,
                y: 0.018,
                z: fixedCoord + side * halfCol,
                width: colW,
                depth: segLen,
                height: 0.018,
                rotY: Math.PI / 2 + flip,
                colorTint: nextTint(),
              });
            }
          }
        }
      };

      // Central NS & EW cobblestone boulevards (width 7.0m)
      pushRun('ns', 0, -59.5, -43.0, 7.0, 3);
      pushRun('ns', 0, -37.0, -3.5, 7.0, 5);
      pushRun('ns', 0, 3.5, 37.0, 7.0, 5);
      pushRun('ns', 0, 43.0, 59.5, 7.0, 3);

      pushRun('ew', 0, -59.5, -43.0, 7.0, 3);
      pushRun('ew', 0, -37.0, -3.5, 7.0, 5);
      pushRun('ew', 0, 3.5, 37.0, 7.0, 5);
      pushRun('ew', 0, 43.0, 59.5, 7.0, 3);

      // Outer ring cobblestone roads (width 6.0m at ±40)
      for (const r of [-40, 40]) {
        pushRun('ew', r, -37.0, -3.5, 6.0, 5);
        pushRun('ew', r, 3.5, 37.0, 6.0, 5);
        pushRun('ns', r, -37.0, -3.5, 6.0, 5);
        pushRun('ns', r, 3.5, 37.0, 6.0, 5);
      }

      // 9 cobblestone street intersections (2x2 square tiles each)
      const junctionSpecs: ReadonlyArray<[number, number, number, number]> = [
        [0, 0, 7.0, 7.0],
        [0, -40, 7.0, 6.0],
        [0, 40, 7.0, 6.0],
        [-40, 0, 6.0, 7.0],
        [40, 0, 6.0, 7.0],
        [-40, -40, 6.0, 6.0],
        [40, -40, 6.0, 6.0],
        [-40, 40, 6.0, 6.0],
        [40, 40, 6.0, 6.0],
      ];
      for (const [jx, jz, jw, jd] of junctionSpecs) {
        for (const sx of [-0.25, 0.25]) {
          for (const sz of [-0.25, 0.25]) {
            squareTiles.push({
              x: jx + sx * jw,
              y: 0.018,
              z: jz + sz * jd,
              width: jw * 0.5,
              depth: jd * 0.5,
              height: 0.018,
              rotY: ((tileCounter % 4) * Math.PI) / 2,
              colorTint: nextTint(),
            });
          }
        }
      }

      // Cobblestone pavers across Market Square, Fountain Plaza & Park garden paths
      for (const [pcx, pcz] of [[24.5, -24.5], [24.5, 24.5]]) {
        for (let gx = 0; gx < 4; gx += 1) {
          for (let gz = 0; gz < 4; gz += 1) {
            squareTiles.push({
              x: pcx - 6.0 + gx * 4.0,
              y: 0.022,
              z: pcz - 6.0 + gz * 4.0,
              width: 3.96,
              depth: 3.96,
              height: 0.016,
              rotY: ((gx + gz) % 4) * (Math.PI / 2),
              colorTint: nextTint(),
            });
          }
        }
      }
      for (let i = 0; i < 5; i += 1) {
        const off = -6.4 + i * 3.2;
        squareTiles.push({
          x: -24.5 + off,
          y: 0.022,
          z: -24.5,
          width: 3.16,
          depth: 3.16,
          height: 0.016,
          rotY: (i % 4) * (Math.PI / 2),
          colorTint: nextTint(),
        });
        if (i !== 2) {
          squareTiles.push({
            x: -24.5,
            y: 0.022,
            z: -24.5 + off,
            width: 3.16,
            depth: 3.16,
            height: 0.016,
            rotY: ((i + 1) % 4) * (Math.PI / 2),
            colorTint: nextTint(),
          });
        }
      }

      const cobbleOverrides = {
        Stone_Light: 0xd0c8ba,
        Stone_Dark: 0xb2aa9c,
      };
      const straightGrid = this.quaterniusRegistry.instantiateInstancedGrid(
        'q-path-straight',
        straightTiles,
        {
          name: 'urban-cobble-roads',
          castShadow: false,
          receiveShadow: true,
          materialColorOverrides: cobbleOverrides,
          roughness: 0.94,
          envMapIntensity: 0.14,
        },
      );
      if (straightGrid) {
        for (const m of straightGrid.materials) this.trackMaterial(m);
        scene.add(straightGrid.group);
      }

      const squareGrid = this.quaterniusRegistry.instantiateInstancedGrid(
        'q-path-square',
        squareTiles,
        {
          name: 'urban-cobble-intersections',
          castShadow: false,
          receiveShadow: true,
          materialColorOverrides: cobbleOverrides,
          roughness: 0.94,
          envMapIntensity: 0.14,
        },
      );
      if (squareGrid) {
        for (const m of squareGrid.materials) this.trackMaterial(m);
        scene.add(squareGrid.group);
      }
    }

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

    // Instantiate cohesive Quaternius CC0 urban buildings, trees & landmarks (with Kenney fallback)
    const streetGroup = new THREE.Group();
    streetGroup.name = 'urban-street-models';
    scene.add(streetGroup);

    const tempBox = new THREE.Box3();
    const tempSize = new THREE.Vector3();
    const tempCenter = new THREE.Vector3();

    const qBuildingsBySlot: Record<string, readonly QuaterniusModelId[]> = {
      'building-small-a': ['q-building-1-small', 'q-building-2-large'],
      'building-small-b': ['q-building-2-small', 'q-building-3-large'],
      'building-small-c': ['q-building-1-large', 'q-building-4'],
      'building-small-d': ['q-building-3-small', 'q-house-1'],
      'building-garage': ['q-house-2', 'q-building-4'],
    };
    const qTrees: readonly QuaterniusModelId[] = ['q-tree-1', 'q-tree-2', 'q-tree-3'];

    // Batch repeated Quaternius urban buildings & tree groves per spatial quadrant (NW/NE/SW/SE)
    // so both draw calls AND off-screen / out-of-shadow frustum culling stay optimal!
    const buildingBatches = new Map<string, { id: QuaterniusModelId; list: TileGridPlacement[] }>();
    const groveBatches = new Map<string, { id: QuaterniusModelId; list: UniformInstancedPlacement[] }>();
    const roadExtTiles: TileGridPlacement[] = [];
    const quadTag = (x: number, z: number): string => `${x >= 0 ? 'E' : 'W'}${z >= 0 ? 'S' : 'N'}`;
    const pushBuildingBatch = (id: QuaterniusModelId, p: TileGridPlacement): void => {
      const key = `${id}|${quadTag(p.x, p.z)}`;
      let bucket = buildingBatches.get(key);
      if (!bucket) {
        bucket = { id, list: [] };
        buildingBatches.set(key, bucket);
      }
      bucket.list.push(p);
    };
    const pushGroveBatch = (id: QuaterniusModelId, p: UniformInstancedPlacement): void => {
      const key = `${id}|${quadTag(p.x, p.z)}`;
      let bucket = groveBatches.get(key);
      if (!bucket) {
        bucket = { id, list: [] };
        groveBatches.set(key, bucket);
      }
      bucket.list.push(p);
    };

    for (let pIdx = 0; pIdx < layout.placements.length; pIdx += 1) {
      const placement = layout.placements[pIdx];
      const qReg = this.quaterniusRegistry;
      const rotY = (placement.rotationYDeg * Math.PI) / 180;
      const cosR = Math.cos(rotY);
      const sinR = Math.sin(rotY);

      if (qReg && placement.modelId in qBuildingsBySlot) {
        const pool = qBuildingsBySlot[placement.modelId];
        const qId = pool[pIdx % pool.length];
        const b = qReg.getBounds(qId);
        if (b) {
          const maxFoot = placement.scale * 0.94;
          const maxH = placement.scale * 1.48;
          const scale = Math.min(maxFoot / b.sizeX, maxFoot / b.sizeZ, maxH / b.sizeY);
          const w = b.sizeX * scale;
          const h = b.sizeY * scale;
          const d = b.sizeZ * scale;
          pushBuildingBatch(qId, {
            x: placement.position[0],
            y: placement.position[1],
            z: placement.position[2],
            width: w,
            height: h,
            depth: d,
            rotY,
          });
          if (placement.collider) {
            if (placement.collider.mode === 'mesh') {
              const worldW = Math.abs(cosR) * w + Math.abs(sinR) * d;
              const worldD = Math.abs(sinR) * w + Math.abs(cosR) * d;
              const inset = placement.collider.insetXZ ?? 0.5;
              physics.addStaticCuboid(
                {
                  x: Math.max(0.5, worldW / 2 - inset),
                  y: Math.max(0.5, h / 2),
                  z: Math.max(0.5, worldD / 2 - inset),
                },
                {
                  x: placement.position[0],
                  y: placement.position[1] + h / 2,
                  z: placement.position[2],
                },
              );
            } else {
              this.addPlacementCollider(physics, streetGroup, placement, tempBox, tempSize, tempCenter);
            }
          }
          continue;
        }
      } else if (
        qReg &&
        (placement.modelId === 'grass-trees' || placement.modelId === 'grass-trees-tall') &&
        qReg.has(qTrees[pIdx % qTrees.length])
      ) {
        const isTall = placement.modelId === 'grass-trees-tall';
        const px = placement.position[0];
        const py = placement.position[1];
        const pz = placement.position[2];
        pushGroveBatch(qTrees[pIdx % qTrees.length], {
          x: px,
          y: py,
          z: pz,
          targetHeight: isTall ? placement.scale * 1.25 : placement.scale * 0.98,
          rotY,
        });
        const sideId = qTrees[(pIdx + 1) % qTrees.length];
        if (qReg.has(sideId)) {
          const lx = 1.65;
          const lz = -1.15;
          pushGroveBatch(sideId, {
            x: px + lx * cosR + lz * sinR,
            y: py,
            z: pz - lx * sinR + lz * cosR,
            targetHeight: placement.scale * 0.72,
            rotY: rotY + 1.1,
          });
        }
        if (qReg.has('q-bush-1')) {
          const bx = -1.35;
          const bz = 1.05;
          pushGroveBatch('q-bush-1', {
            x: px + bx * cosR + bz * sinR,
            y: py,
            z: pz - bx * sinR + bz * cosR,
            targetHeight: 1.15,
            rotY,
          });
        }
        if (placement.collider) {
          this.addPlacementCollider(physics, streetGroup, placement, tempBox, tempSize, tempCenter);
        }
        continue;
      } else if (qReg && placement.modelId === 'road-straight-lightposts' && qReg.has('q-path-straight')) {
        const px = placement.position[0];
        const py = placement.position[1] + 0.015;
        const pz = placement.position[2];
        roadExtTiles.push(
          {
            x: px - 1.75 * cosR,
            y: py,
            z: pz + 1.75 * sinR,
            width: 3.5,
            depth: 8.5,
            height: 0.018,
            rotY,
            colorTint: 0xf4f1ea,
          },
          {
            x: px + 1.75 * cosR,
            y: py,
            z: pz - 1.75 * sinR,
            width: 3.5,
            depth: 8.5,
            height: 0.018,
            rotY: rotY + Math.PI,
            colorTint: 0xeee9e0,
          },
        );
        if (placement.collider) {
          this.addPlacementCollider(physics, streetGroup, placement, tempBox, tempSize, tempCenter);
        }
        continue;
      }

      let instance: THREE.Object3D | null = null;
      if (qReg && placement.modelId === 'pavement-fountain') {
        instance = qReg.instantiateStatic('q-well', { targetHeight: 3.1 });
      }

      if (instance) {
        instance.name = placement.id;
        instance.position.set(...placement.position);
        instance.rotation.y = rotY;
      } else {
        instance = registry.instantiate(placement.modelId);
        instance.name = placement.id;
        instance.position.set(...placement.position);
        instance.rotation.y = rotY;
        instance.scale.setScalar(placement.scale);
      }

      streetGroup.add(instance);

      if (placement.collider) {
        this.addPlacementCollider(physics, instance, placement, tempBox, tempSize, tempCenter);
      }
    }

    if (this.quaterniusRegistry) {
      for (const [key, bucket] of buildingBatches) {
        const res = this.quaterniusRegistry.instantiateInstancedGrid(bucket.id, bucket.list, {
          name: `urban-${key}`,
          castShadow: true,
          receiveShadow: true,
          roughness: 0.92,
          envMapIntensity: 0.16,
          flatShading: false,
        });
        if (res) {
          for (const m of res.materials) this.trackMaterial(m);
          streetGroup.add(res.group);
        }
      }
      for (const [key, bucket] of groveBatches) {
        const res = this.quaterniusRegistry.instantiateInstancedUniform(bucket.id, bucket.list, {
          name: `urban-grove-${key}`,
          castShadow: true,
          receiveShadow: true,
          roughness: 0.92,
          envMapIntensity: 0.16,
          flatShading: false,
        });
        if (res) {
          for (const m of res.materials) this.trackMaterial(m);
          streetGroup.add(res.group);
        }
      }
      if (roadExtTiles.length > 0) {
        const ext = this.quaterniusRegistry.instantiateInstancedGrid(
          'q-path-straight',
          roadExtTiles,
          {
            name: 'urban-road-extensions',
            castShadow: false,
            receiveShadow: true,
            materialColorOverrides: { Stone_Light: 0xd0c8ba, Stone_Dark: 0xb2aa9c },
            roughness: 0.94,
            envMapIntensity: 0.14,
          },
        );
        if (ext) {
          for (const m of ext.materials) this.trackMaterial(m);
          streetGroup.add(ext.group);
        }
      }
    }

    // Matte carved stone finial above the SE plaza fountain
    const finialOrb = new THREE.Mesh(
      this.trackGeometry(new THREE.IcosahedronGeometry(0.75, 1)),
      this.trackMaterial(
        new THREE.MeshStandardMaterial({
          color: 0xbec5ce,
          metalness: 0.14,
          roughness: 0.84,
          envMapIntensity: 0.25,
          flatShading: true,
        }),
      ),
    );
    finialOrb.position.set(24.5, 3.85, 24.5);
    finialOrb.userData.dynamicTransform = true;
    finialOrb.castShadow = true;
    finialOrb.name = 'metal-reflection-probe';
    scene.add(finialOrb);
    this.finialOrbMesh = finialOrb;

    // Lush alpine mountain ranges, rolling green foothills, dense forests & hilltop villages/windmills
    this.urbanVista = addLowPolyHorizonVista(
      scene,
      'urban',
      bounds,
      (g) => this.trackGeometry(g),
      (m) => this.trackMaterial(m),
      this.quaterniusRegistry,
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

    // Styled low-poly street furniture batched via InstancedMesh when Quaternius models are loaded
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
    const qRegFurn = this.quaterniusRegistry;
    const furnUniformBatches = new Map<QuaterniusModelId, UniformInstancedPlacement[]>();
    const furnTileBatches = new Map<QuaterniusModelId, TileGridPlacement[]>();
    const planterRimsByColor = new Map<string, InstancedPlacement[]>();
    const pushFurnUniform = (id: QuaterniusModelId, p: UniformInstancedPlacement): void => {
      let arr = furnUniformBatches.get(id);
      if (!arr) {
        arr = [];
        furnUniformBatches.set(id, arr);
      }
      arr.push(p);
    };
    const pushFurnTile = (id: QuaterniusModelId, p: TileGridPlacement): void => {
      let arr = furnTileBatches.get(id);
      if (!arr) {
        arr = [];
        furnTileBatches.set(id, arr);
      }
      arr.push(p);
    };

    for (let fIdx = 0; fIdx < layout.streetFurniture.length; fIdx += 1) {
      const item = layout.streetFurniture[fIdx];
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

      if (item.collider) {
        physics.addStaticCuboid(
          { x: w / 2, y: h / 2, z: d / 2 },
          { x: fx, y: h / 2, z: fz },
        );
      }

      // Fast instanced path for Quaternius street furniture
      if (qRegFurn) {
        if (item.id.includes('bench')) {
          const benchId: QuaterniusModelId = fIdx % 2 === 0 ? 'q-bench-1' : 'q-bench-2';
          if (qRegFurn.has(benchId)) {
            pushFurnUniform(benchId, {
              x: fx,
              y: 0,
              z: fz,
              targetHeight: Math.max(0.85, h * 1.45),
              rotY: d > w ? Math.PI / 2 : 0,
            });
            continue;
          }
        } else if (item.id.includes('planter') && qRegFurn.has('q-bush-1')) {
          let rims = planterRimsByColor.get(item.color);
          if (!rims) {
            rims = [];
            planterRimsByColor.set(item.color, rims);
          }
          rims.push({ x: fx, y: h * 0.26, z: fz, scaleX: w, scaleY: h * 0.52, scaleZ: d });
          pushFurnUniform('q-bush-1', {
            x: fx,
            y: h * 0.4,
            z: fz,
            targetHeight: Math.max(1.05, h * 1.4),
          });
          continue;
        } else if (item.id.includes('barricade')) {
          const fb = qRegFurn.getBounds('q-fence');
          if (fb) {
            const maxSpan = Math.max(w, d);
            const sc = Math.min(maxSpan / fb.sizeX, maxSpan / fb.sizeZ, 1.35 / fb.sizeY);
            pushFurnTile('q-fence', {
              x: fx,
              y: 0,
              z: fz,
              width: fb.sizeX * sc,
              height: fb.sizeY * sc,
              depth: fb.sizeZ * sc,
              rotY: d > w ? Math.PI / 2 : 0,
            });
            continue;
          }
        } else {
          const qPropId: QuaterniusModelId =
            fIdx % 3 === 0 ? 'q-crate' : fIdx % 3 === 1 ? 'q-barrel' : 'q-bags';
          if (qRegFurn.has(qPropId)) {
            pushFurnUniform(qPropId, {
              x: fx,
              y: 0,
              z: fz,
              targetHeight: Math.max(0.85, h),
            });
            continue;
          }
        }
      }

      const fg = new THREE.Group();
      fg.position.set(fx, 0, fz);
      fg.name = item.id;
      if (item.id.includes('bench')) {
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
      } else if (item.id.includes('barricade')) {
        const body = new THREE.Mesh(
          this.trackGeometry(new THREE.BoxGeometry(w, h, d)),
          mat,
        );
        body.position.y = h * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        fg.add(body);
      } else {
        const body = new THREE.Mesh(
          this.trackGeometry(
            toFlatFaceted(
              new THREE.CylinderGeometry(Math.min(w, d) * 0.52, Math.min(w, d) * 0.56, h, 6),
            ),
          ),
          mat,
        );
        body.scale.set((w / Math.min(w, d)) * 0.92, 1, (d / Math.min(w, d)) * 0.92);
        body.position.y = h * 0.5;
        body.castShadow = true;
        body.receiveShadow = true;
        const band = new THREE.Mesh(
          this.trackGeometry(
            toFlatFaceted(
              new THREE.CylinderGeometry(Math.min(w, d) * 0.55, Math.min(w, d) * 0.55, h * 0.16, 6),
            ),
          ),
          furnitureTrimMat,
        );
        band.scale.copy(body.scale);
        band.position.y = h * 0.74;
        fg.add(body, band);
      }
      scene.add(fg);
    }

    if (planterRimsByColor.size > 0) {
      const unitRimGeo = this.trackGeometry(new THREE.BoxGeometry(1, 1, 1));
      for (const [colorKey, rims] of planterRimsByColor) {
        const rimMat = furnitureMatCache.get(colorKey);
        if (rimMat) {
          scene.add(
            buildInstancedMesh(unitRimGeo, rimMat, rims, {
              castShadow: true,
              receiveShadow: true,
              name: `urban-furn-planters-${colorKey}`,
            }),
          );
        }
      }
    }
    if (qRegFurn) {
      for (const [qId, list] of furnUniformBatches) {
        const res = qRegFurn.instantiateInstancedUniform(qId, list, {
          name: `urban-furn-${qId}`,
          castShadow: true,
          receiveShadow: true,
          roughness: 0.92,
          envMapIntensity: 0.16,
          flatShading: false,
        });
        if (res) {
          for (const m of res.materials) this.trackMaterial(m);
          scene.add(res.group);
        }
      }
      for (const [qId, list] of furnTileBatches) {
        const res = qRegFurn.instantiateInstancedGrid(qId, list, {
          name: `urban-furn-${qId}`,
          castShadow: true,
          receiveShadow: true,
          roughness: 0.92,
          envMapIntensity: 0.16,
          flatShading: false,
        });
        if (res) {
          for (const m of res.materials) this.trackMaterial(m);
          scene.add(res.group);
        }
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
    const qReg = this.quaterniusRegistry;
    const qGazebo = qReg?.instantiateStatic('q-gazebo', { targetHeight: 4.9 });
    if (qGazebo) {
      qGazebo.position.set(x, 0.03, z);
      scene.add(qGazebo);
      physics.addStaticCuboid({ x: 2.5, y: 0.21, z: 2.5 }, { x, y: 0.21, z });
      for (const sx of [-1.85, 1.85]) {
        for (const sz of [-1.85, 1.85]) {
          physics.addStaticCuboid({ x: 0.14, y: 1.4, z: 0.14 }, { x: x + sx, y: 1.82, z: z + sz });
        }
      }
      return;
    }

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

    const lanternMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xf4efe2,
        emissive: 0xffe8b8,
        emissiveIntensity: 0.15,
        roughness: 0.88,
        flatShading: true,
      }),
    );
    const lantern = new THREE.Mesh(
      this.trackGeometry(new THREE.OctahedronGeometry(0.26, 0)),
      lanternMat,
    );
    lantern.position.y = 2.95;
    group.add(lantern);

    scene.add(group);
  }

  private addUrbanParkNature(scene: THREE.Scene): void {
    // Lush park grass tufts, Quaternius wildflowers, mossy boulders & trees in NW Park (Instanced)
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
      if (Math.abs(gx + 24.5) < 2.2 || Math.abs(gz + 24.5) < 2.2) continue;
      if (Math.hypot(gx + 24.5, gz + 24.5) < 4.4) continue;
      const sc = 0.78 + (seed % 4) * 0.14;
      grassSpots.push({ x: gx, y: 0, z: gz, rotY: seed * 0.6, scaleX: sc, scaleY: sc, scaleZ: sc });
    }
    scene.add(buildInstancedMesh(grassGeo, grassMat, grassSpots, { name: 'urban-park-grass' }));

    const qReg = this.quaterniusRegistry;
    if (qReg) {
      const parkFlowers: UniformInstancedPlacement[] = [];
      for (let i = 0; i < 42; i += 1) {
        const seed = (i * 67 + 11) % 997;
        const fx = -34 + ((seed * 29) % 20);
        const fz = -34 + ((seed * 53 + i * 17) % 20);
        if (Math.abs(fx + 24.5) < 2.3 || Math.abs(fz + 24.5) < 2.3) continue;
        if (Math.hypot(fx + 24.5, fz + 24.5) < 4.5) continue;
        parkFlowers.push({ x: fx, y: 0, z: fz, targetHeight: 0.45 + (seed % 3) * 0.08, rotY: seed * 0.8 });
      }
      const flRes = qReg.instantiateInstancedUniform('q-flowers', parkFlowers, {
        name: 'urban-park-q-flowers',
        receiveShadow: true,
      });
      if (flRes) {
        for (const m of flRes.materials) this.trackMaterial(m);
        scene.add(flRes.group);
      }

      const parkRocks1: UniformInstancedPlacement[] = [
        { x: -31.5, y: 0, z: -18.5, targetHeight: 1.15, rotY: 0.5 },
        { x: -31.8, y: 0, z: -30.5, targetHeight: 1.0, rotY: 2.1 },
      ];
      const parkRocks2: UniformInstancedPlacement[] = [
        { x: -18.2, y: 0, z: -31.2, targetHeight: 1.05, rotY: 1.4 },
        { x: -18.6, y: 0, z: -18.8, targetHeight: 0.95, rotY: 0.9 },
      ];
      for (const [id, list] of [['q-rock-moss-1', parkRocks1], ['q-rock-moss-2', parkRocks2]] as const) {
        const rr = qReg.instantiateInstancedUniform(id, list, {
          castShadow: true,
          receiveShadow: true,
        });
        if (rr) {
          for (const m of rr.materials) this.trackMaterial(m);
          scene.add(rr.group);
        }
      }

      const parkTreeSpecs: ReadonlyArray<{ id: QuaterniusModelId; x: number; z: number; h: number; rot: number }> = [
        { id: 'q-tree-common-1', x: -32.5, z: -17.0, h: 6.4, rot: 0.3 },
        { id: 'q-tree-autumn-1', x: -17.2, z: -32.2, h: 6.2, rot: 1.4 },
        { id: 'q-tree-birch-1', x: -32.4, z: -32.2, h: 6.6, rot: 2.5 },
        { id: 'q-tree-common-2', x: -17.2, z: -17.4, h: 5.9, rot: 3.7 },
      ];
      for (const pt of parkTreeSpecs) {
        const treeObj = qReg.instantiateStatic(pt.id, { targetHeight: pt.h });
        if (treeObj) {
          treeObj.position.set(pt.x, 0, pt.z);
          treeObj.rotation.y = pt.rot;
          scene.add(treeObj);
        }
      }
      return;
    }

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
    const ironMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.78, metalness: 0.25, flatShading: true }),
    );
    const stonePlanterMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xc4bcb0, roughness: 0.92, metalness: 0.0, flatShading: true }),
    );
    const soilMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x5c4a38, roughness: 0.96, metalness: 0.0, flatShading: true }),
    );
    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x7c5332, roughness: 0.88, flatShading: true }),
    );
    const leafMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x4b8a3a, roughness: 0.9, flatShading: true }),
    );
    const flowerA = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xe66a78, roughness: 0.86, flatShading: true }),
    );
    const flowerB = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xf2c249, roughness: 0.86, flatShading: true }),
    );
    const umbrellaA = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xc84b3c, roughness: 0.88, flatShading: true }),
    );
    const umbrellaB = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3a7a78, roughness: 0.88, flatShading: true }),
    );
    const tableMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0xe8dfd0, roughness: 0.84, flatShading: true }),
    );

    const qReg = this.quaterniusRegistry;

    // Sidewalk wooden flower planters with blooms (Quaternius flowers when loaded)
    const pBaseGeo = this.trackGeometry(new THREE.BoxGeometry(1.5, 0.56, 0.78));
    const planterSpots: Array<[number, number, number]> = [
      [-5.2, -17.5, Math.PI / 2],
      [5.2, 13.5, Math.PI / 2],
      [-13.5, 5.2, 0],
      [13.5, -5.2, 0],
      [20.5, 19.5, 0],
      [28.5, 19.5, 0],
    ];
    if (qReg?.has('q-flowers') && qReg.has('q-bush-1')) {
      for (let i = 0; i < planterSpots.length; i += 1) {
        const [px, pz, rot] = planterSpots[i];
        const pg = new THREE.Group();
        pg.position.set(px, 0.04, pz);
        pg.rotation.y = rot;
        const base = new THREE.Mesh(pBaseGeo, woodMat);
        base.position.y = 0.28;
        base.castShadow = true;
        base.receiveShadow = true;
        pg.add(base);
        const bush = qReg.instantiateStatic('q-bush-1', { targetHeight: 0.72 });
        if (bush) {
          bush.position.set(0, 0.45, 0);
          pg.add(bush);
        }
        const fl = qReg.instantiateStatic('q-flowers', { targetHeight: 0.46 });
        if (fl) {
          fl.position.set(0.35, 0.52, 0);
          pg.add(fl);
        }
        scene.add(pg);
      }
    } else {
      const pBushGeo = this.trackGeometry(new THREE.DodecahedronGeometry(0.36, 0));
      const pBloomGeo = this.trackGeometry(new THREE.DodecahedronGeometry(0.18, 0));
      for (let i = 0; i < planterSpots.length; i += 1) {
        const [px, pz, rot] = planterSpots[i];
        const pg = new THREE.Group();
        pg.position.set(px, 0.04, pz);
        pg.rotation.y = rot;
        const base = new THREE.Mesh(pBaseGeo, woodMat);
        base.position.y = 0.31;
        base.castShadow = true;
        for (const dx of [-0.38, 0, 0.38]) {
          const bush = new THREE.Mesh(pBushGeo, leafMat);
          bush.position.set(dx, 0.78, 0);
          bush.castShadow = true;
          const bloom = new THREE.Mesh(pBloomGeo, (i + (dx > 0 ? 1 : 0)) % 2 === 0 ? flowerA : flowerB);
          bloom.position.set(dx, 1.05, 0.08);
          pg.add(bush, bloom);
        }
        pg.add(base);
        scene.add(pg);
      }
    }

    // Sidewalk plaza seating & market nooks (Quaternius benches & crates when loaded)
    const cafeSpots: Array<[number, number]> = [
      [19.2, -17.8], [26.8, -17.8], [19.5, 28.2],
    ];
    if (qReg?.has('q-bench-1') && qReg.has('q-barrel')) {
      for (let i = 0; i < cafeSpots.length; i += 1) {
        const [cx, cz] = cafeSpots[i];
        const bench = qReg.instantiateStatic(i % 2 === 0 ? 'q-bench-1' : 'q-bench-2', { targetHeight: 0.92 });
        if (bench) {
          bench.position.set(cx, 0.04, cz);
          bench.rotation.y = i === 2 ? Math.PI / 2 : 0;
          scene.add(bench);
        }
        const barrel = qReg.instantiateStatic(i % 2 === 0 ? 'q-barrel' : 'q-crate', { targetHeight: 0.88 });
        if (barrel) {
          barrel.position.set(cx + 1.15, 0.04, cz);
          scene.add(barrel);
        }
        physics.addStaticCuboid({ x: 0.75, y: 0.5, z: 0.75 }, { x: cx, y: 0.5, z: cz });
      }
    } else {
      const poleGeo = this.trackGeometry(new THREE.CylinderGeometry(0.06, 0.07, 2.35, 6));
      const topGeo = this.trackGeometry(new THREE.CylinderGeometry(0.85, 0.85, 0.1, 10));
      const umbGeo = this.trackGeometry(new THREE.ConeGeometry(1.55, 0.65, 8));
      for (let i = 0; i < cafeSpots.length; i += 1) {
        const [cx, cz] = cafeSpots[i];
        const g = new THREE.Group();
        g.position.set(cx, 0.04, cz);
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
    }

    // Stone intersection corner bollards batched into 1 InstancedMesh (4 -> 1 draw call)
    const bollardGeo = this.trackGeometry(new THREE.CylinderGeometry(0.14, 0.17, 0.78, 7));
    const bollardSpots: InstancedPlacement[] = [];
    for (const bx of [-4.15, 4.15]) {
      for (const bz of [-4.15, 4.15]) {
        bollardSpots.push({ x: bx, y: 0.42, z: bz });
      }
    }
    scene.add(
      buildInstancedMesh(bollardGeo, stonePlanterMat, bollardSpots, {
        castShadow: true,
        receiveShadow: true,
        name: 'urban-corner-bollards',
      }),
    );

    if (qReg) {
      // Boulevard sidewalk trees framed in square stone planters batched via InstancedMesh!
      const planterRimGeo = this.trackGeometry(new THREE.BoxGeometry(1.52, 0.18, 1.52));
      const planterSoilGeo = this.trackGeometry(new THREE.BoxGeometry(1.22, 0.2, 1.22));
      const boulevardTrees: ReadonlyArray<{ x: number; z: number; model: QuaterniusModelId; h: number }> = [
        { x: -4.85, z: -11.6, model: 'q-tree-1', h: 4.9 },
        { x: 4.85, z: -11.6, model: 'q-tree-2', h: 4.9 },
        { x: -4.85, z: -28.0, model: 'q-tree-2', h: 4.7 },
        { x: 4.85, z: -28.0, model: 'q-tree-1', h: 4.7 },
        { x: -4.85, z: 11.6, model: 'q-tree-1', h: 4.8 },
        { x: 4.85, z: 11.6, model: 'q-tree-2', h: 4.8 },
        { x: -11.6, z: -4.85, model: 'q-tree-2', h: 4.7 },
        { x: 11.6, z: -4.85, model: 'q-tree-1', h: 4.7 },
        { x: -11.6, z: 4.85, model: 'q-tree-1', h: 4.7 },
        { x: 11.6, z: 4.85, model: 'q-tree-2', h: 4.7 },
      ];
      const rimSpots: InstancedPlacement[] = [];
      const soilSpots: InstancedPlacement[] = [];
      const tree1Spots: UniformInstancedPlacement[] = [];
      const tree2Spots: UniformInstancedPlacement[] = [];
      for (let i = 0; i < boulevardTrees.length; i += 1) {
        const bt = boulevardTrees[i];
        rimSpots.push({ x: bt.x, y: 0.11, z: bt.z });
        soilSpots.push({ x: bt.x, y: 0.115, z: bt.z });
        const spot: UniformInstancedPlacement = {
          x: bt.x,
          y: 0.14,
          z: bt.z,
          targetHeight: bt.h,
          rotY: i * 1.15,
        };
        if (bt.model === 'q-tree-1') tree1Spots.push(spot);
        else tree2Spots.push(spot);
        physics.addStaticCuboid({ x: 0.42, y: 2.0, z: 0.42 }, { x: bt.x, y: 2.0, z: bt.z });
      }
      scene.add(
        buildInstancedMesh(planterRimGeo, stonePlanterMat, rimSpots, {
          castShadow: true,
          receiveShadow: true,
          name: 'urban-boulevard-planter-rims',
        }),
        buildInstancedMesh(planterSoilGeo, soilMat, soilSpots, {
          receiveShadow: true,
          name: 'urban-boulevard-planter-soils',
        }),
      );
      for (const [id, list] of [['q-tree-1', tree1Spots], ['q-tree-2', tree2Spots]] as const) {
        const res = qReg.instantiateInstancedUniform(id, list, {
          name: `urban-boulevard-${id}`,
          castShadow: true,
          receiveShadow: true,
        });
        if (res) {
          for (const m of res.materials) this.trackMaterial(m);
          scene.add(res.group);
        }
      }

      // Cohesive European cobblestone town props along sidewalks & plazas
      const urbanProps: Array<{
        id: QuaterniusModelId;
        x: number;
        z: number;
        rotY: number;
        height: number;
        colliderHalf?: [number, number, number];
      }> = [
        { id: 'q-bench-1', x: -5.35, z: -15.2, rotY: Math.PI / 2, height: 0.9, colliderHalf: [0.45, 0.45, 0.95] },
        { id: 'q-bench-2', x: 5.35, z: -15.2, rotY: -Math.PI / 2, height: 0.9, colliderHalf: [0.45, 0.45, 0.95] },
        { id: 'q-cart', x: 20.5, z: -24.5, rotY: 0.65, height: 1.55, colliderHalf: [1.1, 0.75, 0.75] },
        { id: 'q-market-stand', x: 28.5, z: -21.0, rotY: -Math.PI / 2, height: 2.8, colliderHalf: [0.9, 1.2, 1.3] },
        { id: 'q-barrel', x: -5.6, z: -19.5, rotY: 0, height: 0.95, colliderHalf: [0.42, 0.48, 0.42] },
        { id: 'q-crate', x: -5.6, z: -18.3, rotY: 0.25, height: 0.9, colliderHalf: [0.45, 0.45, 0.45] },
        { id: 'q-barrel', x: 5.6, z: -21.2, rotY: 0.5, height: 0.95, colliderHalf: [0.42, 0.48, 0.42] },
      ];
      for (const spec of urbanProps) {
        const obj = qReg.instantiateStatic(spec.id, { targetHeight: spec.height });
        if (!obj) {
          continue;
        }
        obj.position.set(spec.x, 0.04, spec.z);
        obj.rotation.y = spec.rotY;
        scene.add(obj);
        if (spec.colliderHalf) {
          physics.addStaticCuboid(
            { x: spec.colliderHalf[0], y: spec.colliderHalf[1], z: spec.colliderHalf[2] },
            { x: spec.x, y: spec.colliderHalf[1], z: spec.z },
          );
        }
      }
    }
  }

  private addMarketSquare(scene: THREE.Scene, physics: PhysicsWorld, cx: number, cz: number): void {
    const qReg = this.quaterniusRegistry;
    const stalls: Array<{ dx: number; dz: number; rotY: number; color: number }> = [
      { dx: -4.2, dz: -3.2, rotY: 0, color: 0xc85242 },
      { dx: 1.8, dz: -3.2, rotY: 0, color: 0x3a827d },
      { dx: -4.2, dz: 3.2, rotY: Math.PI, color: 0xd9a13b },
      { dx: 1.8, dz: 3.2, rotY: Math.PI, color: 0x6f5b9e },
    ];

    if (qReg?.has('q-market-stand') && qReg.has('q-market-stand-2')) {
      for (let i = 0; i < stalls.length; i += 1) {
        const s = stalls[i];
        const stand = qReg.instantiateStatic(i % 2 === 0 ? 'q-market-stand' : 'q-market-stand-2', {
          targetHeight: 2.85,
        });
        if (stand) {
          stand.position.set(cx + s.dx, 0.03, cz + s.dz);
          stand.rotation.y = s.rotY;
          scene.add(stand);
        }
        physics.addStaticCuboid({ x: 1.5, y: 0.44, z: 0.6 }, { x: cx + s.dx, y: 0.44, z: cz + s.dz });
      }
      // Market crates, barrels & grain sacks clustered neatly near stalls
      const marketClutter: ReadonlyArray<{ id: QuaterniusModelId; dx: number; dz: number; h: number }> = [
        { id: 'q-crate', dx: -6.3, dz: -3.0, h: 0.85 },
        { id: 'q-barrel', dx: 4.0, dz: -3.0, h: 0.95 },
        { id: 'q-bags', dx: -6.2, dz: 3.0, h: 0.72 },
        { id: 'q-barrel', dx: 4.1, dz: 2.8, h: 0.95 },
      ];
      for (const mc of marketClutter) {
        const obj = qReg.instantiateStatic(mc.id, { targetHeight: mc.h });
        if (obj) {
          obj.position.set(cx + mc.dx, 0.03, cz + mc.dz);
          scene.add(obj);
        }
      }
      return;
    }

    const woodMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x8a5d3b, roughness: 0.86, flatShading: true }),
    );
    const poleMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.65, metalness: 0.4, flatShading: true }),
    );
    const bulbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xf4eee0,
        emissive: 0xffe8b8,
        emissiveIntensity: 0.14,
        roughness: 0.88,
        flatShading: true,
      }),
    );

    const counterGeo = this.trackGeometry(new THREE.BoxGeometry(3.0, 0.88, 1.2));
    const canopyGeo = this.trackGeometry(new THREE.BoxGeometry(3.4, 0.18, 2.2));
    const stallPostGeo = this.trackGeometry(new THREE.BoxGeometry(0.14, 2.4, 0.14));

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
      physics.addStaticCuboid({ x: 1.5, y: 0.44, z: 0.6 }, { x: cx + s.dx, y: 0.44, z: cz + s.dz });
    }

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
  }

  private addWaterTower(scene: THREE.Scene, physics: PhysicsWorld, x: number, z: number): void {
    const qBell = this.quaterniusRegistry?.instantiateStatic('q-bell-tower', { targetHeight: 11.8 });
    if (qBell) {
      qBell.position.set(x, 0, z);
      qBell.rotation.y = -Math.PI / 4;
      qBell.name = 'urban-bell-tower';
      scene.add(qBell);
      physics.addStaticCuboid({ x: 1.8, y: 4.5, z: 1.8 }, { x, y: 4.5, z });
      return;
    }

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
    const qReg = this.quaterniusRegistry;
    if (qReg?.has('q-market-stand-2') && qReg.has('q-bench-1')) {
      const shelter = new THREE.Group();
      shelter.position.set(x, 0.04, z);
      shelter.name = 'town-waystation';
      const roofStall = qReg.instantiateStatic('q-market-stand-2', { targetHeight: 2.65 });
      if (roofStall) {
        roofStall.rotation.y = -Math.PI / 2;
        shelter.add(roofStall);
      }
      const bench = qReg.instantiateStatic('q-bench-1', { targetHeight: 0.85 });
      if (bench) {
        bench.position.set(0.25, 0, 0);
        bench.rotation.y = -Math.PI / 2;
        shelter.add(bench);
      }
      scene.add(shelter);
      physics.addStaticCuboid({ x: 0.28, y: 0.25, z: 1.1 }, { x: x + 0.28, y: 0.25, z });
      physics.addStaticCuboid({ x: 0.08, y: 1.15, z: 1.6 }, { x: x + 0.6, y: 1.15, z });
      return;
    }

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
    physics.addStaticCuboid({ x: 0.28, y: 0.25, z: 1.1 }, { x: x + 0.28, y: 0.25, z });
    physics.addStaticCuboid({ x: 0.08, y: 1.15, z: 1.6 }, { x: x + 0.6, y: 1.15, z });
  }

  private addParkedCars(scene: THREE.Scene, physics: PhysicsWorld): void {
    // Curbside European wooden carts & barrels along the cobblestone ring roads (keeps main boulevard open!)
    const qReg = this.quaterniusRegistry;
    const carts: ReadonlyArray<{ x: number; z: number; rotY: number }> = [
      { x: -23.0, z: -38.3, rotY: Math.PI / 2 },
      { x: 21.0, z: 38.3, rotY: -Math.PI / 2 },
      { x: -38.3, z: 18.0, rotY: 0 },
    ];
    for (const c of carts) {
      const cartObj = qReg?.instantiateStatic('q-cart', { targetHeight: 1.6 });
      if (cartObj) {
        cartObj.position.set(c.x, 0.03, c.z);
        cartObj.rotation.y = c.rotY;
        scene.add(cartObj);
      }
      const isEW = Math.abs(Math.sin(c.rotY)) > 0.5;
      physics.addStaticCuboid(
        { x: isEW ? 1.35 : 0.85, y: 0.72, z: isEW ? 0.85 : 1.35 },
        { x: c.x, y: 0.72, z: c.z },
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
        color: 0x3b3d40,
        metalness: 0.15,
        roughness: 0.86,
        flatShading: true,
      }),
    );
    // Clean daytime frosted street-lamp lantern glass (matte, unlit in sunny daytime)
    const lanternMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0xf5f2e8,
        emissive: 0xfff0cc,
        emissiveIntensity: 0.14,
        roughness: 0.88,
        metalness: 0.0,
        flatShading: true,
      }),
    );
    const poolMat = this.trackMaterial(createRadialLightPoolMaterial(0xffb45a, 0.0));

    const baseGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.18, 0.24, 0.52, 6)));
    const poleGeo = this.trackGeometry(toFlatFaceted(new THREE.CylinderGeometry(0.075, 0.1, 3.6, 6)));
    const lanternGeo = this.trackGeometry(toFlatFaceted(new THREE.OctahedronGeometry(0.32, 0)));
    const capGeo = this.trackGeometry(toFlatFaceted(new THREE.ConeGeometry(0.42, 0.28, 6)));
    const poolGeo = this.trackGeometry(new THREE.PlaneGeometry(9.2, 9.2));
    poolGeo.rotateX(-Math.PI / 2);

    // Use cohesive Quaternius street light GLBs (matte daytime, no nighttime ground glow pools)
    const qReg = this.quaterniusRegistry;
    if (qReg?.has('q-streetlight-single')) {
      for (const lamp of lamps) {
        const [x, z] = lamp.position;
        const lampObj = qReg.instantiateStatic('q-streetlight-single', { targetHeight: 4.55 });
        if (lampObj) {
          lampObj.position.set(x, 0, z);
          // Aim lamp arm toward nearest street axis
          if (Math.abs(x) < Math.abs(z)) {
            lampObj.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
          } else {
            lampObj.rotation.y = z < 0 ? 0 : Math.PI;
          }
          scene.add(lampObj);
        }
        physics.addStaticCuboid({ x: 0.2, y: 2.0, z: 0.2 }, { x, y: 2.0, z });
      }
      return;
    }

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

    // Track smoothed frame time across all presets; only adapt resolution automatically on Native
    if (this.mode !== 'paused' && rawDeltaMs > 1 && rawDeltaMs < 200) {
      this.emaFrameMs = this.emaFrameMs * 0.92 + rawDeltaMs * 0.08;
      if (this.resolutionPreset === 'native') {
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
    let throwPending = this.input.consumeThrowRequest();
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
        this.effects.setMenuVignette(0.0);
      }
      this.sky?.update(deltaSeconds, { x: 0, y: 0, z: 0 }, this.reducedMotion);
      this.lights?.updateSunTarget({ x: 0, y: 0, z: 0 });
      this.atmosphericParticles?.update(deltaSeconds, this.elapsedSeconds, { x: 0, y: 0, z: 0 }, this.reducedMotion);
      this.volumetricBeams?.update(this.elapsedSeconds);
      for (const r of this.urbanReflectors) {
        r.update(this.elapsedSeconds);
      }
      this.activeMapHandle?.update(deltaSeconds, this.elapsedSeconds, { x: 0, y: 0, z: 0 }, this.reducedMotion);
      this.urbanVista?.update(deltaSeconds, this.elapsedSeconds, this.reducedMotion);
      this.music.update(deltaSeconds);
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
      if (!hit.blockedByShield && hit.applied > 0 && allowProcs) {
        this.memes.onPlayerHitEnemy();
      }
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
        const dropAmmoType =
          curW.ammoDrop !== null
            ? curW.ammoDrop
            : this.throwableUnlocked
              ? ('hatchets' as const)
              : null;
        const dropAmmoAmount =
          curW.ammoDrop !== null
            ? curW.ammoDropAmount
            : this.throwableUnlocked
              ? this.gameData.weapons.throwable.crateRefillAmount
              : undefined;
        const drops = rollEnemyDrops({
          tier: v.controller.getTier(),
          dropsTable: this.gameData.enemies.drops,
          baseHealDropChance: this.gameData.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: curW.healDropMultiplier,
          rng: this.rng,
          weaponAmmoDrop: dropAmmoType,
          weaponAmmoDropAmount: dropAmmoAmount,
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

    const applyBossDamage = (boss: ActiveBoss, amount: number, kbX: number, kbZ: number): void => {
      if (!boss.controller.isAlive()) {
        return;
      }
      this.focusedBossId = boss.id;
      const bPos = boss.controller.getPosition();
      const hit = boss.controller.takeDamage(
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
      if (hit.applied > 0) {
        this.memes.onPlayerHitEnemy();
      }
      this.damageNumbers?.spawn({ x: bPos.x, y: 3.1, z: bPos.z }, `${hit.applied}`, 'enemy');
      if (hit.died) {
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
        const bossDropAmmoType =
          curW.ammoDrop !== null
            ? curW.ammoDrop
            : this.throwableUnlocked
              ? ('hatchets' as const)
              : null;
        const bossDropAmmoAmt =
          curW.ammoDrop !== null
            ? curW.ammoDropAmount
            : this.throwableUnlocked
              ? this.gameData.weapons.throwable.crateRefillAmount
              : undefined;
        const bossDrops = rollEnemyDrops({
          tier: 'boss',
          dropsTable: this.gameData.enemies.drops,
          baseHealDropChance: this.gameData.stages.player.baseHealDropChance,
          weaponHealDropMultiplier: curW.healDropMultiplier,
          rng: this.rng,
          weaponAmmoDrop: bossDropAmmoType,
          weaponAmmoDropAmount: bossDropAmmoAmt,
        });
        this.pickupManager?.spawnDrops(
          bPos,
          bossDrops,
          this.gameData.stages.pickups.healRestoreHp,
          this.rng,
        );

        if (this.isSwampEncounter()) {
          this.swampBossesDefeated += 1;
          const arEntry = this.weaponEntries.get('ar');
          if (this.weaponProgression.getUnlockedIds().includes('ar') && arEntry?.ammoDrop) {
            this.pickupManager?.spawnAmmoCrate(
              { x: bPos.x + 1.4, y: 0, z: bPos.z },
              arEntry.ammoDrop,
              arEntry.ammoDropAmount ?? 24,
              this.rng,
            );
          }
          const remaining = this.getAliveBossCount();
          if (remaining <= 0) {
            this.bossDefeatedThisStage = true;
            this.hud?.showBanner('All 7 Swamp Bosses Defeated!', 'stage');
            this.triggerVictory();
          } else {
            this.memes.onVictory(false);
            this.focusedBossId = this.getPrimaryActiveBoss()?.id ?? null;
            this.hud?.showBanner(
              `${boss.name} Fallen! (${remaining} / ${this.swampBossesTotal} Bosses Remain)`,
              'boss',
            );
          }
          return;
        }

        this.bossDefeatedThisStage = true;
        this.memes.onVictory(false);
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
          this.music.setMode('none');
          this.memes.onPlayerDeath();
          this.input?.releasePointerLock();
          this.deathOverlay?.show(
            this.villagersKilled,
            this.xpTracker?.getSnapshot().stage ?? 1,
            this.gold,
          );
        } else {
          this.memes.onPlayerDamaged();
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

      const collectAutoTargets = (): readonly AutoTargetCandidate[] => {
        const list = this.autoTargetsScratch;
        list.length = 0;
        for (const v of this.villagers) {
          if (!v.controller.isAlive()) continue;
          const vp = v.controller.getPosition();
          const arch = v.controller.getArchetypeId();
          list.push({
            id: v.id,
            position: vp,
            aimY: vp.y + (arch === 'stray_dog' || arch === 'snow_wolf' ? 0.55 : 1.05),
            tier: v.controller.getTier(),
            isThrowing: isThrowingEnemyArchetype(arch),
            maxHp: v.controller.getMaxHp(),
          });
        }
        for (const b of this.activeBosses) {
          if (!b.controller.isAlive()) continue;
          const bp = b.controller.getPosition();
          list.push({
            id: -b.id,
            position: bp,
            aimY: bp.y + 1.35,
            tier: 'boss',
            isThrowing: false,
            maxHp: b.controller.getMaxHp(),
          });
        }
        return list;
      };

      // Throwable Hatchet [Q]: 1) closest throwing enemy, 2) closest strongest (boss > elite), 3) closest enemy
      this.throwableCooldown = Math.max(0, this.throwableCooldown - fixedDt);
      if (throwPending && this.playerController.isAlive()) {
        const throwCfg = this.gameData.weapons.throwable;
        if (!this.throwableUnlocked) {
          this.hud?.showBanner(
            `${throwCfg.name} [Q] unlocks at Level ${throwCfg.unlockStage}`,
            'debug',
          );
        } else if (this.throwableCooldown <= 0 && this.projectileManager) {
          const consumed = this.weaponLoadout.consumeThrowable();
          if (!consumed.thrown) {
            this.hud?.showBanner('Out of Hatchets — Refill from Ammo Crates!', 'weapon');
          } else {
            const pPos = this.playerController.getPosition();
            const hatchetTarget = selectHatchetTarget(pPos, collectAutoTargets());

            const throwOrigin: Vec3 = { x: pPos.x, y: pPos.y + 1.35, z: pPos.z };
            let dx = -Math.sin(cameraYaw);
            let dy = 0;
            let dz = -Math.cos(cameraYaw);
            if (hatchetTarget) {
              const rx = hatchetTarget.position.x - throwOrigin.x;
              const ry = hatchetTarget.aimY - throwOrigin.y;
              const rz = hatchetTarget.position.z - throwOrigin.z;
              const rLen = Math.hypot(rx, ry, rz);
              if (rLen > 1e-4) {
                dx = rx / rLen;
                dy = ry / rLen;
                dz = rz / rLen;
              }
              this.playerController.setFacingYaw(Math.atan2(dx, dz));
            }
            const throwDamage = Math.round(
              throwCfg.damage *
                milestoneBonus.damageMultiplier *
                itemMods.weaponDamageMultiplier *
                (isBerserk ? 1 + itemMods.lowHpDamageBonus : 1),
            );
            this.projectileManager.spawnPlayerProjectile({
              origin: {
                x: throwOrigin.x + dx * 0.65,
                y: throwOrigin.y,
                z: throwOrigin.z + dz * 0.65,
              },
              dir: { x: dx, y: dy, z: dz },
              speed: throwCfg.speed,
              maxRange: throwCfg.range,
              damage: throwDamage,
              knockback: throwCfg.knockback,
              pierce: throwCfg.pierce,
              blastRadius: 0,
              kind: 'hatchet',
            });
            this.sound.play('melee');
            this.throwableCooldown = throwCfg.cooldownSeconds / itemMods.attackSpeedMultiplier;
          }
        }
      }
      throwPending = false;

      // Player attack (all 9 weapons; AR automatically faces and shoots the closest enemy in range!)
      activeWeapon = this.getActiveWeaponEntry();
      let arAutoTarget: AutoTargetCandidate | null = null;
      let arAimYaw = cameraYaw;
      if (activeWeapon.id === 'ar' && this.playerController.isAlive()) {
        const pPos = this.playerController.getPosition();
        arAutoTarget = selectClosestAutoTarget(pPos, collectAutoTargets(), activeWeapon.range ?? 48);
        if (arAutoTarget) {
          const adx = arAutoTarget.position.x - pPos.x;
          const adz = arAutoTarget.position.z - pPos.z;
          if (Math.hypot(adx, adz) > 1e-4) {
            this.playerController.setFacingYaw(Math.atan2(adx, adz));
            arAimYaw = Math.atan2(-adx, -adz);
          }
        }
      }
      const arAutoFire =
        activeWeapon.id === 'ar' &&
        arAutoTarget !== null &&
        (this.weaponLoadout.getAmmo(activeWeapon.ammoDrop) ?? 0) > 0;
      const shouldAttack = attackPending || Boolean(this.input?.isAttackHeld()) || arAutoFire;
      if (shouldAttack && this.playerController.isAlive()) {
        const isRanged = activeWeapon.fireMode === 'projectile';
        const effectiveAimYaw = activeWeapon.id === 'ar' && arAutoTarget ? arAimYaw : cameraYaw;
        const attack = this.playerController.tryTriggerFistsAttack(effectiveAimYaw, {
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
            ar: 'ar',
          };
          this.sound.play(soundMap[activeWeapon.id] ?? 'melee');
          if (
            activeWeapon.id === 'greatsword' ||
            activeWeapon.id === 'frost_glaive' ||
            activeWeapon.id === 'sunblade'
          ) {
            this.cameraRig?.addShake(0.18);
          } else if (activeWeapon.id === 'ar') {
            this.cameraRig?.addShake(0.05);
          }

          if (isRanged && this.projectileManager && this.camera && this.physics) {
            const shot = this.weaponLoadout.consumeShot(
              activeWeapon,
              this.gameData.weapons.emptyAmmoFallback,
            );
            if (shot.fired) {
              const range = activeWeapon.range ?? 40;
              const muzzleOrigin: Vec3 = {
                x: pPos.x + attack.dirX * 0.65,
                y: pPos.y + 1.25,
                z: pPos.z + attack.dirZ * 0.65,
              };

              let targetX: number;
              let targetY: number;
              let targetZ: number;
              if (activeWeapon.id === 'ar' && arAutoTarget) {
                targetX = arAutoTarget.position.x;
                targetY = arAutoTarget.aimY;
                targetZ = arAutoTarget.position.z;
              } else {
                this.camera.getWorldDirection(aimDirVec);
                const camPos = this.camera.position;
                const worldAimHit = this.physics.castRay(
                  { x: camPos.x, y: camPos.y, z: camPos.z },
                  { x: aimDirVec.x, y: aimDirVec.y, z: aimDirVec.z },
                  range + 10,
                  this.playerController.getCollider(),
                );
                const dist = worldAimHit ? Math.max(4, worldAimHit.timeOfImpact) : range + 6;
                targetX = camPos.x + aimDirVec.x * dist;
                targetY = camPos.y + aimDirVec.y * dist;
                targetZ = camPos.z + aimDirVec.z * dist;
              }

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
              const emptyAmmoLabel = activeWeapon.ammoDrop
                ? AMMO_DISPLAY_NAMES[activeWeapon.ammoDrop]
                : 'Ammo';
              this.hud?.showBanner(
                `Out of ${emptyAmmoLabel} — Switched to ${mEntry?.name ?? 'Melee'}`,
                'weapon',
              );
            }
          } else {
            const range = activeWeapon.range ?? 3.8;
            const arcDeg = activeWeapon.arcDeg ?? 360;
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
            for (const boss of this.activeBosses) {
              if (!boss.controller.isAlive()) {
                continue;
              }
              const bPos = boss.controller.getPosition();
              if (
                isTargetInMeleeArc(
                  pPos,
                  { x: attack.dirX, z: attack.dirZ },
                  bPos,
                  boss.controller.getRadius(),
                  range,
                  arcDeg,
                )
              ) {
                const kb = computeKnockback(pPos, bPos, kbStrength);
                applyBossDamage(boss, effectiveDamage, kb.x, kb.z);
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

      // Update projectiles (arrows, bullets, pellets, rockets, spinning hatchets, enemy rocks)
      if (this.projectileManager && this.physics) {
        const projTargets = this.projEnemyTargetsScratch;
        projTargets.length = 0;
        for (const v of this.villagers) {
          if (!v.controller.isAlive()) continue;
          projTargets.push({
            id: v.id,
            position: v.controller.getPosition(),
            radius: v.controller.getRadius(),
            height: v.controller.getArchetypeId() === 'stray_dog' ? 0.85 : 1.75,
          });
        }
        const bossTargets = this.projBossTargetsScratch;
        bossTargets.length = 0;
        for (const b of this.activeBosses) {
          if (!b.controller.isAlive()) continue;
          bossTargets.push({
            id: b.id,
            position: b.controller.getPosition(),
            radius: b.controller.getRadius(),
            height: 2.8,
          });
        }
        const projRes = this.projectileManager.update(
          fixedDt,
          this.physics,
          projTargets,
          bossTargets,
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
          const boss = this.activeBosses.find((b) => b.id === bHit.targetId);
          if (boss) {
            applyBossDamage(boss, bHit.damage, bHit.knockbackX, bHit.knockbackZ);
          }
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

      // Boss update (supports both single stage bosses and all 7 revived bosses simultaneously in Swamp)
      for (let i = this.activeBosses.length - 1; i >= 0; i -= 1) {
        const boss = this.activeBosses[i];
        if (boss.kind === 'iron_golem') {
          const bossEvent = boss.controller.updateFixed(fixedDt, pPos, pAlive);
          if (bossEvent) {
            if (bossEvent.type === 'slam') {
              boss.visual.triggerShockwave();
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
        } else if (boss.kind === 'butcher') {
          const bossEvent = boss.controller.updateFixed(fixedDt, pPos, pAlive);
          if (bossEvent && bossEvent.hitPlayer) {
            applyPlayerHit(bossEvent.damage, bossEvent.knockbackX, bossEvent.knockbackZ, pPos);
          }
        } else {
          const bossEvent = boss.controller.updateFixed(fixedDt, pPos, pAlive);
          if (bossEvent) {
            if (bossEvent.phaseChanged) {
              this.hud?.showBanner(
                `${boss.name} Enters Phase ${bossEvent.phaseChanged}!`,
                'boss',
              );
            }
            if (bossEvent.type === 'slam' || bossEvent.type === 'freeze') {
              boss.visual.triggerShockwave();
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
        if (!boss.controller.isAlive() && boss.controller.getDeathTimer() >= 1.6) {
          this.scene?.remove(boss.visual.root);
          boss.visual.dispose();
          boss.controller.dispose();
          this.activeBosses.splice(i, 1);
        }
      }

      // Periodic Ammo Crate supply drops during Swamp 7-boss marathon
      if (this.isSwampEncounter() && pAlive && this.getAliveBossCount() > 0) {
        this.swampCrateTimer -= fixedDt;
        if (this.swampCrateTimer <= 0 && this.pickupManager) {
          this.swampCrateTimer = 18;
          const pt = this.pickDistantPoint(pPos, 9);
          const arUnlocked = this.weaponProgression.getUnlockedIds().includes('ar');
          const arEntry = this.weaponEntries.get('ar');
          const dropHatchet = this.throwableUnlocked && this.rng() < 0.5;
          if (dropHatchet) {
            this.pickupManager.spawnAmmoCrate(
              { x: pt[0] * 0.45, y: 0, z: pt[1] * 0.45 },
              'hatchets',
              this.gameData.weapons.throwable.crateRefillAmount,
              this.rng,
            );
          } else if (arUnlocked && arEntry?.ammoDrop) {
            this.pickupManager.spawnAmmoCrate(
              { x: pt[0] * 0.45, y: 0, z: pt[1] * 0.45 },
              arEntry.ammoDrop,
              arEntry.ammoDropAmount ?? 24,
              this.rng,
            );
          }
        }
      }

      // Timed chest timer runs continuously across stages
      if (pAlive && this.timedChestTimer?.tick(fixedDt, false)) {
        const pt = this.pickDistantPoint(pPos, 10);
        this.spawnChestAt('timed', { x: pt[0], y: 0, z: pt[1] });
      }

      // Advance wave manager (skipped in Swamp where all 7 bosses are already revived)
      if (this.waveManager && pAlive && !this.isSwampEncounter()) {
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

      // Update & collect 3D pickups (gold, XP, small heals, ammo crates)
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
          const throwCfg = this.gameData.weapons.throwable;
          for (const drop of pickupResult.ammoCollected) {
            if (drop.type === 'hatchets') {
              if (this.throwableUnlocked) {
                const addedThrow = this.weaponLoadout.addThrowableAmmo(
                  drop.amount,
                  throwCfg.baseMaxAmmo,
                  itemMods.ammoCapacityMultiplier,
                );
                if (addedThrow.added > 0) {
                  this.damageNumbers?.spawn(
                    { x: pPos.x, y: pPos.y + 2.45, z: pPos.z },
                    `+${addedThrow.added} Hatchets`,
                    'ammo',
                  );
                }
              }
              continue;
            }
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
            // Any Ammo Crate also refills Q Throwing Hatchets once unlocked
            if (this.throwableUnlocked) {
              const bonusThrow = this.weaponLoadout.addThrowableAmmo(
                throwCfg.crateRefillAmount,
                throwCfg.baseMaxAmmo,
                itemMods.ammoCapacityMultiplier,
              );
              if (bonusThrow.added > 0) {
                this.damageNumbers?.spawn(
                  { x: pPos.x, y: pPos.y + 2.75, z: pPos.z },
                  `+${bonusThrow.added} Hatchets`,
                  'ammo',
                );
              }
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
    for (const boss of this.activeBosses) {
      if (boss.kind === 'iron_golem') {
        boss.visual.sync(boss.controller, deltaSeconds);
      } else if (boss.kind === 'butcher') {
        boss.visual.sync(boss.controller, deltaSeconds);
      } else {
        boss.visual.sync(boss.controller, deltaSeconds);
      }
    }
    this.sky?.update(deltaSeconds, playerPos, this.reducedMotion);
    this.atmosphericParticles?.update(deltaSeconds, this.elapsedSeconds, playerPos, this.reducedMotion);
    this.volumetricBeams?.update(this.elapsedSeconds);
    for (const r of this.urbanReflectors) {
      r.update(this.elapsedSeconds);
    }
    this.activeMapHandle?.update(deltaSeconds, this.elapsedSeconds, playerPos, this.reducedMotion);
    this.urbanVista?.update(deltaSeconds, this.elapsedSeconds, this.reducedMotion);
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
    this.effects.setMenuVignette(0.0);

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
    this.memes.updateHealth(
      this.playerController.getHp(),
      this.playerController.isAlive(),
      deltaSeconds,
    );
    this.music.setCoffinDuck(this.memes.getCoffinVolume());
    this.music.update(deltaSeconds);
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

  private syncTelemetry(forceContinuous = false): void {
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
    // Throttle continuous high-frequency float DOM mutations on #app to ~6 Hz to avoid
    // per-frame Blink root-selector style invalidations while keeping discrete game state instant!
    const writeContinuous =
      forceContinuous ||
      this.lastContinuousTelemetryAt < 0 ||
      this.elapsedSeconds - this.lastContinuousTelemetryAt >= 0.16;
    if (writeContinuous) {
      this.lastContinuousTelemetryAt = this.elapsedSeconds;
      const pos = this.playerController.getPosition();
      setDs('playerX', pos.x.toFixed(3));
      setDs('playerY', pos.y.toFixed(3));
      setDs('playerZ', pos.z.toFixed(3));
      setDs('cameraYaw', this.cameraRig.getYaw().toFixed(3));
      setDs('cameraPitch', this.cameraRig.getPitchDeg().toFixed(2));
      setDs('cameraDistance', this.lastCameraDistance.toFixed(3));
      setDs('cameraY', this.lastCameraY.toFixed(3));
      if (this.physics) {
        const steps = this.physics.getStepCount();
        if (steps !== this.lastReportedSteps) {
          this.lastReportedSteps = steps;
          setDs('rapierSteps', String(steps));
        }
      }
      if (this.effects) {
        const stats = this.effects.getLastFrameStats();
        setDs('drawCalls', String(stats.calls));
        setDs('triangles', String(stats.triangles));
        setDs('frameMs', this.emaFrameMs.toFixed(1));
        setDs('fps', String(Math.round(1000 / Math.max(1, this.emaFrameMs))));
      }
    }
    setDs('playerGrounded', String(this.playerController.isGrounded()));
    setDs('playerDashing', String(this.playerController.isDashing()));
    setDs('playerInvulnerable', String(this.playerController.isInvulnerable()));
    setDs('playerInBounds', String(this.playerController.isInsideBounds()));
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
    const aliveBossCount = this.getAliveBossCount();
    setDs('bossAlive', String(aliveBossCount > 0));
    setDs('bossesAlive', String(aliveBossCount));
    setDs('throwableUnlocked', String(this.throwableUnlocked));
    setDs('throwableAmmo', String(this.weaponLoadout.getThrowableAmmo()));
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
    setDs('coffinPlaying', String(this.memes.isCoffinPlaying()));
    setDs('coffinVolume', this.memes.getCoffinVolume().toFixed(2));
    setDs('musicMode', this.music.getMode());
    setDs('musicTrack', this.music.getCurrentTrackId() ?? 'none');
    setDs('resolutionPreset', this.resolutionPreset);
    if (this.renderer) {
      setDs('renderWidth', String(this.renderer.domElement.width));
      setDs('renderHeight', String(this.renderer.domElement.height));
    }
    setDs('restartCount', String(this.restartCount));
  }

  private handleResize(): void {
    if (this.disposed || !this.renderer || !this.camera || !this.effects) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.lastViewportWidth = width;
    this.lastViewportHeight = height;
    const pixelRatio = computeResolutionPixelRatio(
      this.resolutionPreset,
      height,
      window.devicePixelRatio || 1,
    );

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
