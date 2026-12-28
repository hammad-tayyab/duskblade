import { expect, test } from '@playwright/test';

test('player moves with WASD, dashes, aims with mouse, and stays inside urban bounds', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  await page.goto('/');

  const app = page.locator(
    '#app[data-scene="game"][data-renderer-ready="true"][data-physics-ready="true"]',
  );
  await expect(app).toBeVisible({ timeout: 15000 });

  const canvas = app.locator('canvas');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();

  // Wait for simulation to tick before sampling initial position
  await expect
    .poll(async () => Number((await app.getAttribute('data-rapier-steps')) ?? '0'), {
      timeout: 15000,
    })
    .toBeGreaterThanOrEqual(5);

  const initialX = Number((await app.getAttribute('data-player-x')) ?? '999');
  const initialZ = Number((await app.getAttribute('data-player-z')) ?? '999');
  expect(Math.abs(initialX)).toBeLessThan(0.2);
  expect(Math.abs(initialZ)).toBeLessThan(0.2);
  expect(await app.getAttribute('data-player-in-bounds')).toBe('true');

  // Move mouse pointer over canvas to verify aim raycast works cleanly
  await page.mouse.move((box?.x ?? 0) + (box?.width ?? 640) * 0.75, (box?.y ?? 0) + (box?.height ?? 480) * 0.35);

  // Hold D to move east until the simulation advances the player cleanly
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => Number((await app.getAttribute('data-player-x')) ?? '0'), {
      timeout: 10000,
      message: 'Expected player-x to increase while holding KeyD',
    })
    .toBeGreaterThan(0.8);
  await page.keyboard.up('KeyD');

  expect(await app.getAttribute('data-player-in-bounds')).toBe('true');

  // Hold W and tap Space to dash toward the north boundary wall
  await page.keyboard.down('KeyW');
  await page.keyboard.press('Space');
  await expect
    .poll(async () => Number((await app.getAttribute('data-player-z')) ?? '0'), {
      timeout: 10000,
      message: 'Expected player-z to move north while holding KeyW and dashing',
    })
    .toBeLessThan(-1.0);
  await page.keyboard.up('KeyW');

  const finalX = Number((await app.getAttribute('data-player-x')) ?? '999');
  const finalZ = Number((await app.getAttribute('data-player-z')) ?? '999');
  expect(await app.getAttribute('data-player-in-bounds')).toBe('true');
  expect(Math.abs(finalX)).toBeLessThanOrEqual(19.6);
  expect(Math.abs(finalZ)).toBeLessThanOrEqual(19.6);

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
