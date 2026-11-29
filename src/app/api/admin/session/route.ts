import { adminJson, requireAdmin } from '@/lib/admin/guard';
import { uploadMode } from '@/lib/uploadMode';

export const dynamic = 'force-dynamic';

// Who is signed in, the CSRF token for mutations, and how images upload.
export async function GET(request: Request) {
  const guard = await requireAdmin(request, false);
  if (!guard.ok) return guard.response;
  const { username, csrfToken, expiresAt } = guard.session;
  return adminJson({ ok: true as const, username, csrfToken, expiresAt, uploadMode: uploadMode() });
}
