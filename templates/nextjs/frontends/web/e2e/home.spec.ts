import { expect, test } from '@playwright/test';

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, viewport: { width: 320, height: 640 } });

    test('renders the first action without a running backend', async ({ page }) => {
      await page.goto('/');
      const title = page.getByRole('heading', { level: 1 });
      await expect(title).toHaveText('[[name]]');
[[#oidc]]
      await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
[[/oidc]]
[[^oidc]]
      await expect(page.getByText('Unavailable')).toBeVisible();
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByText('Unavailable')).toBeVisible();
[[/oidc]]
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    });
  });
}

test.describe('server rendering', () => {
  test.use({ javaScriptEnabled: false });

  test('keeps the first action available without hydration', async ({ page }) => {
    await page.goto('/');
[[#oidc]]
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
[[/oidc]]
[[^oidc]]
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Unavailable')).toBeVisible();
[[/oidc]]
  });
});

test('keeps the first page within its JavaScript budget', async ({ page }, report) => {
  await page.goto('/');
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
  const metrics = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const scripts = resources.filter((entry) => new URL(entry.name).pathname.endsWith('.js'));
    return {
      scriptBytes: scripts.reduce((total, entry) => total + entry.encodedBodySize, 0),
      firstPaintMs: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
      scripts: scripts.length,
    };
  });
  await report.attach('first-load.json', { body: JSON.stringify(metrics), contentType: 'application/json' });
  console.log('Initial load', metrics);
  expect(metrics.scriptBytes).toBeGreaterThan(0);
  expect(metrics.scriptBytes).toBeLessThan(250 * 1024);
});
