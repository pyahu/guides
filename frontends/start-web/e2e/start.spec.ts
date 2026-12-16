import { expect, test } from '@playwright/test';

test('the form shows the options the service supports and its baseline', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Generate a service' })).toBeVisible();
  await expect(page.getByText('Public preview', { exact: true })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Architecture' }).getByRole('radio')).toHaveCount(2);
  await expect(page.getByRole('radio', { name: 'PostgreSQL' })).toBeVisible();
  await expect(page.getByText(/Baseline v\d+\.\d+-b\d+/)).toBeVisible();
});

test('one service serves gRPC by default and can add REST', async ({ page }) => {
  await page.goto('/');
  const apis = page.getByRole('group', { name: 'APIs' });
  await expect(apis.getByRole('checkbox', { name: 'gRPC' })).toBeChecked();
  await expect(apis.getByRole('checkbox', { name: 'gRPC' })).toBeDisabled();
  await expect(apis.getByRole('checkbox', { name: 'REST' })).not.toBeChecked();
  await expect(page.getByRole('treeitem', { name: 'buf.yaml' })).toBeVisible();
  await apis.getByRole('checkbox', { name: 'REST' }).check();
  await expect(page).toHaveURL(/\?api=grpc(%2B|\+)rest$/);
  await expect(page.getByRole('treeitem', { name: 'api.yaml' })).toBeVisible();
  await apis.getByRole('checkbox', { name: 'gRPC' }).uncheck();
  await expect(page).toHaveURL(/\?api=rest$/);
  await expect(page.getByRole('treeitem', { name: 'buf.yaml' })).toHaveCount(0);
});

test('the Pyahu CLI starts the local dependencies by default, Docker Compose when asked', async ({ page }) => {
  await page.goto('/');
  const local = page.getByRole('radiogroup', { name: 'Local stack' });
  await expect(local.getByRole('radio', { name: 'Pyahu CLI' })).toBeChecked();
  await expect(page.getByRole('treeitem', { name: 'pyahu.yaml' })).toBeVisible();
  await local.getByRole('radio', { name: 'Docker Compose' }).check();
  await expect(page).toHaveURL(/\?local=compose$/);
  await expect(page.getByRole('treeitem', { name: 'compose.yml' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'pyahu.yaml' })).toHaveCount(0);
  // A monorepo has no choice: one pyahu.yaml for every vertical.
  await page.getByRole('radio', { name: 'Monorepo of verticals' }).check();
  await expect(page.getByRole('radiogroup', { name: 'Local stack' })).toHaveCount(0);
  await expect(page.getByRole('treeitem', { name: 'pyahu.yaml' })).toBeVisible();
});

test('Kustomize renders the manifests by default, a Helm chart when asked', async ({ page }) => {
  await page.goto('/');
  const manifests = page.getByRole('radiogroup', { name: 'Manifests' });
  await expect(manifests.getByRole('radio', { name: 'Kustomize' })).toBeChecked();
  await expect(page.getByRole('treeitem', { name: 'overlays' })).toBeVisible();
  await manifests.getByRole('radio', { name: 'Helm' }).check();
  await expect(page).toHaveURL(/\?deploy=helm$/);
  await expect(page.getByRole('treeitem', { name: 'values.schema.json' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'overlays' })).toHaveCount(0);
  // A monorepo keeps Kustomize until a monorepo team needs otherwise (ADR 0010).
  await page.getByRole('radio', { name: 'Monorepo of verticals' }).check();
  await expect(page.getByRole('radiogroup', { name: 'Manifests' })).toHaveCount(0);
});

test('GitHub Actions builds the project by default, Azure Pipelines when asked', async ({ page }) => {
  await page.goto('/');
  const ci = page.getByRole('radiogroup', { name: 'CI' });
  await expect(ci.getByRole('radio', { name: 'GitHub Actions' })).toBeChecked();
  await expect(page.getByRole('treeitem', { name: '.github' })).toBeVisible();
  await ci.getByRole('radio', { name: 'Azure Pipelines' }).check();
  await expect(page).toHaveURL(/\?ci=azure-devops$/);
  await expect(page.getByRole('treeitem', { name: 'azure-pipelines.yml' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: '.github' })).toHaveCount(0);
  // A monorepo keeps GitHub Actions until a monorepo team needs otherwise (ADR 0010).
  await page.getByRole('radio', { name: 'Monorepo of verticals' }).check();
  await expect(page.getByRole('radiogroup', { name: 'CI' })).toHaveCount(0);
});

