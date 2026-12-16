import { NextResponse, type NextRequest } from 'next/server';
import { endpoint, sessionCookie, status } from '@/server/http';
import { managerSession } from '@/server/store';
import { managementToken } from '@/server/management';
import { change, directory, projectOwner, updateAccess, ManagementError } from '@/server/members';

function members(req: NextRequest) {
  return endpoint(req, async () => {
    const actor = await managerSession(req.cookies.get(sessionCookie)?.value);
    if (actor.status !== 200) return status(actor.status);
    const token = await managementToken(actor);
    if (!token) return status(428);
    try {
      if (!(await projectOwner(token, actor.subject))) return status(403);
      const params = req.nextUrl.searchParams;
      if (req.method === 'GET') {
        const after = params.get('after');
        if (params.size && (params.size !== 1 || !after || !/^\d{1,9}$/.test(after))) return status(400);
        return NextResponse.json(await directory(token, Number(after)));
      }
      if (params.size || req.headers.get('content-type')?.split(';')[0] !== 'application/json') return status(400);
      const body = change.safeParse(await req.json().catch(() => null));
      if (!body.success) return status(400);
      return status(await updateAccess(token, actor.subject, body.data));
    } catch (error) {
      if (error instanceof ManagementError) return status(error.status);
      throw error;
    }
  });
}
export { members as GET, members as POST };
