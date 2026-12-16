import { globSync, readFileSync } from 'node:fs';

const reserved = new Set([
  'api',
  'portal',
  'login',
  'logout',
  'account',
  'public',
  'assets',
  'auth',
  'favicon',
  'static',
]);
const segment = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export function registry(packages) {
  const names = new Set();
  return packages.map(({ id, zone }) => {
    if (!segment.test(id) || reserved.has(id) || names.has(id))
      throw new Error('Invalid or duplicate web vertical: ' + id);
    names.add(id);
    if (
      !zone?.en ||
      !zone.pt ||
      !Array.isArray(zone.pages) ||
      zone.pages.some((p) => !segment.test(p)) ||
      new Set(zone.pages).size !== zone.pages.length
    )
      throw new Error('Invalid zone metadata: ' + id);
    return { id, href: '/' + id, en: zone.en, pt: zone.pt, pages: zone.pages };
  });
}
export function discover() {
  return registry(
    globSync('verticals/*/web/package.json')
      .sort()
      .map((file) => ({
        id: file.split('/')[1],
        zone: JSON.parse(readFileSync(file, 'utf8')).zone,
      })),
  );
}
export function apps() {
  return [
    { id: 'portal', href: '/', dir: 'portal', port: 3444 },
    ...discover().map(({ id, href }, i) => ({ id, href, dir: 'verticals/' + id + '/web', port: 3470 + i })),
  ];
}
