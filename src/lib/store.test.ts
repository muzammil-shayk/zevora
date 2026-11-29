// Run: node --test src/lib/store.test.ts (Node 22.18+ strips types natively).
// Talks only to a fake Upstash REST server on 127.0.0.1: no real Redis, no network.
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
    const target = specifier.startsWith('@/')
      ? pathToFileURL(path.join(srcDir, specifier.slice(2))).href
      : specifier;
    try {
      return nextResolve(target, context);
    } catch {
      // `next/server` has no exports map, so ESM needs the `.js` file named.
      try {
        return nextResolve(`${target}.ts`, context);
      } catch {
        return nextResolve(`${target}.js`, context);
      }
    }
  }
});

const { FakeUpstash } = await import('../test/fakeUpstash');
const { SEED_PRODUCTS } = await import('@/data/catalog');
const SEED_IDS = SEED_PRODUCTS.map((p) => p.id);
const {
  saveOrder, findOrderById, findOrder, listOrders, updateOrderStatus, listProducts, getProduct, saveProduct, isOrderable,
  saveConciergeInquiry, saveNewsletterSubscriber, listShopProducts,
  createProduct, updateProduct, deleteProduct, updateOrderStatusAt
} = await import('./store');

const ENV_NAMES = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'KV_REST_API_URL',
  'KV_REST_API_TOKEN',
  'KV_REST_API_READ_ONLY_TOKEN'
] as const;

const upstash = new FakeUpstash('upstash-token-test');
const kv = new FakeUpstash('kv-token-test');
let upstashUrl = '';
let kvUrl = '';
let tmpDir = '';
const savedTmp = process.env.TMPDIR;
const savedVercel = process.env.VERCEL;

function order(orderId: string, createdAt = '2026-11-25T10:00:00.000Z'): OrderRecord {
  return {
    orderId,
    createdAt,
    status: 'confirmed',
    items: [
      {
        productId: 'ring-1',
        name: 'Test Ring',
        finishShort: 'Gold',
        size: 'US 7',
        qty: 1,
        unitPrice: 1650,
        lineTotal: 1650,
        image: '/ring.jpg'
      }
    ],
    pricing: { currency: 'PKR', subtotal: 1650, discount: 0, shipping: 250, total: 1900, promoApplied: null },
    customer: {
      fullName: 'Test Buyer',
      email: 'buyer@example.test',
      phone: '03001234567',
      address: '1 Test Street',
      city: 'Lahore'
    },
    giftNote: '',
    payment: { provider: 'zevora_cod', method: 'cod', status: 'pending_cod', transactionId: 'T-1' }
  };
}

function useKv(): void {
  process.env.KV_REST_API_URL = kvUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';
}

const dataDir = (): string => path.join(tmpDir, 'zevora-data');

before(async () => {
  upstashUrl = await upstash.start();
  kvUrl = await kv.start();
  // File fallback must never touch the repo's .data: VERCEL=1 sends it to os.tmpdir(), pointed at a temp dir.
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zevora-store-test-'));
  process.env.TMPDIR = tmpDir;
  process.env.VERCEL = '1';
});

beforeEach(async () => {
  for (const name of ENV_NAMES) delete process.env[name];
  upstash.reset();
  kv.reset();
  await fs.rm(dataDir(), { recursive: true, force: true });
});

