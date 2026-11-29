import { STORE_DOWN, adminError, adminJson, readJsonBody, requireAdmin } from '@/lib/admin/guard';
import { listOrders, updateOrderStatusAt } from '@/lib/store';
import { ORDER_STATUSES, isRecord, type OrderStatus } from '@/types/commerce';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const guard = await requireAdmin(request, false);
  if (!guard.ok) return guard.response;
  try {
    return adminJson({ ok: true as const, orders: await listOrders() });
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}

// { orderId, createdAt, status }: createdAt picks the order when old 4-digit ids repeat.
// Changes the status only; no email goes to the customer.
export async function PATCH(request: Request) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  const body = await readJsonBody(request);
  const orderId = isRecord(body) && typeof body.orderId === 'string' ? body.orderId.trim().slice(0, 40) : '';
  const createdAt = isRecord(body) && typeof body.createdAt === 'string' ? body.createdAt : '';
  const status = isRecord(body) ? body.status : undefined;
  if (!orderId || !createdAt || !ORDER_STATUSES.includes(status as OrderStatus)) {
    return adminError(`Send orderId, createdAt and status (${ORDER_STATUSES.join(', ')}).`, 400);
  }
  try {
    const order = await updateOrderStatusAt(orderId, createdAt, status as OrderStatus);
    return order ? adminJson({ ok: true as const, order }) : adminError('No such order.', 404);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}
