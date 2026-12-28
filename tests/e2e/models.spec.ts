import { expect, test } from '@playwright/test';

test('loads all 9 urban street GLB models and colormap texture with HTTP 200 and zero errors', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedModelRequests: string[] = [];
  const okModelUrls = new Set<string>();

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('requestfailed', (req) => {
    const url = req.url();
    if (url.includes('/models/')) {
      failedModelRequests.push(`${url} (${req.failure()?.errorText ?? 'failed'})`);
    }
  });
  page.on('response', (res) => {
    const url = res.url();
    if (url.includes('/models/')) {
      if (res.status() === 200) {
        okModelUrls.add(url);
      } else {
        failedModelRequests.push(`${url} (HTTP ${res.status()})`);
      }
    }
  });

  await page.goto('/');

  const app = page.locator('#app[data-scene="game"][data-models-ready="true"]');
  await expect(app).toBeVisible({ timeout: 20000 });

  const expected = Number((await app.getAttribute('data-models-expected')) ?? '0');
  const loaded = Number((await app.getAttribute('data-models-loaded')) ?? '0');
  expect(expected).toBe(9);
  expect(loaded).toBe(9);

  const okGlbs = [...okModelUrls].filter((url) => url.endsWith('.glb'));
  const okColormap = [...okModelUrls].some((url) => url.endsWith('/Textures/colormap.png'));
  expect(okGlbs).toHaveLength(9);
  expect(okColormap).toBe(true);
  expect(failedModelRequests).toEqual([]);

  const canvas = app.locator('canvas');
  await expect(canvas).toBeVisible({ timeout: 10000 });

  expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(' | ')}`).toEqual([]);
});
