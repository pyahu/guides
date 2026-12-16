import { localDatabase } from '../scripts/settings.mjs';
import { test, expect, type Page } from '@playwright/test';
import { Pool } from 'pg';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const origin = 'https://localhost:3443';
const session = '/api/platform/session';
const replica = 'https://localhost:3445' + session;
const headers = { origin, 'X-Pyahu-Request': '1' };
const login = '/api/platform/login',
  logout = '/api/platform/logout';
const cookie = '__Host-Http-pyahu-session';
const connectionString = parseEnv(readFileSync('.env.portal.local', 'utf8')).DATABASE_URL;
if (connectionString !== localDatabase) throw new Error('Tests require the local portal database');
const db = new Pool({ connectionString });
test.afterAll(() => db.end());

test('requires a same-origin mutation and an approved page', async ({ request }) => {
  expect((await request.get(session)).status()).toBe(401);
  for (const path of [login, logout]) {
    const invalidHeaders: Record<string, string>[] = [
      { origin },
      { ...headers, origin: 'https://other.example' },
      { 'X-Pyahu-Request': '1' },
    ];
    for (const invalid of invalidHeaders) {
      expect((await request.post(path, { headers: invalid })).status()).toBe(403);
    }
  }
  expect((await request.post(login, { headers, data: { returnTo: '//example.org' } })).status()).toBe(400);
  expect((await request.post(logout, { headers })).status()).toBe(204);
  expect((await request.get('/api/auth/get-session')).status()).toBe(404);
});
async function signIn(page: Page) {
  const context = page.context();
  let callback = '';
  page.on('request', (req) => {
    if (req.url().startsWith(origin + '/api/auth/callback/oidc?')) callback = req.url();
  });
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign in with ZITADEL' }).click();
  const user = page.locator('input[name=loginName]');
  await user.waitFor();
  expect(new URL(page.url()).origin).toBe('https://zitadel.localhost');
  const loginCookie = (await context.cookies(origin)).find((c) => c.name === '__Host-Http-pyahu-login');
  expect(loginCookie?.sameSite).toBe('Lax');
  await user.fill('developer');
  await user.press('Enter');
  const password = page.locator('input[type=password]');
  await password.waitFor();
  expect(new URL(page.url()).origin).toBe('https://zitadel.localhost');
  await password.fill('Developer1!');
  await password.press('Enter');
  await page.waitForURL(origin + '/account');
  await expect(page.getByText('Local user ID')).toBeVisible();
  const cookies = await context.cookies(origin);
  const credentials = cookies.filter((c) => c.httpOnly);
  expect(credentials.map((c) => c.name)).toEqual([cookie]);
  const handle = credentials[0]!;
  expect(handle.secure && handle.sameSite === 'Strict' && handle.path === '/' && handle.domain === 'localhost').toBe(
    true,
  );
  return { callback, loginCookie, handle, digest: createHash('sha256').update(handle.value).digest() };
}

