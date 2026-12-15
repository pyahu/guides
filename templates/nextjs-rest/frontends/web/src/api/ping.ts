import 'server-only';
import { api } from './client';
import type { PingResult } from './result';

export async function getPong([[#oidc]]accessToken: string[[/oidc]]): Promise<PingResult> {
  const signal = AbortSignal.timeout(2000);
  try {
    const { data, response } = await api([[#oidc]]accessToken[[/oidc]]).GET('/ping', { signal, cache: 'no-store' });
    if (response.status === 401) return { status: 'unauthorized' };
    if (response.status === 403) return { status: 'forbidden' };
    if (!response.ok) return { status: 'unavailable' };

    // The OpenAPI types check callers at build time. Check the fields we display at runtime too.
    if (typeof data?.message !== 'string' || !data.message.trim()) return { status: 'invalid' };
[[#postgres]]
    if (!Number.isSafeInteger(data.count) || data.count < 0) return { status: 'invalid' };
[[/postgres]]
    return { status: 'connected', data };
  } catch (error) {
    if (signal.aborted) return { status: 'timeout' };
    if (error instanceof SyntaxError) return { status: 'invalid' };
    if (error instanceof TypeError && error.cause) return { status: 'unavailable' };
    throw error;
  }
}
