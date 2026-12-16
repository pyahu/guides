import { test, expect } from '@playwright/test';
import type { components } from '@example/session-client/schema';
import zones from '@example/session-client/zones' with { type: 'json' };
import { demoServices } from '../scripts/settings.mjs';
import { login } from './login';

test('a project viewer sees only their application and cannot operate it', async ({ page }) => {
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign in with ZITADEL' }).click();
  await login(page, 'reviewer');
  await expect(page.getByText('ZITADEL user ID')).toBeVisible();
  const session: components['schemas']['Session'] = await (await page.request.get('/api/platform/session')).json();
  expect(session.access.applications).toHaveLength(1);
  const [entry] = session.access.applications;
  expect(entry?.role).toBe('viewer');
  const zone = zones.find((z) => z.id === entry?.app)!;
  expect(zone).toBeDefined();
  expect((await page.request.get('/api/platform/members')).status()).toBe(403);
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

test('a project owner changes ZITADEL grants without sharing management tokens with apps', async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  const headers = { origin: 'https://localhost:3443', 'X-Pyahu-Request': '1' };
  const path = '/api/platform/members';
  const other = await browser.newContext({ baseURL: headers.origin, ignoreHTTPSErrors: true });
  const reader = await other.newPage();
  for (const [tab, account] of [
    [page, 'developer'],
    [reader, 'reviewer'],
  ] as const) {
    await tab.goto('/account');
    await tab.getByRole('button', { name: 'Sign in with ZITADEL' }).click();
    await login(tab, account);
    await expect(tab.getByText('ZITADEL user ID')).toBeVisible();
  }
  expect((await other.request.post('/api/platform/management', { headers })).status()).toBe(403);
  expect((await page.request.get(path)).status()).toBe(428);
  expect((await page.request.post('/api/platform/management')).status()).toBe(403);
  expect(
    (
      await page.request.post('/api/platform/management', { headers: { ...headers, origin: 'https://other.invalid' } })
    ).status(),
  ).toBe(403);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/account/access');
  await page.getByRole('button', { name: 'Verify with ZITADEL' }).click();
  const row = page.locator('.members li').filter({ hasText: 'reviewer' });
  await expect(row).toBeVisible({ timeout: 15000 });
  const list = async () => (await (await page.request.get(path)).json()).members as components['schemas']['Member'][];
  const before = (await list()).find((m) => m.userId === 'reviewer')!;
  const original = before.access.applications;
  const zone = zones.find((z) => z.id === original[0]?.app)!;
  expect(original).toEqual([{ app: zone.id, role: 'viewer' }]);
  const update = (userId: string, access: unknown) => page.request.post(path, { headers, data: { userId, access } });
  expect((await update('developer', before.access)).status()).toBe(403);
  expect(
    (await update('reviewer', { ...before.access, applications: [{ app: 'portal', role: 'manage' }] })).status(),
  ).toBe(400);
  const access = async () => (await (await other.request.get('/api/platform/session')).json()).access.applications;
  try {
    await row.getByRole('button', { name: 'Edit access' }).click();
    await page.getByRole('combobox', { name: zone.en, exact: true }).selectOption('operator');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Access updated')).toBeVisible();
    await expect.poll(access).toEqual([{ app: zone.id, role: 'operator' }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect((await update('reviewer', before.access)).status()).toBe(409);
    const current = (await list()).find((m) => m.userId === 'reviewer')!;
    expect((await update('reviewer', { ...current.access, applications: [] })).status()).toBe(204);
    await expect.poll(access).toEqual([]);
    expect((await update('reviewer', { revision: 'new', applications: original })).status()).toBe(204);
    await expect.poll(access).toEqual(original);
  } finally {
    const last = (await list()).find((m) => m.userId === 'reviewer');
    if (!last || JSON.stringify(last.access.applications) !== JSON.stringify(original))
      expect(
        (await update('reviewer', { revision: last?.access.revision ?? 'new', applications: original })).status(),
      ).toBe(204);
    await other.close();
  }
  expect((await page.request.post('/api/platform/logout', { headers })).status()).toBe(204);
  expect((await page.request.get(path)).status()).toBe(401);
});
