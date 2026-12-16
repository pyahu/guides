import { it, expect } from 'vitest';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { apps, registry } from '../scripts/registry.mjs';
import { mount, owner } from '../scripts/edge.mjs';
import { destination } from '../packages/session-client/policy';

it('registers only web verticals and explicit return paths', () => {
  const targets = apps();
  expect(targets.map((app) => app.id)).toEqual(['portal', 'billing', 'orders']);
  for (const path of ['/orders', '/orders/open', '/billing', '/billing/open'])
    expect(destination({ returnTo: path })).toBe(path);
  for (const path of [
    '/catalog',
    '/orders-other',
    '/orders/../billing',
    '/orders/open?x=1',
    '/orders/_next/page',
    '/billing/unknown',
  ])
    expect(destination({ returnTo: path })).toBeUndefined();
  expect(owner('/orders/open?sort=asc', targets)?.id).toBe('orders');
  expect(owner('/orders-other', targets)?.id).toBe('portal');
  expect(owner('/orders%2fother', targets)).toBeNull();
  const zone = { en: 'Test', pt: 'Teste', pages: [] };
  for (const id of ['api', 'login', 'logout', 'account', 'a/b', '../test', 'UPPER']) {
    expect(() => registry([{ id, zone }])).toThrow();
  }
  expect(() =>
    registry([
      { id: 'one', zone },
      { id: 'one', zone },
    ]),
  ).toThrow();
});
async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP');
  return address.port;
}

it('keeps bearer and session credentials at the portal boundary and routes old assets only', async () => {
  const echo = (release: string) =>
    createServer((req, res) => {
      res.setHeader('Set-Cookie', 'probe=1');
      res.end(JSON.stringify({ release, url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization }));
    });
  const portal = echo('portal'),
    zone = echo('new'),
    old = echo('old'),
    server = createServer();
  try {
    const host = '127.0.0.1:' + (await listen(server));
    mount(
      server,
      [
        { href: '/', port: await listen(portal) },
        { href: '/orders', port: await listen(zone), previous: { release: 'one', port: await listen(old) } },
      ],
      host,
    );
    const get = (path: string) =>
      fetch('http://' + host + path, { headers: { cookie: 'probe=test', authorization: 'Bearer test' } });
    const result = await get('/orders/open?q=a%20b');
    expect(result.headers.get('set-cookie')).toBeNull();
    expect(await result.json()).toEqual({ release: 'new', url: '/orders/open?q=a%20b' });
    const api = await get('/api/platform/session');
    expect(api.headers.get('set-cookie')).toBe('probe=1');
    expect(await api.json()).toMatchObject({ release: 'portal', cookie: 'probe=test', auth: 'Bearer test' });
    expect(await (await get('/orders?dpl=one')).json()).toMatchObject({ release: 'new' });
    expect(await (await get('/orders/_next/static/script.js?dpl=one')).json()).toMatchObject({ release: 'old' });
  } finally {
    for (const instance of [server, portal, zone, old]) instance.close();
  }
});
