import 'server-only';
import { Code, ConnectError, createClient } from '@connectrpc/connect';
import { createGrpcTransport } from '@connectrpc/connect-node';
import { InvoiceService } from './gen/invoice_pb';
const service = createClient(
  InvoiceService,
  createGrpcTransport({
    baseUrl: 'http://127.0.0.1:3462',
    defaultTimeoutMs: 2500,
  }),
);
export async function listInvoices(token: string) {
  try {
    const { invoices } = await service.listInvoices({}, { headers: { Authorization: 'Bearer ' + token } });
    return invoices.map(({ reference, order, amountCents, paid }) => ({
      reference,
      amountCents,
      open: !paid,
      en: 'Order ' + order,
      pt: 'Pedido ' + order,
    }));
  } catch (error) {
    if (error instanceof ConnectError && [Code.PermissionDenied, Code.Unauthenticated].includes(error.code))
      return null;
    throw error;
  }
}
