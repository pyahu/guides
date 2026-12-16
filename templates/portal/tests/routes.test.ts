import { it, expect } from 'vitest';
import zones from '@example/session-client/zones';
import { destination } from '@example/session-client/policy';

it('allows bookmarks only for registered routes', () => {
  for (const zone of zones) expect(destination({ returnTo: zone.href })).toBe(zone.href);
  for (const path of ['//example.org', '/api/platform/session', '/unknown/../', '/?next=/']) {
    expect(destination({ returnTo: path })).toBeUndefined();
  }
});
