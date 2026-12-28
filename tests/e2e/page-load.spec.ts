import { expect, test } from '@playwright/test';

test('loads urban game scene with behind-player camera, crosshair, and zero console errors', async ({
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
  await expect(canvas).toBeVisible({ timeout: 10000 });

  const crosshair = app.locator('.crosshair');
  await expect(crosshair).toBeVisible({ timeout: 5000 });

  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(300);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(200);

  const camDist = Number((await app.getAttribute('data-camera-distance')) ?? '0');
  const camY = Number((await app.getAttribute('data-camera-y')) ?? '0');
  expect(camDist).toBeCloseTo(6, 1);
  expect(camY).toBeCloseTo(2.5, 1);

  await expect
    .poll(
      async () => Number((await app.getAttribute('data-rapier-steps')) ?? '0'),
      { timeout: 15000, message: 'Expected Rapier physics loop to advance at least 10 fixed steps' },
    )
    .toBeGreaterThanOrEqual(10);

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
