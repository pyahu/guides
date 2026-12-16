import { createProxyServer } from 'http-proxy-3';

export function owner(url, targets) {
  const path = url.split('?')[0];
  if (
    !path.startsWith('/') ||
    path.includes('//') ||
    path.includes('\\') ||
    /%(?:2f|5c|2e)/i.test(path) ||
    path.split('/').some((s) => s === '.' || s === '..')
  )
    return null;
  return (
    targets.find((zone) => zone.href !== '/' && (path === zone.href || path.startsWith(zone.href + '/'))) ?? targets[0]
  );
}

// Only immutable assets can be read from a draining release.
function upstream(target, url) {
  const { pathname, searchParams } = new URL(url, 'https://localhost');
  if (
    target.previous &&
    pathname.startsWith((target.href === '/' ? '' : target.href) + '/_next/static/') &&
    searchParams.get('dpl') === target.previous.release
  )
    return target.previous.port;
  return target.port;
}

export function mount(server, targets, host, dev = false) {
  const proxy = createProxyServer({ proxyTimeout: dev ? 60000 : 12000 });
  const isApp = (req) => owner(req.url, targets)?.href !== '/';
  function route(req) {
    if (req.headers.host !== host) return;
    const target = owner(req.url, targets);
    if (!target) return;
    delete req.headers['proxy-authorization'];
    if (target.href !== '/') {
      delete req.headers.cookie;
      delete req.headers.authorization;
    }
    req.headers['x-forwarded-host'] = host;
    req.headers['x-forwarded-proto'] = 'https';
    return { target: 'http://127.0.0.1:' + upstream(target, req.url) };
  }
  proxy.on('proxyRes', (response, req) => {
    if (isApp(req)) delete response.headers['set-cookie'];
  });
  proxy.on('error', (_, req, res) => {
    if (!res.writeHead || res.headersSent) return res.destroy();
    res.writeHead(503, { 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '5' });
    res.end(
      '<!doctype html><html lang="en"><title>Application unavailable</title><h1>Application unavailable</h1><a href="/">Return to portal</a></html>',
    );
  });
  server.on('request', (req, res) => {
    const target = route(req);
    if (!target) return res.writeHead(400).end();
    proxy.web(req, res, target);
  });
  server.on('upgrade', (req, socket, head) => {
    const target = route(req);
    if (!dev || !target || req.headers.origin !== 'https://' + host || !req.url.split('?')[0].endsWith('/_next/hmr'))
      return socket.destroy();
    proxy.ws(req, socket, head, target);
  });
}
