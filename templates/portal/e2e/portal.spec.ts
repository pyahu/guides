import { expect, test } from '@playwright/test';
import zones from '@example/session-client/zones' with { type: 'json' };
import { login } from './login';

test('one login reaches each selected service', async ({ page }) => {
  test.setTimeout(120000);
  const first = zones[0]!;
  await page.goto(first.href);
  await page.getByRole('button', { name: 'Sign in with ZITADEL' }).click();
  await login(page);
  await page.waitForURL('https://localhost:3443' + first.href);
  for (const zone of zones) {
    if (zone !== first) await page.goto(zone.href);
    await page.getByRole('button', { name: 'Test service' }).click();
    await expect(page.getByText('pong', { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByText('Signed out', { exact: true })).toBeVisible();
});
