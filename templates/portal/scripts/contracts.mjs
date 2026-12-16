import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discover } from './registry.mjs';

const check = process.argv.includes('--check');
const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });
function rest(source, output) {
  run('openapi-typescript', [source, '-o', output, ...(check ? ['--check'] : [])]);
}
run('node', ['scripts/zones.mjs', ...(check ? ['--check'] : [])]);
rest('docs/portal-session.openapi.yaml', 'packages/session-client/schema.d.ts');
for (const { id } of discover()) {
  const api = 'verticals/' + id + '/api';
  const output = api + '/gen';
  if (!existsSync(api + '/src/main/proto')) {
    rest(api + '/src/main/openapi/' + id + '.yaml', output + '/schema.d.ts');
    continue;
  }
  const temp = mkdtempSync(join(tmpdir(), 'portal-proto-'));
  try {
    const template = { version: 'v2', plugins: [{ local: 'protoc-gen-es', out: output, opt: 'target=ts' }] };
    run('buf', [
      'generate',
      api + '/src/main/proto',
      '--template',
      JSON.stringify(template),
      ...(check ? ['-o', temp] : []),
    ]);
    if (check) run('diff', ['-r', join(temp, output), output]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
