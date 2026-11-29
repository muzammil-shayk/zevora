// Run: node --test src/middleware.test.ts
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';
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

const { NextRequest } = await import('next/server');
const { middleware, config: mwConfig } = await import('./middleware');
const { createSession, sessionKey } = await import('@/lib/admin/session');

const SECRET = 'middleware-secret-0123456789abcdefgh';
const HASH = `scrypt:32768:8:1:${'A'.repeat(22)}:${'B'.repeat(43)}`;

beforeEach(() => {
  delete process.env.VERCEL;
  process.env.ADMIN_USERNAME = 'owner';
  process.env.ADMIN_PASSWORD_HASH = HASH;
  process.env.ADMIN_SESSION_SECRET = SECRET;
});

function at(url: string, cookie = ''): InstanceType<typeof NextRequest> {
  return new NextRequest(`https://shop.test${url}`, { headers: cookie ? { cookie } : {} });
}

async function goodCookie(): Promise<string> {
  return `__Host-zevora_admin=${(await createSession(sessionKey({ secret: SECRET, passwordHash: HASH }), 'owner')).token}`;
}

test('matcher covers every admin page and admin API path', () => {
  assert.deepEqual(mwConfig.matcher, ['/admin', '/admin/:path*', '/api/admin/:path*']);
});

test('admin pages without a valid session redirect to /admin/login (with next=)', async () => {
  for (const cookie of ['', '__Host-zevora_admin=v1.forged.sig']) {
    const res = await middleware(at('/admin/products', cookie));
    assert.equal(res.status, 307);
    assert.equal(res.headers.get('location'), 'https://shop.test/admin/login?next=%2Fadmin%2Fproducts');
  }
});

test('admin API without a valid session gets 401 JSON before any route code runs', async () => {
  const res = await middleware(at('/api/admin/products', '__Host-zevora_admin=v1.x.y'));
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { ok: boolean }).ok, false);
});

test('admin turned off (secret unset): API answers 503, pages go to the login page', async () => {
  delete process.env.ADMIN_SESSION_SECRET;
  assert.equal((await middleware(at('/api/admin/orders'))).status, 503);
  assert.equal((await middleware(at('/admin'))).status, 307);
});

test('a valid session passes through, marked noindex and no-store', async () => {
  const cookie = await goodCookie();
  for (const url of ['/admin', '/admin/orders', '/api/admin/products']) {
    const res = await middleware(at(url, cookie));
    assert.equal(res.status, 200, url);
    assert.equal(res.headers.get('x-middleware-next'), '1', url);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', url);
    assert.equal(res.headers.get('cache-control'), 'no-store', url);
  }
});

test('the login page and the login/logout/session APIs are reachable signed out (they check themselves)', async () => {
  for (const url of ['/admin/login', '/api/admin/login', '/api/admin/logout', '/api/admin/session']) {
    const res = await middleware(at(url));
    assert.equal(res.headers.get('x-middleware-next'), '1', url);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow', url);
  }
});

test('look-alike paths are not treated as the login page', async () => {
  for (const url of ['/admin/login/../products', '/admin/loginx', '/api/admin/login-other']) {
    const res = await middleware(at(url));
    assert.notEqual(res.headers.get('x-middleware-next'), '1', url);
  }
});

test('robots.txt keeps crawlers out of /admin and /api/', async () => {
  const robots = (await import('./app/robots')).default();
  const rules = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules;
  assert.deepEqual(rules.disallow, ['/api/', '/admin']);
});
