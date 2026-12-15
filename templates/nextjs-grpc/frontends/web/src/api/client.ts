import 'server-only';
import { createClient, type Interceptor } from '@connectrpc/connect';
import { createGrpcTransport } from '@connectrpc/connect-node';
import { context, propagation } from '@opentelemetry/api';
import { PingService } from '@/gen/[[protoModule]]_pb';

// The page's trace goes on in the service. The transport uses node:http2, which the fetch instrumentation does not see
// (gRPC behind a Next.js frontend guide, step 8).
const tracing: Interceptor = (next) => (request) => {
  propagation.inject(context.active(), request.header, { set: (header, key, value) => header.set(key, value) });
  return next(request);
};

// One transport for the process, from the server only: it keeps one HTTP/2 connection to the service, by its cluster
// name. A call ends at the timeout, and the service sees it as the call's deadline (steps 3 and 4).
export const pingClient = createClient(
  PingService,
  createGrpcTransport({
    baseUrl: process.env.API_GRPC_URL ?? 'http://localhost:9090',
    defaultTimeoutMs: 2000,
    interceptors: [tracing],
  }),
);
