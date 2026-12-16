import { expect, it } from 'vitest';
import portal from '../portal/next.config.mjs';
import orders from '../verticals/orders/web/next.config.mjs';
import billing from '../verticals/billing/web/next.config.mjs';

it('sets response headers for every path in all three zones', async () => {
  for (const config of [portal, orders, billing]) {
    expect(config.poweredByHeader).toBe(false);
    const rules = await config.headers();
    const rule = rules.find(({ source }) => source === '/:path*');
    expect(rule?.headers).toEqual(
      expect.arrayContaining([
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Content-Security-Policy', value: expect.stringContaining("frame-ancestors 'none'") },
      ]),
    );
  }
});
