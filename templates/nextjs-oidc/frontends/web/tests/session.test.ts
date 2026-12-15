import { APIError } from 'better-auth/api';
import { expect, test, vi } from 'vitest';
import { readSession } from '../src/session';

const api = { getSession: vi.fn(), getAccessToken: vi.fn() };
vi.mock('server-only', () => ({}));
vi.mock('../src/auth', () => ({ auth: () => ({ api }) }));

test('skips token lookup for visitors', async () => {
  api.getSession.mockResolvedValueOnce(null);
  expect(await readSession(new Headers())).toEqual({ status: 'signed-out' });
  expect(api.getAccessToken).not.toHaveBeenCalled();
});

test('requests sign-in again if the token cannot be refreshed', async () => {
  api.getSession.mockResolvedValueOnce({ user: { email: 'user@example.org' } });
  api.getAccessToken.mockRejectedValueOnce(new APIError('BAD_REQUEST'));
  expect(await readSession(new Headers())).toEqual({ status: 'unauthorized' });
});
