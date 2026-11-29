import { NextResponse, type NextRequest } from 'next/server';
import { getAdminConfig } from '@/lib/admin/config';
import { ADMIN_OFF, SIGN_IN, cookieName } from '@/lib/admin/guard';
import { sessionKey, verifySession } from '@/lib/admin/session';

// First gate for the admin. Every admin route handler still runs requireAdmin itself.
const OPEN = new Set(['/admin/login', '/api/admin/login', '/api/admin/logout', '/api/admin/session']);

function mark(res: NextResponse): NextResponse {
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (OPEN.has(pathname)) return mark(NextResponse.next());

  const config = getAdminConfig();
  const token = request.cookies.get(cookieName(request))?.value ?? '';
  const session = config && token ? await verifySession(sessionKey(config), config.username, token) : null;
  if (session) return mark(NextResponse.next());

  if (pathname.startsWith('/api/')) {
    return mark(NextResponse.json({ ok: false, error: config ? SIGN_IN : ADMIN_OFF, ...(config ? {} : { disabled: true }) }, { status: config ? 401 : 503 }));
  }
  const login = new URL('/admin/login', request.url);
  login.searchParams.set('next', pathname);
  return mark(NextResponse.redirect(login));
}

export const config = {
  matcher: ['/admin', '/admin/:path*', '/api/admin/:path*']
};
