import { NextResponse } from 'next/server';
import { getAdminConfig, type AdminConfig } from '@/lib/admin/config';
import { LOCAL_COOKIE, SECURE_COOKIE, sameToken, sessionKey, verifySession, type AdminSession } from '@/lib/admin/session';
import type { ApiErrorResponse } from '@/types/commerce';

export const ADMIN_OFF = 'The admin is not set up. Set ADMIN_USERNAME, ADMIN_PASSWORD_HASH and ADMIN_SESSION_SECRET.';
export const SIGN_IN = 'Please sign in to the admin.';

// Every admin answer is private and never cached.
export function adminJson<T>(body: T, status = 200, headers: Record<string, string> = {}): NextResponse<T> {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export function adminError(error: string, status: number, extra: Record<string, unknown> = {}): NextResponse<ApiErrorResponse> {
  return adminJson({ ok: false as const, error, ...extra }, status);
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

// Plain http to localhost off Vercel (next dev / next start on the Mac). Anything else is https-only.
export function isLocalHttp(request: Request): boolean {
  if (process.env.VERCEL) return false;
  const url = new URL(request.url);
  return url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
}

export function cookieName(request: Request): string {
  return isLocalHttp(request) ? LOCAL_COOKIE : SECURE_COOKIE;
}

export function cookieOptions(request: Request, maxAgeSec: number) {
  return { httpOnly: true, secure: !isLocalHttp(request), sameSite: 'strict' as const, path: '/', maxAge: maxAgeSec };
}

function readCookie(request: Request, name: string): string {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return '';
}

// Mutations must come from this site: the Origin header has to be present and match the Host.
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = request.headers.get('host') ?? new URL(request.url).host;
  return originHost === host;
}

export async function sessionFrom(request: Request, config: AdminConfig): Promise<AdminSession | null> {
  const token = readCookie(request, cookieName(request));
  return token ? verifySession(sessionKey(config), config.username, token) : null;
}

export type AdminGuard =
  | { ok: true; session: AdminSession; config: AdminConfig }
  | { ok: false; response: NextResponse<ApiErrorResponse> };

// The one check every admin route runs first. mutation = also require same Origin and the CSRF header.
export async function requireAdmin(request: Request, mutation: boolean): Promise<AdminGuard> {
  const config = getAdminConfig();
  if (!config) return { ok: false, response: adminError(ADMIN_OFF, 503, { disabled: true }) };
  if (mutation && !sameOrigin(request)) return { ok: false, response: adminError('Request refused (wrong origin).', 403) };
  const session = await sessionFrom(request, config);
  if (!session) return { ok: false, response: adminError(SIGN_IN, 401) };
  if (mutation && !sameToken(request.headers.get('x-csrf-token') ?? '', session.csrfToken)) {
    return { ok: false, response: adminError('Request refused (missing or wrong CSRF token). Reload the admin page.', 403) };
  }
  return { ok: true, session, config };
}

export const STORE_DOWN = 'The store is not answering right now. Please try again in a moment.';

// JSON body or null when it is missing or not JSON (callers answer 400).
export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
