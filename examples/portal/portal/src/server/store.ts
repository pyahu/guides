import 'server-only';
import { permits } from '@example/session-client/policy';
import { hkdfSync } from 'node:crypto';
import { CompactEncrypt, compactDecrypt } from 'jose';
import { db, config, digest, opaque } from './config';
import { type Grant, renew, revoke, currentAccess } from './provider';
import type { components } from '@example/session-client/schema';

const key = (id: string) => new Uint8Array(hkdfSync('sha256', config().secret, id, 'portal-grant-v1', 32));
export async function seal(id: string, grant: Grant) {
  return new CompactEncrypt(new TextEncoder().encode(JSON.stringify(grant)))
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .encrypt(key(id));
}
export async function open(id: string, ciphertext: string): Promise<Grant> {
  const { plaintext } = await compactDecrypt(ciphertext, key(id), {
    keyManagementAlgorithms: ['dir'],
    contentEncryptionAlgorithms: ['A256GCM'],
  });
  return JSON.parse(new TextDecoder().decode(plaintext));
}
function refreshAt(grant: Grant) {
  return new Date(grant.expires - 60_000);
}

export async function bind(sessionId: string, grant: Grant) {
  const handle = opaque();
  await db().query('INSERT INTO portal_session (digest,session_id,grant_ciphertext,refresh_at) VALUES ($1,$2,$3,$4)', [
    digest(handle),
    sessionId,
    await seal(sessionId, grant),
    refreshAt(grant),
  ]);
  return handle;
}

type Row = Pick<components['schemas']['Session'], 'displayName'> & {
  session_id: string;
  grant_ciphertext: string;
  due: boolean;
  expired: boolean;
};
export async function read(handle: string) {
  const result = await resolveSession(handle);
  if (!result) return null;
  return {
    userId: result.grant.subject,
    displayName: result.profile.displayName,
    access: await currentAccess(result.grant),
  };
}
export async function authorize(handle: string, app: string, action: 'view' | 'operate') {
  const result = await resolveSession(handle);
  if (!result) return { status: 401 } as const;
  const access = await currentAccess(result.grant);
  if (!permits(access, app, action)) return { status: 403 } as const;
  return { status: 200, token: result.grant.access } as const;
}
export async function managerSession(handle: string | undefined) {
  const result = handle && (await resolveSession(handle));
  if (!result) return { status: 401 } as const;
  if (!(await currentAccess(result.grant)).administrator) return { status: 403 } as const;
  return { status: 200, sessionId: result.sessionId, subject: result.grant.subject } as const;
}

async function resolveSession(handle: string) {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    // A grant belongs to one login. Refresh and logout take the same row lock on every replica.
    const {
      rows: [row],
    } = await client.query<Row>(
      `
    SELECT p.session_id,p.grant_ciphertext,p.refresh_at<=now() AS due,
      s."expiresAt"<=now() AS expired,u.name AS "displayName"
    FROM portal_session p JOIN "session" s ON s.id=p.session_id JOIN "user" u ON u.id=s."userId"
    WHERE p.digest=$1 FOR UPDATE OF p`,
      [digest(handle)],
    );
    if (!row) {
      await client.query('COMMIT');
      return null;
    }
    const grant = !row.expired ? await open(row.session_id, row.grant_ciphertext) : undefined;
    const refreshed = row.due && grant ? await renew(grant) : undefined;
    if (!grant || refreshed === null) {
      await client.query('DELETE FROM "session" WHERE id=$1', [row.session_id]);
      await client.query('COMMIT');
      return null;
    }
    if (refreshed)
      await client.query('UPDATE portal_session SET grant_ciphertext=$2,refresh_at=$3 WHERE session_id=$1', [
        row.session_id,
        await seal(row.session_id, refreshed),
        refreshAt(refreshed),
      ]);
    await client.query('COMMIT');
    return { sessionId: row.session_id, profile: { displayName: row.displayName }, grant: refreshed ?? grant };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function end(handle: string) {
  const {
    rows: [row],
  } = await db().query<Pick<Row, 'session_id' | 'grant_ciphertext'>>(
    `
  WITH removed AS (DELETE FROM portal_session WHERE digest=$1 RETURNING session_id,grant_ciphertext)
  DELETE FROM "session" s USING removed WHERE s.id=removed.session_id
  RETURNING removed.session_id,removed.grant_ciphertext`,
    [digest(handle)],
  );
  if (row) {
    // Local logout is final even when the provider is offline.
    try {
      await revoke(await open(row.session_id, row.grant_ciphertext));
    } catch {
      console.warn('Provider revocation unavailable after local logout');
    }
  }
}
