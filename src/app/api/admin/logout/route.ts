import { adminError, adminJson, cookieName, cookieOptions, sameOrigin } from '@/lib/admin/guard';

// Always clears the cookie (even an expired or broken one), so a stale tab can sign out.
export async function POST(request: Request) {
  if (!sameOrigin(request)) return adminError('Request refused (wrong origin).', 403);
  const res = adminJson({ ok: true as const });
  res.cookies.set(cookieName(request), '', cookieOptions(request, 0));
  return res;
}
