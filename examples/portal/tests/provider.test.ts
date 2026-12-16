import { mergeRoles } from '../portal/src/server/members';
import zones from '@example/session-client/zones';
import { it, expect, vi, beforeAll } from 'vitest';
import { generateKeyPair, SignJWT, createRemoteJWKSet } from 'jose';
import { verifiedGrant, renew, currentAccess } from '../portal/src/server/provider';
import * as oidc from 'openid-client';
vi.mock('server-only', () => ({}));
vi.mock('jose', async (importOriginal) => ({
  ...(await importOriginal<typeof import('jose')>()),
  createRemoteJWKSet: vi.fn(),
}));
vi.mock('openid-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('openid-client')>()),
  discovery: vi.fn(),
}));
const issuer = 'https://issuer.example';
vi.mock('../portal/src/server/config', () => ({
  config: () => ({ issuer, audience: 'portal', organization: 'org', clientSecret: 'test', clientId: 'test' }),
}));
const send = vi.fn<() => Promise<Response>>();
beforeAll(() => {
  const client = new oidc.Configuration(
    {
      issuer,
      jwks_uri: issuer + '/keys',
      authorization_endpoint: issuer + '/authorize',
      token_endpoint: issuer + '/token',
      userinfo_endpoint: issuer + '/user',
      revocation_endpoint: issuer + '/revoke',
    },
    'test',
  );
  client[oidc.customFetch] = send;
  vi.mocked(oidc.discovery).mockResolvedValue(client);
});
it('checks signature, issuer, audience, subject and expiration on access tokens', async () => {
  const pair = await generateKeyPair('RS256');
  const keys = Object.assign(async () => pair.publicKey, {});
  vi.mocked(createRemoteJWKSet).mockReturnValue(keys as ReturnType<typeof createRemoteJWKSet>);
  const sign = (payload: Record<string, unknown>, key = pair.privateKey) =>
    new SignJWT({
      aud: 'portal',
      iss: issuer,
      sub: 'one',
      exp: Math.floor(Date.now() / 1000) + 600,
      ...payload,
    })
      .setProtectedHeader({ alg: 'RS256' })
      .sign(key);
  const verify = async (token: Promise<string>) => verifiedGrant('one', await token, 'refresh');
  await expect(verify(sign({}))).resolves.toMatchObject({ subject: 'one' });
  for (const payload of [
    { iss: 'https://other.example' },
    { aud: 'other' },
    { sub: 'two' },
    { exp: 1 },
    { exp: undefined },
  ])
    await expect(verify(sign(payload))).rejects.toThrow();
  await expect(verify(sign({}, (await generateKeyPair('RS256')).privateKey))).rejects.toThrow();
});

it('ends revoked grants and propagates outages so the store can retry', async () => {
  const grant = { subject: 'one', access: 'access', refresh: 'refresh', expires: 1 };
  send.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }));
  await expect(renew(grant)).resolves.toBeNull();
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(renew(grant)).rejects.toThrow();
});

it('rechecks the same grant and never reuses a stale role', async () => {
  const grant = { subject: 'alice', access: 'token', refresh: 'refresh', expires: Date.now() + 60000 };
  const roles = { 'urn:zitadel:iam:org:project:portal:roles': { [zones[0]!.id + '.operator']: { org: 'acme.test' } } };
  send
    .mockResolvedValueOnce(Response.json({ sub: 'alice', ...roles }))
    .mockResolvedValueOnce(Response.json({ sub: 'alice' }))
    .mockResolvedValueOnce(Response.json({ sub: 'bob', ...roles }))
    .mockRejectedValueOnce(new Error('offline'));
  const first = await currentAccess(grant);
  expect(first.applications).toEqual([{ app: zones[0]!.id, role: 'operator' }]);
  await expect(currentAccess(grant)).resolves.toEqual({ administrator: false, applications: [] });
  await expect(currentAccess(grant)).rejects.toThrow();
  await expect(currentAccess(grant)).rejects.toThrow();
});

it('keeps management and unrelated role assignments when replacing app permissions', () => {
  const app = zones[0]!.id;
  const current = ['portal.manage', 'custom.reports', app + '.viewer'];
  expect(mergeRoles(current, [{ app, role: 'operator' }])).toEqual([
    'portal.manage',
    'custom.reports',
    app + '.operator',
  ]);
  expect(mergeRoles(current, [])).toEqual(['portal.manage', 'custom.reports']);
});
