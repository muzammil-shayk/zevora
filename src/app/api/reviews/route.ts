import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { limitRequest } from '@/lib/rateLimit';
import { listReviews, saveReview } from '@/lib/reviews';
import { findOrder, getProduct } from '@/lib/store';
import { isRecord, type ApiErrorResponse, type PublicReviewsResponse, type ReviewRecord } from '@/types/commerce';

export const dynamic = 'force-dynamic';

const UNAVAILABLE = 'Reviews are unavailable right now. Please try again in a moment.';
const NO_PRODUCT = 'This ring is not available.';
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function err(error: string, status: number, headers: Record<string, string> = {}): NextResponse<ApiErrorResponse> {
  return NextResponse.json({ ok: false, error }, { status, headers });
}

function field(raw: unknown, min: number, max: number, multiline: boolean): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (v.length < min || v.length > max || CONTROL.test(v) || (!multiline && /[\r\n\t]/.test(v))) return null;
  return v;
}

// Approved reviews of one ring, newest first. Names and text only: no order ref or phone exists in them.
export async function GET(request: Request): Promise<NextResponse<PublicReviewsResponse | ApiErrorResponse>> {
  const productId = new URL(request.url).searchParams.get('productId')?.trim() ?? '';
  if (!productId || productId.length > 100) return err('productId is required.', 400);
  try {
    const product = await getProduct(productId);
    if (!product || product.hidden) return err(NO_PRODUCT, 404);
    const approved = (await listReviews(productId)).filter((r) => r.status === 'approved');
    const reviews = approved.map(({ reviewId, name, rating, text, createdAt, verifiedBuyer }) => ({ reviewId, name, rating, text, createdAt, verifiedBuyer }));
    const average = reviews.length ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10) / 10 : null;
    return NextResponse.json(
      { ok: true, reviews, count: reviews.length, average },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } }
    );
  } catch {
    return err(UNAVAILABLE, 503);
  }
}

// { productId, name, rating 1-5, text, orderRef?, phone? } -> pending review. The answer never says
// whether the ref and phone matched an order (no lookup oracle); they are not stored.
export async function POST(request: Request): Promise<NextResponse<{ ok: true; status: 'pending' } | ApiErrorResponse>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return err('Invalid review.', 400);
  }
  if (!isRecord(body)) return err('Invalid review.', 400);
  const productId = field(body.productId, 1, 100, false);
  const name = field(body.name, 1, 60, false);
  const text = field(body.text, 10, 1500, true);
  const rating = body.rating;
  if (!productId || !name || !text || typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return err('Please give your name (up to 60 characters), 1 to 5 stars and a review of 10 to 1500 characters.', 400);
  }
  const orderRef = typeof body.orderRef === 'string' ? body.orderRef.trim().slice(0, 40) : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 40) : '';

  const limited = await limitRequest(request, 'reviews');
  if (!limited.allowed) {
    return err('Too many reviews from this connection. Please try again later.', 429, { 'Retry-After': String(limited.retryAfterSec) });
  }

  try {
    const product = await getProduct(productId);
    if (!product || product.hidden) return err(NO_PRODUCT, 404);
    let verifiedBuyer = false;
    if (orderRef && phone) {
      const order = await findOrder(orderRef, phone);
      verifiedBuyer = order?.status === 'delivered' && order.items.some((item) => item.productId === productId);
    }
    const review: ReviewRecord = {
      reviewId: crypto.randomUUID(),
      productId,
      name,
      rating,
      text,
      createdAt: new Date().toISOString(),
      status: 'pending',
      verifiedBuyer
    };
    await saveReview(review);
    return NextResponse.json({ ok: true, status: 'pending' }, { status: 201 });
  } catch {
    return err(UNAVAILABLE, 503);
  }
}
