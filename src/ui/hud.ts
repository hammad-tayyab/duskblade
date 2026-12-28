import type { WaveStatusSnapshot } from '../systems/waves';
import type { XpSnapshot } from '../systems/xp';

export interface HudState {
  hp: number;
  maxHp: number;
  gold: number;
  weaponName: string;
  wave: WaveStatusSnapshot;
  xp: XpSnapshot;
}

const BANNER_DURATION_SECONDS = 2.6;

function formatWaveLabel(wave: WaveStatusSnapshot): string {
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
  private readonly bannerEl: HTMLDivElement;

  private readonly vitalsPanel: HTMLDivElement;
  private readonly hpFillEl: HTMLDivElement;
  private readonly hpTextEl: HTMLSpanElement;
  private readonly goldValueEl: HTMLSpanElement;
  private readonly weaponValueEl: HTMLSpanElement;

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
    this.stagePanel.append(header, xpRow);

    // Non-blocking stage clear banner toast
    this.bannerEl = document.createElement('div');
    this.bannerEl.id = 'hud-stage-banner';
    this.bannerEl.className = 'hud-stage-banner';
    this.bannerEl.dataset.visible = 'false';
    this.bannerEl.setAttribute('role', 'status');
    this.bannerEl.setAttribute('aria-live', 'polite');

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

    this.weaponValueEl = document.createElement('span');
    this.weaponValueEl.className = 'hud-weapon-label';
    this.weaponValueEl.textContent = 'Fists';

    metaRow.append(goldChip, this.weaponValueEl);
    this.vitalsPanel.append(hpBar, metaRow);

    container.append(this.stagePanel, this.bannerEl, this.vitalsPanel);
  }

  public update(state: HudState): void {
    this.stageLabelEl.textContent = `Stage ${state.xp.stage} · Lv ${state.xp.playerLevel}`;
    this.waveLabelEl.textContent = formatWaveLabel(state.wave);

    const xpPct = Math.max(0, Math.min(100, state.xp.progressRatio * 100));
    this.xpFillEl.style.width = `${xpPct.toFixed(1)}%`;
    this.xpTextEl.textContent = `${Math.floor(state.xp.currentXp)} / ${Math.floor(state.xp.requiredXp)} XP`;

    const hp = Math.max(0, Math.ceil(state.hp));
    const maxHp = Math.max(1, Math.ceil(state.maxHp));
    const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    this.hpFillEl.style.width = `${hpPct.toFixed(1)}%`;
    this.hpTextEl.textContent = `${hp} / ${maxHp}`;

    this.goldValueEl.textContent = `${Math.max(0, Math.floor(state.gold))}`;
    this.weaponValueEl.textContent = state.weaponName;
  }

  public showStageBanner(clearedStage: number, newLevel: number): void {
    this.bannerEl.textContent = `Stage ${clearedStage} Cleared · Level ${newLevel}`;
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
    this.bannerEl.remove();
    this.vitalsPanel.remove();
  }
}
