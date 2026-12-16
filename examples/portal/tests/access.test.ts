import { it, expect, vi } from 'vitest';
import zones from '../packages/session-client/zones.json';
import { permits } from '../packages/session-client/policy';
import { change, initialAccess } from '../portal/src/server/access';
vi.mock('server-only', () => ({}));
vi.mock('../portal/src/server/config', () => ({ config: () => ({ issuer: 'https://issuer.example' }) }));

const app = zones[0]!.id;
const entry = { app, role: 'viewer' as const };
const admin = { administrator: true, revision: 0, applications: [] };

it('separates directory administration, read and operator permissions', () => {
  expect(permits(admin, app, 'view')).toBe(false);
  const viewer = { ...admin, applications: [entry] };
  expect(permits(viewer, app, 'view')).toBe(true);
  expect(permits(viewer, app, 'operate')).toBe(false);
  expect(permits({ ...admin, applications: [{ app, role: 'operator' }] }, app, 'operate')).toBe(true);
  expect(permits({ ...admin, applications: [{ app: '/unknown', role: 'operator' }] }, '/unknown', 'operate')).toBe(
    false,
  );
});

it('requires a matching verified issuer and subject for bootstrap', () => {
  try {
    vi.stubEnv('PORTAL_BOOTSTRAP_SUBJECT', 'developer');
    vi.stubEnv('PORTAL_BOOTSTRAP_ISSUER', 'https://other.example');
    expect(initialAccess('developer').administrator).toBe(false);
    vi.stubEnv('PORTAL_BOOTSTRAP_ISSUER', 'https://issuer.example');
    expect(initialAccess('reviewer')).toEqual({ administrator: false, applications: [] });
    expect(initialAccess('developer').administrator).toBe(true);
  } finally {
    vi.unstubAllEnvs();
  }
});
it('validates access updates against registered applications', () => {
  const valid = { userId: 'id', access: admin };
  expect(change.safeParse(valid).success).toBe(true);
  for (const applications of [
    [entry, entry],
    [{ app, role: 'admin' }],
    [{ app: '/unknown', role: 'viewer' }],
    [{ ...entry, admin: true }],
  ]) {
    expect(change.safeParse({ ...valid, access: { ...admin, applications } }).success).toBe(false);
  }
  expect(change.safeParse({ ...valid, actor: 'admin' }).success).toBe(false);
});
