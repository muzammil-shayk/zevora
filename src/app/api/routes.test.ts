// Run: node --test src/app/api/routes.test.ts
// Local file store in a temp dir (VERCEL=1 + TMPDIR), no Redis env, no mail env: nothing leaves 127.0.0.1.
import { registerHooks } from 'node:module';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { OrderRecord } from '@/types/commerce';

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
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'RESEND_API_KEY'
];
for (const n of OUTSIDE_ENV) delete process.env[n];

const checkout = await import('./checkout/route');
const orders = await import('./orders/route');
const concierge = await import('./concierge/route');
const catalogRoute = await import('./catalog/route');
const { saveProduct, getProduct, findOrderById, listOrders } = await import('@/lib/store');
const { resetLocalRateLimits } = await import('@/lib/rateLimit');
const { FakeUpstash } = await import('../../test/fakeUpstash');

let tmpDir = '';
const savedTmp = process.env.TMPDIR;
const savedVercel = process.env.VERCEL;
const realError = console.error;
const dataDir = (): string => path.join(tmpDir, 'zevora-data');
let ipCounter = 0;
let ip = '';

before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zevora-routes-test-'));
  process.env.TMPDIR = tmpDir;
  process.env.VERCEL = '1';
  // The mailer logs "email skipped transport=unconfigured" per order; keep test output clean.
  console.error = (): void => {};
});

beforeEach(async () => {
  for (const n of OUTSIDE_ENV) delete process.env[n];
  await fs.rm(dataDir(), { recursive: true, force: true });
  resetLocalRateLimits();
  ipCounter += 1;
  ip = `203.0.113.${ipCounter}`;
});

