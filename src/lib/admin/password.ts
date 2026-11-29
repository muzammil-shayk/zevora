import crypto from 'node:crypto';
import { PASSWORD_HASH_RE as HASH_RE } from '@/lib/admin/config';

// Stored form: scrypt:N:r:p:<salt base64url>:<hash base64url>. No "$", so .env files never expand it.
// scripts/admin-credentials.mjs writes the same format; keep the two in step.
const N = 32768;
const R = 8;
const P = 1;
const KEY_LEN = 32;

interface Parsed {
  n: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

function parse(stored: string): Parsed | null {
  const m = HASH_RE.exec(stored);
  if (!m) return null;
  const n = Number(m[1]);
  const r = Number(m[2]);
  const p = Number(m[3]);
  // Refuse weak or absurd parameters: a hash below the floor is treated as no hash at all.
  if (n < 16384 || n > 1048576 || (n & (n - 1)) !== 0 || r < 8 || r > 32 || p < 1 || p > 4) return null;
  const salt = Buffer.from(m[4], 'base64url');
  const hash = Buffer.from(m[5], 'base64url');
  if (salt.length < 16 || hash.length < 32) return null;
  return { n, r, p, salt, hash };
}

export function isPasswordHash(stored: string): boolean {
  return parse(stored) !== null;
}

function derive(password: string, salt: Buffer, n: number, r: number, p: number, len: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password.normalize('NFKC'), salt, len, { N: n, r, p, maxmem: 256 * n * r + 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key)
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await derive(password, salt, N, R, P, KEY_LEN);
  return `scrypt:${N}:${R}:${P}:${salt.toString('base64url')}:${hash.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  const key = await derive(password, parsed.salt, parsed.n, parsed.r, parsed.p, parsed.hash.length);
  return crypto.timingSafeEqual(key, parsed.hash);
}
