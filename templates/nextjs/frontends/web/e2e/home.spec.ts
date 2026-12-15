import { expect, test } from '@playwright/test';

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, javaScriptEnabled: colorScheme === 'dark', viewport: { width: 320, height: 640 } });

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