test('the files of the options show before any click, in a tree', async ({ page }) => {
  await page.goto('/');
  const files = page.getByRole('tree', { name: 'Files' });
  await expect(page.getByLabel('Contents of README.md')).toContainText('# demo');
  await page.getByLabel('Name').fill('orders');
  await expect(page.getByText('orders', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Expand all' }).click();
  await files.getByRole('treeitem', { name: 'application.yaml' }).click();
  await expect(page.getByLabel('Contents of src/main/resources/application.yaml')).toContainText('name: orders');
  await files.getByRole('treeitem', { name: 'gradle-wrapper.jar' }).click();
  await expect(page.getByText(/A binary file of \d+ bytes/)).toBeVisible();
});

test('Next.js previews the standalone Pyahu styles and the service status page', async ({ page }) => {
  await page.goto('/?frontend=nextjs');
  const design = page.getByRole('link', { name: 'Pyahu Design System' });
  await expect(design).toHaveAttribute('href', 'https://design.pyahu.io/docs/#install-the-packages');
  await page.getByRole('button', { name: 'Expand all' }).click();
  const files = page.getByRole('tree', { name: 'Files' });
  await files.getByRole('treeitem', { name: 'pyahu.css', exact: true }).click();
  const css = page.getByLabel('Contents of frontends/web/src/app/pyahu.css');
  await expect(css).toContainText('prefers-color-scheme');
  await expect(css).toContainText('.py-button--primary');
  await files.getByRole('treeitem', { name: 'page.tsx', exact: true }).click();
  await expect(page.getByLabel('Contents of frontends/web/src/app/page.tsx')).toContainText('Service connection');
  await page.getByRole('radiogroup', { name: 'Frontend' }).getByRole('radio', { name: 'None' }).check();
  await expect(design).toHaveCount(0);
});

test('a change of option marks the files it adds and keeps the link', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'PostgreSQL' }).check();
  await expect(page.getByRole('status')).toContainText(/\d+ new/);
  await expect(page.getByRole('treeitem', { name: 'roles.sql' })).toBeVisible();
  await expect(page).toHaveURL(/\?database=postgres$/);
});

test('the tree opens, closes and moves with the keyboard', async ({ page }) => {
  await page.goto('/');
  const deploy = page.getByRole('treeitem', { name: 'deploy', exact: true });
  await deploy.focus();
  await expect(deploy).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(deploy).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Contents of deploy/base/deployment.yaml')).toContainText('kind: Deployment');
});

test('Generate downloads the zip', async ({ page }) => {
  await page.goto('/?name=billing&architecture=ddd-layered');
  await expect(page.getByRole('radio', { name: 'DDD layered' })).toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Generate' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('billing.zip');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer);
  }
  const zip = Buffer.concat(chunks);
  expect(zip.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  expect(zip.includes(Buffer.from('billing/build.gradle.kts'))).toBe(true);
});

test('a rejected field says why, next to its input', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Name').fill('Orders');
  await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Generate' }).click();
  await expect(page.getByText(/must match/)).toBeVisible();
});

test('a terminal gets the same zip through the page', async ({ request }) => {
  const response = await request.post('/starter.zip', { form: { name: 'orders', frontend: 'nextjs' } });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-disposition']).toBe('attachment; filename="orders.zip"');
  const rejected = await request.get('/starter.zip?nme=orders');
  expect(rejected.status()).toBe(400);
  expect((await rejected.json()).errors[0].field).toBe('nme');
});

