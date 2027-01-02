export interface RawMoveInput {
  forward: number;
  strafe: number;
}

export interface MouseDelta {
  x: number;
  y: number;
}

const MAX_MOUSE_DELTA_PX = 300;

const PREVENT_DEFAULT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const JUMP_CODES = new Set(['Space']);
const DASH_CODES = new Set(['ShiftLeft', 'ShiftRight']);
const ATTACK_CODES = new Set(['KeyF', 'KeyJ']);
const RESTART_CODES = new Set(['KeyR']);
const INTERACT_CODES = new Set(['KeyE']);
const MEDKIT_CODES = new Set(['KeyM']);
const THROW_CODES = new Set(['KeyQ']);
const DEBUG_SKIP_STAGE_CODES = new Set(['KeyK']);
const DEBUG_GIVE_WEAPON_CODES = new Set(['KeyU']);
const DEBUG_GOD_MODE_CODES = new Set(['KeyG']);
const PAUSE_CODES = new Set(['KeyP']);
const WEAPON_SLOT_CODES = new Map<string, number>([
  ['Digit1', 0],
  ['Digit2', 1],
  ['Digit3', 2],
  ['Digit4', 3],
  ['Digit5', 4],
  ['Digit6', 5],
  ['Digit7', 6],
  ['Digit8', 7],
  ['Digit9', 8],
]);

function clampMouseDelta(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(Math.max(value, -MAX_MOUSE_DELTA_PX), MAX_MOUSE_DELTA_PX);
}

export class DesktopInput {
  private readonly targetElement: HTMLElement;
  private readonly pressedKeys = new Set<string>();
  private jumpQueued = false;
  private dashQueued = false;
  private attackQueued = false;
  private attackHeld = false;
  private restartQueued = false;
  private interactQueued = false;
  private medkitQueued = false;
  private throwQueued = false;
  private debugSkipStageQueued = false;
  private debugGiveWeaponQueued = false;
  private debugGodModeQueued = false;
  private pauseQueued = false;
  private weaponSlotQueued: number | null = null;
  private pendingMouseX = 0;
  private pendingMouseY = 0;
  private pointerLocked = false;
  private touchMode = false;
  private touchForward = 0;
  private touchStrafe = 0;
  private touchAttackHeld = false;
  private disposed = false;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onKeyUpBound: (event: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (event: MouseEvent) => void;
  private readonly onMouseDownBound: (event: MouseEvent) => void;
  private readonly onMouseUpBound: (event: MouseEvent) => void;
  private readonly onClickBound: () => void;
  private readonly onPointerLockChangeBound: () => void;
  private readonly onBlurBound: () => void;

  public constructor(targetElement: HTMLElement) {
    this.targetElement = targetElement;

    this.onKeyDownBound = (event: KeyboardEvent): void => {
      if (PREVENT_DEFAULT_CODES.has(event.code)) {
        event.preventDefault();
      }
      if (!event.repeat) {
        if (JUMP_CODES.has(event.code)) {
          this.jumpQueued = true;
        }
        if (DASH_CODES.has(event.code)) {
          this.dashQueued = true;
        }
        if (ATTACK_CODES.has(event.code)) {
          this.attackQueued = true;
        }
        if (RESTART_CODES.has(event.code)) {
          this.restartQueued = true;
        }
        if (INTERACT_CODES.has(event.code)) {
          this.interactQueued = true;
        }
        if (MEDKIT_CODES.has(event.code)) {
          this.medkitQueued = true;
        }
        if (THROW_CODES.has(event.code)) {
          this.throwQueued = true;
        }
        if (DEBUG_SKIP_STAGE_CODES.has(event.code)) {
          this.debugSkipStageQueued = true;
        }
        if (DEBUG_GIVE_WEAPON_CODES.has(event.code)) {
          this.debugGiveWeaponQueued = true;
        }
        if (DEBUG_GOD_MODE_CODES.has(event.code)) {
          this.debugGodModeQueued = true;
        }
        if (PAUSE_CODES.has(event.code)) {
          this.pauseQueued = true;
        }
        const slotIndex = WEAPON_SLOT_CODES.get(event.code);
        if (slotIndex !== undefined) {
          this.weaponSlotQueued = slotIndex;
        }
      }
      if (ATTACK_CODES.has(event.code)) {
        this.attackHeld = true;
      }
      this.pressedKeys.add(event.code);
    };

    this.onKeyUpBound = (event: KeyboardEvent): void => {
      if (ATTACK_CODES.has(event.code)) {
        this.attackHeld = false;
      }
      this.pressedKeys.delete(event.code);
    };

    this.onMouseMoveBound = (event: MouseEvent): void => {
      if (!this.pointerLocked) {
        return;
      }
      this.pendingMouseX += clampMouseDelta(event.movementX);
      this.pendingMouseY += clampMouseDelta(event.movementY);
    };

    this.onMouseDownBound = (event: MouseEvent): void => {
      if (this.pointerLocked && event.button === 0) {
        this.attackQueued = true;
        this.attackHeld = true;
      }
    };

    this.onMouseUpBound = (event: MouseEvent): void => {
      if (event.button === 0) {
        this.attackHeld = false;
      }
    };

    this.onClickBound = (): void => {
      if (this.touchMode || this.pointerLocked || typeof this.targetElement.requestPointerLock !== 'function') {
        return;
      }
      try {
        const result = this.targetElement.requestPointerLock() as unknown;
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => {
            // Pointer lock can be rejected by browser policy (e.g., rapid re-lock after Esc)
          });
        }
      } catch {
        // Ignore synchronous pointer lock rejection
      }
    };

