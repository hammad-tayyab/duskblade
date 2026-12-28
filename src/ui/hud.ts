import type { ItemRarity } from '../data';
import type { WaveStatusSnapshot } from '../systems/waves';
import type { XpSnapshot } from '../systems/xp';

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
  weaponName: string;
  ammoLabel: string;
  ammoLow: boolean;
  slowed: boolean;
  wave: WaveStatusSnapshot;
  xp: XpSnapshot;
  timedChestCountdownSeconds: number;
  interactPrompt: { label: string; affordable: boolean } | null;
  boss: { name: string; hp: number; maxHp: number; phase?: number } | null;
  items: HudItemEntry[];
  reviveCharges: number;
  godMode: boolean;
  stageGateHint: string | null;
}

export type BannerTone = 'stage' | 'item' | 'boss' | 'weapon' | 'debug';

const BANNER_DURATION_SECONDS = 2.6;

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
    return `Wave 1 / ${wave.totalWaves} · Wave 2 in ${secs}s`;
  }
  if (wave.wave2OverlappedWave1 && (wave.wave1Alive > 0 || wave.wave1RemainingToSpawn > 0)) {
    return `Wave 2 / ${wave.totalWaves} (Overlap)`;
  }
  return `Wave 2 / ${wave.totalWaves}`;
}

export class HudOverlay {
  private readonly stagePanel: HTMLDivElement;
  private readonly stageLabelEl: HTMLSpanElement;
  private readonly waveLabelEl: HTMLSpanElement;
  private readonly xpFillEl: HTMLDivElement;
  private readonly xpTextEl: HTMLSpanElement;
  private readonly timedChestEl: HTMLSpanElement;

  private readonly bossBarEl: HTMLDivElement;
  private readonly bossNameEl: HTMLSpanElement;
  private readonly bossHpTextEl: HTMLSpanElement;
  private readonly bossFillEl: HTMLDivElement;

  private readonly bannerEl: HTMLDivElement;
  private readonly interactEl: HTMLDivElement;

  private readonly vitalsPanel: HTMLDivElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly goldValueEl: HTMLSpanElement;
  private readonly weaponValueEl: HTMLSpanElement;
  private readonly ammoValueEl: HTMLSpanElement;

  private readonly itemsStripEl: HTMLDivElement;
  private lastItemsSignature = '';

  private bannerRemaining = 0;

