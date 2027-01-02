import type { ItemRarity, MapId } from '../data';
import type { WaveStatusSnapshot } from '../systems/waves';
import type { XpSnapshot } from '../systems/xp';
import { createFiligreeDivider } from './filigree';
import { createSvgIcon, getItemIconId, getMapIconId, getWeaponIconId } from './icons';

export interface HudItemEntry {
  id: string;
  name: string;
  rarity: ItemRarity;
  count: number;
}

export interface HudState {
  hp: number;
  maxHp: number;
  gold: number;
  mapName: string;
  mapId?: MapId;
  weaponName: string;
  activeWeaponId?: string;
  unlockedWeaponIds?: readonly string[];
  ammoLabel: string;
  ammoLow: boolean;
  dashCooldownProgress?: number;
  medkitCharges?: number;
  throwableUnlocked?: boolean;
  throwableCharges?: number;
  throwableMax?: number;
  slowed: boolean;
  wave: WaveStatusSnapshot;
  xp: XpSnapshot;
  timedChestCountdownSeconds: number;
  interactPrompt: { label: string; affordable: boolean } | null;
  boss: {
    name: string;
    hp: number;
    maxHp: number;
    phase?: number;
    remainingCount?: number;
    totalCount?: number;
  } | null;
  items: HudItemEntry[];
  reviveCharges: number;
  godMode: boolean;
  stageGateHint: string | null;
  comboCount?: number;
}

export type BannerTone = 'stage' | 'item' | 'boss' | 'weapon' | 'debug';