after(async () => {
  await upstash.stop();
  await kv.stop();
  if (savedTmp === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = savedTmp;
  if (savedVercel === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = savedVercel;
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// --- Redis config selection ---------------------------------------------------------------

test('Vercel KV_REST_API_* names alone store the order in Redis and tracking finds it', async () => {
  process.env.KV_REST_API_URL = `${kvUrl}/`;
  process.env.KV_REST_API_TOKEN = '  kv-token-test  ';
  process.env.KV_REST_API_READ_ONLY_TOKEN = 'read-only-must-not-be-used';

  assert.equal(await saveOrder(order('ZEV-7K3M-9QX2-H4TB')), true);

  assert.ok(kv.values.has('zevora:order:ZEV-7K3M-9QX2-H4TB'));
  const found = await findOrderById('  zev 7k3m 9qx2 h4tb ');
  assert.equal(found?.orderId, 'ZEV-7K3M-9QX2-H4TB');
  assert.ok(kv.seen.every((r) => r.token === 'kv-token-test'));
});

test('UPSTASH_REDIS_REST_* pair wins when both name sets are set', async () => {
  process.env.UPSTASH_REDIS_REST_URL = upstashUrl;
  process.env.UPSTASH_REDIS_REST_TOKEN = 'upstash-token-test';
  useKv();

  await saveOrder(order('ZEV-0000-0000-2222'));

  assert.ok(upstash.values.has('zevora:order:ZEV-0000-0000-2222'));
  assert.equal(kv.seen.length, 0);
});

test('an incomplete UPSTASH pair falls through to the complete KV pair, never mixing them', async () => {
  process.env.UPSTASH_REDIS_REST_URL = upstashUrl;
  process.env.UPSTASH_REDIS_REST_TOKEN = '   ';
  useKv();

  await saveOrder(order('ZEV-0000-0000-3333'));

  assert.equal(upstash.seen.length, 0);
  assert.ok(kv.values.has('zevora:order:ZEV-0000-0000-3333'));
});

test('UPSTASH url with only a KV token is no Redis config (no mixed pair): local file', async () => {
  process.env.UPSTASH_REDIS_REST_URL = upstashUrl;
  process.env.KV_REST_API_TOKEN = 'kv-token-test';

  await saveOrder(order('ZEV-0000-0000-4444'));

  assert.equal(upstash.seen.length + kv.seen.length, 0);
  const file = await fs.readFile(path.join(dataDir(), 'orders', 'ZEV-0000-0000-4444.json'), 'utf-8');
  assert.match(file, /ZEV-0000-0000-4444/);
});

// --- One record per order (Redis) ---------------------------------------------------------

test('each order is its own Redis key holding the order JSON', async () => {
  useKv();
  await saveOrder(order('ZEV-0000-0000-1111'));

  const raw = kv.values.get('zevora:order:ZEV-0000-0000-1111');
  assert.equal(typeof raw, 'string');
  assert.equal((JSON.parse(String(raw)) as OrderRecord).orderId, 'ZEV-0000-0000-1111');
});

test('25 orders saved at the same moment are all kept (no lost update)', async () => {
  useKv();
  const ids = Array.from({ length: 25 }, (_, i) => `ZEV-0000-0000-${String(i).padStart(4, '0')}`);

  await Promise.all(ids.map((id) => saveOrder(order(id))));

  const listed = await listOrders();
  assert.deepEqual(listed.map((o) => o.orderId).sort(), [...ids].sort());
});

test('listOrders: a key SCAN returns twice is listed once; MGET asks for at most 100 keys at a time', async () => {
  useKv();
  for (let i = 0; i < 250; i++) await saveOrder(order(`ZEV-0000-0001-${String(i).padStart(4, '0')}`));
  kv.scanRepeats = true;
  kv.seen.length = 0;

  assert.equal((await listOrders()).length, 250);
  const mgets = kv.seen.filter((r) => r.command[0] === 'MGET').map((r) => r.command.length - 1);
  assert.ok(mgets.length >= 3 && mgets.every((n) => n <= 100), String(mgets));
});

test('saving an id that already exists returns false and keeps the first order', async () => {
  useKv();
  await saveOrder(order('ZEV-0000-0000-5555'));
  const first = kv.values.get('zevora:order:ZEV-0000-0000-5555');

  const second = { ...order('ZEV-0000-0000-5555'), giftNote: 'overwrite attempt' };
  assert.equal(await saveOrder(second), false);

  assert.equal(kv.values.get('zevora:order:ZEV-0000-0000-5555'), first);
});

test('unknown ref finds nothing', async () => {
  useKv();
  assert.equal(await findOrderById('ZEV-0000-0000-9999'), null);
});

// --- Legacy zevora:orders list ------------------------------------------------------------

test('legacy ZEV-2026-NNNN orders in the old zevora:orders list are found and listed, never rewritten', async () => {
  useKv();
  const legacyValue = JSON.stringify([order('ZEV-2026-4821', '2026-11-20T10:00:00.000Z'), order('ZEV-2026-1002', '2026-11-19T10:00:00.000Z')]);
  kv.values.set('zevora:orders', legacyValue);

  await saveOrder(order('ZEV-0000-0000-7777', '2026-11-26T10:00:00.000Z'));
  assert.equal((await findOrderById(' zev-2026-4821 '))?.orderId, 'ZEV-2026-4821');
  assert.deepEqual(
    (await listOrders()).map((o) => o.orderId),
    ['ZEV-0000-0000-7777', 'ZEV-2026-4821', 'ZEV-2026-1002']
  );
  await updateOrderStatus('ZEV-2026-4821', 'packed');

  assert.equal(kv.values.get('zevora:orders'), legacyValue);
  const legacyWrites = kv.seen.filter((r) => r.command[1] === 'zevora:orders' && r.command[0] !== 'GET');
  assert.deepEqual(legacyWrites, []);
});

// Two legacy orders that drew the same 4-digit id, different buyers.
function twins(): [OrderRecord, OrderRecord] {
  const a = order('ZEV-2026-1234', '2026-11-20T10:00:00.000Z');
  const b = order('ZEV-2026-1234', '2026-11-21T10:00:00.000Z');
  b.customer = { ...b.customer, fullName: 'Second Buyer', phone: '0321-7654321' };
  return [a, b];
}

test('duplicate legacy ids: lookup matches ref AND phone across every order with that ref', async () => {
  useKv();
  const [a, b] = twins();
  kv.values.set('zevora:orders', JSON.stringify([a, b]));

  assert.equal((await findOrder('ZEV-2026-1234', '+92 321 7654321'))?.customer.fullName, 'Second Buyer');
  assert.equal((await findOrder('ZEV-2026-1234', '03001234567'))?.customer.fullName, 'Test Buyer');
  assert.equal(await findOrder('ZEV-2026-1234', '03110000000'), null);
});

test('duplicate legacy ids: a status update is refused, writes nothing, and both orders stay listed', async () => {
  useKv();
  const [a, b] = twins();
  kv.values.set('zevora:orders', JSON.stringify([a, b]));

  await assert.rejects(updateOrderStatus('ZEV-2026-1234', 'packed'), /more than one order/i);

  assert.deepEqual([...kv.values.keys()], ['zevora:orders']);
  assert.deepEqual((await listOrders()).map((o) => [o.customer.fullName, o.status]), [
    ['Second Buyer', 'confirmed'],
    ['Test Buyer', 'confirmed']
  ]);
});

test('a per-order record shadows only its own legacy copy, never another order with the same id', async () => {
  useKv();
  const [a, b] = twins();
  kv.values.set('zevora:orders', JSON.stringify([a, b]));
  kv.values.set('zevora:order:ZEV-2026-1234', JSON.stringify({ ...a, status: 'packed' }));

  assert.deepEqual((await listOrders()).map((o) => [o.customer.fullName, o.status]), [
    ['Second Buyer', 'confirmed'],
    ['Test Buyer', 'packed']
  ]);
  assert.equal((await findOrder('ZEV-2026-1234', '03217654321'))?.customer.fullName, 'Second Buyer');
  assert.equal((await findOrder('ZEV-2026-1234', '03001234567'))?.status, 'packed');
});

// --- Status updates (phase 2 admin will call these) ---------------------------------------

test('updateOrderStatus changes a new order and lookups see the new status', async () => {
  useKv();
  await saveOrder(order('ZEV-0000-0000-8888'));

  const updated = await updateOrderStatus('ZEV-0000-0000-8888', 'shipped');

  assert.equal(updated?.status, 'shipped');
  assert.equal((await findOrderById('ZEV-0000-0000-8888'))?.status, 'shipped');
});

test('updateOrderStatus on a legacy order writes its own record; lists show it once with the new status', async () => {
  useKv();
  kv.values.set('zevora:orders', JSON.stringify([order('ZEV-2026-4821')]));

  await updateOrderStatus('ZEV-2026-4821', 'inspecting');

  assert.equal((await findOrderById('ZEV-2026-4821'))?.status, 'inspecting');
  const listed = await listOrders();
  assert.deepEqual(listed.map((o) => [o.orderId, o.status]), [['ZEV-2026-4821', 'inspecting']]);
});

test('updateOrderStatus on an unknown order returns null and writes nothing', async () => {
  useKv();
  assert.equal(await updateOrderStatus('ZEV-0000-0000-0404', 'packed'), null);
  assert.equal(kv.values.size, 0);
});

// --- Fail closed ----------------------------------------------------------------------------

test('a failed Redis read rejects the lookup (never "not found", never the local file)', async () => {
  useKv();
  await saveOrder(order('ZEV-0000-0000-6001'));
  kv.failCommands.add('GET');

  await assert.rejects(findOrderById('ZEV-0000-0000-6001'), /try again/);
});

test('a Redis call that hangs is cut off after about 3 s and rejects', async () => {
  useKv();
  kv.delayMs = 5000;
  const started = Date.now();
  await assert.rejects(findOrderById('ZEV-0000-0000-6002'), /try again/);
  const took = Date.now() - started;
  assert.ok(took >= 2900 && took < 4500, String(took));
});

test('a failed Redis write rejects the save and never falls back to the local file', async () => {
  useKv();
  kv.failCommands.add('SET');

  await assert.rejects(saveOrder(order('ZEV-0000-0000-6002')), /Unable to save right now/);

  assert.equal(kv.values.size, 0);
  await assert.rejects(fs.access(path.join(dataDir(), 'orders')));
});

test('a failed Redis SCAN rejects the order list', async () => {
  useKv();
  kv.failCommands.add('SCAN');
  await assert.rejects(listOrders());
});

// --- Local file store (no Redis) ------------------------------------------------------------

test('no Redis: orders are one file each, found, listed newest first, legacy orders.json read', async () => {
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(path.join(dataDir(), 'orders.json'), JSON.stringify([order('ZEV-2026-1234', '2026-11-01T00:00:00.000Z')]));

  assert.equal(await saveOrder(order('ZEV-0000-0000-7001', '2026-11-27T00:00:00.000Z')), true);
  assert.equal(await saveOrder(order('ZEV-0000-0000-7001')), false);

  assert.equal(upstash.seen.length + kv.seen.length, 0);
  assert.equal((await findOrderById('zev-0000-0000-7001'))?.orderId, 'ZEV-0000-0000-7001');
  assert.equal((await findOrderById('ZEV-2026-1234'))?.orderId, 'ZEV-2026-1234');
  assert.deepEqual((await listOrders()).map((o) => o.orderId), ['ZEV-0000-0000-7001', 'ZEV-2026-1234']);
  assert.equal((await updateOrderStatus('ZEV-2026-1234', 'delivered'))?.status, 'delivered');
  assert.equal((await findOrderById('ZEV-2026-1234'))?.status, 'delivered');
});

// --- Products -------------------------------------------------------------------------------

test('with nothing stored, products are the 9 seeded catalog rings: one empty ringSize, not hidden, no fake ratings', async () => {
  useKv();
  const products = await listProducts();

  assert.equal(products.length, 9);
  assert.equal(products[0]?.id, 'noir-bypass-cuff');
  for (const p of products) {
    assert.equal(p.ringSize, '');
    assert.equal(p.hidden, false);
    assert.ok(p.price > 0 && p.images.length > 0 && p.description.length > 0);
    assert.ok(!('rating' in p) && !('reviews' in p) && !('sizes' in p), p.id);
  }
  assert.equal(kv.values.size, 0, 'listing must not write a seed');
});

test('a saved product overrides its seed (Redis hash) and the others stay seeded', async () => {
  useKv();
  const seed = await getProduct('celeste-baguette-band');
  assert.ok(seed);
  await saveProduct({ ...seed, ringSize: 'US 7', price: 1999 });

  const again = await getProduct('celeste-baguette-band');
  assert.equal(again?.ringSize, 'US 7');
  assert.equal(again?.price, 1999);
  assert.ok(kv.values.has('zevora:products'));
  const all = await listProducts();
  assert.equal(all.length, 9);
  assert.equal(all.find((p) => p.id === 'noir-bypass-cuff')?.ringSize, '');
});

test('no Redis: a saved product goes to the local file store', async () => {
  const seed = await getProduct('noir-bypass-cuff');
  assert.ok(seed);
  await saveProduct({ ...seed, ringSize: 'US 6' });

  assert.equal((await getProduct('noir-bypass-cuff'))?.ringSize, 'US 6');
  await fs.access(path.join(dataDir(), 'products', 'noir-bypass-cuff.json'));
});

test('unknown product id is null; a failed Redis product read rejects', async () => {
  useKv();
  assert.equal(await getProduct('nope'), null);
  kv.failCommands.add('HGETALL');
  await assert.rejects(listProducts());
});

test('isOrderable: needs a ring size and not hidden', async () => {
  const seed = await getProduct('noir-bypass-cuff');
  assert.ok(seed);
  assert.equal(isOrderable(seed), false);
  assert.equal(isOrderable({ ...seed, ringSize: '  ' }), false);
  assert.equal(isOrderable({ ...seed, ringSize: 'US 7' }), true);
  assert.equal(isOrderable({ ...seed, ringSize: 'US 7', hidden: true }), false);
});

// --- Inquiries and subscribers: one atomic write per record -----------------------------------

function inquiry(n: number): { inquiryId: string; name: string; contact: string; topic: string; message: string; createdAt: string } {
  return { inquiryId: `INQ-${1000 + n}`, name: `Buyer ${n}`, contact: '03001234567', topic: 'Gift', message: 'Hi', createdAt: '2026-11-29T10:00:00.000Z' };
}

test('20 inquiries sent at the same moment are all kept; the legacy list is never written', async () => {
  useKv();
  const legacy = JSON.stringify([inquiry(0)]);
  kv.values.set('zevora:inquiries', legacy);

  await Promise.all(Array.from({ length: 20 }, (_, i) => saveConciergeInquiry(inquiry(i + 1))));

  assert.equal(kv.list('zevora:inquiry-log').length, 20);
  assert.equal(kv.values.get('zevora:inquiries'), legacy);
});

test('20 different emails subscribing at the same moment are all kept', async () => {
  useKv();
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => saveNewsletterSubscriber(`b${i}@example.test`)));

  assert.equal(results.filter((r) => !r.alreadySubscribed).length, 20);
  assert.equal((kv.values.get('zevora:newsletter') as Map<string, string>).size, 20);
});

test('one email sent 5 times at once is subscribed once', async () => {
  useKv();
  const results = await Promise.all(Array.from({ length: 5 }, () => saveNewsletterSubscriber(' Same@Example.test ')));
  assert.equal(results.filter((r) => !r.alreadySubscribed).length, 1);
});

test('an email in the legacy subscriber list counts as subscribed; the legacy list is read only', async () => {
  useKv();
  const legacy = JSON.stringify([{ email: 'old@example.test', subscribedAt: '2026-11-01T00:00:00.000Z' }]);
  kv.values.set('zevora:subscribers', legacy);

  assert.equal((await saveNewsletterSubscriber('OLD@example.test')).alreadySubscribed, true);
  assert.equal((await saveNewsletterSubscriber('new@example.test')).alreadySubscribed, false);
  assert.equal(kv.values.get('zevora:subscribers'), legacy);
});

test('a failed Redis write rejects inquiry and subscriber saves (no file fallback)', async () => {
  useKv();
  kv.failCommands.add('LPUSH');
  kv.failCommands.add('HSETNX');
  await assert.rejects(saveConciergeInquiry(inquiry(1)), /try again/);
  await assert.rejects(saveNewsletterSubscriber('x@example.test'), /try again/);
  await assert.rejects(fs.access(dataDir()));
});

test('no Redis: inquiries and subscribers are one file each, all kept under concurrency', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => saveConciergeInquiry(inquiry(i))));
  const subs = await Promise.all(Array.from({ length: 10 }, (_, i) => saveNewsletterSubscriber(i < 5 ? 'dup@example.test' : `f${i}@example.test`)));

  assert.equal((await fs.readdir(path.join(dataDir(), 'inquiries'))).length, 10);
  assert.equal((await fs.readdir(path.join(dataDir(), 'subscribers'))).length, 6);
  assert.equal(subs.filter((r) => !r.alreadySubscribed).length, 6);
});