  public constructor(container: HTMLElement) {
    // Top-center stage, wave timer & stage XP bar
    this.stagePanel = document.createElement('div');
    this.stagePanel.id = 'hud-stage-panel';
    this.stagePanel.className = 'hud-stage-panel';
    this.stagePanel.setAttribute('aria-label', 'Stage progress and wave status');

    const header = document.createElement('div');
    header.className = 'hud-stage-header';

    this.stageLabelEl = document.createElement('span');
    this.stageLabelEl.id = 'hud-stage-label';
    this.stageLabelEl.className = 'hud-stage-label';
    this.stageLabelEl.textContent = 'Stage 1 · Lv 1';

    this.waveLabelEl = document.createElement('span');
    this.waveLabelEl.id = 'hud-wave-label';
    this.waveLabelEl.className = 'hud-wave-label';
    this.waveLabelEl.textContent = 'Wave 1 / 2 · Wave 2 in 60s';

    header.append(this.stageLabelEl, this.waveLabelEl);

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

    this.timedChestEl = document.createElement('span');
    this.timedChestEl.id = 'hud-timed-chest';
    this.timedChestEl.className = 'hud-timed-chest';
    this.timedChestEl.textContent = 'Timed chest in 1:30';

    const subRow = document.createElement('div');
    subRow.className = 'hud-stage-subrow';
    subRow.append(this.timedChestEl);

    this.stagePanel.append(header, xpRow, subRow);

    // Boss HP bar (shown only while a boss is active)
    this.bossBarEl = document.createElement('div');
    this.bossBarEl.id = 'hud-boss-bar';
    this.bossBarEl.className = 'hud-boss-bar';
    this.bossBarEl.dataset.visible = 'false';

    const bossHeader = document.createElement('div');
    bossHeader.className = 'hud-boss-header';
    this.bossNameEl = document.createElement('span');
    this.bossNameEl.textContent = 'Iron Golem';
    this.bossHpTextEl = document.createElement('span');
    this.bossHpTextEl.textContent = '0 / 0';
    bossHeader.append(this.bossNameEl, this.bossHpTextEl);

    const bossTrack = document.createElement('div');
    bossTrack.className = 'hud-boss-track';
    this.bossFillEl = document.createElement('div');
    this.bossFillEl.className = 'hud-boss-fill';
    bossTrack.append(this.bossFillEl);

    this.bossBarEl.append(bossHeader, bossTrack);

    // Non-blocking banner toast
    this.bannerEl = document.createElement('div');
    this.bannerEl.id = 'hud-stage-banner';
    this.bannerEl.className = 'hud-stage-banner';
    this.bannerEl.dataset.visible = 'false';
    this.bannerEl.dataset.tone = 'stage';
    this.bannerEl.setAttribute('role', 'status');
    this.bannerEl.setAttribute('aria-live', 'polite');

    // Interact prompt near chests
    this.interactEl = document.createElement('div');
    this.interactEl.id = 'hud-interact-prompt';
    this.interactEl.className = 'hud-interact-prompt';
    this.interactEl.dataset.visible = 'false';
    this.interactEl.dataset.affordable = 'true';

    // Bottom-left vitals (HP bar + gold + active weapon)
    this.vitalsPanel = document.createElement('div');
    this.vitalsPanel.id = 'hud-vitals-panel';
    this.vitalsPanel.className = 'hud-vitals-panel';

    const hpBar = document.createElement('div');
    hpBar.id = 'player-hp-bar';
    hpBar.className = 'player-hp-bar';
    hpBar.setAttribute('aria-label', 'Player health');

    const hpHeader = document.createElement('div');
    hpHeader.className = 'player-hp-label';
    const hpTitle = document.createElement('span');
    hpTitle.textContent = 'HP';
    this.hpTextEl = document.createElement('span');
    this.hpTextEl.textContent = '100 / 100';
    hpHeader.append(hpTitle, this.hpTextEl);

    const hpTrack = document.createElement('div');
    hpTrack.className = 'player-hp-track';
    this.hpFillEl = document.createElement('div');
    this.hpFillEl.className = 'player-hp-fill';
    hpTrack.append(this.hpFillEl);

    hpBar.append(hpHeader, hpTrack);

    const metaRow = document.createElement('div');
    metaRow.className = 'hud-meta-row';

    const goldChip = document.createElement('div');
    goldChip.className = 'hud-gold-chip';
    const goldLabel = document.createElement('span');
    goldLabel.className = 'hud-meta-label';
    goldLabel.textContent = 'Gold';
    this.goldValueEl = document.createElement('span');
    this.goldValueEl.id = 'hud-gold-value';
    this.goldValueEl.className = 'hud-gold-value';
    this.goldValueEl.textContent = '0';
    goldChip.append(goldLabel, this.goldValueEl);

    const weaponGroup = document.createElement('div');
    weaponGroup.className = 'hud-weapon-chip';
    this.weaponValueEl = document.createElement('span');
    this.weaponValueEl.className = 'hud-weapon-label';
    this.weaponValueEl.textContent = 'Fists';
    this.ammoValueEl = document.createElement('span');
    this.ammoValueEl.id = 'hud-ammo-value';
    this.ammoValueEl.className = 'hud-ammo-label';
    this.ammoValueEl.textContent = '∞';
    weaponGroup.append(this.weaponValueEl, this.ammoValueEl);

    metaRow.append(goldChip, weaponGroup);
    this.vitalsPanel.append(hpBar, metaRow);

    // Bottom-right compact acquired items strip
    this.itemsStripEl = document.createElement('div');
    this.itemsStripEl.id = 'hud-items-strip';
    this.itemsStripEl.className = 'hud-items-strip';
    this.itemsStripEl.dataset.empty = 'true';

    container.append(
      this.stagePanel,
      this.bossBarEl,
      this.bannerEl,
      this.interactEl,
      this.vitalsPanel,
      this.itemsStripEl,
    );
  }

