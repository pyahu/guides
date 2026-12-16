// Provider adapter. Only application IDs and normalized roles cross the session boundary.
export function zitadelRole(
  claims: Record<string, unknown>,
  project: string,
  organization: string,
  application: string,
) {
  if (!project || !organization || !application) return;
  const roles = claims['urn:zitadel:iam:org:project:' + project + ':roles'];
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) return;
  for (const role of ['operator', 'viewer'] as const) {
    const key = application + '.' + role;
    if (!Object.hasOwn(roles, key)) continue;
    const organizations = (roles as Record<string, unknown>)[key];
    if (
      !organizations ||
      typeof organizations !== 'object' ||
      Array.isArray(organizations) ||
      !Object.hasOwn(organizations, organization)
    )
      continue;
    const domain = (organizations as Record<string, unknown>)[organization];
    if (typeof domain === 'string' && domain.trim()) return role;
  }
}
