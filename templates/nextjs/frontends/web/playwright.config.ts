[[#oidc]]
import { randomBytes } from 'node:crypto';
[[/oidc]]
import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3101';

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL },
  webServer: {
    command: 'npm run build && npm start',
    url: baseURL + '/livez',
    timeout: 180_000,
    env: {
      HOSTNAME: '127.0.0.1',
      PORT: '3101',
[[#oidc]]
      BETTER_AUTH_URL: baseURL,
      BETTER_AUTH_SECRET: randomBytes(32).toString('hex'),
[[/oidc]]
      [[#grpc]]API_GRPC_URL[[/grpc]][[^grpc]]API_BASE_URL[[/grpc]]: 'http://127.0.0.1:0',
    },
  },
});
