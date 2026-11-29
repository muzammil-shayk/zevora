// Run: node --test src/app/api/admin/admin.test.ts
// Admin API against a fake Upstash on 127.0.0.1 (no real Redis, Blob or mail). Files go to a temp cwd.
import { registerHooks } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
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

const OUTSIDE_ENV = [
  'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY', 'BLOB_READ_WRITE_TOKEN', 'VERCEL',
  'ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'ADMIN_SESSION_SECRET'
];
for (const n of OUTSIDE_ENV) delete process.env[n];

const { FakeUpstash } = await import('../../../test/fakeUpstash');
const { hashPassword } = await import('@/lib/admin/password');
const { resetLocalRateLimits } = await import('@/lib/rateLimit');
const login = await import('./login/route');
const logout = await import('./logout/route');
const sessionRoute = await import('./session/route');
const products = await import('./products/route');
const productById = await import('./products/[id]/route');
const blobUpload = await import('./uploads/route');
const localUpload = await import('./uploads/local/route');
const servedUpload = await import('../uploads/[name]/route');
const { sniffImage } = await import('@/lib/imageSniff');
const adminOrders = await import('./orders/route');
const { saveOrder } = await import('@/lib/store');
const publicReviews = await import('../reviews/route');
const adminReviews = await import('./reviews/route');
const adminReviewById = await import('./reviews/[productId]/[reviewId]/route');

const fake = new FakeUpstash('admin-test-token');
const PASSWORD = 'a long test password 42';
const SECRET = 'test-session-secret-0123456789abcdef';
let passwordHash = '';
let fakeUrl = '';
let tmpDir = '';
const realCwd = process.cwd();
let ipCounter = 0;
let ip = '';

before(async () => {
  passwordHash = await hashPassword(PASSWORD);
  fakeUrl = await fake.start();
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zevora-admin-test-'));
  process.chdir(tmpDir);
});

beforeEach(() => {
  for (const n of OUTSIDE_ENV) delete process.env[n];
  process.env.KV_REST_API_URL = fakeUrl;
  process.env.KV_REST_API_TOKEN = 'admin-test-token';
  process.env.ADMIN_USERNAME = 'owner';
  process.env.ADMIN_PASSWORD_HASH = passwordHash;
  process.env.ADMIN_SESSION_SECRET = SECRET;
  fake.reset();
  resetLocalRateLimits();
  ipCounter += 1;
  ip = `198.51.100.${ipCounter}`;
});

after(async () => {
  process.chdir(realCwd);
  await fake.stop();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const ORIGIN = 'https://shop.test';

interface ReqOptions {
  method?: string;
  body?: unknown;
  cookie?: string;
  csrf?: string;
  origin?: string | null;
  base?: string;
  headers?: Record<string, string>;
  raw?: BodyInit;
}

function req(url: string, o: ReqOptions = {}): Request {
  const base = o.base ?? ORIGIN;
  const headers: Record<string, string> = { host: new URL(base).host, 'x-real-ip': ip, ...o.headers };
  if (o.origin !== null) headers.origin = o.origin ?? base;
  if (o.body !== undefined) headers['content-type'] = 'application/json';
  if (o.cookie) headers.cookie = o.cookie;
  if (o.csrf) headers['x-csrf-token'] = o.csrf;
  return new Request(`${base}${url}`, {
    method: o.method ?? (o.body !== undefined || o.raw !== undefined ? 'POST' : 'GET'),
    headers,
    body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined)
  });
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

function cookiePair(res: Response): string {
  const set = res.headers.get('set-cookie') ?? '';
  return set.split(';')[0] ?? '';
}

async function signIn(base = ORIGIN): Promise<{ cookie: string; csrf: string }> {
  const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD }, base }));
  assert.equal(res.status, 200);
  const body = await json(res);
  return { cookie: cookiePair(res), csrf: String(body.csrfToken) };
}

// --- Login, session, logout ---------------------------------------------------------------------

test('login with the right credentials sets a signed HttpOnly Secure SameSite=Strict cookie for 8 h', async () => {
  const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD } }));
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.equal(body.ok, true);
  assert.equal(typeof body.csrfToken, 'string');
  const set = res.headers.get('set-cookie') ?? '';
  assert.match(set, /^__Host-zevora_admin=v1\./);
  for (const flag of [/HttpOnly/i, /Secure/i, /SameSite=Strict/i, /Path=\//, /Max-Age=28800/]) assert.match(set, flag);
  assert.doesNotMatch(set, /Domain=/i);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('login: wrong password and unknown username get the same 401 and no cookie', async () => {
  const a = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: 'wrong password 123' } }));
  const b = await login.POST(req('/api/admin/login', { body: { username: 'nobody', password: PASSWORD } }));
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.deepEqual(await json(a), await json(b));
  assert.equal(a.headers.get('set-cookie'), null);
  assert.equal(b.headers.get('set-cookie'), null);
});