    this.onPointerLockChangeBound = (): void => {
      const nextLocked = document.pointerLockElement === this.targetElement;
      if (this.pointerLocked && !nextLocked) {
        this.pressedKeys.clear();
        this.jumpQueued = false;
        this.dashQueued = false;
        this.attackQueued = false;
        this.attackHeld = false;
        this.restartQueued = false;
        this.interactQueued = false;
        this.medkitQueued = false;
        this.throwQueued = false;
        this.debugSkipStageQueued = false;
        this.debugGiveWeaponQueued = false;
        this.debugGodModeQueued = false;
        this.pauseQueued = false;
        this.weaponSlotQueued = null;
        this.pendingMouseX = 0;
        this.pendingMouseY = 0;
      }
      this.pointerLocked = nextLocked;
    };

    this.onBlurBound = (): void => {
      this.pressedKeys.clear();
      this.jumpQueued = false;
      this.dashQueued = false;
      this.attackQueued = false;
      this.attackHeld = false;
      this.restartQueued = false;
      this.interactQueued = false;
      this.medkitQueued = false;
      this.throwQueued = false;
      this.debugSkipStageQueued = false;
      this.debugGiveWeaponQueued = false;
      this.debugGodModeQueued = false;
      this.pauseQueued = false;
      this.weaponSlotQueued = null;
      this.pendingMouseX = 0;
      this.pendingMouseY = 0;
      this.touchForward = 0;
      this.touchStrafe = 0;
      this.touchAttackHeld = false;
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('blur', this.onBlurBound);
    this.targetElement.addEventListener('click', this.onClickBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
  }

  public getRawMoveInput(): RawMoveInput {
    let forward = 0;
    let strafe = 0;

    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) {
      forward += 1;
    }
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) {
      forward -= 1;
    }
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) {
      strafe += 1;
    }
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) {
      strafe -= 1;
    }

    if (forward === 0 && strafe === 0 && (this.touchForward !== 0 || this.touchStrafe !== 0)) {
      return {
        forward: Math.max(-1, Math.min(1, this.touchForward)),
        strafe: Math.max(-1, Math.min(1, this.touchStrafe)),
      };
    }

    return { forward, strafe };
  }

  public setTouchMode(enabled: boolean): void {
    this.touchMode = enabled;
    if (enabled && this.pointerLocked) {
      this.releasePointerLock();
    }
  }

  public setTouchMove(forward: number, strafe: number): void {
    this.touchForward = Number.isFinite(forward) ? Math.max(-1, Math.min(1, forward)) : 0;
    this.touchStrafe = Number.isFinite(strafe) ? Math.max(-1, Math.min(1, strafe)) : 0;
  }

  public addLookDelta(dx: number, dy: number): void {
    this.pendingMouseX += clampMouseDelta(dx);
    this.pendingMouseY += clampMouseDelta(dy);
  }

  public triggerJump(): void {
    this.jumpQueued = true;
  }

  public triggerDash(): void {
    this.dashQueued = true;
  }

  public setTouchAttackHeld(held: boolean): void {
    if (held && !this.touchAttackHeld) {
      this.attackQueued = true;
    }
    this.touchAttackHeld = held;
  }

  public triggerInteract(): void {
    this.interactQueued = true;
  }

  public triggerMedkit(): void {
    this.medkitQueued = true;
  }

  public triggerThrow(): void {
    this.throwQueued = true;
  }

  public triggerPause(): void {
    this.pauseQueued = true;
  }

  public triggerWeaponSlot(slotIndex: number): void {
    if (Number.isInteger(slotIndex) && slotIndex >= 0 && slotIndex <= 8) {
      this.weaponSlotQueued = slotIndex;
    }
  }

  public resetTouchState(): void {
    this.touchForward = 0;
    this.touchStrafe = 0;
    this.touchAttackHeld = false;
  }

  public consumeJumpRequest(): boolean {
    const requested = this.jumpQueued;
    this.jumpQueued = false;
    return requested;
  }

  public consumeDashRequest(): boolean {
    const requested = this.dashQueued;
    this.dashQueued = false;
    return requested;
  }

  public consumeAttackRequest(): boolean {
    const requested = this.attackQueued;
    this.attackQueued = false;
    return requested;
  }

  public isAttackHeld(): boolean {
    return this.attackHeld || this.touchAttackHeld;
  }

  public consumeRestartRequest(): boolean {
    const requested = this.restartQueued;
    this.restartQueued = false;
    return requested;
  }

  public consumeInteractRequest(): boolean {
    const requested = this.interactQueued;
    this.interactQueued = false;
    return requested;
  }

  public consumeMedkitRequest(): boolean {
    const requested = this.medkitQueued;
    this.medkitQueued = false;
    return requested;
  }

  public consumeThrowRequest(): boolean {
    const requested = this.throwQueued;
    this.throwQueued = false;
    return requested;
  }

  public consumeDebugSkipStageRequest(): boolean {
    const requested = this.debugSkipStageQueued;
    this.debugSkipStageQueued = false;
    return requested;
  }

  public consumeDebugGiveWeaponRequest(): boolean {
    const requested = this.debugGiveWeaponQueued;
    this.debugGiveWeaponQueued = false;
    return requested;
  }

  public consumeDebugGodModeRequest(): boolean {
    const requested = this.debugGodModeQueued;
    this.debugGodModeQueued = false;
    return requested;
  }

  public consumePauseRequest(): boolean {
    const requested = this.pauseQueued;
    this.pauseQueued = false;
    return requested;
  }

  public consumeWeaponSlotRequest(): number | null {
    const slot = this.weaponSlotQueued;
    this.weaponSlotQueued = null;
    return slot;
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement === this.targetElement && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore browser exit errors
      }
    }
  }

  public consumeMouseDelta(): MouseDelta {
    const delta = { x: this.pendingMouseX, y: this.pendingMouseY };
    this.pendingMouseX = 0;
    this.pendingMouseY = 0;
    return delta;
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.pressedKeys.clear();
    this.jumpQueued = false;
    this.dashQueued = false;
    this.attackQueued = false;
    this.attackHeld = false;
    this.restartQueued = false;
    this.interactQueued = false;
    this.medkitQueued = false;
    this.throwQueued = false;
    this.debugSkipStageQueued = false;
    this.debugGiveWeaponQueued = false;
    this.debugGodModeQueued = false;
    this.pauseQueued = false;
    this.weaponSlotQueued = null;
    this.pendingMouseX = 0;
    this.pendingMouseY = 0;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.targetElement.removeEventListener('click', this.onClickBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
  }
}
