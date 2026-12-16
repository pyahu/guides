export const routes = ['/', '/account'] as const;
export function destination(value: unknown) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 1 || !('returnTo' in value)) return;
  return routes.find((path) => value.returnTo === path);
}
export function allowed(headers: Headers, origin: string) {
  return headers.get('origin') === origin && headers.get('x-pyahu-request') === '1';
}