test('a monorepo replaces the options of one service with a list of verticals', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Monorepo of verticals' }).check();
  await expect(page.getByRole('heading', { name: 'Generate a platform' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Architecture', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Vertical 2' })).toBeVisible();
  await expect(page.getByRole('treeitem', { name: 'build-logic' })).toBeVisible();
  await page.getByRole('button', { name: 'Add a vertical' }).click();
  const third = page.getByRole('group', { name: 'Vertical 3' });
  await expect(third).toBeVisible();
  await expect(page).toHaveURL(/layout=monorepo/);
  // A new vertical serves gRPC, and keeps at least one API.
  await expect(third.getByRole('checkbox', { name: 'gRPC' })).toBeChecked();
  await expect(third.getByRole('checkbox', { name: 'gRPC' })).toBeDisabled();
  await third.getByRole('checkbox', { name: 'REST' }).check();
  await expect(page).toHaveURL(/vertical3%3Ahexagonal%3Anone%3Agrpc%2Brest|vertical3:hexagonal:none:grpc\+rest|vertical3%3Ahexagonal%3Anone%3Agrpc\+rest/);
});

test('a terminal gets a monorepo with its verticals', async ({ request }) => {
  const response = await request.post('/starter.zip', {
    form: { layout: 'monorepo', name: 'shop', verticals: 'orders:hexagonal:postgres:grpc+rest,billing:ddd-layered:none' },
  });
  expect(response.status()).toBe(200);
  const zip = await response.body();
  expect(zip.includes(Buffer.from('shop/verticals/orders/service/build.gradle.kts'))).toBe(true);
  expect(zip.includes(Buffer.from('shop/build-logic/src/main/kotlin/platform.service.gradle.kts'))).toBe(true);
  // gRPC by default; REST only where it is asked for.
  expect(zip.includes(Buffer.from('shop/verticals/billing/api/buf.yaml'))).toBe(true);
  expect(zip.includes(Buffer.from('shop/verticals/orders/api/src/main/openapi/orders.yaml'))).toBe(true);
  expect(zip.includes(Buffer.from('shop/verticals/billing/api/src/main/openapi/billing.yaml'))).toBe(false);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('a monorepo still downloads', async ({ page }) => {
    await page.goto('/?layout=monorepo&name=shop&verticals=orders:hexagonal:postgres');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Generate' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('shop.zip');
  });
});

test('Next.js follows a vertical across renames, sharing and removal', async ({ page }) => {
  await page.goto('/?layout=monorepo&verticals=orders,billing,stock');
  const app = page.getByRole('group', { name: 'Vertical 1', exact: true });
  await app.getByRole('checkbox', { name: 'Next.js' }).check();
  await expect(page.getByRole('radio', { name: 'OpenID Connect' })).toBeChecked();
  await expect(page).toHaveURL(/webVerticals=orders/);
  await app.getByRole('textbox').fill('sales');
  await expect(page).toHaveURL(/webVerticals=sales/);
  await page.reload();
  await expect(app.getByRole('checkbox', { name: 'Next.js' })).toBeChecked();
  await expect(page.getByRole('treeitem', { name: 'portal', exact: true })).toBeVisible();
  await app.getByRole('button', { name: 'Remove' }).click();
  await expect(page).not.toHaveURL(/webVerticals=/);
  await expect(page.getByRole('treeitem', { name: 'portal', exact: true })).toHaveCount(0);
});

test('the web selection reaches the archive, including only the requested apps', async ({ request }) => {
  const form = { layout:'monorepo', auth:'oidc', name:'store', verticals:'shop,billing,stock', webVerticals:'shop,billing' };
  const response = await request.post('/starter.zip', { form });
  expect(response.status()).toBe(200);
  const zip = await response.body();
  for (const file of ['portal/src/server/auth.ts','packages/platform-ui/portal.tsx','verticals/shop/web/package.json','verticals/billing/web/package.json']) {
    expect(zip.includes(Buffer.from('store/'+file))).toBe(true);
  }
  expect(zip.includes(Buffer.from('store/verticals/stock/web/'))).toBe(false);
  expect((await request.post('/starter.zip', { form: { ...form, auth:'none' } })).status()).toBe(400);
});
