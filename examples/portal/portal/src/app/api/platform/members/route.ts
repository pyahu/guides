import { NextResponse, type NextRequest } from 'next/server';
import { endpoint, sessionCookie, status } from '@/server/http';
import { read } from '@/server/store';
import { change, directory, updateAccess, userId } from '@/server/access';

function members(req: NextRequest) {
  return endpoint(req, async () => {
    const handle = req.cookies.get(sessionCookie)?.value;
    const actor = handle && (await read(handle));
    if (!actor) return status(401);
    if (!actor.access.administrator) return status(403);
    const params = req.nextUrl.searchParams;
    if (req.method === 'GET') {
      const after = params.get('after');
      if (params.size && (params.size !== 1 || !userId.safeParse(after).success)) return status(400);
      return NextResponse.json(await directory(actor.userId, after ?? ''));
    }
    if (params.size || req.headers.get('content-type')?.split(';')[0] !== 'application/json') return status(400);
    const body = change.safeParse(await req.json().catch(() => null));
    if (!body.success) return status(400);
    return status(await updateAccess(actor.userId, body.data));
  });
}
export { members as GET, members as POST };
