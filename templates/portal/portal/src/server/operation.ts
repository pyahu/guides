import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { accessToken } from './store';
import { sessionCookie, endpoint, status } from './http';

type Ping = (token: string) => Promise<{ message: string; count?: string } | null>;

// The route imports one adapter. The browser never supplies a service address or bearer token.
export function operation(ping: Ping) {
  return (request: NextRequest) =>
    endpoint(request, async () => {
      if (request.nextUrl.search) return status(400);
      const handle = request.cookies.get(sessionCookie)?.value;
      const token = handle && (await accessToken(handle));
      if (!token) return status(401);
      const result = await ping(token);
      return result ? NextResponse.json(result) : status(403);
    });
}
