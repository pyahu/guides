import { expect, type Page } from '@playwright/test';

export async function login(page: Page, account: 'developer' | 'reviewer' = 'developer') {
  const origin = 'https://localhost:3443';
  const user = page.locator('input[name=loginName]');
  await user.waitFor();
  expect(new URL(page.url()).origin).toBe('https://zitadel.localhost');
  const loginCookie = (await page.context().cookies(origin)).find((c) => c.name === '__Host-Http-pyahu-login');
  expect(loginCookie?.sameSite).toBe('Lax');
  // ZITADEL renders the inputs before its client-side validation is ready.
  // Wait for that validation before submitting each step exactly once.
  const submit = page.locator('form button[type=submit]');
  const enter = async (field: typeof user, value: string) => {
    await expect(async () => {
      await field.clear();
      await field.fill(value);
      await expect(submit).toBeEnabled({ timeout: 800 });
    }).toPass({ timeout: 10000 });
    await submit.click();
  };
  await enter(user, account);
  const password = page.locator('input[type=password]');
  await password.waitFor();
  expect(new URL(page.url()).origin).toBe('https://zitadel.localhost');
  await enter(password, account === 'developer' ? 'Developer1!' : 'Reviewer1!');
  return loginCookie;
}
