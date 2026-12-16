import { NextResponse, type NextRequest } from 'next/server';
import { finishManagement } from '@/server/management';
import { finish } from '@/server/auth';
import { config } from '@/server/config';
import { endpoint, cookie, loginCookie, sessionCookie } from '@/server/http';
export function GET(req: NextRequest) {
  return endpoint(req, async () => {
    const handle = req.cookies.get(loginCookie)?.value;
    if (handle?.startsWith('manage.')) {
      const ok = await finishManagement(req.nextUrl, handle).catch(() => false);
      const location = new URL(ok ? '/account/access' : '/account/access?verification=failed', config().origin);
      return cookie(NextResponse.redirect(location, 303), loginCookie, '');
    }
    const result = handle ? await finish(req.nextUrl.searchParams, handle) : null;
    const response = NextResponse.redirect(new URL(result?.destination ?? '/?login=failed', config().origin), 303);
    if (result) {
      cookie(response, sessionCookie, result.handle);
      cookie(response, loginCookie, '');
    }
    return response;
  });
}
