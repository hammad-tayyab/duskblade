import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData, type ArenaBounds, type PlayerRules } from '../../src/data';
import { PlayerController } from '../../src/entities/player';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';

function addPerimeterWalls(world: PhysicsWorld, bounds: ArenaBounds): void {
  const wallThickness = 2;
  const wallHalfH = 6;
  world.addStaticCuboid(
    { x: bounds.halfWidth + wallThickness, y: wallHalfH, z: wallThickness / 2 },
    { x: 0, y: wallHalfH, z: -(bounds.halfDepth + wallThickness / 2) },
  );
  world.addStaticCuboid(
    { x: bounds.halfWidth + wallThickness, y: wallHalfH, z: wallThickness / 2 },
    { x: 0, y: wallHalfH, z: bounds.halfDepth + wallThickness / 2 },
  );
  world.addStaticCuboid(
    { x: wallThickness / 2, y: wallHalfH, z: bounds.halfDepth },
    { x: -(bounds.halfWidth + wallThickness / 2), y: wallHalfH, z: 0 },
  );
  world.addStaticCuboid(
    { x: wallThickness / 2, y: wallHalfH, z: bounds.halfDepth },
    { x: bounds.halfWidth + wallThickness / 2, y: wallHalfH, z: 0 },
  );
}

function addGround(world: PhysicsWorld, bounds: ArenaBounds): void {
  world.addStaticCuboid(
    { x: bounds.halfWidth, y: 0.5, z: bounds.halfDepth },
    { x: 0, y: -0.5, z: 0 },
  );
}

interface TestInput {
  forward: number;
  strafe: number;
  cameraYaw?: number;
  jumpRequested?: boolean;
  dashRequested?: boolean;
}

function stepFrames(
  world: PhysicsWorld,
  player: PlayerController,
  frames: number,
  input: TestInput,
): void {
  for (let i = 0; i < frames; i += 1) {
    world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
      player.updateFixed(dt, {
        forwardInput: input.forward,
        strafeInput: input.strafe,
        cameraYaw: input.cameraYaw ?? 0,
        jumpRequested: Boolean(input.jumpRequested && i === 0),
        dashRequested: Boolean(input.dashRequested && i === 0),
      });
    });
  }
}

