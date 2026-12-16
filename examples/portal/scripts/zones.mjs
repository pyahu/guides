import { writeFileSync, readFileSync } from 'node:fs';
import { discover } from './registry.mjs';
const file = 'packages/session-client/zones.json';
const data = JSON.stringify(discover(), null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== data) throw new Error('The app switcher is stale. Run npm run api.');
} else writeFileSync(file, data);
