import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { mount } from './edge.mjs';
import { apps } from './registry.mjs';

const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const containers = new Set();
function stop(id) {
  docker('stop', '-t', '2', id);
  containers.delete(id);
}
async function start({ dir, href, id }, release) {
  const image = docker('build', '--quiet', '--build-arg', 'APP=' + dir, '--build-arg', 'DEPLOYMENT_ID=' + release, '.');
  const container = docker('run', '--rm', '-d', '--read-only', '--tmpfs', '/tmp', '-p', '127.0.0.1::3000', image);
  containers.add(container);
  const port = Number(docker('port', container, '3000/tcp').split(':').pop());
  const url = 'http://127.0.0.1:' + port + href;
  for (let retry = 0; retry < 60; retry++) {
    const response = await fetch(url).catch(() => null);
    if (response?.ok) {
      assert.ok((await response.text()).includes('dpl=' + id + '-' + release));
      console.log(id, release, 'served independently');
      return { port, container, release: id + '-' + release };
    }
    await wait(250);
  }
  throw new Error('Image did not serve ' + href);
}

const targets = apps();
const edge = createServer();
try {
  for (const target of targets) Object.assign(target, await start(target, 'one'));
  edge.listen(0, '127.0.0.1');
  await once(edge, 'listening');
  const host = '127.0.0.1:' + edge.address().port;
  mount(edge, targets, host);
  const get = (path) => fetch('http://' + host + path, { redirect: 'manual' });
  const orders = targets.find((app) => app.id === 'orders');
  const billing = targets.find((app) => app.id === 'billing');
  const before = await (await get('/orders/open')).text();
  const asset = before.match(/src="(\/orders\/_next\/static\/[^"]+\.js\?dpl=orders-one)"/)?.[1];
  assert.ok(asset);
  const prior = { ...orders };
  Object.assign(orders, await start(orders, 'two'), { previous: prior });
  assert.ok((await (await get('/orders')).text()).includes('dpl=orders-two'));
  assert.equal((await get(asset)).status, 200);
  stop(billing.container);
  assert.equal((await get('/billing/open')).status, 503);
  assert.equal((await get('/orders/open')).status, 200);
  assert.equal((await get('/')).status, 200);
  assert.equal((await get('/orders-other')).status, 404);
  console.log('Rolling release and isolated outage passed');
} finally {
  edge.close();
  for (const container of containers) stop(container);
}
