import { cp } from 'node:fs/promises';

// Mirror the standalone image when running a production build locally.
for (const path of ['public', '.next/static']) {
  await cp(path, '.next/standalone/' + path, { recursive: true });
}
process.env.HOSTNAME ||= '127.0.0.1';
await import('../.next/standalone/server.js');
