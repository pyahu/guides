import 'server-only';
import { Code, ConnectError } from '@connectrpc/connect';
import { pingClient } from './client';
import type { PingResult } from './result';

[[#oidc]]
// Only this call carries the token. Every user shares the transport.
[[/oidc]]
export async function getPong([[#oidc]]accessToken: string[[/oidc]]): Promise<PingResult> {
  try {
    const data = await pingClient.ping({}[[#oidc]], { headers: { authorization: `Bearer ${accessToken}` } }[[/oidc]]);
    if (!data.message.trim()) return { status: 'invalid' };
[[#postgres]]
    if (data.count < 0n) return { status: 'invalid' };
[[/postgres]]
    return { status: 'connected', data };
  } catch (error) {
    if (!(error instanceof ConnectError)) throw error;
    if (error.code === Code.Unauthenticated) return { status: 'unauthorized' };
    if (error.code === Code.PermissionDenied) return { status: 'forbidden' };
    if (error.code === Code.DeadlineExceeded) return { status: 'timeout' };
    return { status: 'unavailable' };
  }
}
