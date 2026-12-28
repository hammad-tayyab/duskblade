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

let rapierInitPromise: Promise<typeof RAPIER> | null = null;

export function initPhysics(): Promise<typeof RAPIER> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init().then(() => RAPIER);
  }
  return rapierInitPromise;
}

const FIXED_TIMESTEP_SECONDS = 1 / 60;
const MAX_DELTA_SECONDS = 0.1;

export class PhysicsWorld {
  private readonly world: RAPIER.World;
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

  public step(deltaSeconds: number): number {
    this.assertNotDisposed();
    const clamped = Math.min(Math.max(deltaSeconds, 0), MAX_DELTA_SECONDS);
    this.accumulator += clamped;
    let steps = 0;

    while (this.accumulator >= FIXED_TIMESTEP_SECONDS) {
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

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.world.free();
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('PhysicsWorld has already been disposed.');
    }
  }
}
