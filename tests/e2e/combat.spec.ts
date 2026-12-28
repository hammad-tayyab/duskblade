import { expect, test } from '@playwright/test';

// Smaller software-WebGL viewport keeps CPU SwiftShader fast during full kill -> death -> restart flow
test.use({ viewport: { width: 480, height: 270 } });

test('fists defeat a villager, villagers kill the player, and restart restores a clean run', async ({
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

  // Use low-end switch (shadows=0&bloom=0) so software SwiftShader runs smoothly during full combat flow
  await page.goto('/?shadows=0&bloom=0');

  const app = page.locator(
    '#app[data-scene="game"][data-renderer-ready="true"][data-physics-ready="true"]',
  );
  await expect(app).toBeVisible({ timeout: 20000 });
  expect(await app.getAttribute('data-player-hp')).toBe('100');
  expect(await app.getAttribute('data-player-alive')).toBe('true');
  expect(await app.getAttribute('data-enemies-alive')).toBe('8');
  expect(await app.getAttribute('data-death-screen')).toBe('false');

  // Hold F facing north so the approaching north villagers walk into the fists arc
  await page.keyboard.down('KeyF');
  await expect
    .poll(async () => Number((await app.getAttribute('data-enemies-killed')) ?? '0'), {
      timeout: 45000,
      intervals: [150],
      message: 'Expected at least 1 villager defeated by holding KeyF punch',
    })
    .toBeGreaterThanOrEqual(1);
  await page.keyboard.up('KeyF');

  // Stop attacking and let remaining villagers kill the player
  await expect
    .poll(async () => await app.getAttribute('data-death-screen'), {
      timeout: 55000,
      intervals: [200],
      message: 'Expected death screen to appear once villagers reduce player HP to 0',
    })
    .toBe('true');

  expect(await app.getAttribute('data-player-alive')).toBe('false');
  expect(await app.getAttribute('data-player-hp')).toBe('0');

  const deathScreen = page.locator('#death-screen[data-visible="true"]');
  await expect(deathScreen).toBeVisible();

  // Click Restart Run and verify complete clean reset
  await page.locator('#restart-button').click();

  await expect
    .poll(async () => await app.getAttribute('data-death-screen'), {
      timeout: 5000,
    })
    .toBe('false');

  expect(await app.getAttribute('data-player-alive')).toBe('true');
  expect(await app.getAttribute('data-player-hp')).toBe('100');
  expect(await app.getAttribute('data-enemies-alive')).toBe('8');
  expect(await app.getAttribute('data-enemies-killed')).toBe('0');
  expect(await app.getAttribute('data-restart-count')).toBe('1');

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
