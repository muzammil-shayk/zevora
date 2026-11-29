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
const { restoreBag, bagView } = await import('./bag');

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
  assert.match(v.notice, /reload/i);
});

test('bag view, empty bag: nothing to check out, no notice', () => {
  const v = bagView([], stocked, true);
  assert.equal(v.canCheckout, false);
  assert.equal(v.notice, '');
});
