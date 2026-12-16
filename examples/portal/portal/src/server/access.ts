// Provider adapter. Only application IDs and normalized roles cross the session boundary.
export function zitadelRole(
  claims: Record<string, unknown>,
  project: string,
  organization: string,
  application: string,
) {
  if (!application) return;
  for (const role of ['operator', 'viewer'] as const) {
    if (hasRole(claims, project, organization, application + '.' + role)) return role;
  }
}

export function hasRole(claims: Record<string, unknown>, project: string, organization: string, key: string) {
  if (!project || !organization || !key) return false;
  const roles = claims['urn:zitadel:iam:org:project:' + project + ':roles'];
  if (!roles || typeof roles !== 'object' || Array.isArray(roles) || !Object.hasOwn(roles, key)) return false;
  const organizations = (roles as Record<string, unknown>)[key];
  if (
    !organizations ||
    typeof organizations !== 'object' ||
    Array.isArray(organizations) ||
    !Object.hasOwn(organizations, organization)
  )
    return false;
  const domain = (organizations as Record<string, unknown>)[organization];
  return typeof domain === 'string' && domain.trim().length > 0;
}
