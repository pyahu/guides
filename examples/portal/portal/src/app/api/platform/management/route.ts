import { NextResponse, type NextRequest } from 'next/server';
import { managerSession } from '@/server/store';
import { beginManagement } from '@/server/management';
import { endpoint, cookie, loginCookie, sessionCookie, status } from '@/server/http';
export function POST(req: NextRequest) {
  return endpoint(req, async () => {
    const actor = await managerSession(req.cookies.get(sessionCookie)?.value);
    if (actor.status !== 200) return status(actor.status);
    const tx = await beginManagement(actor);
    return cookie(NextResponse.json({ authorizationUrl: tx.authorizationUrl }), loginCookie, tx.handle);
  });
}
