import 'server-only';
import { Orders } from './orders';
import { Products } from '../../catalog/api/products';

async function get(url: string, token: string) {
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(2500),
  });
  if (response.status === 403 || response.status === 401) return null;
  if (!response.ok) throw new Error('Orders or catalog unavailable');
  return response.json();
}

export async function listOrders(token: string) {
  const [orders, products] = await Promise.all([
    get('http://127.0.0.1:3460/orders', token),
    get('http://127.0.0.1:3461/products', token),
  ]);
  if (orders === null || products === null) return null;
  const catalog = Products.parse(products);
  return Orders.parse(orders).map(({ sku, ...order }) => {
    const product = catalog[sku];
    if (!product) throw new Error('Unknown product');
    return { ...order, ...product };
  });
}
