import { execFileSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { apps } from './registry.mjs';
execFileSync(process.execPath, ['scripts/zones.mjs', '--check']);
const targets = apps().filter((app) => !process.argv[2] || [app.id, app.dir].includes(process.argv[2]));
if (!targets.length) throw new Error('Unknown application');
for (const { id, dir } of targets) {
  const release = process.env.DEPLOYMENT_ID || randomUUID();
  execFileSync(process.execPath, ['node_modules/next/dist/bin/next', 'build', dir], {
    env: { ...process.env, DEPLOYMENT_ID: id + '-' + release },
    stdio: 'inherit',
  });
  const app = dir + '/.next/standalone/' + dir;
  for (const folder of ['public', '.next/static']) {
    if (existsSync(dir + '/' + folder)) cpSync(dir + '/' + folder, app + '/' + folder, { recursive: true });
  }
}