test('no Redis: the longest allowed email (160 characters) subscribes', async () => {
  const email = `${'a'.repeat(147)}@example.test`;
  assert.equal(email.length, 160);
  assert.equal((await saveNewsletterSubscriber(email)).alreadySubscribed, false);
  assert.equal((await saveNewsletterSubscriber(email)).alreadySubscribed, true);
});

test('shop products: Redis down gives the 9 seed rings, none orderable, and never throws', async () => {
  useKv();
  await saveProduct({ ...(await getProduct('celeste-baguette-band'))!, ringSize: 'US 7' });
  kv.failCommands.add('HGETALL');
  const realError = console.error;
  console.error = (): void => {};
  try {
    const { products: shown, degraded } = await listShopProducts();
    assert.equal(degraded, true, 'the storefront is told the catalog is degraded');
    assert.equal(shown.length, 9);
    assert.equal(shown.filter(isOrderable).length, 0);
  } finally {
    console.error = realError;
  }
  await assert.rejects(listProducts(), 'checkout path still fails closed');
});

test('shop products: Redis up gives the stored products, hidden ones left out', async () => {
  useKv();
  const seed = (await getProduct('celeste-baguette-band'))!;
  await saveProduct({ ...seed, ringSize: 'US 7' });
  await saveProduct({ ...(await getProduct(SEED_IDS.find((id) => id !== seed.id) ?? ''))!, hidden: true });
  const { products: shown, degraded } = await listShopProducts();
  assert.equal(degraded, false);
  assert.equal(shown.length, 8);
  assert.equal(shown.find((p) => p.id === seed.id)?.ringSize, 'US 7');
});

