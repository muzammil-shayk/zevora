import { STORE_DOWN, adminError, adminJson, requireAdmin } from '@/lib/admin/guard';
import { listAllReviews } from '@/lib/reviews';
import { listProducts } from '@/lib/store';
import { REVIEW_STATUSES, type ReviewStatus } from '@/types/commerce';

export const dynamic = 'force-dynamic';

// All reviews newest first, optional ?status=pending|approved|rejected. productName is '' for a deleted ring.
export async function GET(request: Request) {
  const guard = await requireAdmin(request, false);
  if (!guard.ok) return guard.response;
  const status = new URL(request.url).searchParams.get('status');
  if (status !== null && !REVIEW_STATUSES.includes(status as ReviewStatus)) {
    return adminError(`status must be one of: ${REVIEW_STATUSES.join(', ')}.`, 400);
  }
  try {
    const names = new Map((await listProducts()).map((p) => [p.id, p.name]));
    const reviews = (await listAllReviews())
      .filter((r) => status === null || r.status === status)
      .map((r) => ({ ...r, productName: names.get(r.productId) ?? '' }));
    return adminJson({ ok: true as const, reviews });
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}
