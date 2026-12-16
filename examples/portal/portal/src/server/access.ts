import 'server-only';
import { z } from 'zod';
import zones from '@example/session-client/zones';
import type { components } from '@example/session-client/schema';
import { db, config } from './config';

type Member = components['schemas']['Session'];
type Change = components['schemas']['Change'];

const registered = new Set(zones.map((zone) => zone.id));
const application = z.strictObject({
  app: z.string().refine((id) => registered.has(id)),
  role: z.enum(['viewer', 'operator']),
});
export const userId = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
export const change = z.strictObject({
  userId,
  access: z.strictObject({
    administrator: z.boolean(),
    revision: z.int().nonnegative().max(2147483646),
    applications: z
      .array(application)
      .max(zones.length)
      .refine((entries) => new Set(entries.map((entry) => entry.app)).size === entries.length),
  }),
});

// The issuer and subject are verified at sign-in. Never infer privileges from a name, email or login order.
export function initialAccess(subject: string) {
  const bootstrap =
    !!subject &&
    config().issuer === process.env.PORTAL_BOOTSTRAP_ISSUER &&
    subject === process.env.PORTAL_BOOTSTRAP_SUBJECT;
  return {
    administrator: bootstrap,
    applications: bootstrap ? zones.map(({ id }) => ({ app: id, role: 'operator' as const })) : [],
  };
}

export const profileColumns = `
 u.id AS "userId", u.name AS "displayName",
 jsonb_build_object('administrator',m.administrator,'applications',m.applications,'revision',m.revision) AS access`;

export async function directory(actor: string, after: string) {
  const { rows } = await db().query<Member>(
    `
 SELECT ${profileColumns} FROM portal_member m JOIN "user" u ON u.id=m.user_id
 WHERE m.user_id > $2 AND EXISTS(SELECT 1 FROM portal_member WHERE user_id=$1 AND administrator)
 ORDER BY m.user_id LIMIT 26`,
    [actor, after],
  );
  return { members: rows.slice(0, 25), next: rows.length > 25 ? rows[24]!.userId : undefined };
}

export async function updateAccess(actor: string, { userId, access }: Change) {
  if (actor === userId) return 403;
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    // Lock both accounts in one order so concurrent administrators cannot remove one another.
    const { rows } = await client.query<Member>(
      `
    SELECT ${profileColumns} FROM portal_member m JOIN "user" u ON u.id=m.user_id
    WHERE m.user_id IN ($1,$2) ORDER BY m.user_id FOR UPDATE OF m`,
      [actor, userId],
    );
    const current = rows.find((m) => m.userId === userId);
    let result = 403;
    if (rows.some((m) => m.userId === actor && m.access.administrator)) {
      result = 409;
      if (current && current.access.revision === access.revision) {
        const revision = access.revision + 1;
        await client.query('UPDATE portal_member SET administrator=$2, applications=$3, revision=$4 WHERE user_id=$1', [
          userId,
          access.administrator,
          JSON.stringify(access.applications),
          revision,
        ]);
        await client.query(
          'INSERT INTO portal_access_log(actor,member,revision,previous_access,new_access) VALUES($1,$2,$3,$4,$5)',
          [actor, userId, revision, current.access, { ...access, revision }],
        );
        result = 204;
      }
    }
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
