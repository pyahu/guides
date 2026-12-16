import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth } from 'better-auth';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { decodeJwt } from 'jose';
import { fetchUserInfo } from 'openid-client';
import { config, db, digest, opaque } from './config';
import { provider, verifiedGrant, type Grant } from './provider';
import { bind } from './store';

type Login = { sessionId?: string; grant?: Grant };
const active = new AsyncLocalStorage<Login>();
const withoutTokens = async () => ({ data: { idToken: null, accessToken: null, refreshToken: null } });
const callback = '/api/auth/callback/oidc';
const stateName = '__Secure-better-auth.state';

function createAuth() {
  const { origin, secret, issuer, clientId, clientSecret } = config();
  return betterAuth({
    baseURL: origin,
    secret,
    database: db(),
    trustedOrigins: [origin],
    logger: { disabled: true },
    session: { expiresIn: 8 * 3600, disableSessionRefresh: true, cookieCache: { enabled: false } },
    account: {
      accountLinking: { enabled: false },
      storeAccountCookie: false,
      encryptOAuthTokens: true,
      updateAccountOnSignIn: false,
    },
    databaseHooks: {
      account: { create: { before: withoutTokens }, update: { before: withoutTokens } },
      session: {
        create: {
          after: async (session) => {
            const login = active.getStore();
            if (login) login.sessionId = session.id;
          },
        },
      },
    },
    plugins: [
      genericOAuth({
        config: [
          {
            providerId: 'oidc',
            discoveryUrl: issuer + '/.well-known/openid-configuration',
            requireIdTokenVerification: true,
            clientId,
            clientSecret,
            authentication: 'basic',
            pkce: true,
            scopes: ['openid', 'profile', 'email', 'offline_access'],
            async getUserInfo(tokens) {
              // Better Auth verifies the ID token and transaction nonce before invoking this hook.
              const login = active.getStore();
              if (!login || !tokens.idToken || !tokens.accessToken || !tokens.refreshToken) return null;
              const { iss, sub } = decodeJwt(tokens.idToken);
              if (iss !== issuer || !sub) return null;
              const grant = await verifiedGrant(sub, tokens.accessToken, tokens.refreshToken);
              const profile = await fetchUserInfo((await provider()).client, grant.access, sub);
              if (!profile.email || !profile.email_verified) return null;
              login.grant = grant;
              return {
                sub,
                email: profile.email,
                emailVerified: true,
                name: profile.name || profile.preferred_username || sub,
              };
            },
            accountSubject: ({ profile }) => JSON.stringify([issuer, profile.sub]),
          },
        ],
      }),
    ],
  });
}
let instance: ReturnType<typeof createAuth> | undefined;
function auth() {
  return (instance ??= createAuth());
}

export async function begin(destination: string) {
  const { authorize } = await provider();
  const { headers, response } = await auth().api.signInSocial({
    returnHeaders: true,
    body: {
      provider: 'oidc',
      callbackURL: destination,
      disableRedirect: true,
    },
  });
  if (!response.url) throw new Error('No login URL');
  const url = new URL(response.url);
  const signed = headers
    .getSetCookie()
    .find((s) => s.startsWith(stateName + '='))
    ?.split(';')[0];
  const state = url.searchParams.get('state');
  if (
    !signed ||
    !state ||
    url.origin + url.pathname !== authorize ||
    url.searchParams.get('code_challenge_method') !== 'S256' ||
    !url.searchParams.get('nonce')
  )
    throw new Error('Invalid login transaction');
  const handle = opaque();
  await db().query(`
    DELETE FROM portal_login WHERE expires_at<=now();
    DELETE FROM "session" WHERE "expiresAt"<=now();
    DELETE FROM verification WHERE "expiresAt"<=now();
  `);
  await db().query('INSERT INTO portal_login (digest,destination,state_cookie) VALUES ($1,$2,$3)', [
    digest(handle + ':' + state),
    destination,
    signed,
  ]);
  return { handle, authorizationUrl: url.href };
}

export async function finish(params: URLSearchParams, handle: string) {
  const state = params.get('state'),
    code = params.get('code');
  const { issuer, origin } = config();
  if (['code', 'state', 'iss'].some((key) => params.getAll(key).length > 1)) return null;
  if (!state || !code || params.has('error') || (params.has('iss') && params.get('iss') !== issuer)) return null;
  const {
    rows: [tx],
  } = await db().query<{ destination: string; state_cookie: string }>(
    'DELETE FROM portal_login WHERE digest=$1 AND expires_at>now() RETURNING destination,state_cookie',
    [digest(handle + ':' + state)],
  );
  if (!tx) return null;
  const search = new URLSearchParams({ state, code });
  const login: Login = {};
  const result = await active.run(login, () =>
    auth().handler(new Request(origin + callback + '?' + search, { headers: { cookie: tx.state_cookie } })),
  );
  if (!login.sessionId || !login.grant || result.status !== 302) return null;
  return { destination: tx.destination, handle: await bind(login.sessionId, login.grant) };
}