// --- Phase 2: admin product writes ----------------------------------------------------------

function fields(name = 'Lumen Solitaire') {
  return {
    name, subtitle: '', category: 'gold' as const, categoryLabel: 'Gold-Tone Steel', finish: 'gold-steel' as const,
    finishLabel: 'Gold-Color Stainless Steel', finishShort: 'Gold-Color Steel', stoneSpec: '', price: 2450, badge: '',
    ringSize: 'US 7', hidden: false, images: ['/images/a.jpg'], imageLabels: [''], description: '', highlights: []
  };
}

test('createProduct: server id from the name plus a random part, ranked after the catalog, listed and orderable', async () => {
  useKv();
  const made = await createProduct(fields());
  assert.match(made.id, /^lumen-solitaire-[0-9a-f]{6}$/);
  assert.equal(made.featuredRank, 10);
  assert.equal((await getProduct(made.id))?.name, 'Lumen Solitaire');
  assert.equal((await listProducts()).length, 10);
  assert.equal(isOrderable(made), true);
  const second = await createProduct(fields());
  assert.notEqual(second.id, made.id);
  assert.equal(second.featuredRank, 11);
});

test('createProduct writes with HSETNX, never over an existing record', async () => {
  useKv();
  await createProduct(fields());
  assert.ok(kv.seen.some((r) => r.command[0] === 'HSETNX' && r.command[1] === 'zevora:products'));
  assert.equal(kv.seen.some((r) => r.command[0] === 'HSET'), false);
});

