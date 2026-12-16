import 'server-only';
[[#grpc]]
import { Code, ConnectError, createClient } from '@connectrpc/connect';
import { createGrpcTransport } from '@connectrpc/connect-node';
import { PingService } from './gen/[[protoModule]]_pb';

const transport = createGrpcTransport({
  baseUrl: process.env.API_[[serviceEnv]]_GRPC_URL ?? 'http://127.0.0.1:[[grpcPort]]',
  defaultTimeoutMs: 2500,
});
const client = createClient(PingService, transport);

export async function ping(token: string) {
  try {
    const data = await client.ping({}, { headers: { authorization: 'Bearer ' + token } });
    if (!data.message.trim()) throw new Error('Empty response');
[[#postgres]]
    if (data.count < 0n) throw new Error('Invalid count');
    return { message: data.message, count: String(data.count) };
[[/postgres]]
[[^postgres]]
    return { message: data.message };
[[/postgres]]
  } catch (error) {
    if (error instanceof ConnectError && [Code.PermissionDenied, Code.Unauthenticated].includes(error.code)) return null;
    throw error;
  }
}
[[/grpc]]
[[^grpc]]
import createClient from 'openapi-fetch';
import { z } from 'zod';
import type { paths } from './gen/schema';

const client = createClient<paths>({
  baseUrl: process.env.API_[[serviceEnv]]_REST_URL ?? 'http://127.0.0.1:[[port]]',
  cache: 'no-store',
  redirect: 'error',
});

const responseSchema = z.object({
  message: z.string().trim().min(1),
[[#postgres]]
  count: z.number().int().nonnegative().transform(String),
[[/postgres]]
});

export async function ping(token: string) {
  const { response, data } = await client.GET('/ping', {
    headers: { authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(2500),
  });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('Service unavailable');
  return responseSchema.parse(data);
}
[[/grpc]]
