import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';
import { apps } from './registry.mjs';
import { demoServices } from './settings.mjs';
import { mount } from './edge.mjs';

const replica = process.argv.includes('--replica');
const dev = !replica && !process.argv.includes('--built');
const port = replica ? 3445 : 3443;
const targets = apps();
targets[0].port = port + 1;
const server = createServer({
  cert: readFileSync('.pyahu/local/certs/localhost.crt'),
  key: readFileSync('.pyahu/local/certs/localhost.key'),
});
// Pass web credentials to the portal process only. Next.js does not load these files in the zones.
const settings = {
  ...parseEnv(readFileSync('.env.oidc.local', 'utf8')),
  ...parseEnv(readFileSync('.env.portal.local', 'utf8')),
  // The local CLI provisions this fixed subject in the local realm only.
  PORTAL_BOOTSTRAP_ISSUER: 'https://zitadel.localhost',
  PORTAL_BOOTSTRAP_SUBJECT: 'developer',
};
const runtime = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
  NEXT_TELEMETRY_DISABLED: '1',
};
const children = new Set();
let stopping = false;
function stop() {
  stopping = true;
  server.close();
  for (const child of children) child.kill();
}
function launch(id, args, env) {
  const child = spawn(process.execPath, args, { env: { ...runtime, ...env }, stdio: 'inherit' });
  children.add(child);
  child.on('exit', () => {
    children.delete(child);
    if (stopping) return;
    console.error(id + ' stopped');
    if (id === 'portal') {
      process.exitCode = 1;
      stop();
    }
  });
}
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, stop);
mount(server, targets, 'localhost:' + port, dev);
server.listen(port, '127.0.0.1', () => {
  if (!replica && demoServices) {
    const { OIDC_ISSUER_URI, OIDC_CLIENT_ID, OIDC_AUDIENCE, SSL_CERT_FILE, NODE_OPTIONS } = settings;
    launch('resources', ['scripts/resources.ts'], {
      OIDC_ISSUER_URI,
      OIDC_CLIENT_ID,
      OIDC_AUDIENCE,
      SSL_CERT_FILE,
      NODE_OPTIONS,
    });
  }
  for (const { id, dir, port: listen } of replica ? targets.slice(0, 1) : targets) {
    const host = '127.0.0.1';
    const args = dev
      ? ['node_modules/next/dist/bin/next', 'dev', dir, '-H', host, '-p', String(listen)]
      : [dir + '/.next/standalone/' + dir + '/server.js'];
    launch(id, args, { ...(id === 'portal' ? settings : {}), HOSTNAME: host, PORT: String(listen) });
  }
});
