import 'server-only';
import zones from '@example/session-client/zones';
import { zitadelRole, hasRole } from './access';
import * as oidc from 'openid-client';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { config } from './config';

export type Grant = { subject: string; access: string; refresh: string; expires: number };

async function discover() {
  const settings = config();
  const client = await oidc.discovery(
    new URL(settings.issuer),
    settings.clientId,
    settings.clientSecret,
    oidc.ClientSecretBasic(settings.clientSecret),
    { timeout: 5 },
  );
  const { issuer, jwks_uri, authorization_endpoint, token_endpoint, userinfo_endpoint, revocation_endpoint } =
    client.serverMetadata();
  if (
    issuer !== settings.issuer ||
    !jwks_uri ||
    !authorization_endpoint ||
    [jwks_uri, authorization_endpoint, token_endpoint, userinfo_endpoint, revocation_endpoint].some(
      (endpoint) => !endpoint || new URL(endpoint).origin !== issuer,
    )
  )
    throw new Error('Unexpected ZITADEL metadata');
  return { client, keys: createRemoteJWKSet(new URL(jwks_uri)), authorize: authorization_endpoint };
}
let discovery: ReturnType<typeof discover> | undefined;
export function provider() {
  return (discovery ??= discover().catch((error) => {
    discovery = undefined;
    throw error;
  }));
}

export async function verifiedGrant(subject: string, access: string, refresh: string): Promise<Grant> {
  const { issuer, audience } = config();
  const { payload } = await jwtVerify(access, (await provider()).keys, {
    issuer,
    audience,
    subject,
    algorithms: ['RS256'],
    requiredClaims: ['exp'],
  });
  if (!payload.exp) throw new Error('Missing expiration');
  return { subject, access, refresh, expires: payload.exp * 1000 };
}

// UserInfo reflects role changes even when the signed JWT still contains older grants.
export async function currentAccess(grant: Grant) {
  const { audience, organization } = config();
  const claims = await oidc.fetchUserInfo((await provider()).client, grant.access, grant.subject);
  return {
    administrator: hasRole(claims, audience, organization, 'portal.manage'),
    applications: zones.flatMap(({ id }) => {
      const role = zitadelRole(claims, audience, organization, id);
      return role ? [{ app: id, role }] : [];
    }),
  };
}

export async function renew(grant: Grant) {
  const { client } = await provider();
  try {
    const result = await oidc.refreshTokenGrant(client, grant.refresh);
    return await verifiedGrant(grant.subject, result.access_token, result.refresh_token ?? grant.refresh);
  } catch (error) {
    if (error instanceof oidc.ResponseBodyError && error.error === 'invalid_grant') return null;
    throw error;
  }
}

export async function revoke(grant: Grant) {
  const { client } = await provider();
  await oidc.tokenRevocation(client, grant.refresh, { token_type_hint: 'refresh_token' });
}
