[[#grpc]]
import { create } from '@bufbuild/protobuf';
import { PingResponseSchema } from '../src/gen/[[protoModule]]_pb';
import { Code, ConnectError } from '@connectrpc/connect';
import { expect, test, vi } from 'vitest';
import { pingClient } from '../src/api/client';
[[/grpc]]
[[^grpc]]
import { afterEach, expect, test, vi } from 'vitest';
[[/grpc]]
import { getPong } from '../src/api/ping';

vi.mock('server-only', () => ({}));
[[#grpc]]
vi.mock('../src/api/client', () => ({ pingClient: { ping: vi.fn() } }));
[[/grpc]]

const check = () => getPong([[#oidc]]'test-token'[[/oidc]]);

[[#grpc]]
test.each([
  [Code.Unauthenticated, 'unauthorized'],
  [Code.PermissionDenied, 'forbidden'],
  [Code.DeadlineExceeded, 'timeout'],
  [Code.Unavailable, 'unavailable'],
] as const)('maps gRPC code %i without exposing service details', async (code, status) => {
  vi.mocked(pingClient.ping).mockRejectedValueOnce(new ConnectError('private details', code));
  expect(await check()).toEqual({ status });
});

test('reads the service response', async () => {
  const data = create(PingResponseSchema, { message: 'pong'[[#postgres]], count: 42n[[/postgres]] });
  vi.mocked(pingClient.ping).mockResolvedValueOnce(data);
  expect(await check()).toEqual({ status: 'connected', data });
});

test('unexpected errors reach the route boundary', async () => {
  vi.mocked(pingClient.ping).mockRejectedValueOnce(new Error('unexpected'));
  await expect(check()).rejects.toThrow('unexpected');
});
[[/grpc]]
[[^grpc]]
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each([
  [401, 'unauthorized'],
  [403, 'forbidden'],
  [503, 'unavailable'],
] as const)('maps HTTP %i without exposing service details', async (code, status) => {
  vi.stubGlobal('fetch', async () => new Response('private details', { status: code }));
  expect(await check()).toEqual({ status });
});

const invalid = ['{', '{}', '{"message":" "}', '{"count":42}'[[#postgres]], '{"message":"pong"}', '{"message":"pong","count":"1"}'[[/postgres]]];
test.each(invalid)('rejects invalid data %s', async (body) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => new Response(body));
  expect(await check()).toEqual({ status: 'invalid' });
  expect(warn).toHaveBeenCalledWith('Invalid GET /ping response', {
    field: expect.stringMatching(/^(json|message[[#postgres]]|count[[/postgres]])$/),
  });
});

test('bounds the wait for the service', async () => {
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
  vi.stubGlobal('fetch', async (request: Request) => request.signal.throwIfAborted());
  expect(await check()).toEqual({ status: 'timeout' });
  expect(AbortSignal.timeout).toHaveBeenCalledWith(2000);
});

test('reads the service response', async () => {
  const data = { message: 'pong'[[#postgres]], count: 42[[/postgres]] };
  vi.stubGlobal('fetch', async () => Response.json(data));
  expect(await check()).toEqual({ status: 'connected', data });
});
[[/grpc]]
