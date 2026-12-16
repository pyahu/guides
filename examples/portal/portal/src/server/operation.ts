import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { authorize } from './store';
import { sessionCookie, endpoint, status } from './http';
import type { RecordLine } from '@example/session-client/records';

export function operation(app: string, list: (token: string) => Promise<RecordLine[] | null>, download = false) {
  return (request: NextRequest) =>
    endpoint(request, async () => {
      if (request.method !== 'GET') return status(405);
      if (request.nextUrl.search) return status(400);
      const handle = request.cookies.get(sessionCookie)?.value;
      if (!handle) return status(401);
      const grant = await authorize(handle, app, download ? 'operate' : 'view');
      if (grant.status !== 200) return status(grant.status);
      const result = await list(grant.token);
      if (!result) return status(403);
      const response = NextResponse.json(result);
      if (download) response.headers.set('Content-Disposition', 'attachment; filename="' + app + '.json"');
      return response;
    });
}
