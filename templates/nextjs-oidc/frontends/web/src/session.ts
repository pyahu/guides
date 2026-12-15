import 'server-only';
import { APIError } from 'better-auth/api';
import { auth } from './auth';

export async function readSession(headers: Headers) {
  const { api } = auth();
  try {
    const session = await api.getSession({ headers });
    if (!session) return { status: 'signed-out' } as const;
    const { accessToken } = await api.getAccessToken({ body: { useAccountCookie: true }, headers });
    if (!accessToken) return { status: 'unauthorized' } as const;
    return { status: 'signed-in', email: session.user.email, accessToken } as const;
  } catch (error) {
    if (!(error instanceof APIError)) throw error;
    if (error.statusCode === 400 || error.statusCode === 401) return { status: 'unauthorized' } as const;
    if (error.statusCode === 403) return { status: 'forbidden' } as const;
    return { status: 'unavailable' } as const;
  }
}