test('protects the grant, consumes the callback once and renews across replicas', async ({
  page,
  context,
  request,
}) => {
  const { callback, loginCookie, digest, handle } = await signIn(page);
  // Only a valid provider response can use this transaction, and only once.
  const replay = await request.get(callback, {
    headers: { cookie: loginCookie!.name + '=' + loginCookie!.value },
    maxRedirects: 0,
  });
  expect(replay.status()).toBe(303);
  expect(replay.headers().location === origin + '/?login=failed').toBe(true);
  const response = await context.request.get(session);
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('private, no-store');
  const profile = await response.json();
  expect(Object.keys(profile).sort()).toEqual(['displayName', 'userId']);
  const account = await db.query(
    'SELECT "idToken" IS NULL AND "accessToken" IS NULL AND "refreshToken" IS NULL AS clean FROM account WHERE "userId"=$1',
    [profile.userId],
  );
  expect(account.rows.map((r) => r.clean)).toEqual([true]);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: 'Português' }).click();
  await page.getByRole('button', { name: 'Alternar tema' }).click();
  await expect(page.getByText('ID de usuário local')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: 'English' }).click();
  const previous = await db.query(
    "UPDATE portal_session SET refresh_at=now()-interval '1 second' WHERE digest=$1 RETURNING grant_ciphertext",
    [digest],
  );
  const results = await Promise.all([session, replica, session, replica].map((path) => context.request.get(path)));
  expect(results.map((r) => r.status())).toEqual([200, 200, 200, 200]);
  const renewed = await db.query(
    'SELECT grant_ciphertext<>$2 AND refresh_at>now() AS rotated FROM portal_session WHERE digest=$1',
    [digest, previous.rows[0].grant_ciphertext],
  );
  expect(renewed.rows[0]?.rotated).toBe(true);
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('link', { name: 'View account' }).click();
  await expect(other.getByText('Local user ID')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  for (const tab of [other, page]) {
    await expect(tab.getByText('Signed out', { exact: true })).toBeVisible();
    await expect(tab.getByText('Local user ID')).toHaveCount(0);
  }
  await other.goBack();
  await expect(other.getByRole('button', { name: 'Sign in with ZITADEL' })).toBeVisible();
  expect((await request.get(replica, { headers: { cookie: cookie + '=' + handle.value } })).status()).toBe(401);
});

test('clears private details on denial, failure and expiration', async ({ page }) => {
  let status = 403;
  await page.route('**' + session, (route) => route.fulfill({ status }));
  await page.goto('/');
  await expect(page.getByText('Access denied')).toBeVisible();
  status = 503;
  await page.reload();
  await expect(page.getByText('Connection unavailable')).toBeVisible();
  await page.unroute('**' + session);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Workspace access')).toBeVisible();
  const { digest } = await signIn(page);
  await page.route('**' + session, (route) => route.fulfill({ status: 503 }));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Connection unavailable')).toBeVisible();
  await expect(page.getByText('Local user ID')).toHaveCount(0);
  await page.unroute('**' + session);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Local user ID')).toBeVisible();
  await db.query(
    'UPDATE "session" SET "expiresAt"=now() WHERE id=(SELECT session_id FROM portal_session WHERE digest=$1)',
    [digest],
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Session expired')).toBeVisible();
  await expect(page.getByText('Local user ID')).toHaveCount(0);
});

test('logout queued behind refresh cannot restore the session or end a second login', async ({
  browser,
  page,
  request,
}) => {
  const { digest, handle } = await signIn(page);
  const independent = await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  try {
    await signIn(await independent.newPage());
    await db.query('UPDATE portal_session SET refresh_at=now() WHERE digest=$1', [digest]);
    const lock = await db.connect();
    const waiting = async (statement: string) => {
      const result = await db.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE $1",
        ['%' + statement + '%'],
      );
      return result.rowCount;
    };
    const credentials = { cookie: cookie + '=' + handle.value };
    // Queue refresh and logout behind the same row lock, in that order.
    await lock.query('BEGIN');
    try {
      await lock.query('SELECT 1 FROM portal_session WHERE digest=$1 FOR UPDATE', [digest]);
      const refresh = request.get(replica, { headers: credentials });
      await expect.poll(() => waiting('FOR UPDATE OF p')).toBeGreaterThan(0);
      const end = request.post(logout, { headers: { ...headers, ...credentials } });
      await expect.poll(() => waiting('DELETE FROM portal_session')).toBeGreaterThan(0);
      await lock.query('COMMIT');
      expect((await refresh).status()).toBe(200);
      expect((await end).status()).toBe(204);
    } finally {
      await lock.query('ROLLBACK');
      lock.release();
    }
    expect((await request.get(replica, { headers: credentials })).status()).toBe(401);
    expect((await independent.request.get(session)).status()).toBe(200);
  } finally {
    await independent.request.post(logout, { headers });
    await independent.close();
  }
});
