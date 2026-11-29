import { getRedisConfig, redisCommand, redisPipeline } from '@/lib/store';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

// Per client IP (ordersPhone: per phone number looked up), fixed window.
export const RATE_LIMITS = {
  checkout: { limit: 5, windowSec: 600 },
  orders: { limit: 10, windowSec: 600 },
  ordersPhone: { limit: 10, windowSec: 600 },
  concierge: { limit: 5, windowSec: 600 },
  newsletter: { limit: 5, windowSec: 600 },
  // Admin login: per IP, and one shared count for all IPs (header spoofing cannot get round it).
  adminLogin: { limit: 5, windowSec: 900 },
  adminLoginAll: { limit: 100, windowSec: 900 },
  reviews: { limit: 3, windowSec: 1800 }
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

const local = new Map<string, { count: number; resetAt: number }>();

export function resetLocalRateLimits(): void {
  local.clear();
}

function localHit(id: string, limit: number, windowSec: number): RateLimitResult {
  const now = Date.now();
  if (local.size > 5000) {
    for (const [k, v] of local) if (v.resetAt <= now) local.delete(k);
  }
  let entry = local.get(id);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + windowSec * 1000 };
    local.set(id, entry);
  }
  entry.count += 1;
  return { allowed: entry.count <= limit, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}

async function redisHit(cfg: { url: string; token: string }, id: string, limit: number, windowSec: number): Promise<RateLimitResult | null> {
  const [count, pttl] = await redisPipeline(cfg, [
    ['INCR', id],
    ['PTTL', id]
  ]);
  if (typeof count !== 'number') return null;
  // -1 = no TTL: a new key, or one whose EXPIRE was lost. Setting it here means no key can block forever.
  if (pttl === -1) await redisCommand(cfg, ['EXPIRE', id, windowSec]);
  const ms = typeof pttl === 'number' && pttl > 0 ? pttl : windowSec * 1000;
  return { allowed: count <= limit, retryAfterSec: Math.max(1, Math.ceil(ms / 1000)) };
}

// Redis-backed so all serverless instances share the count. If Redis is missing or fails, the
// count falls back to this instance's memory: a broken limiter must not block real customers.
export async function rateLimit(bucket: string, key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const id = `zevora:rl:${bucket}:${key}`;
  const cfg = getRedisConfig();
  if (cfg) {
    try {
      const hit = await redisHit(cfg, id, limit, windowSec);
      if (hit) return hit;
    } catch {
      // fall through to the local count
    }
  }
  return localHit(id, limit, windowSec);
}

// Fail closed, for limits that guard a secret (admin login). Redis failing throws; on Vercel without
// Redis it throws too, because a per-instance memory count is easy to spread across instances.
// Local memory is used only off Vercel with no Redis (next dev / next start on the Mac).
export async function strictRateLimit(bucket: string, key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const id = `zevora:rl:${bucket}:${key}`;
  const cfg = getRedisConfig();
  if (cfg) {
    const hit = await redisHit(cfg, id, limit, windowSec);
    if (!hit) throw new Error('Rate limiter unavailable');
    return hit;
  }
  if (process.env.VERCEL) throw new Error('Rate limiter unavailable');
  return localHit(id, limit, windowSec);
}

export async function strictLimitKey(name: RateLimitName, key: string): Promise<RateLimitResult> {
  const { limit, windowSec } = RATE_LIMITS[name];
  return strictRateLimit(name, key, limit, windowSec);
}

export async function clearRateLimit(bucket: string, key: string): Promise<void> {
  const id = `zevora:rl:${bucket}:${key}`;
  local.delete(id);
  const cfg = getRedisConfig();
  if (cfg) await redisCommand(cfg, ['DEL', id]);
}

// Vercel sets x-real-ip to the connecting client; a client can prepend its own x-forwarded-for entries.
export function clientIp(request: Request): string {
  const real = request.headers.get('x-real-ip')?.trim();
  return real || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}

export async function limitRequest(request: Request, name: RateLimitName): Promise<RateLimitResult> {
  return limitKey(name, clientIp(request));
}

export async function limitKey(name: RateLimitName, key: string): Promise<RateLimitResult> {
  const { limit, windowSec } = RATE_LIMITS[name];
  return rateLimit(name, key, limit, windowSec);
}
