import { operation } from '@/server/operation';
import { listInvoices } from '@verticals/billing/api/client';
export const GET = operation('billing', listInvoices, true);
