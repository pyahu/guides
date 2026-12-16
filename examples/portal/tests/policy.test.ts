import { it, expect } from 'vitest';
import { allowed, destination } from '../packages/session-client/policy';

it('accepts only registered pages and no extra parameters', () => {
  for (const path of ['/', '/account']) expect(destination({ returnTo: path })).toBe(path);
  for (const path of [
    '//example.org',
    'https://example.org',
    '/\\host',
    '/%2fhost',
    '/./account',
    '/\n',
    '/api/platform/login',
    '/_next',
    '/account?to=/',
    null,
    [],
  ])
    expect(destination({ returnTo: path })).toBeUndefined();
  expect(destination({ returnTo: '/', next: '/' })).toBeUndefined();
});
it('requires both the exact origin and the mutation header', () => {
  const origin = 'https://localhost:3443';
  const headers = new Headers({ origin, 'X-Pyahu-Request': '1' });
  expect(allowed(headers, origin)).toBe(true);
  for (const other of ['null', 'https://localhost', 'https://other.example', 'http://localhost:3443'])
    expect(allowed(new Headers({ origin: other, 'X-Pyahu-Request': '1' }), origin)).toBe(false);
  for (const key of ['origin', 'X-Pyahu-Request']) {
    const copy = new Headers(headers);
    copy.delete(key);
    expect(allowed(copy, origin)).toBe(false);
  }
});
