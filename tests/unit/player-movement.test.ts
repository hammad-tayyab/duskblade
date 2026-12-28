import { afterEach, describe, expect, it } from 'vitest';
import { loadGameData, type ArenaBounds, type PlayerRules } from '../../src/data';
import { PlayerController } from '../../src/entities/player';
import { FIXED_TIMESTEP_SECONDS, initPhysics, PhysicsWorld } from '../../src/systems/physics';

function addPerimeterWalls(world: PhysicsWorld, bounds: ArenaBounds): void {
  const wallThickness = 2;
  const wallHalfH = 2;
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

function stepFrames(
  world: PhysicsWorld,
  player: PlayerController,
  frames: number,
  input: { moveX: number; moveZ: number; dashRequested?: boolean },
): void {
  for (let i = 0; i < frames; i += 1) {
    world.step(FIXED_TIMESTEP_SECONDS, (dt) => {
      player.updateFixed(dt, {
        moveX: input.moveX,
        moveZ: input.moveZ,
        dashRequested: Boolean(input.dashRequested && i === 0),
      });
    });
  }
}

describe('PlayerController (Sprint 1 movement)', () => {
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

  it('moves at moveSpeed and normalizes diagonal input', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    stepFrames(world, player, 60, { moveX: 1, moveZ: 0 });
    const cardinalDist = Math.hypot(player.getPosition().x, player.getPosition().z);
    expect(cardinalDist).toBeCloseTo(rules.moveSpeed, 0);

    player.dispose();
    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    stepFrames(world, player, 60, { moveX: 1, moveZ: -1 });
    const diagonalDist = Math.hypot(player.getPosition().x, player.getPosition().z);
    expect(diagonalDist).toBeCloseTo(cardinalDist, 1);
  });

  it('stays strictly inside arena bounds when walking into all four perimeter walls', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });

    const directions: Array<{ x: number; z: number }> = [
      { x: 1, z: 0 },
      { x: -1, z: 0 },
      { x: 0, z: 1 },
      { x: 0, z: -1 },
    ];

    for (const dir of directions) {
      stepFrames(world, player, 420, { moveX: dir.x, moveZ: dir.z });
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

    stepFrames(world, player, 30, { moveX: 0, moveZ: -1, dashRequested: true });
    const pos = player.getPosition();
    expect(player.isInsideBounds()).toBe(true);
    expect(pos.z).toBeGreaterThanOrEqual(-maxZ - 1e-4);
    expect(pos.z).toBeLessThanOrEqual(maxZ + 1e-4);
  });

  it('grants short invulnerability on dash and enforces the 1.5s cooldown', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    player = new PlayerController({ physics: world, rules, arenaBounds: bounds });
    expect(player.isDashing()).toBe(false);
    expect(player.isInvulnerable()).toBe(false);

    // Trigger dash
    stepFrames(world, player, 1, { moveX: 1, moveZ: 0, dashRequested: true });
    expect(player.isDashing()).toBe(true);
    expect(player.isInvulnerable()).toBe(true);
    expect(player.getDashCooldownRemaining()).toBeGreaterThan(1.4);

    // Wait past invulnerability (~0.25s = 15 frames)
    stepFrames(world, player, 18, { moveX: 0, moveZ: 0 });
    expect(player.isDashing()).toBe(false);
    expect(player.isInvulnerable()).toBe(false);

    // Attempt rapid re-dash while on cooldown — must be ignored
    stepFrames(world, player, 1, { moveX: 1, moveZ: 0, dashRequested: true });
    expect(player.isDashing()).toBe(false);
    expect(player.isInvulnerable()).toBe(false);

    // Advance past remaining 1.5s cooldown (total > 90 frames)
    stepFrames(world, player, 80, { moveX: 0, moveZ: 0 });
    expect(player.getDashCooldownRemaining()).toBe(0);

    // Dash again succeeds
    stepFrames(world, player, 1, { moveX: 0, moveZ: -1, dashRequested: true });
    expect(player.isDashing()).toBe(true);
    expect(player.isInvulnerable()).toBe(true);
  });

  it('slides against static interior obstacles without penetrating them', async () => {
    const rapier = await initPhysics();
    world = new PhysicsWorld(rapier);
    addGround(world, bounds);
    addPerimeterWalls(world, bounds);

    // Static obstacle box centered at (5, 1, 0) with half extents (1, 1, 2) => x in [4, 6]
    world.addStaticCuboid({ x: 1, y: 1, z: 2 }, { x: 5, y: 1, z: 0 });

    player = new PlayerController({
      physics: world,
      rules,
      arenaBounds: bounds,
      spawn: { x: 2, z: 0 },
    });

    // Walk diagonally (+X, +Z) into the obstacle face so character slides down +Z
    stepFrames(world, player, 60, { moveX: 1, moveZ: 0.4 });
    const pos = player.getPosition();
    expect(player.isInsideBounds()).toBe(true);
    // Player should slide past the obstacle along +Z rather than freezing or tunneling through x=4..6 at z=0
    expect(pos.z).toBeGreaterThan(1.0);
  });
});
