import { NextResponse, type NextRequest } from 'next/server';
import { finish } from '@/server/auth';
import { config } from '@/server/config';
import { endpoint, cookie, loginCookie, sessionCookie } from '@/server/http';
export function GET(req: NextRequest) {
  return endpoint(req, async () => {
    const handle = req.cookies.get(loginCookie)?.value;
    const result = handle ? await finish(req.nextUrl.searchParams, handle) : null;
    const response = NextResponse.redirect(new URL(result?.destination ?? '/?login=failed', config().origin), 303);
    if (result) {
      cookie(response, sessionCookie, result.handle);
      cookie(response, loginCookie, '');
    }
    return response;
  });
}
