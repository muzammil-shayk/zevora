import { NextResponse } from 'next/server';
import { phoneKey } from '@/lib/format';
import { limitKey, limitRequest } from '@/lib/rateLimit';
import { findOrder } from '@/lib/store';
import { isNonEmptyString, isRecord, type OrderLookupApiResponse } from '@/types/commerce';

// One answer for "no such ref" and "wrong phone", so a guess learns nothing.
const NOT_FOUND = 'No order matches that reference and phone number. Check both and try again.';

// POST, not GET: the phone number stays out of URLs, logs and browser history.
export async function POST(request: Request): Promise<NextResponse<OrderLookupApiResponse>> {
  const limited = await limitRequest(request, 'orders');
  if (!limited.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many tracking attempts. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const ref = isRecord(body) && isNonEmptyString(body.ref) ? body.ref.trim().slice(0, 40) : '';
  const phone = isRecord(body) && typeof body.phone === 'string' ? phoneKey(body.phone) : '';
  if (!ref || phone.length < 10) {
    return NextResponse.json(
      { ok: false, error: 'Please enter your ZEVORA order reference and the phone number used on the order.' },
      { status: 400 }
    );
  }

  // Second bucket per phone: rotating IPs must not allow guessing many refs for one number.
  const phoneLimited = await limitKey('ordersPhone', phone);
  if (!phoneLimited.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many tracking attempts. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(phoneLimited.retryAfterSec) } }
    );
  }

  let order;
  try {
    order = await findOrder(ref, phone);
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Order tracking is unavailable right now. Please try again in a moment.' },
      { status: 503 }
    );
  }

  if (!order) {
    return NextResponse.json({ ok: false, error: NOT_FOUND }, { status: 404 });
  }
  return NextResponse.json({ ok: true, order });
}