  public update(state: HudState): void {
    this.stageLabelEl.textContent = `Stage ${state.xp.stage} · ${state.mapName} · Lv ${state.xp.playerLevel}`;
    this.waveLabelEl.textContent = formatWaveLabel(state.wave, state.stageGateHint);

    const xpPct = Math.max(0, Math.min(100, state.xp.progressRatio * 100));
    this.xpFillEl.style.width = `${xpPct.toFixed(1)}%`;
    this.xpTextEl.textContent = `${Math.floor(state.xp.currentXp)} / ${Math.floor(state.xp.requiredXp)} XP`;
    this.timedChestEl.textContent = `Timed chest in ${formatClock(state.timedChestCountdownSeconds)}`;

    if (state.boss) {
      this.bossBarEl.dataset.visible = 'true';
      this.bossNameEl.textContent = state.boss.phase
        ? `${state.boss.name} · Phase ${state.boss.phase}`
        : state.boss.name;
      const bHp = Math.max(0, Math.ceil(state.boss.hp));
      const bMax = Math.max(1, Math.ceil(state.boss.maxHp));
      this.bossHpTextEl.textContent = `${bHp} / ${bMax}`;
      this.bossFillEl.style.width = `${Math.max(0, Math.min(100, (bHp / bMax) * 100)).toFixed(1)}%`;
    } else {
      this.bossBarEl.dataset.visible = 'false';
    }

    if (state.interactPrompt) {
      this.interactEl.textContent = state.interactPrompt.label;
      this.interactEl.dataset.affordable = String(state.interactPrompt.affordable);
      this.interactEl.dataset.visible = 'true';
    } else {
      this.interactEl.dataset.visible = 'false';
    }

    const hp = Math.max(0, Math.ceil(state.hp));
    const maxHp = Math.max(1, Math.ceil(state.maxHp));
    const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    this.hpFillEl.style.width = `${hpPct.toFixed(1)}%`;
    this.hpTextEl.textContent = `${hp} / ${maxHp}`;

    this.goldValueEl.textContent = `${Math.max(0, Math.floor(state.gold))}`;
    this.weaponValueEl.textContent = state.weaponName;
    this.ammoValueEl.textContent = state.ammoLabel;
    this.ammoValueEl.dataset.low = String(state.ammoLow);

    const sig = `${state.godMode ? 'G' : ''}|${state.slowed ? 'S' : ''}|${state.reviveCharges}|${state.items
      .map((i) => `${i.id}:${i.count}`)
      .join(',')}`;
    if (sig !== this.lastItemsSignature) {
      this.lastItemsSignature = sig;
      this.renderItemsStrip(state.items, state.godMode, state.slowed);
    }
  }

  public showStageBanner(clearedStage: number, newLevel: number): void {
    this.showBanner(`Stage ${clearedStage} Cleared · Level ${newLevel}`, 'stage');
  }

  public showBanner(text: string, tone: BannerTone = 'stage'): void {
    this.bannerEl.textContent = text;
    this.bannerEl.dataset.tone = tone;
    this.bannerEl.dataset.visible = 'true';
    this.bannerRemaining = BANNER_DURATION_SECONDS;
  }

  public tick(dt: number): void {
    if (this.bannerRemaining <= 0) {
      return;
    }
    this.bannerRemaining = Math.max(0, this.bannerRemaining - Math.max(0, dt));
    if (this.bannerRemaining <= 0) {
      this.bannerEl.dataset.visible = 'false';
    }
  }

  public clearBanner(): void {
    this.bannerRemaining = 0;
    this.bannerEl.dataset.visible = 'false';
  }

  public dispose(): void {
    this.stagePanel.remove();
    this.bossBarEl.remove();
    this.bannerEl.remove();
    this.interactEl.remove();
    this.vitalsPanel.remove();
    this.itemsStripEl.remove();
  }

  private renderItemsStrip(items: HudItemEntry[], godMode: boolean, slowed: boolean): void {
    this.itemsStripEl.replaceChildren();
    if (items.length === 0 && !godMode && !slowed) {
      this.itemsStripEl.dataset.empty = 'true';
      return;
    }
    this.itemsStripEl.dataset.empty = 'false';

    if (slowed) {
      const slowTag = document.createElement('span');
      slowTag.className = 'hud-slow-tag';
      slowTag.textContent = 'SLOWED';
      this.itemsStripEl.append(slowTag);
    }

    if (godMode) {
      const godTag = document.createElement('span');
      godTag.className = 'hud-god-tag';
      godTag.textContent = 'GOD';
      this.itemsStripEl.append(godTag);
    }

    for (const item of items) {
      const chip = document.createElement('span');
      chip.className = 'hud-item-chip';
      chip.dataset.rarity = item.rarity;

      const dot = document.createElement('span');
      dot.className = 'hud-rarity-dot';
      const label = document.createElement('span');
      label.textContent = item.count > 1 ? `${item.name} ×${item.count}` : item.name;
      chip.append(dot, label);
      this.itemsStripEl.append(chip);
    }
  }
}