test('updateProduct merges the patch over the stored or seeded product and keeps the id', async () => {
  useKv();
  const updated = await updateProduct('noir-bypass-cuff', { ringSize: 'US 8', price: 2300 });
  assert.equal(updated?.id, 'noir-bypass-cuff');
  assert.equal(updated?.ringSize, 'US 8');
  assert.equal(updated?.name, 'Noir Architectural Bypass Cuff');
  assert.equal((await getProduct('noir-bypass-cuff'))?.price, 2300);
  assert.equal(await updateProduct('no-such-ring', { price: 5 }), null);
});

test('deleting a seed ring keeps it gone: not listed, not in the shop, cannot be edited or re-deleted', async () => {
  useKv();
  assert.equal(await deleteProduct('noir-bypass-cuff'), true);
  assert.equal(await getProduct('noir-bypass-cuff'), null);
  assert.equal((await listProducts()).some((p) => p.id === 'noir-bypass-cuff'), false);
  assert.equal((await listShopProducts()).products.some((p) => p.id === 'noir-bypass-cuff'), false);
  assert.equal(await updateProduct('noir-bypass-cuff', { hidden: false }), null);
  assert.equal(await deleteProduct('noir-bypass-cuff'), false);
  assert.equal((await listProducts()).length, 8);
});

