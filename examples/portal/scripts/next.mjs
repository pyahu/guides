import { resolve, basename, dirname } from 'node:path';
const root = resolve(import.meta.dirname, '..');
export function configure(dir) {
  const basePath = dir === resolve(root, 'portal') ? '' : '/' + basename(dirname(dir));
  return {
    basePath,
    output: 'standalone',
    outputFileTracingRoot: root,
    turbopack: { root },
    transpilePackages: ['@example/platform-ui', '@example/session-client'],
    poweredByHeader: false,
    logging: false,
    devIndicators: false,
    deploymentId: process.env.DEPLOYMENT_ID,
    async headers() {
      return [
        {
          source: '/:path*',
          headers: [
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          ],
        },
      ];
    },
  };
}
