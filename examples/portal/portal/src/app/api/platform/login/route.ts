import { NextResponse, type NextRequest } from 'next/server';
import { begin } from '@/server/auth';
import { destination } from '@example/session-client/policy';
import { endpoint, cookie, loginCookie, status } from '@/server/http';

export function POST(req: NextRequest) {
  return endpoint(req, async () => {
    if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return status(400);
    const target = destination(await req.json().catch(() => null));
    if (!target) return status(400);
    const { handle, authorizationUrl } = await begin(target);
    return cookie(NextResponse.json({ authorizationUrl }), loginCookie, handle);
  });
}
