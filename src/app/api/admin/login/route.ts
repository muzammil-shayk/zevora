import { getAdminConfig } from '@/lib/admin/config';
import { ADMIN_OFF, adminError, adminJson, cookieName, cookieOptions, sameOrigin } from '@/lib/admin/guard';
import { verifyPassword } from '@/lib/admin/password';
import { SESSION_TTL_MS, createSession, sameToken, sessionKey } from '@/lib/admin/session';
import { clearRateLimit, clientIp, strictLimitKey } from '@/lib/rateLimit';
import { isRecord } from '@/types/commerce';

const WRONG = 'Wrong username or password.';
const LOCKED = 'Too many sign-in attempts. Please wait 15 minutes and try again.';

export async function POST(request: Request) {
  const config = getAdminConfig();
  if (!config) return adminError(ADMIN_OFF, 503, { disabled: true });
  if (!sameOrigin(request)) return adminError('Request refused (wrong origin).', 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const username = isRecord(body) && typeof body.username === 'string' ? body.username.trim() : '';
  const password = isRecord(body) && typeof body.password === 'string' ? body.password : '';
  if (!username || !password || username.length > 100 || password.length > 200) {
    return adminError('Enter the admin username and password.', 400);
  }

  // Counted before the password is checked, so a burst cannot slip past. The shared bucket caps
  // all IPs together, so spoofed or rotated IP headers do not help; it counts only tries the
  // per-IP bucket let through, so one locked-out IP cannot lock the owner out. Limiter down = no sign-in.
  const ip = clientIp(request);
  try {
    const perIp = await strictLimitKey('adminLogin', ip);
    const all = perIp.allowed ? await strictLimitKey('adminLoginAll', 'all') : perIp;
    if (!all.allowed) return adminJson({ ok: false as const, error: LOCKED }, 429, { 'Retry-After': String(all.retryAfterSec) });
  } catch {
    return adminError('Sign-in is unavailable right now. Please try again in a moment.', 503);
  }

  // The hash is checked even for a wrong username, so timing does not reveal which part was wrong.
  const passwordOk = await verifyPassword(password, config.passwordHash);
  if (!sameToken(username, config.username) || !passwordOk) return adminError(WRONG, 401);

  try {
    await clearRateLimit('adminLogin', ip);
  } catch {
    // the count expires by itself
  }
  const session = await createSession(sessionKey(config), config.username);
  const res = adminJson({ ok: true as const, username: session.username, csrfToken: session.csrfToken, expiresAt: session.expiresAt });
  res.cookies.set(cookieName(request), session.token, cookieOptions(request, SESSION_TTL_MS / 1000));
  return res;
}
