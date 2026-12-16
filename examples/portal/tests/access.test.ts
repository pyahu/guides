import { it, expect } from 'vitest';
import zones from '../packages/session-client/zones.json';
import { permits } from '../packages/session-client/policy';
import { hasRole, zitadelRole } from '../portal/src/server/access';
const app = zones[0]!.id;
const key = 'urn:zitadel:iam:org:project:shop:roles';
const grant = { org: 'example.org' };
const read = (roles: unknown) => zitadelRole({ [key]: roles }, 'shop', 'org', app);
it('matches only the configured project, organization, application and known roles', () => {
  expect(read({ [app + '.viewer']: grant })).toBe('viewer');
  expect(read({ [app + '.viewer']: grant, [app + '.operator']: grant })).toBe('operator');
  for (const roles of [
    null,
    [],
    { [app + '.operator']: { other: 'example.org' } },
    { [app + '.operator']: { org: '' } },
    { [app + '.operator']: true },
    { [app + '.admin']: grant },
    { [app + '-other.operator']: grant },
  ]) {
    expect(read(roles)).toBeUndefined();
  }
  expect(
    zitadelRole({ 'urn:zitadel:iam:org:project:roles': { [app + '.operator']: grant } }, 'shop', 'org', app),
  ).toBeUndefined();
  expect(zitadelRole({ [key]: { [app + '.operator']: grant } }, 'other', 'org', app)).toBeUndefined();
});
it('keeps capabilities independent of the provider', () => {
  expect(permits({ applications: [] }, app, 'view')).toBe(false);
  const viewer = { applications: [{ app, role: 'viewer' as const }] };
  expect(permits(viewer, app, 'view')).toBe(true);
  expect(permits(viewer, app, 'operate')).toBe(false);
  expect(permits({ applications: [{ app, role: 'operator' }] }, app, 'operate')).toBe(true);
  expect(permits({ applications: [{ app: '/unknown', role: 'operator' }] }, '/unknown', 'operate')).toBe(false);
});

it('checks management separately from application roles', () => {
  expect(hasRole({ [key]: { 'portal.manage': grant } }, 'shop', 'org', 'portal.manage')).toBe(true);
  expect(hasRole({ [key]: { 'portal.manage': grant } }, 'shop', 'another', 'portal.manage')).toBe(false);
  expect(hasRole({ [key]: { [app + '.operator']: grant } }, 'shop', 'org', 'portal.manage')).toBe(false);
});
