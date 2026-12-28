export class XpRuleError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = 'XpRuleError';
    this.code = code;
  }
}

export interface XpAddResult {
  stageCleared: boolean;
  clearedStage: number | null;
  stage: number;
  playerLevel: number;
  currentXp: number;
  requiredXp: number;
}

export interface XpSnapshot {
  stage: number;
  playerLevel: number;
  currentXp: number;
  requiredXp: number;
  progressRatio: number;
  stagesCleared: number;
}

export class XpTracker {
  private readonly totalStages: number;
  private stage = 1;
  private currentXp = 0;
  private requiredXp: number;
  private stagesCleared = 0;

  public constructor(initialRequiredXp: number, totalStages = 35) {
    if (!Number.isFinite(initialRequiredXp) || initialRequiredXp <= 0) {
      throw new XpRuleError(
        'INVALID_REQUIRED_XP',
        `initialRequiredXp must be a finite number > 0, got ${initialRequiredXp}.`,
      );
    }
    this.requiredXp = initialRequiredXp;
    this.totalStages = Math.max(1, Math.floor(totalStages));
  }

  public addXp(amount: number, getNextStageRequiredXp: (nextStage: number) => number): XpAddResult {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new XpRuleError(
        'INVALID_XP_AMOUNT',
        `XP amount must be a finite number >= 0, got ${amount}.`,
      );
    }

    this.currentXp += amount;
    if (this.currentXp >= this.requiredXp) {
      const clearedStage = this.stage;
      this.currentXp -= this.requiredXp;
      this.stagesCleared += 1;
      this.stage = Math.min(this.totalStages, this.stage + 1);
      const nextRequired = getNextStageRequiredXp(this.stage);
      if (!Number.isFinite(nextRequired) || nextRequired <= 0) {
        throw new XpRuleError(
          'INVALID_REQUIRED_XP',
          `Next stage required XP must be a finite number > 0, got ${nextRequired}.`,
        );
      }
      this.requiredXp = nextRequired;
      return {
        stageCleared: true,
        clearedStage,
        stage: this.stage,
        playerLevel: this.stage,
        currentXp: this.currentXp,
        requiredXp: this.requiredXp,
      };
    }

    return {
      stageCleared: false,
      clearedStage: null,
      stage: this.stage,
      playerLevel: this.stage,
      currentXp: this.currentXp,
      requiredXp: this.requiredXp,
    };
  }

  public isStageBarFilled(): boolean {
    return this.currentXp >= this.requiredXp;
  }

  public recordXp(amount: number): {
    barJustFilled: boolean;
    barFilled: boolean;
    currentXp: number;
    requiredXp: number;
  } {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new XpRuleError(
        'INVALID_XP_AMOUNT',
        `XP amount must be a finite number >= 0, got ${amount}.`,
      );
    }
    const wasFilled = this.currentXp >= this.requiredXp;
    this.currentXp += amount;
    const barFilled = this.currentXp >= this.requiredXp;
    return {
      barJustFilled: !wasFilled && barFilled,
      barFilled,
      currentXp: this.currentXp,
      requiredXp: this.requiredXp,
    };
  }

  public commitStageClear(
    getNextStageRequiredXp: (nextStage: number) => number,
    clearOverflow = false,
  ): XpAddResult {
    const clearedStage = this.stage;
    this.currentXp = clearOverflow ? 0 : Math.max(0, this.currentXp - this.requiredXp);
    this.stagesCleared += 1;
    this.stage = Math.min(this.totalStages, this.stage + 1);
    const nextRequired = getNextStageRequiredXp(this.stage);
    if (!Number.isFinite(nextRequired) || nextRequired <= 0) {
      throw new XpRuleError(
        'INVALID_REQUIRED_XP',
        `Next stage required XP must be a finite number > 0, got ${nextRequired}.`,
      );
    }
    this.requiredXp = nextRequired;
    return {
      stageCleared: true,
      clearedStage,
      stage: this.stage,
      playerLevel: this.stage,
      currentXp: this.currentXp,
      requiredXp: this.requiredXp,
    };
  }

  public getSnapshot(): XpSnapshot {
    const progressRatio = Math.max(0, Math.min(1, this.currentXp / this.requiredXp));
    return {
      stage: this.stage,
      playerLevel: this.stage,
      currentXp: this.currentXp,
      requiredXp: this.requiredXp,
      progressRatio,
      stagesCleared: this.stagesCleared,
    };
  }

  public reset(stage1RequiredXp: number): void {
    this.resetToStage(1, stage1RequiredXp);
  }

  public resetToStage(stage: number, requiredXp: number): void {
    if (!Number.isFinite(requiredXp) || requiredXp <= 0) {
      throw new XpRuleError(
        'INVALID_REQUIRED_XP',
        `requiredXp must be a finite number > 0, got ${requiredXp}.`,
      );
    }
    const clampedStage = Math.min(this.totalStages, Math.max(1, Math.floor(stage)));
    this.stage = clampedStage;
    this.currentXp = 0;
    this.requiredXp = requiredXp;
    this.stagesCleared = clampedStage - 1;
  }
}
