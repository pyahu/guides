import 'server-only';
import { z } from 'zod';
import zones from '@example/session-client/zones';
import { config, digest } from './config';

const registered = new Set(zones.map((z) => z.id));
const application = z.strictObject({
  app: z.string().refine((id) => registered.has(id)),
  role: z.enum(['viewer', 'operator']),
});
const userId = z.string().regex(/^[A-Za-z0-9._@-]{1,128}$/);
export const change = z.strictObject({
  userId,
  access: z.strictObject({
    revision: z.string().regex(/^(?:new|[a-zA-Z0-9_-]{43})$/),
    applications: z
      .array(application)
      .max(zones.length)
      .refine((a) => new Set(a.map((e) => e.app)).size === a.length),
  }),
});
const record = z.object({
  id: z.string().min(1),
  user: z.object({ id: userId, displayName: z.string().optional() }),
  organization: z.object({ id: z.string() }),
  project: z.object({ id: z.string() }),
  state: z.string(),
  changeDate: z.string(),
  roles: z.array(z.object({ key: z.string().min(1) })).default([]),
});
type Assignment = z.infer<typeof record>;
type Change = z.infer<typeof change>;
const service = 'zitadel.authorization.v2.AuthorizationService/';
const owners = 'zitadel.internal_permission.v2.InternalPermissionService/ListAdministrators';
export class ManagementError extends Error {
  constructor(public status: number) {
    super('ZITADEL request failed');
  }
}
async function post(token: string, method: string, body: unknown) {
  const response = await fetch(config().issuer + '/' + method, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const code = response.status;
    throw new ManagementError(
      code === 401 ? 428 : code === 403 ? 403 : code === 409 || code === 404 ? 409 : code === 400 ? 400 : 503,
    );
  }
  return response.json() as Promise<unknown>;
}

export async function projectOwner(token: string, subject: string) {
  const { audience, organization } = config();
  const response = await post(token, owners, {
    filters: [{ inUserIdsFilter: { ids: [subject] } }, { resource: { projectId: audience } }],
  });
  const { administrators } = z
    .object({
      administrators: z
        .array(
          z.object({
            user: z.object({ id: z.string() }),
            project: z.object({ id: z.string(), organizationId: z.string() }),
            roles: z.array(z.string()),
          }),
        )
        .default([]),
    })
    .parse(response);
  return administrators.some(
    (a) =>
      a.user.id === subject &&
      a.project.id === audience &&
      a.project.organizationId === organization &&
      a.roles.includes('PROJECT_OWNER'),
  );
}

async function list(token: string, offset: number, target?: string) {
  const { audience, organization } = config();
  const filters = [
    { projectId: { id: audience } },
    { organizationId: { id: organization } },
    ...(target ? [{ inUserIds: { ids: [target] } }] : []),
  ];
  const body = await post(token, service + 'ListAuthorizations', { filters, pagination: { offset, limit: 25 } });
  const { authorizations, pagination } = z
    .object({
      authorizations: z.array(record).default([]),
      pagination: z.object({ totalResult: z.coerce.number().int().nonnegative().default(0) }),
    })
    .parse(body);
  if (
    authorizations.some(
      (a) => a.project.id !== audience || a.organization.id !== organization || (target && a.user.id !== target),
    )
  )
    throw new ManagementError(403);
  return { authorizations, total: pagination.totalResult };
}

function revision(a: Assignment) {
  return digest(JSON.stringify([a.id, a.state, a.changeDate, a.roles.map((r) => r.key).sort()])).toString('base64url');
}

export async function directory(token: string, offset: number) {
  const { authorizations, total } = await list(token, offset);
  const next = offset + authorizations.length;
  return {
    members: authorizations.map((a) => ({
      userId: a.user.id,
      displayName: a.user.displayName || a.user.id,
      disabled: a.state !== 'STATE_ACTIVE',
      access: {
        revision: revision(a),
        applications: zones.flatMap(({ id }) => {
          const role = (['operator', 'viewer'] as const).find((r) => a.roles.some((e) => e.key === id + '.' + r));
          return role ? [{ app: id, role }] : [];
        }),
      },
    })),
    next: next > offset && next < total ? String(next) : undefined,
  };
}

export function mergeRoles(current: string[], apps: Change['access']['applications']) {
  const editable = new Set(zones.flatMap(({ id }) => [id + '.operator', id + '.viewer']));
  return [...current.filter((key) => !editable.has(key)), ...apps.map((a) => a.app + '.' + a.role)];
}

export async function updateAccess(token: string, subject: string, input: Change) {
  if (input.userId === subject) return 403;
  const { authorizations, total } = await list(token, 0, input.userId);
  const previous = authorizations[0];
  if (total > 1 || authorizations.length !== total || input.access.revision !== (previous ? revision(previous) : 'new'))
    return 409;
  if (previous && previous.state !== 'STATE_ACTIVE') return 403;
  const roleKeys = mergeRoles(previous?.roles.map((r) => r.key) ?? [], input.access.applications);
  if (!previous) {
    if (!roleKeys.length) return 400;
    const { audience, organization } = config();
    await post(token, service + 'CreateAuthorization', {
      organizationId: organization,
      projectId: audience,
      userId: input.userId,
      roleKeys,
    });
  } else if (roleKeys.length) {
    await post(token, service + 'UpdateAuthorization', { id: previous.id, roleKeys });
  } else {
    await post(token, service + 'DeleteAuthorization', { id: previous.id });
  }
  return 204;
}
