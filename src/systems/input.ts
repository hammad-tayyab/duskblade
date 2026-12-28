export interface MoveAxes {
  x: number;
  z: number;
}

export interface PointerNdc {
  x: number;
  y: number;
}

const DASH_BUFFER_MS = 100;

const PREVENT_DEFAULT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const DASH_CODES = new Set(['Space', 'ShiftLeft', 'ShiftRight']);

export class DesktopInput {
  private readonly targetElement: HTMLElement;
  private readonly pressedKeys = new Set<string>();
  private dashBufferedUntilMs = -1;
  private pointerNdc: PointerNdc = { x: 0, y: 0 };
  private pointerActive = false;
  private disposed = false;

  private readonly onKeyDownBound: (event: KeyboardEvent) => void;
  private readonly onKeyUpBound: (event: KeyboardEvent) => void;
  private readonly onPointerMoveBound: (event: PointerEvent) => void;
  private readonly onBlurBound: () => void;

  public constructor(targetElement: HTMLElement) {
    this.targetElement = targetElement;

    this.onKeyDownBound = (event: KeyboardEvent): void => {
      if (PREVENT_DEFAULT_CODES.has(event.code)) {
        event.preventDefault();
      }
      if (DASH_CODES.has(event.code) && !event.repeat) {
        this.dashBufferedUntilMs = performance.now() + DASH_BUFFER_MS;
      }
      this.pressedKeys.add(event.code);
    };

    this.onKeyUpBound = (event: KeyboardEvent): void => {
      this.pressedKeys.delete(event.code);
    };

    this.onPointerMoveBound = (event: PointerEvent): void => {
      const rect = this.targetElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      this.pointerNdc = { x, y };
      this.pointerActive = true;
    };

    this.onBlurBound = (): void => {
      this.pressedKeys.clear();
      this.dashBufferedUntilMs = -1;
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('blur', this.onBlurBound);
  }

  public getMoveAxes(): MoveAxes {
    let x = 0;
    let z = 0;

    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) {
      x -= 1;
    }
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) {
      x += 1;
    }
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) {
      z -= 1;
    }
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) {
      z += 1;
    }

    const length = Math.hypot(x, z);
    if (length > 0) {
      return { x: x / length, z: z / length };
    }
    return { x: 0, z: 0 };
  }

  public consumeDashRequest(nowMs: number = performance.now()): boolean {
    if (this.dashBufferedUntilMs >= 0 && nowMs <= this.dashBufferedUntilMs) {
      this.dashBufferedUntilMs = -1;
      return true;
    }
    if (this.dashBufferedUntilMs >= 0 && nowMs > this.dashBufferedUntilMs) {
      this.dashBufferedUntilMs = -1;
    }
    return false;
  }

  public getPointerNdc(): PointerNdc {
    return { x: this.pointerNdc.x, y: this.pointerNdc.y };
  }

  public hasPointer(): boolean {
    return this.pointerActive;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.pressedKeys.clear();
    this.dashBufferedUntilMs = -1;
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('blur', this.onBlurBound);
  }
}