describe('PlayerController (Sprint 1 camera-relative movement, jump & dash)', () => {
  const data = loadGameData();
  const rules: PlayerRules = data.stages.player;
  const urban = data.stages.maps.find((m) => m.id === 'urban');
  if (!urban) {
    throw new Error('Expected urban map in stages.json');
  }
  const bounds: ArenaBounds = urban.arenaBounds;
  const maxX = bounds.halfWidth - rules.colliderRadius;
  const maxZ = bounds.halfDepth - rules.colliderRadius;

  let world: PhysicsWorld | null = null;
  let player: PlayerController | null = null;

  afterEach(() => {
    player?.dispose();
    player = null;
    world?.dispose();
    world = null;
  });

  it('moves relative to camera yaw, normalizes diagonals, and turns toward movement', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    // At cameraYaw = 0, forward is -Z, right is +X
    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    stepFrames(world, player, 60, { forward: 1, strafe: 0, cameraYaw: 0 });
    expect(player.getPosition().z).toBeLessThan(-6);
    const cardinalDist = Math.hypot(player.getPosition().x, player.getPosition().z);
    expect(cardinalDist).toBeCloseTo(rules.moveSpeed, 0);

    // At cameraYaw = Math.PI / 2, forward is -X
    player.dispose();
    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    stepFrames(world, player, 60, { forward: 1, strafe: 0, cameraYaw: Math.PI / 2 });
    expect(player.getPosition().x).toBeLessThan(-6);
    expect(Math.abs(player.getPosition().z)).toBeLessThan(0.1);
    // Character model faces -X => yaw ≈ -PI/2
    expect(Math.sin(player.getFacingYaw())).toBeLessThan(-0.95);

    // Diagonal input is normalized to the same speed
    player.dispose();
    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    stepFrames(world, player, 60, { forward: 1, strafe: 1, cameraYaw: 0 });
    const diagonalDist = Math.hypot(player.getPosition().x, player.getPosition().z);
    expect(diagonalDist).toBeCloseTo(cardinalDist, 1);
  });

  it('jumps with Space, lands back on ground, and disallows mid-air double jump', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    expect(player.isGrounded()).toBe(true);
    expect(player.getPosition().y).toBeCloseTo(0, 3);

    // Trigger jump
    stepFrames(world, player, 1, { forward: 0, strafe: 0, jumpRequested: true });
    expect(player.isGrounded()).toBe(false);
    expect(player.getVerticalVelocity()).toBeGreaterThan(0);

    let peakY = player.getPosition().y;
    for (let i = 0; i < 20; i += 1) {
      stepFrames(world, player, 1, { forward: 0, strafe: 0 });
      peakY = Math.max(peakY, player.getPosition().y);
    }
    expect(peakY).toBeGreaterThan(1.0);

    // Mid-air jump press must NOT reset upward velocity
    const midAirVy = player.getVerticalVelocity();
    stepFrames(world, player, 1, { forward: 0, strafe: 0, jumpRequested: true });
    expect(player.getVerticalVelocity()).toBeLessThanOrEqual(midAirVy);

    // Let gravity bring player cleanly back to ground
    stepFrames(world, player, 90, { forward: 0, strafe: 0 });
    expect(player.isGrounded()).toBe(true);
    expect(player.getPosition().y).toBeCloseTo(0, 2);
  });

  it('stays strictly inside arena bounds when walking into all four perimeter walls', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });

    const inputs: Array<{ forward: number; strafe: number }> = [
      { forward: 0, strafe: 1 },
      { forward: 0, strafe: -1 },
      { forward: -1, strafe: 0 },
      { forward: 1, strafe: 0 },
    ];

    for (const dir of inputs) {
      stepFrames(world, player, 600, { forward: dir.forward, strafe: dir.strafe });
      const pos = player.getPosition();
      expect(player.isInsideBounds()).toBe(true);
      expect(Math.abs(pos.x)).toBeLessThanOrEqual(maxX + 1e-4);
      expect(Math.abs(pos.z)).toBeLessThanOrEqual(maxZ + 1e-4);
    }
  });

  it('stays strictly inside bounds when dashing directly into a wall (no tunneling)', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({
      physics: world,
      rules,
      arenaBounds: bounds,
      spawn: { x: 0, z: -(bounds.halfDepth - 1.2) },
    });

    stepFrames(world, player, 30, { forward: 1, strafe: 0, dashRequested: true });
    const pos = player.getPosition();
    expect(player.isInsideBounds()).toBe(true);
    expect(pos.z).toBeGreaterThanOrEqual(-maxZ - 1e-4);
    expect(pos.z).toBeLessThanOrEqual(maxZ + 1e-4);
  });

  it('grants short invulnerability on Shift dash and enforces the 1.5s cooldown', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    expect(player.isDashing()).toBe(false);
    expect(player.isInvulnerable()).toBe(false);

    stepFrames(world, player, 1, { forward: 1, strafe: 0, dashRequested: true });
    expect(player.isDashing()).toBe(true);
    expect(player.isInvulnerable()).toBe(true);
    expect(player.getDashCooldownRemaining()).toBeGreaterThan(1.4);

    stepFrames(world, player, 18, { forward: 0, strafe: 0 });
    expect(player.isDashing()).toBe(false);
    expect(player.isInvulnerable()).toBe(false);

    stepFrames(world, player, 1, { forward: 1, strafe: 0, dashRequested: true });
    expect(player.isDashing()).toBe(false);
    expect(player.isInvulnerable()).toBe(false);

    stepFrames(world, player, 80, { forward: 0, strafe: 0 });
    expect(player.getDashCooldownRemaining()).toBe(0);

    stepFrames(world, player, 1, { forward: 1, strafe: 0, dashRequested: true });
    expect(player.isDashing()).toBe(true);
    expect(player.isInvulnerable()).toBe(true);
  });

  it('slides against static interior obstacles without penetrating them', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    world.addStaticCuboid({ x: 1, y: 1, z: 2 }, { x: 5, y: 1, z: 0 });

    player = new PlayerController({
      physics: world,
      rules,
      arenaBounds: bounds,
      spawn: { x: 2, z: 0 },
    });

    stepFrames(world, player, 60, { forward: -0.4, strafe: 1 });
    const pos = player.getPosition();
    expect(player.isInsideBounds()).toBe(true);
    expect(pos.z).toBeGreaterThan(1.0);
  });

  it('lands cleanly on top of an elevated prop and falls smoothly when walking off its ledge', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    // Jumpable crate/bench: top surface at y = 0.72, x in [-3, -1], z in [-1, 1]
    world.addStaticCuboid({ x: 1.0, y: 0.36, z: 1.0 }, { x: -2.0, y: 0.36, z: 0 });
    world.syncQueries();

    player = new PlayerController({
      physics: world,
      rules,
      arenaBounds: bounds,
      spawn: { x: 0, z: 0 },
    });

    // Jump and move west onto the top of the crate
    stepFrames(world, player, 1, { forward: 0, strafe: -1, jumpRequested: true });
    stepFrames(world, player, 22, { forward: 0, strafe: -1 });
    // Stand still while descending onto the crate center (x ≈ -2.0)
    stepFrames(world, player, 45, { forward: 0, strafe: 0 });

    const onTop = player.getPosition();
    expect(onTop.x).toBeLessThan(-1.0);
    expect(onTop.x).toBeGreaterThan(-3.0);
    expect(player.isGrounded()).toBe(true);
    expect(onTop.y).toBeCloseTo(0.72, 1);

    // Walk east straight off the crate edge — player must enter freefall and land back at y = 0
    stepFrames(world, player, 25, { forward: 0, strafe: 1 });
    stepFrames(world, player, 60, { forward: 0, strafe: 0 });

    expect(player.isGrounded()).toBe(true);
    expect(player.getPosition().y).toBeCloseTo(0, 2);
  });
});
