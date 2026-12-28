import type RAPIER from '@dimforge/rapier3d-compat';
import type { CameraRules } from '../data';
import type { PhysicsWorld, Vec3 } from './physics';

export interface OrbitCameraRigOptions {
  rules: CameraRules;
  initialYaw?: number;
  initialFocus?: Vec3;
}

export interface OrbitCameraResult {
  position: Vec3;
  lookAt: Vec3;
  distance: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export class OrbitCameraRig {
  private readonly rules: CameraRules;
  private readonly minPitchRad: number;
  private readonly maxPitchRad: number;

  private yaw: number;
  private pitch: number;
  private currentDistance: number;
  private focusX: number;
  private focusY: number;
  private focusZ: number;
  private screenShakeEnabled = true;
  private shakeTrauma = 0;
  private shakeTime = 0;

  public constructor(options: OrbitCameraRigOptions) {
    this.rules = options.rules;
    this.minPitchRad = degToRad(options.rules.minPitchDeg);
    this.maxPitchRad = degToRad(options.rules.maxPitchDeg);

    this.yaw = options.initialYaw ?? 0;
    const rawSine = (options.rules.initialHeight - options.rules.pivotHeight) / options.rules.distance;
    const initialPitch = Math.asin(clamp(rawSine, -0.99, 0.99));
    this.pitch = clamp(initialPitch, this.minPitchRad, this.maxPitchRad);

    this.currentDistance = options.rules.distance;
    this.focusX = options.initialFocus?.x ?? 0;
    this.focusY = options.initialFocus?.y ?? options.rules.pivotHeight;
    this.focusZ = options.initialFocus?.z ?? 0;
  }

  public applyMouseDelta(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * this.rules.mouseSensitivity;
    this.pitch = clamp(
      this.pitch + deltaY * this.rules.mouseSensitivity,
      this.minPitchRad,
      this.maxPitchRad,
    );
  }

  public getYaw(): number {
    return this.yaw;
  }

  public getPitchDeg(): number {
    return radToDeg(this.pitch);
  }

  public getCurrentDistance(): number {
    return this.currentDistance;
  }

  public getForwardXZ(): { x: number; z: number } {
    return {
      x: -Math.sin(this.yaw),
      z: -Math.cos(this.yaw),
    };
  }

  public getRightXZ(): { x: number; z: number } {
    return {
      x: Math.cos(this.yaw),
      z: -Math.sin(this.yaw),
    };
  }

  public setScreenShakeEnabled(enabled: boolean): void {
    this.screenShakeEnabled = enabled;
    if (!enabled) {
      this.shakeTrauma = 0;
    }
  }

  public isScreenShakeEnabled(): boolean {
    return this.screenShakeEnabled;
  }

  public addShake(trauma: number): void {
    if (!this.screenShakeEnabled || !Number.isFinite(trauma) || trauma <= 0) {
      return;
    }
    this.shakeTrauma = clamp(this.shakeTrauma + trauma, 0, 1);
  }

  public clearShake(): void {
    this.shakeTrauma = 0;
  }

  public update(
    deltaSeconds: number,
    targetFeetPos: Vec3,
    physics: PhysicsWorld,
    excludeCollider?: RAPIER.Collider,
    instant = false,
  ): OrbitCameraResult {
    const desiredFocusX = targetFeetPos.x;
    const desiredFocusY = targetFeetPos.y + this.rules.pivotHeight;
    const desiredFocusZ = targetFeetPos.z;

    if (instant) {
      this.focusX = desiredFocusX;
      this.focusY = desiredFocusY;
      this.focusZ = desiredFocusZ;
    } else {
      const blend = 1 - Math.exp(-this.rules.followDamping * Math.max(0, deltaSeconds));
      this.focusX += (desiredFocusX - this.focusX) * blend;
      this.focusY += (desiredFocusY - this.focusY) * blend;
      this.focusZ += (desiredFocusZ - this.focusZ) * blend;
    }

    const cosPitch = Math.cos(this.pitch);
    const dirX = Math.sin(this.yaw) * cosPitch;
    const dirY = Math.sin(this.pitch);
    const dirZ = Math.cos(this.yaw) * cosPitch;

    let desiredDistance = this.rules.distance;

    // Ground clearance cap when pitching downward below pivot level
    if (dirY < -1e-4) {
      const maxGroundDist = (this.rules.minGroundClearance - this.focusY) / dirY;
      desiredDistance = Math.min(
        desiredDistance,
        Math.max(this.rules.minDistance, maxGroundDist),
      );
    }

    // Raycast against world geometry (walls, buildings, obstacles, ground)
    const hit = physics.castRay(
      { x: this.focusX, y: this.focusY, z: this.focusZ },
      { x: dirX, y: dirY, z: dirZ },
      desiredDistance,
      excludeCollider,
    );
    if (hit !== null) {
      desiredDistance = Math.min(
        desiredDistance,
        Math.max(this.rules.minDistance, hit.timeOfImpact - this.rules.collisionPadding),
      );
    }

    if (instant || desiredDistance < this.currentDistance) {
      // Snap in immediately when obstructed so camera never clips inside geometry
      this.currentDistance = desiredDistance;
    } else {
      const zoomBlend = 1 - Math.exp(-this.rules.followDamping * Math.max(0, deltaSeconds));
      this.currentDistance += (desiredDistance - this.currentDistance) * zoomBlend;
    }

    const position: Vec3 = {
      x: this.focusX + dirX * this.currentDistance,
      y: Math.max(this.rules.minGroundClearance, this.focusY + dirY * this.currentDistance),
      z: this.focusZ + dirZ * this.currentDistance,
    };
    const lookAt: Vec3 = { x: this.focusX, y: this.focusY, z: this.focusZ };

    const safeDt = Math.max(0, deltaSeconds);
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - safeDt * 2.8);
      this.shakeTime += safeDt;
      if (this.screenShakeEnabled && !instant && this.shakeTrauma > 0) {
        const amp = this.shakeTrauma * this.shakeTrauma * 0.3;
        const ox = Math.sin(this.shakeTime * 47) * amp;
        const oy = Math.cos(this.shakeTime * 59) * amp * 0.7;
        const oz = Math.sin(this.shakeTime * 53 + 1.2) * amp * 0.6;
        position.x += ox;
        position.y = Math.max(this.rules.minGroundClearance, position.y + oy);
        position.z += oz;
        lookAt.x += ox * 0.5;
        lookAt.y += oy * 0.4;
      }
    }

    return {
      position,
      lookAt,
      distance: this.currentDistance,
    };
  }
}
