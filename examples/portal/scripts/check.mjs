import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });
run('openapi-typescript', [
  '../../docs/contracts/portal-session.openapi.yaml',
  '-o',
  'packages/session-client/schema.d.ts',
  '--check',
]);
run('node', ['scripts/zones.mjs', '--check']);
const dir = mkdtempSync(join(tmpdir(), 'portal-'));
try {
  run('buf', ['generate', '-o', dir]);
  const output = 'verticals/billing/api/gen';
  run('diff', ['-r', join(dir, output), output]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
