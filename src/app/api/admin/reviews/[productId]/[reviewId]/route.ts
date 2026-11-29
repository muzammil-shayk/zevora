import { STORE_DOWN, adminError, adminJson, readJsonBody, requireAdmin } from '@/lib/admin/guard';
import { deleteReview, setReviewStatus } from '@/lib/reviews';
import { REVIEW_STATUSES, isRecord, type ReviewStatus } from '@/types/commerce';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ productId: string; reviewId: string }> };
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;
const NOT_FOUND = 'No such review.';

// { status: 'approved' | 'rejected' | 'pending' }
export async function PATCH(request: Request, { params }: Ctx) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  const { productId, reviewId } = await params;
  if (!SAFE_ID.test(productId) || !SAFE_ID.test(reviewId)) return adminError(NOT_FOUND, 404);
  const body = await readJsonBody(request);
  const status = isRecord(body) ? body.status : undefined;
  if (!REVIEW_STATUSES.includes(status as ReviewStatus)) return adminError(`status must be one of: ${REVIEW_STATUSES.join(', ')}.`, 400);
  try {
    const review = await setReviewStatus(productId, reviewId, status as ReviewStatus);
    return review ? adminJson({ ok: true as const, review }) : adminError(NOT_FOUND, 404);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  const { productId, reviewId } = await params;
  if (!SAFE_ID.test(productId) || !SAFE_ID.test(reviewId)) return adminError(NOT_FOUND, 404);
  try {
    return (await deleteReview(productId, reviewId)) ? adminJson({ ok: true as const }) : adminError(NOT_FOUND, 404);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}
