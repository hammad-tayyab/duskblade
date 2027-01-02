import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 720 } });

test('serves all meme assets, triggers full-volume Coffin Dance and transparent dancers on death, and resets on restart', async ({
  page,
  request,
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

  // Verify key built meme audio & visual assets return HTTP 200
  for (const asset of [
    '/audio/memes/coffin-dance.mp3',
    '/audio/memes/death-khatam.mp3',
    '/audio/memes/dmg-sparrow-ouch.mp3',
    '/audio/memes/dmg-mkb-aag.mp3',
    '/audio/memes/dmg-abey-saale.mp3',
    '/audio/memes/atk-ye-le.mp3',
    '/audio/memes/vic-maza-aaya.mp3',
    '/video/coffin-dancers.webp',
  ]) {
    const res = await request.get(asset);
    expect(res.status(), `Expected 200 for ${asset}`).toBe(200);
    const body = await res.body();
    expect(body.length, `Expected non-empty asset ${asset}`).toBeGreaterThan(1000);
  }

  await page.goto('/?shadows=0&bloom=0');

  const app = page.locator(
    '#app[data-scene="game"][data-renderer-ready="true"][data-physics-ready="true"]',
  );
  await expect(app).toBeVisible({ timeout: 25000 });
  expect(await app.getAttribute('data-coffin-playing')).toBe('false');
  expect(await app.getAttribute('data-coffin-volume')).toBe('0.00');

  // Launch Swamp (all 7 revived bosses) so player takes damage quickly and dies cleanly
  await page.locator('#menu-battlefield-button').click();
  await page.locator('#menu-map-swamp').click();
  await page.locator('#menu-play-button').click();

  await expect
    .poll(async () => app.getAttribute('data-death-screen'), {
      timeout: 75000,
      intervals: [250],
      message: 'Expected Swamp bosses to defeat idle player and open death screen',
    })
    .toBe('true');

  expect(await app.getAttribute('data-player-alive')).toBe('false');
  expect(await app.getAttribute('data-coffin-volume')).toBe('1.00');

  const dancersImg = page.locator('#death-coffin-dancers-img');
  const dancersCanvas = page.locator('#death-coffin-dancers-canvas');
  await expect(dancersCanvas).toBeVisible({ timeout: 5000 });
  await expect
    .poll(async () =>
      dancersImg.evaluate((img) => {
        const el = img as HTMLImageElement;
        return el.complete && el.naturalWidth > 0;
      }),
    )
    .toBe(true);

  const stageBox = await page.locator('.scenic-death-stage').boundingBox();
  const dancersBox = await dancersCanvas.boundingBox();
  expect(stageBox).not.toBeNull();
  expect(dancersBox).not.toBeNull();
  expect(dancersBox!.y).toBeGreaterThanOrEqual(stageBox!.y + stageBox!.height - 4);
  expect(dancersBox!.y + dancersBox!.height).toBeLessThanOrEqual(722);

  if (process.env.MEME_SCREENSHOT_PATH) {
    // Allow death overlay fade-in transition to settle
    await page.waitForTimeout(500);
    await page.screenshot({ path: process.env.MEME_SCREENSHOT_PATH });
  }

  // Restarting run must stop Coffin Dance & hide death screen
  await page.locator('#restart-button').click();
  await expect
    .poll(async () => app.getAttribute('data-death-screen'), { timeout: 10000 })
    .toBe('false');
  expect(await app.getAttribute('data-coffin-playing')).toBe('false');
  expect(await app.getAttribute('data-coffin-volume')).toBe('0.00');

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
