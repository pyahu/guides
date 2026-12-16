import { defineConfig } from '@playwright/test';
const baseURL = 'https://localhost:3443';
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60000,
  expect: { timeout: 12000 },
  use: { baseURL, ignoreHTTPSErrors: true, trace: 'off', screenshot: 'off' },
  webServer: [
    { command: 'npm run start:local', url: baseURL, ignoreHTTPSErrors: true, reuseExistingServer: !process.env.CI },
    { command: 'node scripts/local.mjs --replica', url: 'https://localhost:3445', ignoreHTTPSErrors: true },
  ],
});
