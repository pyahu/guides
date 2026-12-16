import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { allowed } from '@example/session-client/policy';
import { config } from './config';

export const sessionCookie = '__Host-Http-pyahu-session';
export const loginCookie = '__Host-Http-pyahu-login';
export function cookie(response: NextResponse, name: string, value: string) {
  response.cookies.set(name, value, {
    secure: true,
    httpOnly: true,
    path: '/',
    sameSite: name === loginCookie ? 'lax' : 'strict',
    maxAge: value ? (name === loginCookie ? 300 : 8 * 3600) : 0,
  });
  return response;
}
export function status(code: number) {
  return new NextResponse(null, { status: code });
}
export async function endpoint(req: NextRequest, run: () => Promise<NextResponse>) {
  try {
    const result = req.method === 'POST' && !allowed(req.headers, config().origin) ? status(403) : await run();
    result.headers.set('Cache-Control', 'private, no-store');
    return result;
  } catch {
    return new NextResponse(null, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  }
}
