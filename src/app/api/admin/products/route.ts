import { STORE_DOWN, adminError, adminJson, readJsonBody, requireAdmin } from '@/lib/admin/guard';
import { parseProductInput } from '@/lib/admin/productInput';
import { createProduct, listProducts } from '@/lib/store';

export const dynamic = 'force-dynamic';

// Every product that is not deleted, hidden ones included, in catalog order.
export async function GET(request: Request) {
  const guard = await requireAdmin(request, false);
  if (!guard.ok) return guard.response;
  try {
    const products = (await listProducts()).sort((a, b) => a.featuredRank - b.featuredRank);
    return adminJson({ ok: true as const, products });
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}

export async function POST(request: Request) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  const parsed = parseProductInput(await readJsonBody(request), false);
  if (!parsed.ok) return adminError(parsed.error, 400);
  try {
    return adminJson({ ok: true as const, product: await createProduct(parsed.value) }, 201);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}
