// Pure (no Node built-ins): middleware runs on the Edge runtime and imports this.

// Same shape scripts/admin-credentials.mjs writes; password.ts checks the parameters in full.
export const PASSWORD_HASH_RE = /^scrypt:(\d+):(\d+):(\d+):([A-Za-z0-9_-]{16,}):([A-Za-z0-9_-]{43,})$/;
const MIN_SECRET_LENGTH = 32;

export interface AdminConfig {
  username: string;
  passwordHash: string;
  secret: string;
}

type Env = Record<string, string | undefined>;

// One admin from env. Any value missing or malformed = admin turned off (every admin route refuses).
export function getAdminConfig(env: Env = process.env): AdminConfig | null {
  const username = env.ADMIN_USERNAME?.trim() ?? '';
  const passwordHash = env.ADMIN_PASSWORD_HASH?.trim() ?? '';
  const secret = env.ADMIN_SESSION_SECRET?.trim() ?? '';
  if (!username || !PASSWORD_HASH_RE.test(passwordHash) || secret.length < MIN_SECRET_LENGTH) return null;
  return { username, passwordHash, secret };
}
