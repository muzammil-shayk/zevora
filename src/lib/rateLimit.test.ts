// Run: node --test src/lib/rateLimit.test.ts. Redis here is the local fake only.
import { registerHooks } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const srcDir = path.resolve(process.cwd(), 'src');
registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith('@/') ? pathToFileURL(path.join(srcDir, specifier.slice(2))).href : specifier;
    try {
      return nextResolve(target, context);
    } catch {
      try {
        return nextResolve(`${target}.ts`, context);
      } catch {
        return nextResolve(`${target}.js`, context);
      }
    }
  }
});

const { FakeUpstash } = await import('../test/fakeUpstash');
const { rateLimit, strictRateLimit, clearRateLimit, clientIp, resetLocalRateLimits } = await import('./rateLimit');

const kv = new FakeUpstash('kv-token-test');
let kvUrl = '';

before(async () => {
  kvUrl = await kv.start();
});
beforeEach(() => {
  for (const n of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) delete process.env[n];
  kv.reset();
  resetLocalRateLimits();
});
after(async () => {
  await kv.stop();
});

async function hits(n: number, bucket: string, key: string, limit: number, windowSec: number): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < n; i++) out.push((await rateLimit(bucket, key, limit, windowSec)).allowed);
  return out;
}

test('no Redis: the 4th hit inside the window is refused with a Retry-After, other keys unaffected', async () => {
  assert.deepEqual(await hits(4, 'checkout', '1.1.1.1', 3, 60), [true, true, true, false]);
  const refused = await rateLimit('checkout', '1.1.1.1', 3, 60);
  assert.ok(refused.retryAfterSec > 0 && refused.retryAfterSec <= 60, String(refused.retryAfterSec));
  assert.equal((await rateLimit('checkout', '2.2.2.2', 3, 60)).allowed, true);
  assert.equal((await rateLimit('orders', '1.1.1.1', 3, 60)).allowed, true);
});

test('no Redis: the window resets after it expires', async () => {
  assert.deepEqual(await hits(2, 'newsletter', 'ip', 1, 1), [true, false]);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await rateLimit('newsletter', 'ip', 1, 1)).allowed, true);
});

test('Redis: counts live in Redis with a TTL, so every server instance shares them', async () => {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';

  assert.deepEqual(await hits(3, 'orders', '9.9.9.9', 2, 600), [true, true, false]);

  assert.equal(kv.values.get('zevora:rl:orders:9.9.9.9'), '3');
  const ttl = (kv.expiresAt.get('zevora:rl:orders:9.9.9.9') ?? 0) - Date.now();
  assert.ok(ttl > 590_000 && ttl <= 600_000, String(ttl));
  resetLocalRateLimits();
  assert.equal((await rateLimit('orders', '9.9.9.9', 2, 600)).allowed, false, 'Redis count, not local memory');
});

test('Redis: a count key left without a TTL gets one, so it can never block forever', async () => {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';
  kv.values.set('zevora:rl:orders:5.5.5.5', '99');

  assert.equal((await rateLimit('orders', '5.5.5.5', 2, 1)).allowed, false);
  assert.ok(kv.expiresAt.has('zevora:rl:orders:5.5.5.5'), 'TTL set on the stuck key');
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await rateLimit('orders', '5.5.5.5', 2, 1)).allowed, true);
});

test('Redis: a hit inside a live window keeps that window (TTL is not pushed back)', async () => {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';
  await rateLimit('orders', '6.6.6.6', 5, 600);
  const first = kv.expiresAt.get('zevora:rl:orders:6.6.6.6');
  await new Promise((r) => setTimeout(r, 20));
  await rateLimit('orders', '6.6.6.6', 5, 600);
  assert.equal(kv.expiresAt.get('zevora:rl:orders:6.6.6.6'), first);
});

test('Redis down: the limiter falls back to local memory and never throws', async () => {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';
  kv.failCommands.add('INCR');

  assert.deepEqual(await hits(3, 'concierge', 'ip', 2, 60), [true, true, false]);
});

test('Redis hanging: the limiter gives up after about 3 s and counts locally', async () => {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';
  kv.delayMs = 5000;
  const started = Date.now();
  assert.equal((await rateLimit('orders', 'slow', 2, 60)).allowed, true);
  const took = Date.now() - started;
  assert.ok(took >= 2900 && took < 4500, String(took));
});

test('clientIp: x-real-ip first, then the first x-forwarded-for entry, then "unknown"', () => {
  assert.equal(clientIp(new Request('http://x/', { headers: { 'x-real-ip': '198.51.100.9', 'x-forwarded-for': '6.6.6.6' } })), '198.51.100.9');
  assert.equal(clientIp(new Request('http://x/', { headers: { 'x-forwarded-for': ' 203.0.113.7 , 10.0.0.1' } })), '203.0.113.7');
  assert.equal(clientIp(new Request('http://x/', { headers: { 'x-real-ip': '198.51.100.2' } })), '198.51.100.2');
  assert.equal(clientIp(new Request('http://x/')), 'unknown');
});

// --- Strict limiter (admin login): never falls back to a per-instance count on a shared deploy -----

function useKv(): void {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';
}

test('strict: Redis counts every attempt and refuses the one over the limit', async () => {
  useKv();
  const out: boolean[] = [];
  for (let i = 0; i < 4; i++) out.push((await strictRateLimit('adminLogin', 'ip', 3, 900)).allowed);
  assert.deepEqual(out, [true, true, true, false]);
  assert.equal(kv.values.get('zevora:rl:adminLogin:ip'), '4');
});

test('strict: Redis down throws (fail closed) instead of counting locally', async () => {
  useKv();
  kv.failCommands.add('INCR');
  await assert.rejects(strictRateLimit('adminLogin', 'ip', 3, 900));
});

test('strict: on Vercel without Redis it throws; local memory is only for the Mac', async () => {
  const saved = process.env.VERCEL;
  process.env.VERCEL = '1';
  try {
    await assert.rejects(strictRateLimit('adminLogin', 'ip', 3, 900));
  } finally {
    if (saved === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = saved;
  }
  delete process.env.VERCEL;
  assert.equal((await strictRateLimit('adminLogin', 'ip', 3, 900)).allowed, true);
});

test('clearRateLimit removes one count (Redis and local)', async () => {
  useKv();
  await strictRateLimit('adminLogin', 'ip', 1, 900);
  await clearRateLimit('adminLogin', 'ip');
  assert.equal(kv.values.has('zevora:rl:adminLogin:ip'), false);
  assert.equal((await strictRateLimit('adminLogin', 'ip', 1, 900)).allowed, true);
});
