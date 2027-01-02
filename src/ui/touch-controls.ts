import { createSvgIcon, getWeaponIconId } from './icons';

export interface TouchControlsCallbacks {
  onMove: (forward: number, strafe: number) => void;
  onLook: (dx: number, dy: number) => void;
  onAttackHeld: (held: boolean) => void;
  onJump: () => void;
  onDash: () => void;
  onMedkit: () => void;
  onThrow?: () => void;
  onInteract: () => void;
  onSelectWeaponSlot: (slotIndex: number) => void;
  onTouchModeChange?: (enabled: boolean) => void;
}

export interface TouchControlsSyncState {
  activeWeaponId: string;
  unlockedWeaponIds: readonly string[];
  medkitCharges: number;
  throwableUnlocked?: boolean;
  throwableCharges?: number;
  lowHp: boolean;
  dashCooldownProgress: number;
  interactPrompt: { label: string; affordable: boolean } | null;
}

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

const JOYSTICK_DEADZONE = 0.12;
const LOOK_SENSITIVITY = 1.65;

/**
 * Requests browser fullscreen and locks screen orientation to horizontal landscape
 * on supported mobile devices (fails silently on browsers like iOS Safari that restrict it).
 */
export function requestMobileFullscreenLandscape(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return;
  }
  const docEl = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  const lockLandscape = (): void => {
    const orientation = screen?.orientation as
      | (ScreenOrientation & { lock?: (mode: string) => Promise<void> })
      | undefined;
    if (orientation && typeof orientation.lock === 'function') {
      try {
        const lockPromise = orientation.lock('landscape');
        if (lockPromise && typeof lockPromise.catch === 'function') {
          lockPromise.catch(() => {
            // Unsupported or blocked outside fullscreen
          });
        }
      } catch {
        // Ignore unsupported orientation lock
      }
    }
  };

  if (!document.fullscreenElement) {
    try {
      if (typeof docEl.requestFullscreen === 'function') {
        const req = docEl.requestFullscreen({ navigationUI: 'hide' });
        if (req && typeof req.then === 'function') {
          req.then(lockLandscape).catch(() => {
            lockLandscape();
          });
          return;
        }
      } else if (typeof docEl.webkitRequestFullscreen === 'function') {
        docEl.webkitRequestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }
  lockLandscape();
}

export function detectMobileTouchEnvironment(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  if (params.get('touch') === '1') {
    return true;
  }
  if (params.get('touch') === '0') {
    return false;
  }
  const isFineMouse = window.matchMedia?.('(pointer: fine) and (hover: hover)').matches ?? false;
  const isCoarsePrimary = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent ?? '');
  return (isCoarsePrimary && !isFineMouse) || isMobileUA;
}

function isForcedTouchQuery(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return new URLSearchParams(window.location.search).get('touch') === '1';
}

export class TouchControlsOverlay {
  private readonly container: HTMLElement;
  private readonly callbacks: TouchControlsCallbacks;

  private readonly root: HTMLDivElement;
  private readonly lookSurface: HTMLDivElement;
  private readonly joystickBase: HTMLDivElement;
  private readonly joystickNub: HTMLDivElement;
  private readonly attackBtn: HTMLButtonElement;
  private readonly attackIconWrap: HTMLSpanElement;
  private readonly jumpBtn: HTMLButtonElement;
  private readonly dashBtn: HTMLButtonElement;
  private readonly dashCooldownOverlay: HTMLDivElement;
  private readonly medkitBtn: HTMLButtonElement;
  private readonly medkitBadge: HTMLSpanElement;
  private readonly throwBtn: HTMLButtonElement;
  private readonly throwBadge: HTMLSpanElement;
  private readonly interactBtn: HTMLButtonElement;
  private readonly interactBadge: HTMLSpanElement;
  private readonly weaponBar: HTMLDivElement;
  private readonly weaponCycleBtn: HTMLButtonElement;
  private readonly rotateBanner: HTMLDivElement;

  private enabled = false;
  private rotateDismissed = false;
  private joystickPointerId: number | null = null;
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private attackPointerId: number | null = null;
  private activeWeaponId = 'fists';
  private unlockedWeaponIds: readonly string[] = ['fists'];
  private lastWeaponBarSig = '';
  private disposed = false;

  private readonly onResizeBound: () => void;
  private readonly onPointerDetectBound: (e: PointerEvent) => void;
  private readonly onWindowBlurBound: () => void;

