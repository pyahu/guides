import zones from './zones.json';
import type { components } from './schema';

export function permits(
  access: Pick<components['schemas']['Access'], 'applications'>,
  app: string,
  action: 'view' | 'operate',
) {
  if (!zones.some((zone) => zone.id === app)) return false;
  const role = access.applications.find((entry) => entry.app === app)?.role;
  return (
    (role === 'operator' && (action === 'view' || action === 'operate')) || (role === 'viewer' && action === 'view')
  );
}

export const routes = [
  '/',
  '/account',
  '/account/access',
  ...zones.flatMap((zone) => [zone.href, ...zone.pages.map((page) => zone.href + '/' + page)]),
];
export function destination(value: unknown) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1 || !('returnTo' in value)) return;
  return routes.find((path) => value.returnTo === path);
}
export function allowed(headers: Headers, origin: string) {
  return headers.get('origin') === origin && headers.get('x-pyahu-request') === '1';
}