test('login: bad body gets 400', async () => {
  for (const body of [{}, { username: 'owner' }, { username: 'owner', password: 5 }, 'x']) {
    assert.equal((await login.POST(req('/api/admin/login', { body }))).status, 400);
  }
  assert.equal((await login.POST(req('/api/admin/login', { raw: '{nope' }))).status, 400);
});

test('login from another origin, or with no Origin header, is refused (403)', async () => {
  const body = { username: 'owner', password: PASSWORD };
  assert.equal((await login.POST(req('/api/admin/login', { body, origin: 'https://evil.test' }))).status, 403);
  assert.equal((await login.POST(req('/api/admin/login', { body, origin: null }))).status, 403);
});

test('login: the 6th try from one IP in 15 min is refused (429) even with the right password', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 5; i++) {
    statuses.push((await login.POST(req('/api/admin/login', { body: { username: 'owner', password: `wrong ${i} password` } }))).status);
  }
  const sixth = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD } }));
  statuses.push(sixth.status);
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
  assert.ok(Number(sixth.headers.get('retry-after')) > 0);
});

test('login: spoofed x-real-ip / x-forwarded-for cannot get past the shared lockout (100 tries in 15 min, all IPs)', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 101; i++) {
    const r = req('/api/admin/login', {
      body: { username: 'owner', password: `guess number ${i}` },
      headers: { 'x-real-ip': `10.0.${i}.1`, 'x-forwarded-for': `10.1.${i}.1` }
    });
    statuses.push((await login.POST(r)).status);
  }
  assert.deepEqual(statuses.slice(0, 100), Array(100).fill(401));
  assert.equal(statuses[100], 429);
  const right = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD }, headers: { 'x-real-ip': '10.9.9.9' } }));
  assert.equal(right.status, 429);
});

test('login: one IP hammering 120 times (past the 100 all-IPs cap) is locked out alone; the owner on another IP still signs in', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 120; i++) {
    statuses.push((await login.POST(req('/api/admin/login', { body: { username: 'owner', password: `wrong ${i} password` }, headers: { 'x-real-ip': '203.0.113.66' } }))).status);
  }
  assert.deepEqual(statuses, [...Array(5).fill(401), ...Array(115).fill(429)]);
  const owner = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD }, headers: { 'x-real-ip': '203.0.113.7' } }));
  assert.equal(owner.status, 200);
});

test('login when the limiter store is down fails closed (503), password never checked', async () => {
  fake.failCommands.add('INCR');
  const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD } }));
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('set-cookie'), null);
});

test('login on Vercel with no Redis configured is refused (503), never counted per instance', async () => {
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
  process.env.VERCEL = '1';
  const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD } }));
  assert.equal(res.status, 503);
});

for (const missing of ['ADMIN_USERNAME', 'ADMIN_PASSWORD_HASH', 'ADMIN_SESSION_SECRET']) {
  test(`with ${missing} unset the admin is off: login and session answer 503`, async () => {
    delete process.env[missing];
    const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD } }));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('set-cookie'), null);
    const s = await sessionRoute.GET(req('/api/admin/session'));
    assert.equal(s.status, 503);
    assert.equal((await json(s)).disabled, true);
  });
}

test('session: signed-in cookie gives username, csrf token, expiry and upload mode', async () => {
  const { cookie, csrf } = await signIn();
  const res = await sessionRoute.GET(req('/api/admin/session', { cookie }));
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.equal(body.username, 'owner');
  assert.equal(body.csrfToken, csrf);
  assert.equal(typeof body.expiresAt, 'number');
  assert.equal(body.uploadMode, 'local');
});

test('session: no cookie, a forged cookie or a cookie signed with another secret gets 401', async () => {
  const { cookie } = await signIn();
  assert.equal((await sessionRoute.GET(req('/api/admin/session'))).status, 401);
  const [name, value] = cookie.split('=');
  const parts = value.split('.');
  const forged = `${name}=${parts[0]}.${parts[1]}x.${parts[2]}`;
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie: forged }))).status, 401);
  process.env.ADMIN_SESSION_SECRET = 'another-secret-0123456789abcdefghij';
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie }))).status, 401);
});

test('session: changing ADMIN_USERNAME signs everyone out', async () => {
  const { cookie } = await signIn();
  process.env.ADMIN_USERNAME = 'new-owner';
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie }))).status, 401);
});

test('session: a password change (new ADMIN_PASSWORD_HASH) signs everyone out', async () => {
  const { cookie } = await signIn();
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie }))).status, 200);
  process.env.ADMIN_PASSWORD_HASH = await hashPassword('a different long password 7');
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie }))).status, 401);
});

