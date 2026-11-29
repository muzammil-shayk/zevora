// Signed, expiring admin session tokens. Web Crypto only, so the Edge middleware and the
// Node route handlers share one implementation.
// Token: v1.<payload base64url>.<HMAC-SHA256 base64url>, payload {u: username, exp: ms, n: random nonce}.
// The CSRF token is HMAC(secret, "csrf." + nonce): the page reads it from /api/admin/session and sends it as x-csrf-token.

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const SECURE_COOKIE = '__Host-zevora_admin';
// Plain-http localhost only (next dev / next start on the Mac); never used on Vercel.
export const LOCAL_COOKIE = 'zevora_admin_local';

export interface AdminSession {
  username: string;
  expiresAt: number;
  csrfToken: string;
}

const encoder = new TextEncoder();

function toB64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// The signing key mixes in the password hash, so setting a new password signs every session out.
export function sessionKey(config: { secret: string; passwordHash: string }): string {
  return `${config.secret}.${config.passwordHash}`;
}

function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function sign(secret: string, text: string): Promise<string> {
  return toB64url(new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(text))));
}

function csrfFor(secret: string, nonce: string): Promise<string> {
  return sign(secret, `csrf.${nonce}`);
}

export async function createSession(secret: string, username: string, now = Date.now()): Promise<AdminSession & { token: string }> {
  const nonce = toB64url(crypto.getRandomValues(new Uint8Array(24)));
  const expiresAt = now + SESSION_TTL_MS;
  const payload = toB64url(encoder.encode(JSON.stringify({ u: username, exp: expiresAt, n: nonce })));
  const body = `v1.${payload}`;
  return { token: `${body}.${await sign(secret, body)}`, username, expiresAt, csrfToken: await csrfFor(secret, nonce) };
}

export async function verifySession(secret: string, username: string, token: string, now = Date.now()): Promise<AdminSession | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const sig = fromB64url(parts[2]);
  if (!sig || sig.length !== 32) return null;
  // subtle.verify compares in constant time.
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), sig, encoder.encode(`v1.${parts[1]}`));
  if (!ok) return null;
  const raw = fromB64url(parts[1]);
  if (!raw) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;
  const { u, exp, n } = payload as Record<string, unknown>;
  if (u !== username || typeof exp !== 'number' || typeof n !== 'string' || exp <= now) return null;
  return { username, expiresAt: exp, csrfToken: await csrfFor(secret, n) };
}

// Constant-time string compare for the CSRF header.
export function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
