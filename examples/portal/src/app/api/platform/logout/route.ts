import type { NextRequest } from 'next/server';
import { end } from '@/server/store';
import { endpoint, cookie, status, sessionCookie, loginCookie } from '@/server/http';

export function POST(req: NextRequest) {
  return endpoint(req, async () => {
    const handle = req.cookies.get(sessionCookie)?.value;
    if (handle) await end(handle);
    return cookie(cookie(status(204), sessionCookie, ''), loginCookie, '');
  });
}
