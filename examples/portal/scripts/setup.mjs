import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { audience, localDatabase } from './settings.mjs';

try {
  await writeFile(
    '.env.portal.local',
    [
      'BETTER_AUTH_URL=https://localhost:3443',
      'BETTER_AUTH_SECRET=' + randomBytes(48).toString('base64url'),
      'DATABASE_URL=' + localDatabase,
      'OIDC_AUDIENCE=' + audience,
      '',
    ].join('\n'),
    { flag: 'wx', mode: 0o600 },
  );
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
process.loadEnvFile('.env.portal.local');
await import('./migrate.mjs');
