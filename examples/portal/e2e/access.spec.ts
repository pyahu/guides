import { test, expect } from '@playwright/test';
import type { components } from '@example/session-client/schema';
import zones from '@example/session-client/zones' with { type: 'json' };
import { demoServices } from '../scripts/settings.mjs';
import { login } from './login';

test('a project viewer sees only their application and cannot operate it', async ({ page }) => {
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign in with ZITADEL' }).click();
  await login(page, 'reviewer');
  await expect(page.getByText('Local user ID')).toBeVisible();
  const session: components['schemas']['Session'] = await (await page.request.get('/api/platform/session')).json();
  expect(session.access.applications).toHaveLength(1);
  const [entry] = session.access.applications;
  expect(entry?.role).toBe('viewer');
  const zone = zones.find((z) => z.id === entry?.app)!;
  expect(zone).toBeDefined();
  expect((await page.request.get('/api/platform/members')).status()).toBe(404);
  await page.goto('/');
  await expect(page.locator('.apps a')).toHaveCount(1);
  await page.locator('.apps a').click();
  await expect(page.getByText(/Viewer/).first()).toBeVisible();
  for (const app of zones) {
    if (demoServices) {
      expect((await page.request.get('/api/platform/' + app.id)).status()).toBe(app.id === zone.id ? 200 : 403);
      expect((await page.request.get('/api/platform/' + app.id + '/export')).status()).toBe(403);
    } else {
      expect(
        (
          await page.request.post('/api/platform/services/' + app.id, {
            headers: { origin: 'https://localhost:3443', 'X-Pyahu-Request': '1' },
          })
        ).status(),
      ).toBe(403);
    }
    if (app.id !== zone.id) {
      await page.goto(app.href);
      await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    }
  }
});
