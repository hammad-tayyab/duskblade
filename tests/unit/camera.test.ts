import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData } from '../../src/data';
import { OrbitCameraRig } from '../../src/systems/camera';
import { initPhysics, PhysicsWorld } from '../../src/systems/physics';

describe('OrbitCameraRig (Sprint 1 Megabonk-style camera)', () => {
  const data = loadGameData();
  const rules = data.stages.camera;

  let world: PhysicsWorld | null = null;

  afterEach(() => {
    world?.dispose();
    world = null;
  });

  it('starts behind the player at distance 6 and height 2.5', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 20, y: 0.5, z: 20 }, { x: 0, y: -0.5, z: 0 });

    const rig = new OrbitCameraRig({
      rules,
      initialYaw: 0,
      initialFocus: { x: 0, y: rules.pivotHeight, z: 0 },
    });
    const res = rig.update(0.016, { x: 0, y: 0, z: 0 }, world, undefined, true);

    expect(res.distance).toBeCloseTo(6, 2);
    expect(res.position.y).toBeCloseTo(2.5, 2);
    expect(res.position.z).toBeGreaterThan(5.0);
    expect(res.position.x).toBeCloseTo(0, 3);
  });

  it('clamps pitch strictly between -20 and 50 degrees', () => {
    const rig = new OrbitCameraRig({ rules });

    rig.applyMouseDelta(0, -100000);
    expect(rig.getPitchDeg()).toBeCloseTo(-20, 4);

    rig.applyMouseDelta(0, 100000);
    expect(rig.getPitchDeg()).toBeCloseTo(50, 4);
  });

  it('does not clip below the ground when pitched at -20 degrees', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 20, y: 0.5, z: 20 }, { x: 0, y: -0.5, z: 0 });

    const rig = new OrbitCameraRig({ rules, initialYaw: 0 });
    rig.applyMouseDelta(0, -100000);

    const res = rig.update(0.016, { x: 0, y: 0, z: 0 }, world, undefined, true);
    expect(res.position.y).toBeGreaterThanOrEqual(rules.minGroundClearance - 1e-4);
  });

  it('pulls in immediately when a building or wall blocks the camera line of sight', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    world.addStaticCuboid({ x: 20, y: 0.5, z: 20 }, { x: 0, y: -0.5, z: 0 });
    // Wall placed 3 units behind the player (+Z from origin)
    world.addStaticCuboid({ x: 10, y: 6, z: 0.5 }, { x: 0, y: 6, z: 3.5 });
    // Advance one physics step so Rapier updates its scene query pipeline
    world.step(1 / 60);

    const rig = new OrbitCameraRig({ rules, initialYaw: 0 });
    const res = rig.update(0.016, { x: 0, y: 0, z: 0 }, world, undefined, false);

    // Wall inner face is at z = 3.0; camera must pull strictly in front of it
    expect(res.position.z).toBeLessThan(3.0);
    expect(res.distance).toBeLessThan(rules.distance);
  });
});
