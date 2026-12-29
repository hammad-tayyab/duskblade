import RAPIER from '@dimforge/rapier3d-compat';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface PhysicsBodyHandle {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

export interface RayHit {
  timeOfImpact: number;
}

let rapierInitPromise: Promise<typeof RAPIER> | null = null;

export function initPhysics(): Promise<typeof RAPIER> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init().then(() => RAPIER);
  }
  return rapierInitPromise;
}

export const FIXED_TIMESTEP_SECONDS = 1 / 60;
const MAX_DELTA_SECONDS = 0.1;

export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly characterControllers = new Set<RAPIER.KinematicCharacterController>();
  private accumulator = 0;
  private stepCount = 0;
  private disposed = false;

  public constructor(rapier: typeof RAPIER, gravity: Vec3 = { x: 0, y: -9.81, z: 0 }) {
    this.world = new rapier.World(gravity);
    this.world.timestep = FIXED_TIMESTEP_SECONDS;
  }

  public addStaticCuboid(halfExtents: Vec3, position: Vec3): RAPIER.Collider {
    this.assertNotDisposed();
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      position.x,
      position.y,
      position.z,
    );
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z,
    );
    return this.world.createCollider(colliderDesc, body);
  }

  public addDynamicBox(
    halfExtents: Vec3,
    position: Vec3,
    restitution = 0.25,
  ): RAPIER.RigidBody {
    this.assertNotDisposed();
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setCcdEnabled(true);
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z,
    )
      .setRestitution(restitution)
      .setFriction(0.65);
    this.world.createCollider(colliderDesc, body);
    return body;
  }

  public addKinematicCapsule(
    halfHeight: number,
    radius: number,
    position: Vec3,
  ): PhysicsBodyHandle {
    this.assertNotDisposed();
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      position.x,
      position.y,
      position.z,
    );
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.capsule(halfHeight, radius);
    const collider = this.world.createCollider(colliderDesc, body);
    return { body, collider };
  }

  public createCharacterController(offset = 0.02): RAPIER.KinematicCharacterController {
    this.assertNotDisposed();
    const controller = this.world.createCharacterController(offset);
    controller.setSlideEnabled(true);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(0.55, 0.28, true);
    controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    this.characterControllers.add(controller);
    return controller;
  }

  public removeCharacterController(controller: RAPIER.KinematicCharacterController): void {
    if (this.disposed) {
      return;
    }
    if (this.characterControllers.delete(controller)) {
      this.world.removeCharacterController(controller);
    }
  }

  public removeRigidBody(body: RAPIER.RigidBody): void {
    if (this.disposed) {
      return;
    }
    this.world.removeRigidBody(body);
  }

  public removeStaticCollider(collider: RAPIER.Collider): void {
    if (this.disposed) {
      return;
    }
    const parent = collider.parent();
    if (parent) {
      this.world.removeRigidBody(parent);
    } else {
      this.world.removeCollider(collider, true);
    }
  }

  public castRay(
    origin: Vec3,
    dir: Vec3,
    maxToi: number,
    excludeCollider?: RAPIER.Collider,
  ): RayHit | null {
    this.assertNotDisposed();
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRay(
      ray,
      maxToi,
      true,
      undefined,
      undefined,
      excludeCollider,
    );
    return hit ? { timeOfImpact: hit.timeOfImpact } : null;
  }

  public castRayStatic(
    origin: Vec3,
    dir: Vec3,
    maxToi: number,
  ): RayHit | null {
    this.assertNotDisposed();
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRay(
      ray,
      maxToi,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC,
    );
    return hit ? { timeOfImpact: hit.timeOfImpact } : null;
  }

  public step(deltaSeconds: number, onFixedStep?: (fixedDt: number) => void): number {
    this.assertNotDisposed();
    const clamped = Math.min(Math.max(deltaSeconds, 0), MAX_DELTA_SECONDS);
    this.accumulator += clamped;
    let steps = 0;

    while (this.accumulator >= FIXED_TIMESTEP_SECONDS) {
      onFixedStep?.(FIXED_TIMESTEP_SECONDS);
      this.world.step();
      this.accumulator -= FIXED_TIMESTEP_SECONDS;
      this.stepCount += 1;
      steps += 1;
    }

    return steps;
  }

  public getStepCount(): number {
    return this.stepCount;
  }

  public syncQueries(): void {
    this.assertNotDisposed();
    this.world.step();
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const controller of this.characterControllers) {
      this.world.removeCharacterController(controller);
    }
    this.characterControllers.clear();
    this.world.free();
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('PhysicsWorld has already been disposed.');
    }
  }
}