test('deleting a product leaves past orders untouched (orders keep their own copy of name, price, image)', async () => {
  useKv();
  const made = await createProduct(fields());
  const o = order('ZEV-0000-0000-5151');
  o.items[0] = { ...o.items[0], productId: made.id, name: made.name };
  await saveOrder(o);
  await deleteProduct(made.id);
  assert.deepEqual((await findOrderById('ZEV-0000-0000-5151'))?.items, o.items);
});

test('no Redis: create, update and delete work on the local file store', async () => {
  const made = await createProduct(fields());
  assert.equal((await updateProduct(made.id, { badge: 'New' }))?.badge, 'New');
  assert.equal(await deleteProduct('celeste-baguette-band'), true);
  const ids = (await listProducts()).map((p) => p.id);
  assert.equal(ids.includes(made.id), true);
  assert.equal(ids.includes('celeste-baguette-band'), false);
});

test('a failed Redis write rejects create, update and delete', async () => {
  useKv();
  kv.failCommands.add('HSETNX');
  kv.failCommands.add('HSET');
  await assert.rejects(createProduct(fields()));
  await assert.rejects(updateProduct('noir-bypass-cuff', { price: 5 }));
  await assert.rejects(deleteProduct('noir-bypass-cuff'));
});

// --- Phase 2: status update by order id + createdAt -----------------------------------------

