import 'server-only';
import * as oidc from 'openid-client';
import { config, db, digest, opaque } from './config';
import { provider } from './provider';
import { open, seal } from './store';

const callback = '/api/auth/callback/oidc';
const destination = '/account/access';
const audience = 'urn:zitadel:iam:org:project:id:zitadel:aud';
type Manager = { sessionId: string; subject: string };

// Request a second grant only for this portal session. Never send it to a business service.
export async function beginManagement(actor: Manager) {
  const { client } = await provider();
  const verifier = oidc.randomPKCECodeVerifier();
  const nonce = oidc.randomNonce(),
    state = oidc.randomState(),
    handle = 'manage.' + opaque();
  const url = oidc.buildAuthorizationUrl(client, {
    redirect_uri: config().origin + callback,
    scope: 'openid ' + audience,
    response_type: 'code',
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    state,
    nonce,
  });
  await db().query('DELETE FROM portal_login WHERE expires_at<=now()');
  await db().query('INSERT INTO portal_login (digest,destination,state_cookie) VALUES ($1,$2,$3)', [
    digest(handle + ':' + state),
    destination,
    JSON.stringify({ ...actor, verifier, nonce }),
  ]);
  return { handle, authorizationUrl: url.href };
}

export async function finishManagement(url: URL, handle: string) {
  const state = url.searchParams.get('state');
  if (
    !state ||
    url.searchParams.getAll('state').length !== 1 ||
    url.searchParams.getAll('code').length !== 1 ||
    url.searchParams.has('error')
  )
    return false;
  const {
    rows: [row],
  } = await db().query<{ state_cookie: string }>(
    'DELETE FROM portal_login WHERE digest=$1 AND destination=$2 AND expires_at>now() RETURNING state_cookie',
    [digest(handle + ':' + state), destination],
  );
  if (!row) return false;
  const { sessionId, subject, nonce, verifier } = JSON.parse(row.state_cookie) as Manager & {
    nonce: string;
    verifier: string;
  };
  const { client } = await provider();
  const tokens = await oidc.authorizationCodeGrant(client, new URL(config().origin + callback + url.search), {
    pkceCodeVerifier: verifier,
    expectedNonce: nonce,
    expectedState: state,
    idTokenExpected: true,
  });
  if (tokens.claims()?.sub !== subject) return false;
  const expires = Date.now() + 1000 * Math.min(tokens.expiresIn() ?? 300, 600);
  const ciphertext = await seal('management:' + sessionId, {
    subject,
    access: tokens.access_token,
    refresh: '',
    expires,
  });
  const saved = await db().query(
    `INSERT INTO portal_management(session_id,grant_ciphertext,expires_at)
 SELECT p.session_id,$2,$3 FROM portal_session p JOIN "session" s ON p.session_id=s.id
 WHERE p.session_id=$1 AND s."expiresAt">now()
 ON CONFLICT(session_id) DO UPDATE SET grant_ciphertext=excluded.grant_ciphertext,expires_at=excluded.expires_at`,
    [sessionId, ciphertext, new Date(expires)],
  );
  return saved.rowCount === 1;
}

export async function managementToken(actor: Manager) {
  const {
    rows: [row],
  } = await db().query<{ grant_ciphertext: string }>(
    'SELECT grant_ciphertext FROM portal_management WHERE session_id=$1 AND expires_at>now()',
    [actor.sessionId],
  );
  if (!row) return;
  const grant = await open('management:' + actor.sessionId, row.grant_ciphertext);
  if (grant.subject === actor.subject && grant.expires > Date.now()) return grant.access;
}