  public constructor(container: HTMLElement, callbacks: TouchControlsCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    this.root.className = 'touch-controls';
    this.root.setAttribute('aria-label', 'Mobile touch controls');

    // Full-screen touch camera look layer behind interactive controls (touch/pen only)
    this.lookSurface = document.createElement('div');
    this.lookSurface.className = 'touch-look-surface';

    // Left-thumb analog movement joystick
    this.joystickBase = document.createElement('div');
    this.joystickBase.id = 'touch-joystick';
    this.joystickBase.className = 'touch-joystick-base';
    this.joystickBase.setAttribute('aria-label', 'Movement joystick');

    const ring = document.createElement('div');
    ring.className = 'touch-joystick-ring';
    this.joystickNub = document.createElement('div');
    this.joystickNub.className = 'touch-joystick-nub';
    this.joystickBase.append(ring, this.joystickNub);

    // Right-thumb action button cluster
    const actionCluster = document.createElement('div');
    actionCluster.className = 'touch-action-cluster';

    // Contextual Chest / Interact button (pops up when near a chest)
    this.interactBtn = document.createElement('button');
    this.interactBtn.type = 'button';
    this.interactBtn.id = 'touch-btn-interact';
    this.interactBtn.className = 'touch-btn touch-btn-interact';
    this.interactBtn.dataset.visible = 'false';
    this.interactBtn.setAttribute('aria-label', 'Open chest');
    this.interactBtn.append(createSvgIcon('chest', 'ui-icon touch-btn-icon'));
    this.interactBadge = document.createElement('span');
    this.interactBadge.className = 'touch-btn-badge';
    this.interactBadge.textContent = 'OPEN';
    this.interactBtn.append(this.interactBadge);

    // Medkit button (with live xN charge badge & urgent pulse)
    this.medkitBtn = document.createElement('button');
    this.medkitBtn.type = 'button';
    this.medkitBtn.id = 'touch-btn-medkit';
    this.medkitBtn.className = 'touch-btn touch-btn-medkit';
    this.medkitBtn.dataset.ready = 'true';
    this.medkitBtn.dataset.urgent = 'false';
    this.medkitBtn.setAttribute('aria-label', 'Use Pocket Medkit');
    this.medkitBtn.append(createSvgIcon('item_medkit', 'ui-icon touch-btn-icon'));
    this.medkitBadge = document.createElement('span');
    this.medkitBadge.className = 'touch-btn-badge';
    this.medkitBadge.textContent = '×2';
    this.medkitBtn.append(this.medkitBadge);

    // Throwable Hatchet button ([Q], visible once unlocked at Level 10)
    this.throwBtn = document.createElement('button');
    this.throwBtn.type = 'button';
    this.throwBtn.id = 'touch-btn-throw';
    this.throwBtn.className = 'touch-btn touch-btn-throw';
    this.throwBtn.dataset.visible = 'false';
    this.throwBtn.dataset.ready = 'false';
    this.throwBtn.setAttribute('aria-label', 'Throw Hatchet');
    this.throwBtn.append(createSvgIcon('throwable_hatchet', 'ui-icon touch-btn-icon'));
    this.throwBadge = document.createElement('span');
    this.throwBadge.className = 'touch-btn-badge';
    this.throwBadge.textContent = '×0';
    this.throwBtn.append(this.throwBadge);

    // Dash button with live cooldown progress fill
    this.dashBtn = document.createElement('button');
    this.dashBtn.type = 'button';
    this.dashBtn.id = 'touch-btn-dash';
    this.dashBtn.className = 'touch-btn touch-btn-dash';
    this.dashBtn.dataset.ready = 'true';
    this.dashBtn.setAttribute('aria-label', 'Dash');
    this.dashCooldownOverlay = document.createElement('div');
    this.dashCooldownOverlay.className = 'touch-btn-cooldown';
    this.dashBtn.append(
      this.dashCooldownOverlay,
      createSvgIcon('dash', 'ui-icon touch-btn-icon'),
      this.makeLabel('DASH'),
    );

    // Jump button
    this.jumpBtn = document.createElement('button');
    this.jumpBtn.type = 'button';
    this.jumpBtn.id = 'touch-btn-jump';
    this.jumpBtn.className = 'touch-btn touch-btn-jump';
    this.jumpBtn.setAttribute('aria-label', 'Jump');
    this.jumpBtn.append(createSvgIcon('jump', 'ui-icon touch-btn-icon'), this.makeLabel('JUMP'));

    // Primary large Hit / Attack button (tap or hold)
    this.attackBtn = document.createElement('button');
    this.attackBtn.type = 'button';
    this.attackBtn.id = 'touch-btn-attack';
    this.attackBtn.className = 'touch-btn touch-btn-attack';
    this.attackBtn.setAttribute('aria-label', 'Attack');
    this.attackIconWrap = document.createElement('span');
    this.attackIconWrap.className = 'touch-attack-icon-wrap';
    this.attackIconWrap.append(createSvgIcon('weapon_fists', 'ui-icon touch-btn-icon-lg'));
    this.attackBtn.append(this.attackIconWrap, this.makeLabel('HIT'));

    // Quick Weapon Cycle button
    this.weaponCycleBtn = document.createElement('button');
    this.weaponCycleBtn.type = 'button';
    this.weaponCycleBtn.id = 'touch-btn-swap';
    this.weaponCycleBtn.className = 'touch-btn touch-btn-swap';
    this.weaponCycleBtn.setAttribute('aria-label', 'Switch weapon');
    this.weaponCycleBtn.append(createSvgIcon('swap', 'ui-icon touch-btn-icon-sm'), this.makeLabel('SWAP'));

    actionCluster.append(
      this.interactBtn,
      this.medkitBtn,
      this.throwBtn,
      this.dashBtn,
      this.jumpBtn,
      this.weaponCycleBtn,
      this.attackBtn,
    );

    // Quick-tap unlocked weapon pill strip along bottom center
    this.weaponBar = document.createElement('div');
    this.weaponBar.id = 'touch-weapon-bar';
    this.weaponBar.className = 'touch-weapon-bar';
    this.weaponBar.setAttribute('aria-label', 'Quick weapon switch');

    // Compact horizontal/fullscreen nudge banner shown only when mobile device is held vertically
    this.rotateBanner = document.createElement('div');
    this.rotateBanner.id = 'touch-rotate-banner';
    this.rotateBanner.className = 'touch-rotate-banner';
    this.rotateBanner.dataset.dismissed = 'false';

    const rotateText = document.createElement('span');
    rotateText.className = 'touch-rotate-text';
    rotateText.textContent = 'Play horizontal for best view';

    const fsBtn = document.createElement('button');
    fsBtn.type = 'button';
    fsBtn.className = 'touch-rotate-action';
    fsBtn.textContent = 'Landscape Fullscreen';
    fsBtn.addEventListener('click', () => {
      requestMobileFullscreenLandscape();
    });

    const dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'touch-rotate-dismiss';
    dismissBtn.setAttribute('aria-label', 'Dismiss orientation hint');
    dismissBtn.textContent = '✕';
    dismissBtn.addEventListener('click', () => {
      this.rotateDismissed = true;
      this.rotateBanner.dataset.dismissed = 'true';
    });

    this.rotateBanner.append(rotateText, fsBtn, dismissBtn);

    this.root.append(this.lookSurface, this.joystickBase, this.weaponBar, actionCluster);
    this.container.append(this.root, this.rotateBanner);

    this.wireJoystick();
    this.wireLookSurface();
    this.wireActionButtons();

    this.onResizeBound = (): void => {
      if (!this.rotateDismissed && window.innerWidth > window.innerHeight) {
        this.rotateBanner.dataset.dismissed = 'true';
      } else if (!this.rotateDismissed && window.innerHeight > window.innerWidth) {
        this.rotateBanner.dataset.dismissed = 'false';
      }
    };

    // Switch cleanly between mouse (desktop pointer-lock) and real touch input
    this.onPointerDetectBound = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') {
        if (!this.enabled) {
          this.setEnabled(true);
        }
      } else if (e.pointerType === 'mouse' && this.enabled && !isForcedTouchQuery()) {
        this.setEnabled(false);
      }
    };

    this.onWindowBlurBound = (): void => {
      this.resetAllTouches();
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('pointerdown', this.onPointerDetectBound, { passive: true, capture: true });
    window.addEventListener('blur', this.onWindowBlurBound);

    this.setEnabled(detectMobileTouchEnvironment());
    this.onResizeBound();
    this.renderWeaponBar();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.container.dataset.touchControls = String(enabled);
    if (!enabled) {
      this.resetAllTouches();
    }
    this.callbacks.onTouchModeChange?.(enabled);
  }

  public sync(state: TouchControlsSyncState): void {
    this.activeWeaponId = state.activeWeaponId;
    this.unlockedWeaponIds = state.unlockedWeaponIds;

    // Medkit badge & urgent glow
    const charges = Math.max(0, Math.floor(state.medkitCharges));
    this.medkitBadge.textContent = `×${charges}`;
    this.medkitBtn.dataset.ready = charges > 0 ? 'true' : 'false';
    this.medkitBtn.dataset.urgent = charges > 0 && state.lowHp ? 'true' : 'false';

    // Throwable hatchet badge
    const throwCharges = Math.max(0, Math.floor(state.throwableCharges ?? 0));
    this.throwBtn.dataset.visible = state.throwableUnlocked ? 'true' : 'false';
    this.throwBtn.dataset.ready = state.throwableUnlocked && throwCharges > 0 ? 'true' : 'false';
    this.throwBadge.textContent = `×${throwCharges}`;

    // Dash cooldown fill
    const dashPct = Math.max(0, Math.min(1, state.dashCooldownProgress));
    this.dashBtn.dataset.ready = dashPct >= 0.995 ? 'true' : 'false';
    this.dashCooldownOverlay.style.transform = `scaleY(${(1 - dashPct).toFixed(3)})`;

    // Contextual Chest open button
    if (state.interactPrompt) {
      this.interactBtn.dataset.visible = 'true';
      this.interactBtn.dataset.affordable = state.interactPrompt.affordable ? 'true' : 'false';
      const costMatch = state.interactPrompt.label.match(/\((\d+g)\)/i);
      this.interactBadge.textContent = costMatch ? costMatch[1] : 'FREE';
    } else {
      this.interactBtn.dataset.visible = 'false';
    }

    // Active weapon icon on HIT button & quick-switch bar
    const sig = `${state.activeWeaponId}|${state.unlockedWeaponIds.join(',')}`;
    if (sig !== this.lastWeaponBarSig) {
      this.lastWeaponBarSig = sig;
      this.attackIconWrap.replaceChildren(
        createSvgIcon(getWeaponIconId(state.activeWeaponId), 'ui-icon touch-btn-icon-lg'),
      );
      this.weaponCycleBtn.dataset.visible = state.unlockedWeaponIds.length > 1 ? 'true' : 'false';
      this.renderWeaponBar();
    }
  }

  public resetAllTouches(): void {
    this.joystickPointerId = null;
    this.lookPointerId = null;
    this.attackPointerId = null;
    this.joystickNub.style.transform = 'translate3d(0px, 0px, 0)';
    this.joystickBase.dataset.active = 'false';
    this.attackBtn.dataset.pressed = 'false';
    this.callbacks.onMove(0, 0);
    this.callbacks.onAttackHeld(false);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.resetAllTouches();
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('pointerdown', this.onPointerDetectBound, true);
    window.removeEventListener('blur', this.onWindowBlurBound);
    this.root.remove();
    this.rotateBanner.remove();
  }

  private makeLabel(text: string): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = 'touch-btn-label';
    el.textContent = text;
    return el;
  }

  private wireJoystick(): void {
    const updateStick = (clientX: number, clientY: number): void => {
      const rect = this.joystickBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = Math.max(24, rect.width * 0.36);
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const clampedDist = Math.min(dist, maxR);
      const nx = dist > 1e-4 ? (dx / dist) * (clampedDist / maxR) : 0;
      const ny = dist > 1e-4 ? (dy / dist) * (clampedDist / maxR) : 0;

      this.joystickNub.style.transform = `translate3d(${(nx * maxR).toFixed(1)}px, ${(ny * maxR).toFixed(1)}px, 0)`;

      const mag = Math.hypot(nx, ny);
      if (mag < JOYSTICK_DEADZONE) {
        this.callbacks.onMove(0, 0);
      } else {
        const scaled = (mag - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
        const strafe = (nx / mag) * scaled;
        const forward = (-ny / mag) * scaled;
        this.callbacks.onMove(forward, strafe);
      }
    };

    const releaseStick = (pointerId: number): void => {
      if (this.joystickPointerId !== pointerId) {
        return;
      }
      this.joystickPointerId = null;
      this.joystickBase.dataset.active = 'false';
      this.joystickNub.style.transform = 'translate3d(0px, 0px, 0)';
      this.callbacks.onMove(0, 0);
    };

    this.joystickBase.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.joystickPointerId !== null) {
        return;
      }
      this.joystickPointerId = e.pointerId;
      this.joystickBase.dataset.active = 'true';
      try {
        this.joystickBase.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events may not support capture
      }
      updateStick(e.clientX, e.clientY);
    });

    this.joystickBase.addEventListener('pointermove', (e: PointerEvent) => {
      if (this.joystickPointerId !== e.pointerId) {
        return;
      }
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });

    this.joystickBase.addEventListener('pointerup', (e: PointerEvent) => {
      releaseStick(e.pointerId);
    });
    this.joystickBase.addEventListener('pointercancel', (e: PointerEvent) => {
      releaseStick(e.pointerId);
    });
  }

  private wireLookSurface(): void {
    this.lookSurface.addEventListener('pointerdown', (e: PointerEvent) => {
      // Never intercept desktop mouse clicks
      if (e.pointerType === 'mouse' && !isForcedTouchQuery()) {
        return;
      }
      if (this.lookPointerId !== null) {
        return;
      }
      e.preventDefault();
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      try {
        this.lookSurface.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures
      }
    });

    this.lookSurface.addEventListener('pointermove', (e: PointerEvent) => {
      if (this.lookPointerId !== e.pointerId) {
        return;
      }
      e.preventDefault();
      const dx = (e.clientX - this.lookLastX) * LOOK_SENSITIVITY;
      const dy = (e.clientY - this.lookLastY) * LOOK_SENSITIVITY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      this.callbacks.onLook(dx, dy);
    });

    const releaseLook = (pointerId: number): void => {
      if (this.lookPointerId === pointerId) {
        this.lookPointerId = null;
      }
    };
    this.lookSurface.addEventListener('pointerup', (e: PointerEvent) => releaseLook(e.pointerId));
    this.lookSurface.addEventListener('pointercancel', (e: PointerEvent) => releaseLook(e.pointerId));
  }

  private wireActionButtons(): void {
    // Hold-to-attack primary button
    this.attackBtn.addEventListener('pointerdown', (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.attackPointerId = e.pointerId;
      this.attackBtn.dataset.pressed = 'true';
      try {
        this.attackBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      this.callbacks.onAttackHeld(true);
    });
    const endAttack = (pointerId: number): void => {
      if (this.attackPointerId !== pointerId) {
        return;
      }
      this.attackPointerId = null;
      this.attackBtn.dataset.pressed = 'false';
      this.callbacks.onAttackHeld(false);
    };
    this.attackBtn.addEventListener('pointerup', (e: PointerEvent) => endAttack(e.pointerId));
    this.attackBtn.addEventListener('pointercancel', (e: PointerEvent) => endAttack(e.pointerId));

    const bindTapButton = (btn: HTMLButtonElement, action: () => void): void => {
      btn.addEventListener('pointerdown', (e: PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        btn.dataset.pressed = 'true';
        action();
      });
      const clear = (): void => {
        btn.dataset.pressed = 'false';
      };
      btn.addEventListener('pointerup', clear);
      btn.addEventListener('pointercancel', clear);
      btn.addEventListener('pointerleave', clear);
    };

    bindTapButton(this.jumpBtn, () => this.callbacks.onJump());
    bindTapButton(this.dashBtn, () => this.callbacks.onDash());
    bindTapButton(this.medkitBtn, () => this.callbacks.onMedkit());
    bindTapButton(this.throwBtn, () => this.callbacks.onThrow?.());
    bindTapButton(this.interactBtn, () => this.callbacks.onInteract());
    bindTapButton(this.weaponCycleBtn, () => {
      const unlockedOrdered = WEAPON_SLOT_ORDER.filter((id) => this.unlockedWeaponIds.includes(id));
      if (unlockedOrdered.length <= 1) {
        return;
      }
      const curIdx = unlockedOrdered.indexOf(this.activeWeaponId as (typeof WEAPON_SLOT_ORDER)[number]);
      const nextId = unlockedOrdered[(curIdx + 1) % unlockedOrdered.length];
      const slotIdx = WEAPON_SLOT_ORDER.indexOf(nextId);
      if (slotIdx >= 0) {
        this.callbacks.onSelectWeaponSlot(slotIdx);
      }
    });
  }

  private renderWeaponBar(): void {
    this.weaponBar.replaceChildren();
    const unlockedOrdered = WEAPON_SLOT_ORDER.filter((id) => this.unlockedWeaponIds.includes(id));
    if (unlockedOrdered.length <= 1) {
      this.weaponBar.dataset.empty = 'true';
      return;
    }
    this.weaponBar.dataset.empty = 'false';
    for (const id of unlockedOrdered) {
      const slotIdx = WEAPON_SLOT_ORDER.indexOf(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'touch-weapon-pill';
      btn.dataset.active = id === this.activeWeaponId ? 'true' : 'false';
      btn.setAttribute('aria-label', `Equip ${id}`);
      btn.append(createSvgIcon(getWeaponIconId(id), 'ui-icon touch-weapon-pill-icon'));
      btn.addEventListener('pointerdown', (e: PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        this.callbacks.onSelectWeaponSlot(slotIdx);
      });
      this.weaponBar.append(btn);
    }
  }
}
