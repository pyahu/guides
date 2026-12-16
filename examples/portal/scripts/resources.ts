// Local resource servers. Only public issuer settings cross this process boundary.
import { createServer } from 'node:http';
import { createServer as createGrpcServer } from 'node:http2';
import { zitadelRole } from '../portal/src/server/access.ts';
import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { connectNodeAdapter } from '@connectrpc/connect-node';
import { ConnectError, Code } from '@connectrpc/connect';
import { InvoiceService } from '../verticals/billing/api/gen/invoice_pb.ts';
import { products } from '../verticals/catalog/api/products.ts';
import { Orders } from '../verticals/orders/api/orders.ts';

const issuer = process.env.OIDC_ISSUER_URI;
const organization = process.env.OIDC_ORGANIZATION_ID;
const audience = process.env.OIDC_AUDIENCE;
const clientId = process.env.OIDC_CLIENT_ID;
if (issuer !== 'https://zitadel.localhost' || !audience || !organization || !clientId)
  throw new Error('Expected the local ZITADEL stack');
const keys = createRemoteJWKSet(new URL('/oauth/v2/keys', issuer));
async function authorize(app: string, header: string | undefined | null) {
  if (!header?.startsWith('Bearer ')) return;
  try {
    const { payload } = await jwtVerify(header.slice(7), keys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['sub', 'exp'],
    });
    if (!payload.sub || (payload.client_id ?? payload.azp) !== clientId) return;
    const response = await fetch(issuer + '/oidc/v1/userinfo', {
      headers: { authorization: header },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return;
    const claims = await response.json();
    if (claims.sub === payload.sub && zitadelRole(claims, audience!, organization!, app)) return payload.sub;
  } catch {
    // Reject without logging credentials or provider details.
  }
}

// Seed the same synthetic purchases in each user's own namespace. No caller-supplied user IDs.
function purchases(subject: string) {
  const prefix = createHash('sha256').update(subject).digest('hex').slice(0, 6).toUpperCase();
  return Orders.parse([
    { reference: prefix + '-04', sku: 'keyboard', amountCents: 8900, open: true },
    { reference: prefix + '-03', sku: 'stand', amountCents: 4950, open: true },
    { reference: prefix + '-02', sku: 'display', amountCents: 32900, open: false },
    { reference: prefix + '-01', sku: 'dock', amountCents: 11500, open: false },
  ]);
}

function rest(port: number, path: string, list: (subject: string) => unknown) {
  createServer(async (req, res) => {
    if (req.method !== 'GET' || req.url !== path) return res.writeHead(404).end();
    const subject = await authorize('orders', req.headers.authorization);
    if (!subject) return res.writeHead(403).end();
    res
      .writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' })
      .end(JSON.stringify(list(subject)));
  }).listen(port, '127.0.0.1');
}
rest(3460, '/orders', purchases);
rest(3461, '/products', () => products);
createGrpcServer(
  connectNodeAdapter({
    connect: false,
    grpcWeb: false,
    grpc: true,
    routes(router) {
      router.service(InvoiceService, {
        async listInvoices(_, ctx) {
          const subject = await authorize('billing', ctx.requestHeader.get('authorization'));
          if (!subject) throw new ConnectError('Denied', Code.PermissionDenied);
          return {
            invoices: purchases(subject).map(({ reference, amountCents }, i) => ({
              reference: 'INV-' + reference,
              order: reference,
              amountCents,
              paid: i !== 0,
            })),
          };
        },
      });
    },
  }),
).listen(3462, '127.0.0.1');
