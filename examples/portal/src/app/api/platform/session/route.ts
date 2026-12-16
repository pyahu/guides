import { NextResponse, type NextRequest } from 'next/server';
import { read } from '@/server/store';
import { endpoint, status, sessionCookie } from '@/server/http';

export function GET(req: NextRequest) {
  return endpoint(req, async () => {
    const handle = req.cookies.get(sessionCookie)?.value;
    const session = handle && (await read(handle));
    return session ? NextResponse.json(session) : status(401);
  });
}