test('logout clears the cookie (Max-Age=0)', async () => {
  const { cookie } = await signIn();
  const res = await logout.POST(req('/api/admin/logout', { method: 'POST', cookie }));
  assert.equal(res.status, 200);
  assert.match(res.headers.get('set-cookie') ?? '', /^__Host-zevora_admin=;.*Max-Age=0/i);
});

test('local http (localhost, not Vercel): cookie has no Secure flag and its own name', async () => {
  const { cookie } = await signIn('http://localhost:3000');
  assert.match(cookie, /^zevora_admin_local=v1\./);
  const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD }, base: 'http://localhost:3000' }));
  assert.doesNotMatch(res.headers.get('set-cookie') ?? '', /Secure/i);
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie, base: 'http://localhost:3000' }))).status, 200);
  // The local cookie name is never accepted over https.
  assert.equal((await sessionRoute.GET(req('/api/admin/session', { cookie }))).status, 401);
});

test('plain http on Vercel still gets the Secure cookie', async () => {
  process.env.VERCEL = '1';
  const res = await login.POST(req('/api/admin/login', { body: { username: 'owner', password: PASSWORD }, base: 'http://localhost:3000' }));
  assert.match(res.headers.get('set-cookie') ?? '', /^__Host-zevora_admin=.*Secure/i);
});

// --- Products -----------------------------------------------------------------------------------

const IMG = '/api/uploads/0f8fad5b-d9cb-469f-a165-70867728950e.webp';
const newRing = {
  name: 'Lumen Solitaire', category: 'gold', finish: 'gold-steel', price: 2450, ringSize: 'US 7',
  images: [{ url: IMG, label: 'Studio' }], highlights: ['316L steel'], description: 'Bright.\nDaily wear.'
};
const params = (id: string) => ({ params: Promise.resolve({ id }) });

type Signed = { cookie: string; csrf: string };
function authed(s: Signed, url: string, method: string, body?: unknown): Request {
  return req(url, { method, body, cookie: s.cookie, csrf: s.csrf });
}

test('products: list includes hidden rings and the 9 seeds; create, read, patch, hide, delete', async () => {
  const s = await signIn();
  const list = await json(await products.GET(req('/api/admin/products', { cookie: s.cookie })));
  assert.equal((list.products as unknown[]).length, 9);

  const created = await products.POST(authed(s, '/api/admin/products', 'POST', newRing));
  assert.equal(created.status, 201);
  const made = (await json(created)).product as { id: string; ringSize: string; images: string[]; imageLabels: string[] };
  assert.match(made.id, /^lumen-solitaire-[0-9a-f]{6}$/);
  assert.deepEqual(made.images, [IMG]);
  assert.deepEqual(made.imageLabels, ['Studio']);

  const one = await productById.GET(req(`/api/admin/products/${made.id}`, { cookie: s.cookie }), params(made.id));
  assert.equal(((await json(one)).product as { name: string }).name, 'Lumen Solitaire');

  const patched = await productById.PATCH(authed(s, `/api/admin/products/${made.id}`, 'PATCH', { ringSize: 'US 6 / US 7 / US 8', hidden: true }), params(made.id));
  assert.equal(patched.status, 200);
  assert.equal(((await json(patched)).product as { ringSize: string }).ringSize, 'US 6 / US 7 / US 8');
  const after = (await json(await products.GET(req('/api/admin/products', { cookie: s.cookie })))).products as { id: string; hidden: boolean }[];
  assert.equal(after.find((p) => p.id === made.id)?.hidden, true, 'hidden rings stay in the admin list');

  const del = await productById.DELETE(authed(s, `/api/admin/products/noir-bypass-cuff`, 'DELETE'), params('noir-bypass-cuff'));
  assert.equal(del.status, 200);
  const gone = await productById.GET(req('/api/admin/products/noir-bypass-cuff', { cookie: s.cookie }), params('noir-bypass-cuff'));
  assert.equal(gone.status, 404);
  assert.equal((await productById.DELETE(authed(s, '/api/admin/products/noir-bypass-cuff', 'DELETE'), params('noir-bypass-cuff'))).status, 404);
});

test('products: bad input is 400 with a message and writes nothing', async () => {
  const s = await signIn();
  const before = fake.seen.length;
  for (const body of [{ ...newRing, price: 'free' }, { ...newRing, images: [{ url: 'javascript:alert(1)' }] }, { ...newRing, id: 'mine' }]) {
    const res = await products.POST(authed(s, '/api/admin/products', 'POST', body));
    assert.equal(res.status, 400);
    assert.equal(typeof (await json(res)).error, 'string');
  }
  assert.equal((await products.POST(req('/api/admin/products', { raw: '{bad', cookie: s.cookie, csrf: s.csrf }))).status, 400);
  assert.equal((await productById.PATCH(authed(s, '/api/admin/products/noir-bypass-cuff', 'PATCH', {}), params('noir-bypass-cuff'))).status, 400);
  assert.equal((await productById.PATCH(authed(s, '/api/admin/products/nope', 'PATCH', { price: 5 }), params('nope'))).status, 404);
  assert.equal(fake.seen.slice(before).some((c) => ['HSET', 'HSETNX'].includes(c.command[0])), false);
});

