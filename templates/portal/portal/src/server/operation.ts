import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { authorize } from './store';
import { sessionCookie, endpoint, status } from './http';

type Ping = (token: string) => Promise<{ message: string; count?: string } | null>;

// The route imports one adapter. The browser never supplies a service address or bearer token.
export function operation(app: string, ping: Ping) {
  return (request: NextRequest) =>
    endpoint(request, async () => {
      if (request.nextUrl.search) return status(400);
      const handle = request.cookies.get(sessionCookie)?.value;
      if (!handle) return status(401);
      const grant = await authorize(handle, app, 'operate');
      if (grant.status !== 200) return status(grant.status);
      const result = await ping(grant.token);
      return result ? NextResponse.json(result) : status(403);
    });
}