test('duplicate legacy ids: each twin can be updated by its createdAt, neither update is lost', async () => {
  useKv();
  const [a, b] = twins();
  kv.values.set('zevora:orders', JSON.stringify([a, b]));

  assert.equal((await updateOrderStatusAt('ZEV-2026-1234', a.createdAt, 'packed'))?.customer.fullName, 'Test Buyer');
  assert.equal((await updateOrderStatusAt('ZEV-2026-1234', b.createdAt, 'shipped'))?.customer.fullName, 'Second Buyer');
  assert.equal((await updateOrderStatusAt('ZEV-2026-1234', a.createdAt, 'delivered'))?.status, 'delivered');

  assert.deepEqual((await listOrders()).map((o) => [o.customer.fullName, o.status]), [
    ['Second Buyer', 'shipped'],
    ['Test Buyer', 'delivered']
  ]);
  assert.equal((await findOrder('ZEV-2026-1234', '03217654321'))?.status, 'shipped');
  assert.equal((await findOrder('ZEV-2026-1234', '03001234567'))?.status, 'delivered');
  assert.equal(kv.values.get('zevora:orders'), JSON.stringify([a, b]), 'legacy list never rewritten');
});

test('updateOrderStatusAt: a wrong createdAt or unknown id returns null and writes nothing', async () => {
  useKv();
  await saveOrder(order('ZEV-0000-0000-8888', '2026-11-25T10:00:00.000Z'));
  const before = kv.values.get('zevora:order:ZEV-0000-0000-8888');
  assert.equal(await updateOrderStatusAt('ZEV-0000-0000-8888', '2026-11-25T10:00:00.001Z', 'packed'), null);
  assert.equal(await updateOrderStatusAt('ZEV-0000-0000-0404', '2026-11-25T10:00:00.000Z', 'packed'), null);
  assert.equal(kv.values.get('zevora:order:ZEV-0000-0000-8888'), before);
});

test('updateOrderStatusAt on a new order, including cancelled', async () => {
  useKv();
  await saveOrder(order('ZEV-0000-0000-8888', '2026-11-25T10:00:00.000Z'));
  assert.equal((await updateOrderStatusAt('ZEV-0000-0000-8888', '2026-11-25T10:00:00.000Z', 'cancelled'))?.status, 'cancelled');
  assert.equal((await findOrderById('ZEV-0000-0000-8888'))?.status, 'cancelled');
});

test('no Redis: duplicate legacy twins update separately on the file store too', async () => {
  const [a, b] = twins();
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(path.join(dataDir(), 'orders.json'), JSON.stringify([a, b]));
  await updateOrderStatusAt('ZEV-2026-1234', a.createdAt, 'packed');
  await updateOrderStatusAt('ZEV-2026-1234', b.createdAt, 'shipped');
  assert.deepEqual((await listOrders()).map((o) => [o.customer.fullName, o.status]), [
    ['Second Buyer', 'shipped'],
    ['Test Buyer', 'packed']
  ]);
  assert.equal((await findOrder('ZEV-2026-1234', '03001234567'))?.status, 'packed');
});