test('products: signed out (401), forged cookie (401), no CSRF (403), other origin (403) — nothing written', async () => {
  const s = await signIn();
  const before = fake.seen.length;
  const forged = `${s.cookie.slice(0, -3)}abc`;
  const cases: [Request, number][] = [
    [req('/api/admin/products', { body: newRing }), 401],
    [req('/api/admin/products', { body: newRing, cookie: forged, csrf: s.csrf }), 401],
    [req('/api/admin/products', { body: newRing, cookie: s.cookie }), 403],
    [req('/api/admin/products', { body: newRing, cookie: s.cookie, csrf: 'x'.repeat(s.csrf.length) }), 403],
    [req('/api/admin/products', { body: newRing, cookie: s.cookie, csrf: s.csrf, origin: 'https://evil.test' }), 403]
  ];
  for (const [r, status] of cases) assert.equal((await products.POST(r)).status, status);
  assert.equal((await products.GET(req('/api/admin/products'))).status, 401);
  assert.equal((await products.GET(req('/api/admin/products', { cookie: forged }))).status, 401);
  assert.equal((await productById.PATCH(req('/api/admin/products/noir-bypass-cuff', { method: 'PATCH', body: { price: 5 }, cookie: s.cookie }), params('noir-bypass-cuff'))).status, 403);
  assert.equal((await productById.DELETE(req('/api/admin/products/noir-bypass-cuff', { method: 'DELETE' }), params('noir-bypass-cuff'))).status, 401);
  assert.equal(fake.seen.slice(before).some((c) => ['HSET', 'HSETNX'].includes(c.command[0])), false);
});

test('products: store down answers 503 with fixed text', async () => {
  const s = await signIn();
  fake.failCommands.add('HGETALL');
  const res = await products.GET(req('/api/admin/products', { cookie: s.cookie }));
  assert.equal(res.status, 503);
  assert.doesNotMatch(String((await json(res)).error), /redis|http/i);
});

// --- Image uploads ------------------------------------------------------------------------------

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 8, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');

test('sniffImage reads the real file type from its first bytes', () => {
  assert.equal(sniffImage(PNG), 'png');
  assert.equal(sniffImage(JPG), 'jpg');
  assert.equal(sniffImage(WEBP), 'webp');
  assert.equal(sniffImage(SVG), null);
  assert.equal(sniffImage(HTML), null);
  assert.equal(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20])), null, 'RIFF but AVI');
  assert.equal(sniffImage(new Uint8Array([])), null);
});

function upload(s: Signed, bytes: Uint8Array<ArrayBuffer>, type: string, base = 'http://localhost:3000'): Request {
  return req('/api/admin/uploads/local', { raw: bytes, cookie: s.cookie, csrf: s.csrf, base, headers: { 'content-type': type } });
}

test('local upload (Mac): real png is saved under a random name and served back with nosniff', async () => {
  const s = await signIn('http://localhost:3000');
  const res = await localUpload.POST(upload(s, PNG, 'image/png'));
  assert.equal(res.status, 201);
  const url = String((await json(res)).url);
  assert.match(url, /^\/api\/uploads\/[0-9a-f-]{36}\.png$/);
  const name = url.split('/').pop() ?? '';
  await fs.access(path.join(tmpDir, '.data', 'uploads', name));
  const served = await servedUpload.GET(req(url), { params: Promise.resolve({ name }) });
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(new Uint8Array(await served.arrayBuffer()), PNG);
});

test('local upload refuses SVG, HTML, a png claimed as jpeg, a wrong content type, empty and oversize files', async () => {
  const s = await signIn('http://localhost:3000');
  const dir = path.join(tmpDir, '.data', 'uploads');
  const filesBefore = (await fs.readdir(dir).catch(() => [])).length;
  const cases: [Uint8Array<ArrayBuffer>, string, number][] = [
    [SVG, 'image/svg+xml', 415],
    [SVG, 'image/png', 415],
    [HTML, 'image/jpeg', 415],
    [PNG, 'image/jpeg', 415],
    [PNG, 'text/html', 415],
    [new Uint8Array([]), 'image/png', 400]
  ];
  for (const [bytes, type, status] of cases) assert.equal((await localUpload.POST(upload(s, bytes, type))).status, status, type);
  const big = new Uint8Array(10 * 1024 * 1024 + 1);
  big.set(PNG);
  assert.equal((await localUpload.POST(upload(s, big, 'image/png'))).status, 413);
  assert.equal((await fs.readdir(dir).catch(() => [])).length, filesBefore, 'nothing written');
});

