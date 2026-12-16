import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { accessToken } from './store';
import { sessionCookie, endpoint, status } from './http';
import type { RecordLine } from '@example/session-client/records';

export function operation(list: (token: string) => Promise<RecordLine[] | null>) {
  return (request: NextRequest) =>
    endpoint(request, async () => {
      if (request.method !== 'GET') return status(405);
      if (request.nextUrl.search) return status(400);
      const handle = request.cookies.get(sessionCookie)?.value;
      const token = handle && (await accessToken(handle));
      if (!token) return status(401);
      const result = await list(token);
      return result ? NextResponse.json(result) : status(403);
    });
}
