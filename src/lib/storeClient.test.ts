// Run: node --test src/lib/storeClient.test.ts (Node 22.18+ strips types natively).
import { registerHooks } from 'node:module';
import { test } from 'node:test';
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
      return nextResolve(`${target}.ts`, context);
    }
  }
});

const { SEED_PRODUCTS } = await import('@/data/catalog');
const { fetchCatalog, postCheckout } = await import('./storeClient');

type FetchFn = typeof fetch;
const reply = (status: number, body: unknown): FetchFn => async () => new Response(JSON.stringify(body), { status });
const offline: FetchFn = async () => {
  throw new TypeError('Failed to fetch');
};

// --- Catalog refresh: keeps the last data on any failure (caller gets null) ---------------------

test('fetchCatalog: a good answer gives the products and the outage flag', async () => {
  const seen: string[] = [];
  const fetchImpl: FetchFn = async (input, init) => {
    seen.push(`${String(input)} ${init?.cache ?? ''}`);
    return new Response(JSON.stringify({ ok: true, products: SEED_PRODUCTS, degraded: false }), { status: 200 });
  };
  assert.deepEqual(await fetchCatalog(fetchImpl), { products: SEED_PRODUCTS, degraded: false });
  assert.deepEqual(seen, ['/api/catalog no-store']);
});

test('fetchCatalog: offline, a server error or a malformed answer gives null', async () => {
  assert.equal(await fetchCatalog(offline), null);
  // A catalog-shaped body on an error status is still a failure.
  assert.equal(await fetchCatalog(reply(500, { ok: true, products: SEED_PRODUCTS, degraded: false })), null);
  assert.equal(await fetchCatalog(reply(200, { ok: true, products: 'nope', degraded: false })), null);
  assert.equal(await fetchCatalog(reply(200, { ok: true, products: [{ id: 'x' }], degraded: false })), null);
  assert.equal(await fetchCatalog(reply(200, { ok: true, products: SEED_PRODUCTS })), null);
  assert.equal(await fetchCatalog(async () => new Response('<html>', { status: 200 })), null);
});

// --- Checkout submit ------------------------------------------------------------------------------

const payload = {
  items: [{ productId: 'a', size: 'US 7', qty: 1 }],
  customer: { fullName: 'A', email: 'a@b.test', phone: '03001234567', city: 'Lahore', address: 'x' },
  paymentMethod: 'cod' as const,
  expectedTotal: 2250
};

test('postCheckout sends the expectedTotal and passes a 409 price change through', async () => {
  let sent: unknown = null;
  const fetchImpl: FetchFn = async (_input, init) => {
    sent = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ ok: false, priceChanged: true, total: 2500, error: 'Prices changed' }), { status: 409 });
  };
  const res = await postCheckout(payload, fetchImpl);
  assert.deepEqual(sent, payload);
  assert.deepEqual(res, { ok: false, priceChanged: true, total: 2500, error: 'Prices changed' });
});

test('postCheckout offline or with a non-JSON answer gives the network error, never throws', async () => {
  for (const f of [offline, async () => new Response('<html>', { status: 502 })] as FetchFn[]) {
    const res = await postCheckout(payload, f);
    assert.equal(res.ok, false);
    assert.match(res.ok ? '' : res.error, /Network error/);
  }
});
