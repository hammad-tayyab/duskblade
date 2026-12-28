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
  private pendingMouseX = 0;
  private pendingMouseY = 0;
  private pointerLocked = false;
  private disposed = false;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onKeyUpBound: (event: KeyboardEvent) => void;
  private readonly onMouseMoveBound: (event: MouseEvent) => void;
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
      }
      this.pressedKeys.add(event.code);
    };

    this.onKeyUpBound = (event: KeyboardEvent): void => {
      this.pressedKeys.delete(event.code);
    };

    this.onMouseMoveBound = (event: MouseEvent): void => {
      if (!this.pointerLocked) {
        return;
      }
      this.pendingMouseX += clampMouseDelta(event.movementX);
      this.pendingMouseY += clampMouseDelta(event.movementY);
    };

    this.onClickBound = (): void => {
      if (this.pointerLocked || typeof this.targetElement.requestPointerLock !== 'function') {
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
        this.pendingMouseX = 0;
        this.pendingMouseY = 0;
      }
      this.pointerLocked = nextLocked;
    };

    this.onBlurBound = (): void => {
      this.pressedKeys.clear();
      this.jumpQueued = false;
      this.dashQueued = false;
      this.pendingMouseX = 0;
      this.pendingMouseY = 0;
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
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

    return { forward, strafe };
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
    this.pendingMouseX = 0;
    this.pendingMouseY = 0;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('blur', this.onBlurBound);
    this.targetElement.removeEventListener('click', this.onClickBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
  }
}
