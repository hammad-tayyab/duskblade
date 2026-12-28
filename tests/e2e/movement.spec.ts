import { expect, test } from '@playwright/test';

test('player moves with WASD, jumps with Space, dashes with Shift, and stays inside bounds', async ({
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

  // Hold D to strafe east relative to initial camera yaw (0)
  await page.keyboard.down('KeyD');
  await expect
    .poll(async () => Number((await app.getAttribute('data-player-x')) ?? '0'), {
      timeout: 10000,
      message: 'Expected player-x to increase while holding KeyD',
    })
    .toBeGreaterThan(0.8);
  await page.keyboard.up('KeyD');

  // Press Space to jump and verify vertical displacement
  await page.keyboard.press('Space');
  await expect
    .poll(async () => Number((await app.getAttribute('data-player-y')) ?? '0'), {
      timeout: 10000,
      intervals: [50],
      message: 'Expected player-y to rise when pressing Space to jump',
    })
    .toBeGreaterThan(0.25);

  // Hold W and tap ShiftLeft to dash north
  await page.keyboard.down('KeyW');
  await page.keyboard.press('ShiftLeft');
  await expect
    .poll(async () => Number((await app.getAttribute('data-player-z')) ?? '0'), {
      timeout: 10000,
      message: 'Expected player-z to move north while holding KeyW and dashing with ShiftLeft',
    })
    .toBeLessThan(-1.0);
  await page.keyboard.up('KeyW');

  const finalX = Number((await app.getAttribute('data-player-x')) ?? '999');
  const finalZ = Number((await app.getAttribute('data-player-z')) ?? '999');
  const camY = Number((await app.getAttribute('data-camera-y')) ?? '0');

  expect(await app.getAttribute('data-player-in-bounds')).toBe('true');
  expect(Math.abs(finalX)).toBeLessThanOrEqual(19.6);
  expect(Math.abs(finalZ)).toBeLessThanOrEqual(19.6);
  expect(camY).toBeGreaterThanOrEqual(0.35);

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