test('local upload: signed out 401, forged 401, no CSRF 403', async () => {
  const s = await signIn('http://localhost:3000');
  const base = 'http://localhost:3000';
  assert.equal((await localUpload.POST(req('/api/admin/uploads/local', { raw: PNG, base, headers: { 'content-type': 'image/png' } }))).status, 401);
  assert.equal((await localUpload.POST(req('/api/admin/uploads/local', { raw: PNG, base, cookie: `${s.cookie}x`, csrf: s.csrf, headers: { 'content-type': 'image/png' } }))).status, 401);
  assert.equal((await localUpload.POST(req('/api/admin/uploads/local', { raw: PNG, base, cookie: s.cookie, headers: { 'content-type': 'image/png' } }))).status, 403);
});

test('local upload and serving are impossible on Vercel (404), even signed in', async () => {
  const s = await signIn();
  process.env.VERCEL = '1';
  assert.equal((await localUpload.POST(upload(s, PNG, 'image/png', ORIGIN))).status, 404);
  // A real file where the Vercel data dir points, so only the Vercel check can refuse it.
  const name = '0f8fad5b-d9cb-469f-a165-70867728950e.png';
  const savedTmp = process.env.TMPDIR;
  process.env.TMPDIR = tmpDir;
  try {
    await fs.mkdir(path.join(tmpDir, 'zevora-data', 'uploads'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'zevora-data', 'uploads', name), PNG);
    assert.equal((await servedUpload.GET(req(`/api/uploads/${name}`), { params: Promise.resolve({ name }) })).status, 404);
  } finally {
    if (savedTmp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = savedTmp;
  }
});

test('local upload is off when a Blob token is set (blob mode)', async () => {
  const s = await signIn('http://localhost:3000');
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore123_notarealsecret0000';
  assert.equal((await localUpload.POST(upload(s, PNG, 'image/png'))).status, 404);
});

test('serving refuses names that are not upload names (no path tricks)', async () => {
  for (const name of ['../../package.json', 'x.png', '0f8fad5b-d9cb-469f-a165-70867728950e.svg', '0f8fad5b-d9cb-469f-a165-70867728950e.png.html']) {
    assert.equal((await servedUpload.GET(req(`/api/uploads/x`), { params: Promise.resolve({ name }) })).status, 404, name);
  }
});

function tokenBody(pathname: string) {
  return { type: 'blob.generate-client-token', payload: { pathname, clientPayload: null, multipart: false } };
}

function decodeClientToken(token: string): Record<string, unknown> {
  const inner = Buffer.from(token.replace(/^vercel_blob_client_[^_]+_/, ''), 'base64').toString();
  return JSON.parse(Buffer.from(inner.split('.')[1] ?? '', 'base64').toString()) as Record<string, unknown>;
}

test('blob upload: signed-in admin gets a client token limited to jpg/png/webp, 10 MB, random suffix, no overwrite', async () => {
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore123_notarealsecret0000';
  const s = await signIn();
  const res = await blobUpload.POST(authed(s, '/api/admin/uploads', 'POST', tokenBody('products/0f8fad5b-d9cb-469f-a165-70867728950e.webp')));
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.equal(body.type, 'blob.generate-client-token');
  const claims = decodeClientToken(String(body.clientToken));
  assert.deepEqual(claims.allowedContentTypes, ['image/jpeg', 'image/png', 'image/webp']);
  assert.equal(claims.maximumSizeInBytes, 10 * 1024 * 1024);
  assert.equal(claims.addRandomSuffix, true);
  assert.equal(claims.allowOverwrite, false);
  assert.equal(claims.pathname, 'products/0f8fad5b-d9cb-469f-a165-70867728950e.webp');
  assert.equal(claims.onUploadCompleted, undefined);
  assert.ok(Number(claims.validUntil) <= Date.now() + 10 * 60 * 1000 + 1000);
});

test('blob upload: bad pathnames, other event types, signed out, no CSRF, no token configured', async () => {
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore123_notarealsecret0000';
  const s = await signIn();
  for (const p of ['products/../x.webp', 'products/a.svg', 'products/0f8fad5b-d9cb-469f-a165-70867728950e.html', 'other/0f8fad5b-d9cb-469f-a165-70867728950e.png', '']) {
    assert.equal((await blobUpload.POST(authed(s, '/api/admin/uploads', 'POST', tokenBody(p)))).status, 400, p);
  }
  assert.equal((await blobUpload.POST(authed(s, '/api/admin/uploads', 'POST', { type: 'blob.upload-completed', payload: {} }))).status, 400);
  assert.equal((await blobUpload.POST(authed(s, '/api/admin/uploads', 'POST', 'x'))).status, 400);
  const good = tokenBody('products/0f8fad5b-d9cb-469f-a165-70867728950e.png');
  assert.equal((await blobUpload.POST(req('/api/admin/uploads', { body: good }))).status, 401);
  assert.equal((await blobUpload.POST(req('/api/admin/uploads', { body: good, cookie: s.cookie }))).status, 403);
  delete process.env.BLOB_READ_WRITE_TOKEN;
  assert.equal((await blobUpload.POST(authed(s, '/api/admin/uploads', 'POST', good))).status, 404);
});

// --- Orders -------------------------------------------------------------------------------------

function legacyOrder(createdAt: string, name: string, phone: string) {
  return {
    orderId: 'ZEV-2026-1234', createdAt, status: 'confirmed', giftNote: 'Happy birthday, Sana',
    items: [{ productId: 'noir-bypass-cuff', name: 'Noir', finishShort: 'Silver', size: 'US 7', qty: 1, unitPrice: 2250, lineTotal: 2250, image: '/images/a.jpg' }],
    pricing: { currency: 'PKR', subtotal: 2250, discount: 0, shipping: 250, total: 2500, promoApplied: null },
    customer: { fullName: name, email: 'a@example.test', phone, address: '1 Street', city: 'Lahore' },
    payment: { provider: 'zevora_cod', method: 'cod', status: 'pending_cod', transactionId: 'ZEV-2026-1234' }
  };
}

test('orders: list newest first, then update one legacy twin by id + createdAt (no email sent)', async () => {
  const s = await signIn();
  const a = legacyOrder('2026-11-20T10:00:00.000Z', 'First Buyer', '03001234567');
  const b = legacyOrder('2026-11-21T10:00:00.000Z', 'Second Buyer', '03217654321');
  fake.values.set('zevora:orders', JSON.stringify([a, b]));
  const list = (await json(await adminOrders.GET(req('/api/admin/orders', { cookie: s.cookie })))).orders as { customer: { fullName: string }; giftNote?: string }[];
  assert.deepEqual(list.map((o) => o.customer.fullName), ['Second Buyer', 'First Buyer']);
  // Gift cards are gone from the shop, but a note on an order placed before still reaches the admin.
  assert.deepEqual(list.map((o) => o.giftNote), ['Happy birthday, Sana', 'Happy birthday, Sana']);

  const res = await adminOrders.PATCH(authed(s, '/api/admin/orders', 'PATCH', { orderId: 'ZEV-2026-1234', createdAt: a.createdAt, status: 'shipped' }));
  assert.equal(res.status, 200);
  assert.equal(((await json(res)).order as { status: string; customer: { fullName: string } }).customer.fullName, 'First Buyer');
  const again = (await json(await adminOrders.GET(req('/api/admin/orders', { cookie: s.cookie })))).orders as { status: string }[];
  assert.deepEqual(again.map((o) => o.status), ['confirmed', 'shipped']);
});

test('orders: every status, including cancelled, is accepted; anything else is 400', async () => {
  const s = await signIn();
  await saveOrder({ ...legacyOrder('2026-11-25T10:00:00.000Z', 'New Buyer', '03001234567'), orderId: 'ZEV-0000-0000-8888' } as Parameters<typeof saveOrder>[0]);
  for (const status of ['inspecting', 'packed', 'shipped', 'delivered', 'cancelled', 'confirmed']) {
    const res = await adminOrders.PATCH(authed(s, '/api/admin/orders', 'PATCH', { orderId: 'ZEV-0000-0000-8888', createdAt: '2026-11-25T10:00:00.000Z', status }));
    assert.equal(res.status, 200, status);
  }
  for (const body of [{ orderId: 'ZEV-0000-0000-8888', createdAt: '2026-11-25T10:00:00.000Z', status: 'lost' }, { orderId: 'ZEV-0000-0000-8888', status: 'packed' }, {}]) {
    assert.equal((await adminOrders.PATCH(authed(s, '/api/admin/orders', 'PATCH', body))).status, 400);
  }
  assert.equal((await adminOrders.PATCH(authed(s, '/api/admin/orders', 'PATCH', { orderId: 'ZEV-0000-0000-0404', createdAt: '2026-11-25T10:00:00.000Z', status: 'packed' }))).status, 404);
});

test('orders: signed out 401, forged 401, no CSRF 403; store down 503', async () => {
  const s = await signIn();
  const body = { orderId: 'ZEV-0000-0000-8888', createdAt: '2026-11-25T10:00:00.000Z', status: 'packed' };
  assert.equal((await adminOrders.GET(req('/api/admin/orders'))).status, 401);
  assert.equal((await adminOrders.GET(req('/api/admin/orders', { cookie: `${s.cookie}A` }))).status, 401);
  assert.equal((await adminOrders.PATCH(req('/api/admin/orders', { method: 'PATCH', body, cookie: s.cookie }))).status, 403);
  fake.failCommands.add('SCAN');
  assert.equal((await adminOrders.GET(req('/api/admin/orders', { cookie: s.cookie }))).status, 503);
});

test('the admin order route never imports the mailer (no customer email on status change)', async () => {
  const text = await fs.readFile(path.join(srcDir, 'app/api/admin/orders/route.ts'), 'utf-8');
  assert.doesNotMatch(text, /orderMailer|nodemailer|sendOrderEmails/);
});

// --- Reviews ------------------------------------------------------------------------------------

const review = { productId: 'celeste-baguette-band', name: 'Hira', rating: 5, text: 'Beautiful ring, shines in daylight.' };
const revParams = (productId: string, reviewId: string) => ({ params: Promise.resolve({ productId, reviewId }) });

async function submit(body: Record<string, unknown>): Promise<Response> {
  return publicReviews.POST(req('/api/reviews', { body }));
}

async function readPublic(productId: string): Promise<Record<string, unknown>> {
  return json(await publicReviews.GET(req(`/api/reviews?productId=${productId}`)));
}

async function pendingList(s: Signed): Promise<{ reviewId: string; productId: string; verifiedBuyer: boolean; status: string; productName: string }[]> {
  const body = await json(await adminReviews.GET(req('/api/admin/reviews?status=pending', { cookie: s.cookie })));
  return body.reviews as { reviewId: string; productId: string; verifiedBuyer: boolean; status: string; productName: string }[];
}

test('reviews: a submitted review is pending and not public until the admin approves it', async () => {
  const res = await submit(review);
  assert.equal(res.status, 201);
  assert.deepEqual(await json(res), { ok: true, status: 'pending' });
  assert.deepEqual((await readPublic('celeste-baguette-band')).reviews, []);

  const s = await signIn();
  const [pending] = await pendingList(s);
  assert.equal(pending.productName, 'Celeste Baguette Signature Band');
  const ok = await adminReviewById.PATCH(authed(s, 'x', 'PATCH', { status: 'approved' }), revParams(pending.productId, pending.reviewId));
  assert.equal(ok.status, 200);

  const pub = await readPublic('celeste-baguette-band');
  assert.equal(pub.count, 1);
  assert.equal(pub.average, 5);
  const [shown] = pub.reviews as Record<string, unknown>[];
  assert.deepEqual(Object.keys(shown).sort(), ['createdAt', 'name', 'rating', 'reviewId', 'text', 'verifiedBuyer']);
  assert.equal(shown.verifiedBuyer, false);
});

test('reviews: rejected and deleted reviews never show; reject/approve/delete on unknown ids is 404', async () => {
  const s = await signIn();
  await submit(review);
  await submit({ ...review, name: 'Sana', rating: 2, text: 'Smaller than I expected it.' });
  const list = await pendingList(s);
  assert.equal(list.length, 2);
  await adminReviewById.PATCH(authed(s, 'x', 'PATCH', { status: 'rejected' }), revParams(list[0].productId, list[0].reviewId));
  await adminReviewById.DELETE(authed(s, 'x', 'DELETE'), revParams(list[1].productId, list[1].reviewId));
  assert.deepEqual((await readPublic('celeste-baguette-band')).reviews, []);
  const all = (await json(await adminReviews.GET(req('/api/admin/reviews', { cookie: s.cookie })))).reviews as { status: string }[];
  assert.deepEqual(all.map((r) => r.status), ['rejected']);
  assert.equal((await adminReviewById.PATCH(authed(s, 'x', 'PATCH', { status: 'approved' }), revParams(list[1].productId, list[1].reviewId))).status, 404);
  assert.equal((await adminReviewById.DELETE(authed(s, 'x', 'DELETE'), revParams(list[1].productId, list[1].reviewId))).status, 404);
  assert.equal((await adminReviewById.PATCH(authed(s, 'x', 'PATCH', { status: 'great' }), revParams(list[0].productId, list[0].reviewId))).status, 400);
});

test('reviews: order ref + phone of a delivered order with this ring marks the review verified; ref and phone are never stored', async () => {
  const ring = [{ ...legacyOrder('', '', '').items[0], productId: 'celeste-baguette-band' }];
  await saveOrder({ ...legacyOrder('2026-11-25T10:00:00.000Z', 'Buyer', '03001234567'), orderId: 'ZEV-7K3M-9QX2-H4TB', status: 'delivered', items: ring } as Parameters<typeof saveOrder>[0]);
  const res = await submit({ ...review, orderRef: 'zev 7k3m 9qx2 h4tb', phone: '+92 300 1234567' });
  assert.deepEqual(await json(res), { ok: true, status: 'pending' }, 'the answer does not say whether it matched');
  await submit({ ...review, name: 'Wrong Number', orderRef: 'ZEV-7K3M-9QX2-H4TB', phone: '03119999999' });
  await submit({ ...review, productId: 'noir-bypass-cuff', name: 'Other Ring', orderRef: 'ZEV-7K3M-9QX2-H4TB', phone: '03001234567' });

  for (const [orderId, status, phone] of [['ZEV-0000-0000-00C1', 'cancelled', '03001110001'], ['ZEV-0000-0000-00C2', 'shipped', '03001110002'], ['ZEV-0000-0000-00C3', 'confirmed', '03001110003']]) {
    await saveOrder({ ...legacyOrder('2026-11-25T10:00:00.000Z', 'Buyer', phone), orderId, status, items: ring } as Parameters<typeof saveOrder>[0]);
    ip = `192.0.2.${status.length}`; // reviews allow 3 per IP
    await submit({ ...review, name: `Order ${status}`, orderRef: orderId, phone });
  }

  const s = await signIn();
  const list = await pendingList(s);
  const byName = new Map(list.map((r) => [(r as unknown as { name: string }).name, r.verifiedBuyer]));
  assert.deepEqual(Object.fromEntries(byName), { Hira: true, 'Wrong Number': false, 'Other Ring': false, 'Order cancelled': false, 'Order shipped': false, 'Order confirmed': false });
  const stored = JSON.stringify([...fake.values.entries()].filter(([k]) => k.startsWith('zevora:reviews:')).map(([, v]) => [...(v as Map<string, string>).values()]));
  assert.doesNotMatch(stored, /7K3M|1234567|orderRef|phone/i);
});

test('reviews: bad input is 400; hidden, deleted or unknown rings take no reviews', async () => {
  const bad = [
    { ...review, rating: 0 }, { ...review, rating: 6 }, { ...review, rating: 4.5 }, { ...review, rating: '5' },
    { ...review, name: '' }, { ...review, name: 'x'.repeat(61) }, { ...review, text: 'short' }, { ...review, text: 'x'.repeat(1501) },
    { ...review, productId: undefined }
  ];
  for (const body of bad) assert.equal((await submit(body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.equal((await publicReviews.POST(req('/api/reviews', { raw: '{bad' }))).status, 400);
  assert.equal((await submit({ ...review, productId: 'no-such-ring' })).status, 404);
  const s = await signIn();
  await productById.PATCH(authed(s, 'x', 'PATCH', { hidden: true }), params('celeste-baguette-band'));
  assert.equal((await submit(review)).status, 404);
  assert.equal((await publicReviews.GET(req('/api/reviews?productId=celeste-baguette-band'))).status, 404);
  assert.equal((await publicReviews.GET(req('/api/reviews'))).status, 400);
});

test('reviews: the 4th review from one IP in 30 min gets 429', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 4; i++) statuses.push((await submit({ ...review, name: `Buyer ${i}` })).status);
  assert.deepEqual(statuses, [201, 201, 201, 429]);
});

test('reviews: 12 reviews sent at the same moment are all kept (one record each, no lost update)', async () => {
  await Promise.all(Array.from({ length: 12 }, (_, i) => {
    ip = `192.0.2.${i + 1}`;
    return publicReviews.POST(req('/api/reviews', { body: { ...review, name: `Buyer ${i}` } }));
  }));
  const s = await signIn();
  assert.equal((await pendingList(s)).length, 12);
});

test('reviews admin: signed out 401, forged 401, no CSRF 403; store down 503', async () => {
  const s = await signIn();
  await submit(review);
  const [r] = await pendingList(s);
  assert.equal((await adminReviews.GET(req('/api/admin/reviews'))).status, 401);
  assert.equal((await adminReviews.GET(req('/api/admin/reviews', { cookie: `${s.cookie}Z` }))).status, 401);
  assert.equal((await adminReviewById.PATCH(req('x', { method: 'PATCH', body: { status: 'approved' }, cookie: s.cookie }), revParams(r.productId, r.reviewId))).status, 403);
  assert.equal((await adminReviewById.DELETE(req('x', { method: 'DELETE', cookie: s.cookie }), revParams(r.productId, r.reviewId))).status, 403);
  assert.equal((await adminReviewById.DELETE(req('x', { method: 'DELETE' }), revParams(r.productId, r.reviewId))).status, 401);
  assert.deepEqual((await readPublic('celeste-baguette-band')).reviews, []);
  fake.failCommands.add('HSETNX');
  assert.equal((await submit({ ...review, name: 'Later' })).status, 503);
});
