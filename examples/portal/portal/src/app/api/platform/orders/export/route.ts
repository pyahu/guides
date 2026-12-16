import { operation } from '@/server/operation';
import { listOrders } from '@verticals/orders/api/client';
export const GET = operation('orders', listOrders, true);
