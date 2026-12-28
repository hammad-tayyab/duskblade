import { afterEach, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../src/systems/physics';

describe('PhysicsWorld (Rapier)', () => {
  let world: PhysicsWorld | null = null;

  afterEach(() => {
    world?.dispose();
    world = null;
  });

  it('drops a dynamic box onto a static ground collider and settles cleanly', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);

    // Static ground cuboid with top surface at y = 0
    world.addStaticCuboid({ x: 10, y: 0.5, z: 10 }, { x: 0, y: -0.5, z: 0 });
    const box = world.addDynamicBox({ x: 0.5, y: 0.5, z: 0.5 }, { x: 0, y: 5, z: 0 }, 0.1);

    const startY = box.translation().y;
    expect(startY).toBeCloseTo(5, 4);

    // Simulate 3 seconds in fixed-friendly increments
    let totalSubsteps = 0;
    for (let i = 0; i < 180; i += 1) {
      totalSubsteps += world.step(1 / 60);
    }

    expect(totalSubsteps).toBeGreaterThanOrEqual(179);
    expect(world.getStepCount()).toBe(totalSubsteps);

    const settledY = box.translation().y;
    expect(settledY).toBeGreaterThanOrEqual(0.45);
    expect(settledY).toBeLessThanOrEqual(0.55);
  });

  it('clamps large frame deltas to avoid spiral of death', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);

    const steps = world.step(5.0);
    // Clamped to 0.1 s at 1/60 s fixed step => 6 steps
    expect(steps).toBeLessThanOrEqual(6);
    expect(steps).toBeGreaterThan(0);
  });
});
