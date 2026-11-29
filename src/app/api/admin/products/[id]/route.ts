import { STORE_DOWN, adminError, adminJson, readJsonBody, requireAdmin } from '@/lib/admin/guard';
import { parseProductInput } from '@/lib/admin/productInput';
import { deleteProduct, getProduct, updateProduct } from '@/lib/store';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };
const NOT_FOUND = 'No such product (it may have been deleted).';

export async function GET(request: Request, { params }: Ctx) {
  const guard = await requireAdmin(request, false);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  try {
    const product = await getProduct(id);
    return product ? adminJson({ ok: true as const, product }) : adminError(NOT_FOUND, 404);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}

// Partial update: send only the fields that change. Hide/unhide = { "hidden": true | false }.
export async function PATCH(request: Request, { params }: Ctx) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  const parsed = parseProductInput(await readJsonBody(request), true);
  if (!parsed.ok) return adminError(parsed.error, 400);
  try {
    const product = await updateProduct(id, parsed.value);
    return product ? adminJson({ ok: true as const, product }) : adminError(NOT_FOUND, 404);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}

// Permanent: the product leaves the shop and the admin list, a seed ring never comes back,
// past orders keep their own copy. Uploaded pictures are kept (old orders may show them).
export async function DELETE(request: Request, { params }: Ctx) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  const { id } = await params;
  try {
    return (await deleteProduct(id)) ? adminJson({ ok: true as const }) : adminError(NOT_FOUND, 404);
  } catch {
    return adminError(STORE_DOWN, 503);
  }
}