const BANNER_DURATION_SECONDS = 2.6;
const LEVEL_UP_DURATION_SECONDS = 2.8;
const WEAPON_SLOT_ORDER = [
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

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatWaveLabel(wave: WaveStatusSnapshot, stageGateHint: string | null): string {
  if (stageGateHint) {
    return stageGateHint;
  }
  if (wave.phase === 'stage_waves_cleared') {
    return 'Waves Clear · Collect XP';
  }
  if (wave.phase === 'wave1_cleared_countdown') {
    const secs = Math.ceil(wave.wave2CountdownSeconds ?? 0);
    return `Wave 1 Clear · Wave 2 in ${secs}s`;
  }
  if (wave.currentWave === 1) {
    const secs = Math.ceil(wave.wave2ForcedInSeconds ?? 0);
    return `Wave 1 / ${wave.totalWaves} · Next ${secs}s`;
  }
  if (wave.wave2OverlappedWave1 && (wave.wave1Alive > 0 || wave.wave1RemainingToSpawn > 0)) {
    return `Wave 2 / ${wave.totalWaves} (Overlap)`;
  }
  return `Wave 2 / ${wave.totalWaves}`;
}

export class HudOverlay {
  private readonly stagePanel: HTMLDivElement;
  private readonly mapIconWrap: HTMLSpanElement;
  private readonly stageLabelEl: HTMLSpanElement;
  private readonly waveLabelEl: HTMLSpanElement;
  private readonly xpFillEl: HTMLDivElement;
  private readonly xpTextEl: HTMLSpanElement;
  private readonly timedChestEl: HTMLSpanElement;

  private readonly bossBarEl: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossGauntletEl: HTMLSpanElement;
  private readonly bossPhasesEl: HTMLDivElement;
  private readonly bossHpTextEl: HTMLSpanElement;
  private readonly bossTrailEl: HTMLDivElement;
  private readonly bossFillEl: HTMLDivElement;

  private readonly bannerEl: HTMLDivElement;
  private readonly bannerIconWrap: HTMLSpanElement;
  private readonly bannerTextEl: HTMLSpanElement;
  private readonly levelUpEl: HTMLDivElement;
  private readonly levelUpKickerEl: HTMLDivElement;
  private readonly levelUpTitleEl: HTMLDivElement;
  private readonly levelUpDetailEl: HTMLDivElement;
  private readonly interactEl: HTMLDivElement;
  private readonly interactLabelEl: HTMLSpanElement;

  private readonly vitalsPanel: HTMLDivElement;
  private readonly hpBarEl: HTMLDivElement;
  private readonly hpTrailEl: HTMLDivElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly dashMeterEl: HTMLDivElement;
  private readonly dashFillEl: HTMLDivElement;
  private readonly medkitSlotEl: HTMLDivElement;
  private readonly medkitCountEl: HTMLSpanElement;
  private readonly throwableSlotEl: HTMLDivElement;
  private readonly throwableCountEl: HTMLSpanElement;
  private readonly goldValueEl: HTMLSpanElement;
  private readonly weaponIconWrap: HTMLSpanElement;
  private readonly weaponValueEl: HTMLSpanElement;
  private readonly ammoValueEl: HTMLSpanElement;
  private readonly weaponSlotEls = new Map<string, HTMLDivElement>();

  private readonly itemsStripEl: HTMLDivElement;
  private readonly comboBadgeEl: HTMLDivElement;
  private readonly comboCountEl: HTMLSpanElement;
  private lastComboShown = 0;
  private lastItemsSignature = '';
  private lastMapId = '';
  private lastWeaponId = '';
  private lastWeaponSlotsSig = '';
  private lastBossPhaseKey = '';
  private lastBossVisible = 'false';
  private lastInteractVisible = 'false';
  private lastInteractAffordable = 'true';
  private hpGhostPct = 100;
  private bossGhostPct = 100;
  private bannerRemaining = 0;
  private levelUpRemaining = 0;

  public constructor(container: HTMLElement) {
    // Top-center stage crest, wave status & segmented XP bar
    this.stagePanel = document.createElement('div');
    this.stagePanel.id = 'hud-stage-panel';
    this.stagePanel.className = 'hud-stage-panel';
    this.stagePanel.setAttribute('aria-label', 'Stage progress and wave status');

    const header = document.createElement('div');
    header.className = 'hud-stage-header';

    const stageLeft = document.createElement('div');
    stageLeft.className = 'hud-stage-title-group';
    this.mapIconWrap = document.createElement('span');
    this.mapIconWrap.className = 'hud-map-icon';
    this.mapIconWrap.append(createSvgIcon(getMapIconId('urban'), 'ui-icon'));
    this.stageLabelEl = document.createElement('span');
    this.stageLabelEl.id = 'hud-stage-label';
    this.stageLabelEl.className = 'hud-stage-label';
    this.stageLabelEl.textContent = 'Stage 1 · Urban town · Lv 1';
    stageLeft.append(this.mapIconWrap, this.stageLabelEl);

    this.waveLabelEl = document.createElement('span');
    this.waveLabelEl.id = 'hud-wave-label';
    this.waveLabelEl.className = 'hud-wave-label';
    this.waveLabelEl.textContent = 'Wave 1 / 2';

    header.append(stageLeft, this.waveLabelEl);

    const xpRow = document.createElement('div');
    xpRow.className = 'hud-xp-row';

    const xpTrack = document.createElement('div');
    xpTrack.className = 'hud-xp-track';
    this.xpFillEl = document.createElement('div');
    this.xpFillEl.id = 'hud-xp-fill';
    this.xpFillEl.className = 'hud-xp-fill';
    xpTrack.append(this.xpFillEl);

    this.xpTextEl = document.createElement('span');
    this.xpTextEl.id = 'hud-xp-text';
    this.xpTextEl.className = 'hud-xp-text';
    this.xpTextEl.textContent = '0 / 100 XP';

    xpRow.append(xpTrack, this.xpTextEl);

    const subRow = document.createElement('div');
    subRow.className = 'hud-stage-subrow';
    const chestBadge = document.createElement('span');
    chestBadge.className = 'hud-timed-badge';
    chestBadge.append(createSvgIcon('chest', 'ui-icon hud-inline-icon'));
    this.timedChestEl = document.createElement('span');
    this.timedChestEl.id = 'hud-timed-chest';
    this.timedChestEl.className = 'hud-timed-chest';
    this.timedChestEl.textContent = 'Timed chest in 1:30';
    chestBadge.append(this.timedChestEl);
    subRow.append(chestBadge);

    this.stagePanel.append(header, xpRow, subRow);

    // Ornate Boss HP bar with skull crest, phase pips & damage trail
    this.bossBarEl = document.createElement('div');
    this.bossBarEl.id = 'hud-boss-bar';
    this.bossBarEl.className = 'hud-boss-bar';
    this.bossBarEl.dataset.visible = 'false';

    const bossHeader = document.createElement('div');
    bossHeader.className = 'hud-boss-header';
    const bossTitleWrap = document.createElement('div');
    bossTitleWrap.className = 'hud-boss-title-wrap';
    bossTitleWrap.append(createSvgIcon('skull', 'ui-icon hud-boss-icon'));
    this.bossNameEl = document.createElement('span');
    this.bossNameEl.textContent = 'Iron Golem';
    this.bossGauntletEl = document.createElement('span');
    this.bossGauntletEl.id = 'hud-boss-gauntlet';
    this.bossGauntletEl.className = 'hud-boss-gauntlet-pill';
    this.bossGauntletEl.dataset.visible = 'false';
    this.bossPhasesEl = document.createElement('div');
    this.bossPhasesEl.className = 'hud-boss-phases';
    bossTitleWrap.append(this.bossNameEl, this.bossGauntletEl, this.bossPhasesEl);

    this.bossHpTextEl = document.createElement('span');
    this.bossHpTextEl.className = 'hud-boss-hp-num';
    this.bossHpTextEl.textContent = '0 / 0';
    bossHeader.append(bossTitleWrap, this.bossHpTextEl);

    const bossTrack = document.createElement('div');
    bossTrack.className = 'hud-boss-track';
    this.bossTrailEl = document.createElement('div');
    this.bossTrailEl.className = 'hud-boss-trail';
    this.bossFillEl = document.createElement('div');
    this.bossFillEl.className = 'hud-boss-fill';
    bossTrack.append(this.bossTrailEl, this.bossFillEl);

    this.bossBarEl.append(bossHeader, bossTrack);

    // Non-blocking ribbon banner toast
    this.bannerEl = document.createElement('div');
    this.bannerEl.id = 'hud-stage-banner';
    this.bannerEl.className = 'hud-stage-banner';
    this.bannerEl.dataset.visible = 'false';
    this.bannerEl.dataset.tone = 'stage';
    this.bannerEl.setAttribute('role', 'status');
    this.bannerEl.setAttribute('aria-live', 'polite');
    this.bannerIconWrap = document.createElement('span');
    this.bannerIconWrap.className = 'hud-banner-icon';
    this.bannerIconWrap.append(createSvgIcon('spark', 'ui-icon'));
    this.bannerTextEl = document.createElement('span');
    this.bannerEl.append(this.bannerIconWrap, this.bannerTextEl);

    // Non-blocking centered scenic LEVEL UP celebration overlay
    this.levelUpEl = document.createElement('div');
    this.levelUpEl.id = 'hud-levelup-banner';
    this.levelUpEl.className = 'hud-levelup-banner';
    this.levelUpEl.dataset.visible = 'false';
    this.levelUpEl.setAttribute('role', 'status');
    this.levelUpEl.setAttribute('aria-live', 'polite');

    const levelUpStage = document.createElement('div');
    levelUpStage.className = 'hud-levelup-stage';
    this.levelUpKickerEl = document.createElement('div');
    this.levelUpKickerEl.id = 'hud-levelup-kicker';
    this.levelUpKickerEl.className = 'hud-levelup-kicker';
    this.levelUpKickerEl.textContent = 'STAGE 1 CLEARED';

    this.levelUpTitleEl = document.createElement('div');
    this.levelUpTitleEl.id = 'hud-levelup-title';
    this.levelUpTitleEl.className = 'hud-levelup-title';
    this.levelUpTitleEl.textContent = 'LEVEL UP';

    this.levelUpDetailEl = document.createElement('div');
    this.levelUpDetailEl.id = 'hud-levelup-detail';
    this.levelUpDetailEl.className = 'hud-levelup-detail';
    this.levelUpDetailEl.textContent = 'LEVEL 2 · +1 MEDKIT';

    levelUpStage.append(
      createFiligreeDivider('top', 'gold'),
      this.levelUpKickerEl,
      this.levelUpTitleEl,
      this.levelUpDetailEl,
      createFiligreeDivider('bottom', 'gold'),
    );
    this.levelUpEl.append(levelUpStage);

    // Tactile chest interact prompt
    this.interactEl = document.createElement('div');
    this.interactEl.id = 'hud-interact-prompt';
    this.interactEl.className = 'hud-interact-prompt';
    this.interactEl.dataset.visible = 'false';
    this.interactEl.dataset.affordable = 'true';
    const eKey = document.createElement('kbd');
    eKey.className = 'ui-keycap hud-interact-key';
    eKey.textContent = 'E';
    this.interactLabelEl = document.createElement('span');
    this.interactEl.append(eKey, createSvgIcon('chest', 'ui-icon hud-inline-icon'), this.interactLabelEl);

    // Bottom-left sculpted vitals, dash meter, gold & weapon dock
    this.vitalsPanel = document.createElement('div');
    this.vitalsPanel.id = 'hud-vitals-panel';
    this.vitalsPanel.className = 'hud-vitals-panel';

    // 1. Sculpted HP bar with damage-drain trail & segment notches
    this.hpBarEl = document.createElement('div');
    this.hpBarEl.id = 'player-hp-bar';
    this.hpBarEl.className = 'player-hp-bar';
    this.hpBarEl.dataset.state = 'healthy';
    this.hpBarEl.setAttribute('aria-label', 'Player health');

    const hpHeader = document.createElement('div');
    hpHeader.className = 'player-hp-label';
    const hpTitleGroup = document.createElement('span');
    hpTitleGroup.className = 'player-hp-title';
    hpTitleGroup.append(createSvgIcon('heart', 'ui-icon hud-heart-icon'));
    const hpTitle = document.createElement('span');
    hpTitle.textContent = 'HP';
    hpTitleGroup.append(hpTitle);
    this.hpTextEl = document.createElement('span');
    this.hpTextEl.className = 'player-hp-value';
    this.hpTextEl.textContent = '100 / 100';
    hpHeader.append(hpTitleGroup, this.hpTextEl);

    const hpTrack = document.createElement('div');
    hpTrack.className = 'player-hp-track';
    this.hpTrailEl = document.createElement('div');
    this.hpTrailEl.className = 'player-hp-trail';
    this.hpFillEl = document.createElement('div');
    this.hpFillEl.className = 'player-hp-fill';
    const hpTicks = document.createElement('div');
    hpTicks.className = 'player-hp-ticks';
    hpTrack.append(this.hpTrailEl, this.hpFillEl, hpTicks);
    this.hpBarEl.append(hpHeader, hpTrack);

    // 2. Dash meter + Gold crest row
    const utilRow = document.createElement('div');
    utilRow.className = 'hud-util-row';

    this.dashMeterEl = document.createElement('div');
    this.dashMeterEl.className = 'hud-dash-meter';
    this.dashMeterEl.dataset.ready = 'true';
    this.dashMeterEl.append(createSvgIcon('dash', 'ui-icon hud-dash-icon'));
    const dashTrack = document.createElement('div');
    dashTrack.className = 'hud-dash-track';
    this.dashFillEl = document.createElement('div');
    this.dashFillEl.className = 'hud-dash-fill';
    dashTrack.append(this.dashFillEl);
    this.dashMeterEl.append(dashTrack);

    // Pocket Medkit slot ([M] key)
    this.medkitSlotEl = document.createElement('div');
    this.medkitSlotEl.id = 'hud-medkit-slot';
    this.medkitSlotEl.className = 'hud-medkit-slot';
    this.medkitSlotEl.dataset.ready = 'true';
    this.medkitSlotEl.dataset.urgent = 'false';
    this.medkitSlotEl.title = 'Press M to use Pocket Medkit';
    const mKey = document.createElement('kbd');
    mKey.className = 'ui-keycap hud-medkit-key';
    mKey.textContent = 'M';
    this.medkitCountEl = document.createElement('span');
    this.medkitCountEl.id = 'hud-medkit-count';
    this.medkitCountEl.className = 'hud-medkit-count';
    this.medkitCountEl.textContent = '×2';
    this.medkitSlotEl.append(
      mKey,
      createSvgIcon('item_medkit', 'ui-icon hud-medkit-icon'),
      this.medkitCountEl,
    );

    // Throwable Hatchet slot ([Q] key, unlocks at Level 10, refills from Ammo Crates)
    this.throwableSlotEl = document.createElement('div');
    this.throwableSlotEl.id = 'hud-throwable-slot';
    this.throwableSlotEl.className = 'hud-throwable-slot';
    this.throwableSlotEl.dataset.unlocked = 'false';
    this.throwableSlotEl.dataset.ready = 'false';
    this.throwableSlotEl.title = 'Press Q to throw Hatchet at closest enemy (Unlocks Lv 10 · Refills from Ammo Crates)';
    const qKey = document.createElement('kbd');
    qKey.className = 'ui-keycap hud-throwable-key';
    qKey.textContent = 'Q';
    this.throwableCountEl = document.createElement('span');
    this.throwableCountEl.id = 'hud-throwable-count';
    this.throwableCountEl.className = 'hud-throwable-count';
    this.throwableCountEl.textContent = 'LV10';
    this.throwableSlotEl.append(
      qKey,
      createSvgIcon('throwable_hatchet', 'ui-icon hud-throwable-icon'),
      this.throwableCountEl,
    );

    const goldChip = document.createElement('div');
    goldChip.className = 'hud-gold-chip';
    goldChip.append(createSvgIcon('coin', 'ui-icon hud-coin-icon'));
    this.goldValueEl = document.createElement('span');
    this.goldValueEl.id = 'hud-gold-value';
    this.goldValueEl.className = 'hud-gold-value';
    this.goldValueEl.textContent = '0';
    goldChip.append(this.goldValueEl);

    utilRow.append(this.dashMeterEl, this.medkitSlotEl, this.throwableSlotEl, goldChip);

    // 3. Active Weapon Card + 1–7 slot strip
    const weaponCard = document.createElement('div');
    weaponCard.className = 'hud-weapon-card';
    this.weaponIconWrap = document.createElement('div');
    this.weaponIconWrap.className = 'hud-weapon-emblem';
    this.weaponIconWrap.append(createSvgIcon('weapon_fists', 'ui-icon hud-weapon-svg'));

    const weaponInfo = document.createElement('div');
    weaponInfo.className = 'hud-weapon-info';
    const weaponTop = document.createElement('div');
    weaponTop.className = 'hud-weapon-top';
    this.weaponValueEl = document.createElement('span');
    this.weaponValueEl.className = 'hud-weapon-label';
    this.weaponValueEl.textContent = 'Fists';
    this.ammoValueEl = document.createElement('span');
    this.ammoValueEl.id = 'hud-ammo-value';
    this.ammoValueEl.className = 'hud-ammo-label';
    this.ammoValueEl.textContent = '∞';
    weaponTop.append(this.weaponValueEl, this.ammoValueEl);

    const slotsRow = document.createElement('div');
    slotsRow.className = 'hud-weapon-slots';
    WEAPON_SLOT_ORDER.forEach((wId, idx) => {
      const slot = document.createElement('div');
      slot.className = 'hud-weapon-slot';
      slot.dataset.unlocked = wId === 'fists' ? 'true' : 'false';
      slot.dataset.active = wId === 'fists' ? 'true' : 'false';
      slot.title = wId.toUpperCase();
      slot.append(createSvgIcon(getWeaponIconId(wId), 'ui-icon hud-slot-icon'));
      const num = document.createElement('span');
      num.className = 'hud-slot-num';
      num.textContent = String(idx + 1);
      slot.append(num);
      slotsRow.append(slot);
      this.weaponSlotEls.set(wId, slot);
    });

    weaponInfo.append(weaponTop, slotsRow);
    weaponCard.append(this.weaponIconWrap, weaponInfo);

    this.vitalsPanel.append(this.hpBarEl, utilRow, weaponCard);

    // Bottom-right rarity-framed powerup emblem dock
    this.itemsStripEl = document.createElement('div');
    this.itemsStripEl.id = 'hud-items-strip';
    this.itemsStripEl.className = 'hud-items-strip';
    this.itemsStripEl.dataset.empty = 'true';

    // Megabonk-style arcade combo streak badge
    this.comboBadgeEl = document.createElement('div');
    this.comboBadgeEl.id = 'hud-combo-badge';
    this.comboBadgeEl.className = 'hud-combo-badge';
    this.comboBadgeEl.dataset.visible = 'false';
    this.comboBadgeEl.dataset.tier = 'low';
    this.comboCountEl = document.createElement('span');
    this.comboCountEl.className = 'hud-combo-count';
    this.comboCountEl.textContent = '×2';
    const comboSub = document.createElement('span');
    comboSub.className = 'hud-combo-label';
    comboSub.textContent = 'STREAK';
    this.comboBadgeEl.append(this.comboCountEl, comboSub);

    container.append(
      this.stagePanel,
      this.bossBarEl,
      this.bannerEl,
      this.levelUpEl,
      this.interactEl,
      this.vitalsPanel,
      this.itemsStripEl,
      this.comboBadgeEl,
    );
  }

  public update(state: HudState): void {
    const setText = (el: HTMLElement, next: string): void => {
      if (el.textContent !== next) {
        el.textContent = next;
      }
    };
    const setWidth = (el: HTMLElement, pct: number): void => {
      const next = `${pct.toFixed(1)}%`;
      if (el.style.width !== next) {
        el.style.width = next;
      }
    };

    setText(this.stageLabelEl, `Stage ${state.xp.stage} · ${state.mapName} · Lv ${state.xp.playerLevel}`);
    setText(this.waveLabelEl, formatWaveLabel(state.wave, state.stageGateHint));

    const mapKey = state.mapId ?? 'urban';
    if (mapKey !== this.lastMapId) {
      this.lastMapId = mapKey;
      this.mapIconWrap.replaceChildren(createSvgIcon(getMapIconId(mapKey), 'ui-icon'));
    }

    const xpPct = Math.max(0, Math.min(100, state.xp.progressRatio * 100));
    setWidth(this.xpFillEl, xpPct);
    setText(this.xpTextEl, `${Math.floor(state.xp.currentXp)} / ${Math.floor(state.xp.requiredXp)} XP`);
    setText(this.timedChestEl, formatClock(state.timedChestCountdownSeconds));

    if (state.boss) {
      if (this.lastBossVisible !== 'true') {
        this.lastBossVisible = 'true';
        this.bossBarEl.dataset.visible = 'true';
      }
      setText(this.bossNameEl, state.boss.name);
      if (state.boss.totalCount && state.boss.totalCount > 1) {
        const rem = Math.max(0, state.boss.remainingCount ?? 1);
        if (this.bossGauntletEl.dataset.visible !== 'true') {
          this.bossGauntletEl.dataset.visible = 'true';
        }
        setText(this.bossGauntletEl, `SWAMP · ${rem}/${state.boss.totalCount} ALIVE`);
      } else if (this.bossGauntletEl.dataset.visible !== 'false') {
        this.bossGauntletEl.dataset.visible = 'false';
      }
      const bHp = Math.max(0, Math.ceil(state.boss.hp));
      const bMax = Math.max(1, Math.ceil(state.boss.maxHp));
      const bossPct = Math.max(0, Math.min(100, (bHp / bMax) * 100));
      setText(this.bossHpTextEl, `${bHp} / ${bMax}`);
      setWidth(this.bossFillEl, bossPct);

      if (bossPct >= this.bossGhostPct) {
        this.bossGhostPct = bossPct;
      } else {
        this.bossGhostPct += (bossPct - this.bossGhostPct) * 0.08;
      }
      setWidth(this.bossTrailEl, this.bossGhostPct);

      const phaseKey = state.boss.phase !== undefined ? String(state.boss.phase) : 'none';
      if (phaseKey !== this.lastBossPhaseKey) {
        this.lastBossPhaseKey = phaseKey;
        this.bossPhasesEl.replaceChildren();
        if (state.boss.phase !== undefined) {
          for (let p = 1; p <= 3; p += 1) {
            const pip = document.createElement('span');
            pip.className = 'hud-phase-pip';
            pip.dataset.lit = p <= state.boss.phase ? 'true' : 'false';
            this.bossPhasesEl.append(pip);
          }
        }
      }
    } else if (this.lastBossVisible !== 'false') {
      this.lastBossVisible = 'false';
      this.bossBarEl.dataset.visible = 'false';
      this.bossGhostPct = 100;
    }

    if (state.interactPrompt) {
      setText(
        this.interactLabelEl,
        state.interactPrompt.label.replace(/^Press E\s*—\s*/i, ''),
      );
      const affStr = String(state.interactPrompt.affordable);
      if (this.lastInteractAffordable !== affStr) {
        this.lastInteractAffordable = affStr;
        this.interactEl.dataset.affordable = affStr;
      }
      if (this.lastInteractVisible !== 'true') {
        this.lastInteractVisible = 'true';
        this.interactEl.dataset.visible = 'true';
      }
    } else if (this.lastInteractVisible !== 'false') {
      this.lastInteractVisible = 'false';
      this.interactEl.dataset.visible = 'false';
    }

    // Player HP bar + delayed ghost damage trail + state colors
    const hp = Math.max(0, Math.ceil(state.hp));
    const maxHp = Math.max(1, Math.ceil(state.maxHp));
    const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    setWidth(this.hpFillEl, hpPct);
    setText(this.hpTextEl, `${hp} / ${maxHp}`);
    if (hpPct >= this.hpGhostPct) {
      this.hpGhostPct = hpPct;
    } else {
      this.hpGhostPct += (hpPct - this.hpGhostPct) * 0.08;
    }
    setWidth(this.hpTrailEl, this.hpGhostPct);
    const nextHpState = hpPct <= 30 ? 'critical' : hpPct <= 60 ? 'wounded' : 'healthy';
    if (this.hpBarEl.dataset.state !== nextHpState) {
      this.hpBarEl.dataset.state = nextHpState;
    }

    // Dash cooldown meter
    const dashPct = Math.max(0, Math.min(100, (state.dashCooldownProgress ?? 1) * 100));
    setWidth(this.dashFillEl, dashPct);
    const nextDashReady = dashPct >= 99.5 ? 'true' : 'false';
    if (this.dashMeterEl.dataset.ready !== nextDashReady) {
      this.dashMeterEl.dataset.ready = nextDashReady;
    }

    // Pocket Medkit slot ([M])
    const kits = Math.max(0, Math.floor(state.medkitCharges ?? 0));
    setText(this.medkitCountEl, `×${kits}`);
    const nextKitReady = kits > 0 ? 'true' : 'false';
    const nextKitUrgent = kits > 0 && hpPct <= 40 ? 'true' : 'false';
    if (this.medkitSlotEl.dataset.ready !== nextKitReady) {
      this.medkitSlotEl.dataset.ready = nextKitReady;
    }
    if (this.medkitSlotEl.dataset.urgent !== nextKitUrgent) {
      this.medkitSlotEl.dataset.urgent = nextKitUrgent;
    }

    // Throwing Hatchet slot ([Q], unlocks Level 10)
    const throwUnlocked = Boolean(state.throwableUnlocked);
    const throwCharges = Math.max(0, Math.floor(state.throwableCharges ?? 0));
    setText(this.throwableCountEl, throwUnlocked ? `×${throwCharges}` : 'LV10');
    const nextThrowUnlocked = throwUnlocked ? 'true' : 'false';
    const nextThrowReady = throwUnlocked && throwCharges > 0 ? 'true' : 'false';
    if (this.throwableSlotEl.dataset.unlocked !== nextThrowUnlocked) {
      this.throwableSlotEl.dataset.unlocked = nextThrowUnlocked;
    }
    if (this.throwableSlotEl.dataset.ready !== nextThrowReady) {
      this.throwableSlotEl.dataset.ready = nextThrowReady;
    }

    // Gold & active weapon
    setText(this.goldValueEl, `${Math.max(0, Math.floor(state.gold))}`);
    setText(this.weaponValueEl, state.weaponName);
    setText(this.ammoValueEl, state.ammoLabel);
    const nextAmmoLow = String(state.ammoLow);
    if (this.ammoValueEl.dataset.low !== nextAmmoLow) {
      this.ammoValueEl.dataset.low = nextAmmoLow;
    }

    const wId = state.activeWeaponId ?? 'fists';
    if (wId !== this.lastWeaponId) {
      this.lastWeaponId = wId;
      this.weaponIconWrap.replaceChildren(
        createSvgIcon(getWeaponIconId(wId), 'ui-icon hud-weapon-svg'),
      );
    }

    const unlocked = state.unlockedWeaponIds ?? ['fists'];
    const slotsSig = `${wId}|${unlocked.join(',')}`;
    if (slotsSig !== this.lastWeaponSlotsSig) {
      this.lastWeaponSlotsSig = slotsSig;
      const unlockedSet = new Set(unlocked);
      for (const [id, el] of this.weaponSlotEls) {
        el.dataset.active = id === wId ? 'true' : 'false';
        el.dataset.unlocked = unlockedSet.has(id) ? 'true' : 'false';
      }
    }

    // Powerup & status emblem strip
    const sig = `${state.godMode ? 'G' : ''}|${state.slowed ? 'S' : ''}|${state.reviveCharges}|${state.items
      .map((i) => `${i.id}:${i.count}`)
      .join(',')}`;
    if (sig !== this.lastItemsSignature) {
      this.lastItemsSignature = sig;
      this.renderItemsStrip(state.items, state.godMode, state.slowed, state.reviveCharges);
    }

    // Megabonk arcade combo streak pill
    const combo = Math.max(0, Math.floor(state.comboCount ?? 0));
    if (combo >= 2) {
      this.comboBadgeEl.dataset.visible = 'true';
      this.comboBadgeEl.dataset.tier = combo >= 20 ? 'max' : combo >= 8 ? 'high' : 'low';
      if (combo !== this.lastComboShown) {
        this.lastComboShown = combo;
        this.comboCountEl.textContent = `×${combo}`;
        this.comboBadgeEl.classList.remove('combo-pop');
        void this.comboBadgeEl.offsetWidth;
        this.comboBadgeEl.classList.add('combo-pop');
      }
    } else if (this.lastComboShown !== 0) {
      this.lastComboShown = 0;
      this.comboBadgeEl.dataset.visible = 'false';
    }
  }

  public showStageBanner(clearedStage: number, newLevel: number): void {
    this.showLevelUpBanner(clearedStage, newLevel, '+1 MEDKIT');
  }

  public showLevelUpBanner(clearedStage: number, newLevel: number, bonusSubtitle?: string): void {
    this.levelUpKickerEl.textContent = `STAGE ${clearedStage} CLEARED`;
    this.levelUpTitleEl.textContent = 'LEVEL UP';
    this.levelUpDetailEl.textContent = bonusSubtitle
      ? `LEVEL ${newLevel} · ${bonusSubtitle}`
      : `LEVEL ${newLevel}`;
    this.levelUpEl.dataset.visible = 'false';
    void this.levelUpEl.offsetWidth;
    this.levelUpEl.dataset.visible = 'true';
    this.levelUpRemaining = LEVEL_UP_DURATION_SECONDS;
  }

  public showBanner(text: string, tone: BannerTone = 'stage'): void {
    const iconName =
      tone === 'boss'
        ? 'skull'
        : tone === 'item'
          ? 'chest'
          : tone === 'weapon'
            ? 'weapon_melee'
            : tone === 'stage'
              ? 'crown'
              : 'spark';
    this.bannerIconWrap.replaceChildren(createSvgIcon(iconName, 'ui-icon'));
    this.bannerTextEl.textContent = text;
    this.bannerEl.dataset.tone = tone;
    this.bannerEl.dataset.visible = 'true';
    this.bannerRemaining = BANNER_DURATION_SECONDS;
  }

  public tick(dt: number): void {
    const safeDt = Math.max(0, dt);
    if (this.bannerRemaining > 0) {
      this.bannerRemaining = Math.max(0, this.bannerRemaining - safeDt);
      if (this.bannerRemaining <= 0) {
        this.bannerEl.dataset.visible = 'false';
      }
    }
    if (this.levelUpRemaining > 0) {
      this.levelUpRemaining = Math.max(0, this.levelUpRemaining - safeDt);
      if (this.levelUpRemaining <= 0) {
        this.levelUpEl.dataset.visible = 'false';
      }
    }
  }

  public clearBanner(): void {
    this.bannerRemaining = 0;
    this.bannerEl.dataset.visible = 'false';
    this.levelUpRemaining = 0;
    this.levelUpEl.dataset.visible = 'false';
  }

  public dispose(): void {
    this.stagePanel.remove();
    this.bossBarEl.remove();
    this.bannerEl.remove();
    this.levelUpEl.remove();
    this.interactEl.remove();
    this.vitalsPanel.remove();
    this.itemsStripEl.remove();
    this.comboBadgeEl.remove();
  }

  private renderItemsStrip(
    items: HudItemEntry[],
    godMode: boolean,
    slowed: boolean,
    reviveCharges: number,
  ): void {
    this.itemsStripEl.replaceChildren();
    if (items.length === 0 && !godMode && !slowed && reviveCharges <= 0) {
      this.itemsStripEl.dataset.empty = 'true';
      return;
    }
    this.itemsStripEl.dataset.empty = 'false';

    const statusRow = document.createElement('div');
    statusRow.className = 'hud-status-row';
    if (slowed) {
      const slowTag = document.createElement('span');
      slowTag.className = 'hud-status-pill hud-slow-tag';
      slowTag.append(createSvgIcon('snowflake', 'ui-icon hud-status-icon'));
      const t = document.createElement('span');
      t.textContent = 'SLOWED';
      slowTag.append(t);
      statusRow.append(slowTag);
    }
    if (reviveCharges > 0) {
      const revTag = document.createElement('span');
      revTag.className = 'hud-status-pill hud-revive-tag';
      revTag.append(createSvgIcon('item_second_wind', 'ui-icon hud-status-icon'));
      const t = document.createElement('span');
      t.textContent = `REVIVE ×${reviveCharges}`;
      revTag.append(t);
      statusRow.append(revTag);
    }
    if (godMode) {
      const godTag = document.createElement('span');
      godTag.className = 'hud-status-pill hud-god-tag';
      godTag.append(createSvgIcon('shield', 'ui-icon hud-status-icon'));
      const t = document.createElement('span');
      t.textContent = 'GOD';
      godTag.append(t);
      statusRow.append(godTag);
    }
    if (statusRow.childElementCount > 0) {
      this.itemsStripEl.append(statusRow);
    }

    if (items.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'hud-powerup-grid';
      for (const item of items) {
        const tile = document.createElement('div');
        tile.className = 'hud-item-tile';
        tile.dataset.rarity = item.rarity;
        tile.title = item.count > 1 ? `${item.name} ×${item.count}` : item.name;
        tile.setAttribute('aria-label', tile.title);

        tile.append(createSvgIcon(getItemIconId(item.id), 'ui-icon hud-item-svg'));
        if (item.count > 1) {
          const stack = document.createElement('span');
          stack.className = 'hud-item-stack';
          stack.textContent = `×${item.count}`;
          tile.append(stack);
        }
        grid.append(tile);
      }
      this.itemsStripEl.append(grid);
    }
  }
}
