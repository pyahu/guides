import { expect, test, type Page } from '@playwright/test';
import type { components } from '@example/session-client/schema';
import zones from '@example/session-client/zones' with { type: 'json' };
import { demoServices } from '../scripts/settings.mjs';
import { login } from './login';

const path = '/api/platform/members';
const headers = { origin: 'https://localhost:3443', 'X-Pyahu-Request': '1' };
type Member = components['schemas']['Session'];
async function signIn(page: Page, account: 'developer' | 'reviewer'): Promise<Member> {
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign in with ZITADEL' }).click();
  await login(page, account);
  await expect(page.getByText('Local user ID')).toBeVisible();
  return (await page.request.get('/api/platform/session')).json();
}

test('an administrator grants, changes and revokes an app without another login', async ({ page, browser }) => {
  test.setTimeout(120000);
  const other = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: headers.origin });
  const reviewer = await other.newPage();
  const zone = zones[0]!;
  const exportRows = () => other.request.get('/api/platform/' + zone.id + '/export');
  const probe = () =>
    demoServices
      ? other.request.get('/api/platform/' + zone.id)
      : other.request.post('/api/platform/services/' + zone.id, { headers });
  expect((await page.request.get(path)).status()).toBe(401);
  const admin = await signIn(page, 'developer');
  const member = await signIn(reviewer, 'reviewer');
  expect(admin.access.administrator).toBe(true);
  const update = (userId: string, access: Member['access']) =>
    page.request.post(path, { headers, data: { userId, access } });
  const read = async (): Promise<Member> => (await other.request.get('/api/platform/session')).json();
  const initial = member.access;
  expect(initial.administrator).toBe(false);
  expect((await update(admin.userId, admin.access)).status()).toBe(403);
  expect((await page.request.post(path, { data: { userId: member.userId, access: initial } })).status()).toBe(403);
  expect((await other.request.get(path)).status()).toBe(403);
  expect((await other.request.post(path, { headers, data: { userId: admin.userId, access: initial } })).status()).toBe(
    403,
  );
  expect(
    (await update(member.userId, { ...initial, applications: [{ app: '/unknown', role: 'operator' }] })).status(),
  ).toBe(400);
  try {
    if (initial.applications.length)
      expect((await update(member.userId, { ...initial, applications: [] })).status()).toBe(204);
    const before = await read();
    await reviewer.goto(zone.href);
    await expect(reviewer.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    expect((await probe()).status()).toBe(403);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/account/access');
    const row = page.locator('.members li').filter({ hasText: member.userId });
    await row.getByRole('button', { name: 'Edit access' }).click();
    await page.getByRole('combobox', { name: zone.en, exact: true }).selectOption('viewer');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Access updated' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect((await update(member.userId, before.access)).status()).toBe(409);
    const viewer = await read();
    expect(viewer.access.applications).toEqual([{ app: zone.id, role: 'viewer' }]);
    for (const otherZone of zones.slice(1)) {
      const denied = demoServices
        ? await other.request.get('/api/platform/' + otherZone.id)
        : await other.request.post('/api/platform/services/' + otherZone.id, { headers });
      expect(denied.status()).toBe(403);
    }
    await reviewer.goto('/');
    await expect(reviewer.locator('.apps a')).toHaveCount(1);
    await reviewer.locator('.apps a').click();
    await expect(reviewer.getByText(/Viewer/, { exact: false }).first()).toBeVisible();
    expect((await probe()).status()).toBe(demoServices ? 200 : 403);
    if (demoServices) expect((await exportRows()).status()).toBe(403);
    const operator = { ...viewer.access, applications: [{ app: zone.id, role: 'operator' as const }] };
    const writes = await Promise.all([update(member.userId, operator), update(member.userId, operator)]);
    expect(writes.map((r) => r.status()).sort()).toEqual([204, 409]);
    expect((await probe()).status()).toBe(200);
    if (demoServices) {
      const download = await exportRows();
      expect(download.status()).toBe(200);
      expect(download.headers()['content-disposition']).toContain('attachment');
    }
    const granted = await read();
    expect((await update(member.userId, { ...granted.access, applications: [] })).status()).toBe(204);
    expect((await probe()).status()).toBe(403);
    const revoked = await read();
    expect((await update(member.userId, { ...revoked.access, administrator: true })).status()).toBe(204);
    expect((await other.request.get(path)).status()).toBe(200);
    expect((await probe()).status()).toBe(403);
    const manager = await read();
    expect((await update(member.userId, { ...manager.access, administrator: false })).status()).toBe(204);
    expect((await other.request.get(path)).status()).toBe(403);
    await reviewer.reload();
    await expect(reviewer.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  } finally {
    const current = await read();
    if (
      current.access.administrator !== initial.administrator ||
      current.access.applications.length ||
      initial.applications.length
    )
      expect((await update(member.userId, { ...initial, revision: current.access.revision })).status()).toBe(204);
    await other.close();
  }
});
