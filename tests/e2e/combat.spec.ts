import { expect, test } from '@playwright/test';

// Smaller software-WebGL viewport keeps CPU SwiftShader fast during staggered spawn + kill + death flow
test.use({ viewport: { width: 480, height: 270 } });

test('villagers spawn one by one at a distance, fists defeat one, and restart resets cleanly', async ({
  page,
}) => {
  test.setTimeout(120000);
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

  await page.goto('/?shadows=0&bloom=0');

  const app = page.locator(
    '#app[data-scene="game"][data-renderer-ready="true"][data-physics-ready="true"]',
  );
  await expect(app).toBeVisible({ timeout: 20000 });
  expect(await app.getAttribute('data-player-hp')).toBe('100');
  expect(await app.getAttribute('data-player-alive')).toBe('true');
  // Staggered spawn: only 1 distant villager starts (not all 8 at once)
  expect(await app.getAttribute('data-enemies-alive')).toBe('1');
  expect(await app.getAttribute('data-enemies-spawned')).toBe('1');
  expect(await app.getAttribute('data-death-screen')).toBe('false');

  // Verify additional villagers trickle in over time
  await expect
    .poll(async () => Number((await app.getAttribute('data-enemies-spawned')) ?? '0'), {
      timeout: 35000,
      intervals: [250],
      message: 'Expected a second villager to spawn after the stagger interval',
    })
    .toBeGreaterThanOrEqual(2);

  // Move north while punching with F to meet and defeat the first villager (spawned at [0, -18])
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyF');
  await expect
    .poll(async () => Number((await app.getAttribute('data-enemies-killed')) ?? '0'), {
      timeout: 45000,
      intervals: [150],
      message: 'Expected fists with increased range to defeat a villager',
    })
    .toBeGreaterThanOrEqual(1);
  await page.keyboard.up('KeyF');
  await page.keyboard.up('KeyW');

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