after(async () => {
  console.error = realError;
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
  if (savedVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = savedVercel;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function post(url: string, body: unknown): Request {
  return new Request(`http://127.0.0.1${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body)
  });
}

const customer = {
  fullName: 'Amina Khan',
  email: 'amina@example.test',
  phone: '0300-1234567',
  address: 'House 1, Street 2, Gulberg',
  city: 'Lahore'
};

async function stockRing(id = 'celeste-baguette-band', changes: Record<string, unknown> = {}): Promise<void> {
  const seed = await getProduct(id);
  assert.ok(seed);
  await saveProduct({ ...seed, ringSize: 'US 7', price: 1999, ...changes });
}

function checkoutBody(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { items: [{ productId: 'celeste-baguette-band', size: 'US 7', qty: 2 }], customer, ...extra };
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

async function placeOrder(): Promise<OrderRecord> {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ paymentMethod: 'cod' })));
  assert.equal(res.status, 201);
  return (await json(res)).order as OrderRecord;
}

// --- Checkout: COD only -----------------------------------------------------------------------

for (const method of ['card', 'bank_transfer', 'stripe', 'COD ']) {
  test(`checkout with paymentMethod "${method}" is refused and saves nothing`, async () => {
    await stockRing();
    const res = await checkout.POST(post('/api/checkout', checkoutBody({ paymentMethod: method, cardSummary: { cardholderName: 'X', cardLast4: '4242', expiry: '12/30' } })));
    assert.equal(res.status, 400);
    assert.match(String((await json(res)).error), /Cash on Delivery/);
    assert.deepEqual(await listOrders(), []);
  });
}

test('COD checkout: 201, long ZEV id, pending COD, prices from the product store (not the seed)', async () => {
  const order = await placeOrder();

  assert.match(order.orderId, /^ZEV-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(order.status, 'confirmed');
  assert.equal(order.payment.method, 'cod');
  assert.equal(order.payment.status, 'pending_cod');
  assert.match(String(order.payment.instructions), /3–4 working days/);
  // 2 x 1999 = 3998 >= 3500 free-shipping threshold, so shipping 0.
  assert.deepEqual(
    [order.items[0]?.unitPrice, order.items[0]?.size, order.pricing.subtotal, order.pricing.shipping, order.pricing.total],
    [1999, 'US 7', 3998, 0, 3998]
  );
  assert.equal((await findOrderById(order.orderId))?.orderId, order.orderId);
});

test('checkout ignores a gift note: gift cards are no longer offered, so none is stored', async () => {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ giftNote: 'Happy birthday' })));
  assert.equal(res.status, 201);
  const order = (await json(res)).order as OrderRecord;
  assert.equal(order.giftNote, undefined);
  assert.equal((await findOrderById(order.orderId))?.giftNote, undefined);
});

test('COD checkout without paymentMethod is COD; promo ZEVORA10 takes 10% (399.8 -> 400)', async () => {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ promoCode: 'zevora10' })));
  assert.equal(res.status, 201);
  const order = (await json(res)).order as OrderRecord;
  assert.deepEqual([order.pricing.discount, order.pricing.total], [400, 3598]);
});

test('a ring with no ring size set yet cannot be ordered', async () => {
  const res = await checkout.POST(post('/api/checkout', checkoutBody()));
  assert.equal(res.status, 400);
  assert.match(String((await json(res)).error), /not available/);
  assert.deepEqual(await listOrders(), []);
});

test('a hidden ring cannot be ordered', async () => {
  await stockRing('celeste-baguette-band', { hidden: true });
  const res = await checkout.POST(post('/api/checkout', checkoutBody()));
  assert.equal(res.status, 400);
  assert.deepEqual(await listOrders(), []);
});

test('a size other than the ring\'s one size is refused', async () => {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', { ...checkoutBody(), items: [{ productId: 'celeste-baguette-band', size: 'US 9', qty: 1 }] }));
  assert.equal(res.status, 400);
  assert.match(String((await json(res)).error), /US 7/);
});

test('an unknown product is refused', async () => {
  const res = await checkout.POST(post('/api/checkout', { ...checkoutBody(), items: [{ productId: 'nope', size: 'US 7', qty: 1 }] }));
  assert.equal(res.status, 400);
});

test('checkout: the 6th order from one IP inside 10 minutes gets 429 with Retry-After', async () => {
  await stockRing();
  const statuses: number[] = [];
  let last: Response | null = null;
  for (let i = 0; i < 6; i++) {
    last = await checkout.POST(post('/api/checkout', checkoutBody()));
    statuses.push(last.status);
  }
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  assert.ok(Number(last?.headers.get('Retry-After')) > 0);
  assert.equal((await listOrders()).length, 5);
});

// --- Catalog for the storefront's bag and checkout (read only) ----------------------------------

test('GET /api/catalog: current shop catalog (hidden rings left out, sorted), not cached', async () => {
  await stockRing('celeste-baguette-band', { price: 2111 });
  await stockRing('aurelia-gold-buckle', { hidden: true });
  const res = await catalogRoute.GET();
  assert.equal(res.status, 200);
  assert.match(String(res.headers.get('Cache-Control')), /no-store/);
  const body = await json(res);
  assert.equal(body.degraded, false);
  const products = body.products as { id: string; price: number; featuredRank: number }[];
  assert.equal(products.find((p) => p.id === 'celeste-baguette-band')?.price, 2111);
  assert.equal(products.some((p) => p.id === 'aurelia-gold-buckle'), false);
  assert.deepEqual(products.map((p) => p.featuredRank), [...products.map((p) => p.featuredRank)].sort((a, b) => a - b));
});

test('GET /api/catalog with the product store down: 200, degraded, unsized stand-ins, nothing written', async () => {
  const fake = new FakeUpstash('t');
  process.env.KV_REST_API_URL = await fake.start();
  process.env.KV_REST_API_TOKEN = 't';
  fake.failCommands.add('HGETALL');
  try {
    const res = await catalogRoute.GET();
    assert.equal(res.status, 200);
    const body = await json(res);
    assert.equal(body.degraded, true);
    assert.ok((body.products as { ringSize: string }[]).every((p) => p.ringSize === ''));
    assert.deepEqual(fake.seen.map((r) => r.command[0]), ['HGETALL']);
  } finally {
    await fake.stop();
  }
});

// --- Checkout: the total the customer saw ------------------------------------------------------

test('checkout with expectedTotal equal to the server total places the order', async () => {
  await stockRing();
  // 2 x 1999 = 3998, free shipping, no promo.
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ expectedTotal: 3998 })));
  assert.equal(res.status, 201);
  assert.equal(((await json(res)).order as OrderRecord).pricing.total, 3998);
});

test('checkout with a stale expectedTotal: 409 with the new total, no order saved', async () => {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ expectedTotal: 3600 })));
  assert.equal(res.status, 409);
  const body = await json(res);
  assert.equal(body.ok, false);
  assert.equal(body.priceChanged, true);
  assert.equal(body.total, 3998);
  assert.match(String(body.error), /now Rs\. 3,998 \(was Rs\. 3,600\)/);
  assert.deepEqual(await listOrders(), []);
});

test('checkout with a non-number expectedTotal is refused (400), nothing saved', async () => {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ expectedTotal: '3998' })));
  assert.equal(res.status, 400);
  assert.deepEqual(await listOrders(), []);
});

test('the Stripe webhook route and card gateway are gone', async () => {
  await assert.rejects(fs.access(path.join(srcDir, 'app/api/webhooks/stripe/route.ts')));
  await assert.rejects(fs.access(path.join(srcDir, 'lib/payments/gateway.ts')));
});

// --- Order lookup: ref + phone ------------------------------------------------------------------

test('lookup with the ref and the order phone in another format finds the order', async () => {
  const placed = await placeOrder();
  const res = await orders.POST(post('/api/orders', { ref: placed.orderId.toLowerCase(), phone: '+92 300 1234567' }));
  assert.equal(res.status, 200);
  assert.equal(((await json(res)).order as OrderRecord).orderId, placed.orderId);
});

test('wrong phone and unknown ref give the same 404 answer', async () => {
  const placed = await placeOrder();
  const wrongPhone = await orders.POST(post('/api/orders', { ref: placed.orderId, phone: '03009999999' }));
  const unknownRef = await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000', phone: '03001234567' }));
  assert.equal(wrongPhone.status, 404);
  assert.equal(unknownRef.status, 404);
  assert.deepEqual(await json(wrongPhone), await json(unknownRef));
});

test('lookup needs both the ref and the phone', async () => {
  assert.equal((await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000' }))).status, 400);
  assert.equal((await orders.POST(post('/api/orders', { phone: '03001234567' }))).status, 400);
  assert.equal((await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000', phone: '12' }))).status, 400);
});

test('no GET lookup exists, so a phone never goes in a URL', () => {
  assert.equal('GET' in orders, false);
});

test('a legacy ZEV-2026-NNNN order is still trackable with its phone', async () => {
  await fs.mkdir(dataDir(), { recursive: true });
  const legacy = { ...(await placeOrder()), orderId: 'ZEV-2026-4821', customer: { ...customer, phone: '+923001234567' } };
  await fs.writeFile(path.join(dataDir(), 'orders.json'), JSON.stringify([legacy]));
  const res = await orders.POST(post('/api/orders', { ref: 'zev-2026-4821', phone: '0300 1234567' }));
  assert.equal(res.status, 200);
  assert.equal(((await json(res)).order as OrderRecord).orderId, 'ZEV-2026-4821');
});

test('two legacy orders with the same ZEV-2026 id: each phone gets its own order', async () => {
  await fs.mkdir(dataDir(), { recursive: true });
  const base = await placeOrder();
  const first = { ...base, orderId: 'ZEV-2026-1234', createdAt: '2026-11-20T10:00:00.000Z' };
  const second = { ...first, createdAt: '2026-11-21T10:00:00.000Z', customer: { ...customer, fullName: 'Sara Ali', phone: '0321 7654321' } };
  await fs.writeFile(path.join(dataDir(), 'orders.json'), JSON.stringify([first, second]));
  const res = await orders.POST(post('/api/orders', { ref: 'ZEV-2026-1234', phone: '03217654321' }));
  assert.equal(res.status, 200);
  assert.equal(((await json(res)).order as OrderRecord).customer.fullName, 'Sara Ali');
});

test('lookup: the 11th try from one IP inside 10 minutes gets 429', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    statuses.push((await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000', phone: '03001234567' }))).status);
  }
  assert.deepEqual(statuses, [...Array<number>(10).fill(404), 429]);
});

test('lookup: one phone number gets 10 tries in 10 minutes even across many IPs', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    ip = `198.51.100.${i + 1}`;
    statuses.push((await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000', phone: '+92 300 1234567' }))).status);
  }
  assert.deepEqual(statuses, [...Array<number>(10).fill(404), 429]);
  ip = '198.51.100.200';
  assert.equal((await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000', phone: '03119999999' }))).status, 404);
});

test('lookup when Redis reads fail answers 503, not "not found"', async () => {
  const fake = new FakeUpstash('t');
  process.env.KV_REST_API_URL = await fake.start();
  process.env.KV_REST_API_TOKEN = 't';
  fake.failCommands.add('GET');
  try {
    const res = await orders.POST(post('/api/orders', { ref: 'ZEV-0000-0000-0000', phone: '03001234567' }));
    assert.equal(res.status, 503);
  } finally {
    await fake.stop();
  }
});

// --- Concierge rate limit; newsletter route removed -------------------------------------------------------

test('concierge: 5 messages pass, the 6th from one IP gets 429', async () => {
  const body = { name: 'Amina', contact: '03001234567', topic: 'Gift', message: 'Hello' };
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await concierge.POST(post('/api/concierge', body))).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
});

test('newsletter: the route is gone (its section was removed, nothing calls it)', async () => {
  await assert.rejects(fs.access(path.join(srcDir, 'app/api/newsletter')));
});

// --- Field length limits -------------------------------------------------------------------------

const longEmail = `${'a'.repeat(160)}@example.test`;

test('checkout: an email over 160 characters is refused (not cut), nothing saved', async () => {
  await stockRing();
  const res = await checkout.POST(post('/api/checkout', checkoutBody({ customer: { ...customer, email: longEmail } })));
  assert.equal(res.status, 400);
  assert.deepEqual(await listOrders(), []);
});

const conciergeOk = { name: 'Amina', contact: '03001234567', topic: 'Gift', message: 'Hello' };
const conciergeLimits = { name: 120, contact: 160, topic: 120, message: 1000 } as const;
for (const [field, max] of Object.entries(conciergeLimits)) {
  test(`concierge: ${field} at ${max} characters passes, at ${max + 1} is refused`, async () => {
    assert.equal((await concierge.POST(post('/api/concierge', { ...conciergeOk, [field]: 'x'.repeat(max) }))).status, 201);
    const res = await concierge.POST(post('/api/concierge', { ...conciergeOk, [field]: 'x'.repeat(max + 1) }));
    assert.equal(res.status, 400);
  });
}

test('concierge: a body that is not JSON gets 400, not 500', async () => {
  const req = new Request('http://127.0.0.1/api/concierge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    body: '{not json'
  });
  assert.equal((await concierge.POST(req)).status, 400);
});

// --- Copy: no return/exchange policy exists yet ------------------------------------------------

test('no site or email copy promises returns, exchanges or refunds, or mixed sizes in the Vault', async () => {
  const dirs = ['data', 'components', 'lib/email', 'app'];
  const files: string[] = [];
  for (const d of dirs) {
    for (const name of await fs.readdir(path.join(srcDir, d), { recursive: true })) {
      if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts')) files.push(path.join(srcDir, d, name));
    }
  }
  const hits: string[] = [];
  for (const file of files) {
    const text = await fs.readFile(file, 'utf-8');
    for (const m of text.matchAll(/[^\n]*(exchang|refund|money[- ]back|return polic|returns? within|easy returns|mix ring sizes)[^\n]*/gi)) {
      hits.push(`${path.relative(srcDir, file)}: ${m[0].trim()}`);
    }
  }
  assert.deepEqual(hits, []);
});

test('checkout when the product store is down fails closed (500) and saves nothing', async () => {
  const fake = new FakeUpstash('t');
  process.env.KV_REST_API_URL = await fake.start();
  process.env.KV_REST_API_TOKEN = 't';
  fake.failCommands.add('HGETALL');
  try {
    const res = await checkout.POST(post('/api/checkout', checkoutBody()));
    assert.equal(res.status, 500);
    assert.equal(fake.seen.filter((r) => r.command[0] === 'SET').length, 0);
  } finally {
    await fake.stop();
  }
});
