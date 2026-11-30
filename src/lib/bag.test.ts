// Run: node --test src/lib/bag.test.ts (Node 22.18+ strips types natively).
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const srcDir = path.resolve(process.cwd(), 'src');

registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith('@/')
      ? pathToFileURL(path.join(srcDir, specifier.slice(2))).href
      : specifier;
    try {
      return nextResolve(target, context);
    } catch {
      return nextResolve(`${target}.ts`, context);
    }
  }
});

const { SEED_PRODUCTS } = await import('@/data/catalog');
const { restoreBag, bagView, bagTotals } = await import('./bag');

const [ringA, ringB] = SEED_PRODUCTS;
const stocked = [
  { ...ringA, ringSize: 'US 7' },
  { ...ringB, ringSize: 'US 6' }
];
const saved = [
  { productId: ringA.id, size: 'US 7', qty: 2 },
  { productId: ringB.id, size: 'US 6', qty: 1 }
];

test('catalog read normally: every line still orderable in its size is kept', () => {
  assert.deepEqual(restoreBag(saved, stocked, false), saved);
});

test('catalog read normally: unknown, unsized, hidden and wrong-size lines are dropped', () => {
  const bag = [
    ...saved,
    { productId: 'no-such-ring', size: 'US 7', qty: 1 },
    { productId: ringA.id, size: 'US 9', qty: 1 }
  ];
  const products = [{ ...ringA, ringSize: 'US 7' }, { ...ringB, ringSize: 'US 6', hidden: true }];
  assert.deepEqual(restoreBag(bag, products, false), [saved[0]]);
  assert.deepEqual(restoreBag(saved, [{ ...ringA, ringSize: '' }, stocked[1]], false), [saved[1]]);
});

test('catalog degraded (store outage): the saved bag is kept whole, nothing pruned', () => {
  const outage = SEED_PRODUCTS.map((p) => ({ ...p, ringSize: '' }));
  assert.deepEqual(restoreBag(saved, outage, true), saved);
});

// --- What the bag shows ---------------------------------------------------------------------

test('bag view, catalog normal: prices and subtotal from the store, checkout allowed', () => {
  const v = bagView(saved, [{ ...ringA, ringSize: 'US 7', price: 2000 }, { ...ringB, ringSize: 'US 6', price: 1500 }], false);
  assert.deepEqual(v.lines.map((l) => [l.index, l.product?.id, l.lineTotal]), [[0, ringA.id, 4000], [1, ringB.id, 1500]]);
  assert.equal(v.subtotal, 5500);
  assert.equal(v.totalItems, 3);
  assert.equal(v.canCheckout, true);
  assert.equal(v.notice, '');
});

test('bag view, catalog degraded: every saved line shown (even unknown ids), no stand-in prices, no checkout', () => {
  const outage = SEED_PRODUCTS.map((p) => ({ ...p, ringSize: '' }));
  const bag = [...saved, { productId: 'admin-made-ring-1a2b3c', size: 'US 8', qty: 1 }];
  const v = bagView(bag, outage, true);
  assert.deepEqual(v.lines.map((l) => [l.index, l.product?.id ?? null, l.lineTotal]), [[0, ringA.id, null], [1, ringB.id, null], [2, null, null]]);
  assert.equal(v.subtotal, null);
  assert.equal(v.totalItems, 4);
  assert.equal(v.canCheckout, false);
  assert.match(v.notice, /Prices are not loading/);
  // Opening the bag fetches the catalog again, so the notice points there, not at a page reload.
  assert.doesNotMatch(v.notice, /reload/i);
  assert.deepEqual(v.lines.map((l) => l.unavailable), [false, false, false]);
});

// --- Lines that can no longer be ordered (catalog read normally) ------------------------------

const UNAVAILABLE = /no longer available.*remove/i;

for (const [label, products] of [
  ['ring missing (hidden in admin, so not in the shop catalog)', [stocked[0]]],
  ['ring shown but hidden', [stocked[0], { ...ringB, ringSize: 'US 6', hidden: true }]],
  ['ring size cleared', [stocked[0], { ...ringB, ringSize: '' }]],
  ['ring size changed', [stocked[0], { ...ringB, ringSize: 'US 8' }]]
] as const) {
  test(`bag view, catalog normal, ${label}: that line is unavailable, no checkout, no "prices not loading"`, () => {
    const v = bagView(saved, [...products], false);
    assert.deepEqual(v.lines.map((l) => [l.unavailable, l.lineTotal]), [[false, ringA.price * 2], [true, null]]);
    assert.equal(v.canCheckout, false);
    assert.equal(v.subtotal, null);
    assert.match(v.notice, UNAVAILABLE);
    assert.doesNotMatch(v.notice, /Prices are not loading/);
  });
}

// --- Totals the bag and checkout show -----------------------------------------------------------

test('bag totals: subtotal, promo, free shipping over the threshold, same rule as the server', () => {
  const v = bagView(saved, [{ ...ringA, ringSize: 'US 7', price: 2000 }, { ...ringB, ringSize: 'US 6', price: 1500 }], false);
  assert.deepEqual(bagTotals(v, true), { subtotal: 5500, discount: 550, shipping: 0, total: 4950 });
  const small = bagView([{ productId: ringA.id, size: 'US 7', qty: 1 }], [{ ...ringA, ringSize: 'US 7', price: 2000 }], false);
  assert.deepEqual(bagTotals(small, false), { subtotal: 2000, discount: 0, shipping: 250, total: 2250 });
});

test('bag totals: none while checkout cannot confirm (outage or unavailable line), never Rs. 0', () => {
  const outage = SEED_PRODUCTS.map((p) => ({ ...p, ringSize: '' }));
  assert.equal(bagTotals(bagView(saved, outage, true), false), null);
  assert.equal(bagTotals(bagView(saved, [stocked[0]], false), false), null);
});

test('bag totals: none for an empty bag (no delivery bar, no Rs. 0 total)', () => {
  assert.equal(bagTotals(bagView([], stocked, false), false), null);
});

test('bag view, empty bag: nothing to check out, no notice', () => {
  const v = bagView([], stocked, true);
  assert.equal(v.canCheckout, false);
  assert.equal(v.notice, '');
});
