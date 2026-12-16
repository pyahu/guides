import 'server-only';
import { Pool } from 'pg';
import { createHash, randomBytes } from 'node:crypto';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing portal configuration: ' + name);
  return value;
}
function origin(name: string) {
  const value = required(name);
  const url = new URL(value);
  if (url.protocol !== 'https:' || value !== url.origin) throw new Error('Expected an HTTPS origin for ' + name);
  return value;
}
export function config() {
  const secret = required('BETTER_AUTH_SECRET');
  if (secret.length < 32) throw new Error('Set a high-entropy BETTER_AUTH_SECRET');
  return {
    secret,
    origin: origin('BETTER_AUTH_URL'),
    issuer: origin('OIDC_ISSUER_URI'),
    organization: required('OIDC_ORGANIZATION_ID'),
    clientId: required('OIDC_CLIENT_ID'),
    clientSecret: required('OIDC_CLIENT_SECRET'),
    audience: required('OIDC_AUDIENCE'),
  };
}
let pool: Pool | undefined;
export function db() {
  if (!pool) {
    pool = new Pool({
      connectionString: required('DATABASE_URL'),
      max: 8,
      connectionTimeoutMillis: 4000,
      idleTimeoutMillis: 30000,
    });
    pool.on('error', () => console.error('Portal database connection interrupted'));
  }
  return pool;
}
export const opaque = () => randomBytes(32).toString('base64url');
export const digest = (value: string) => createHash('sha256').update(value).digest();
