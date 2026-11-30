// Run: node --test src/lib/adminUi.test.ts (Node 22.18+ strips types natively).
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

const { safeNext, parsePrice, retryAfterText, emptyDraft, draftFromProduct, draftToInput, withCategory, withFinish, moveItem, pictureProblem, fitWithin, downscaleSteps, encodeTypeFor, warnIfUnsaved, hasUnsavedWork, discardUnsavedWork, pickStatus, livePicks, shownOrders } =
  await import('./adminUi');
const { SEED_PRODUCTS } = await import('@/data/catalog');

test('safeNext keeps admin paths and refuses everything else', () => {
  assert.equal(safeNext('/admin'), '/admin');
  assert.equal(safeNext('/admin/products?x=1'), '/admin/products?x=1');
  assert.equal(safeNext('/admin#orders'), '/admin#orders');
  for (const bad of ['', null, '//evil.com', '/administrator', 'https://evil.com/admin', '/admin\\@evil.com', '/', '/admin/login', '/admin/login?next=/admin']) {
    assert.equal(safeNext(bad), '/admin', String(bad));
  }
});

test('parsePrice accepts whole rupees only', () => {
  assert.equal(parsePrice('2,450'), 2450);
  assert.equal(parsePrice(' Rs. 2450 '), 2450);
  assert.equal(parsePrice('1000000'), 1_000_000);
  for (const bad of ['', '0', '12.5', '1000001', 'abc', '-5']) assert.equal(parsePrice(bad), null, bad);
});

test('retryAfterText rounds up to minutes', () => {
  assert.match(retryAfterText('61'), /2 minutes/);
  assert.match(retryAfterText('30'), /1 minute and/);
  assert.match(retryAfterText(null), /few minutes/);
});

test('draftToInput checks name, price and pictures, and fills default labels', () => {
  const d = emptyDraft();
  assert.equal(draftToInput(d).ok, false);
  const filled = { ...d, name: 'Halo', price: '2,450', pictures: [{ key: 'a', url: '/images/x.jpg', label: ' Front ' }], category: 'Architectural', finish: 'Silver-Tone Steel', categoryLabel: ' ', highlights: 'One\n\n Two ' };
  const out = draftToInput(filled);
  assert.ok(out.ok);
  if (out.ok) {
    assert.equal(out.value.price, 2450);
    assert.equal(out.value.categoryLabel, 'Architectural Rings');
    assert.deepEqual(out.value.highlights, ['One', 'Two']);
    assert.deepEqual(out.value.images, [{ url: '/images/x.jpg', label: 'Front' }]);
  }
  const noPrice = draftToInput({ ...filled, price: '12.5' });
  assert.ok(!noPrice.ok && noPrice.field === 'price');
});

test('category and finish labels follow unless typed by hand', () => {
  const d = withCategory(emptyDraft(), 'noir');
  assert.equal(d.categoryLabel, 'Noir Crystal');
  const custom = withCategory({ ...d, categoryLabel: 'My label' }, 'gold');
  assert.equal(custom.categoryLabel, 'My label');
  const f = withFinish(emptyDraft(), 'gold-steel');
  assert.equal(f.finishShort, 'Gold-Color Steel');
});

test('collection and finish are typed: labels follow the typing, a hand-typed label stays, bad text is caught', () => {
  let d = emptyDraft();
  for (const step of ['B', 'Br', 'Bridal Sets']) d = withCategory(d, step);
  assert.equal(d.categoryLabel, 'Bridal Sets');
  for (const step of ['R', 'Rose Gold']) d = withFinish(d, step);
  assert.equal(d.finishShort, 'Rose Gold');
  assert.equal(d.finishLabel, 'Rose Gold');
  d = withFinish(d, 'Gold-Color Steel');
  assert.equal(d.finishLabel, 'Gold-Color Stainless Steel');
  const ready = { ...d, name: 'Halo', price: '2450', pictures: [{ key: 'a', url: '/images/x.jpg', label: '' }] };
  const out = draftToInput(ready);
  assert.ok(out.ok);
  if (out.ok) assert.equal(out.value.category, 'Bridal Sets');
  const noCollection = draftToInput({ ...ready, category: '  ' });
  assert.ok(!noCollection.ok && noCollection.field === 'category');
  const badFinish = draftToInput({ ...ready, finish: '<i>x</i>' });
  assert.ok(!badFinish.ok && badFinish.field === 'finish');
});

test('editing a seed ring shows names, keeps a custom shop label (3-Ring Vault)', () => {
  const vault = SEED_PRODUCTS.find((p) => p.categoryLabel === 'Curated Sets');
  assert.ok(vault);
  const d = draftFromProduct(vault);
  assert.equal(d.category, 'Noir Crystal');
  assert.equal(d.finish, 'Two-Tone Steel');
  assert.equal(withCategory(d, 'Noir Crystal').categoryLabel, 'Curated Sets');
  const out = draftToInput(d);
  assert.ok(out.ok);
  if (out.ok) assert.equal(out.value.categoryLabel, 'Curated Sets');
});

test('moveItem and pictureProblem', () => {
  assert.deepEqual(moveItem([1, 2, 3], 0, 1), [2, 1, 3]);
  assert.deepEqual(moveItem([1, 2, 3], 2, 3), [1, 2, 3]);
  assert.equal(pictureProblem({ type: 'image/jpeg', size: 100, name: 'a.jpg' }), null);
  assert.match(pictureProblem({ type: 'image/heic', size: 100, name: 'a.heic' }) ?? '', /JPG/);
  assert.equal(pictureProblem({ type: 'image/png', size: 11 * 1024 * 1024, name: 'b.png' }), null);
  assert.match(pictureProblem({ type: 'image/png', size: 41 * 1024 * 1024, name: 'b.png' }) ?? '', /40 MB/);
});

test('fitWithin shrinks the long side to 2000 px and never enlarges', () => {
  assert.deepEqual(fitWithin(4032, 3024), { width: 2000, height: 1500 });
  assert.deepEqual(fitWithin(3024, 4032), { width: 1500, height: 2000 });
  assert.deepEqual(fitWithin(2000, 2000), { width: 2000, height: 2000 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(9000, 10), { width: 2000, height: 2 });
  assert.deepEqual(fitWithin(100000, 1), { width: 2000, height: 1 });
  assert.deepEqual(fitWithin(0, 500), { width: 0, height: 0 });
  assert.deepEqual(fitWithin(Number.NaN, 500), { width: 0, height: 0 });
  assert.deepEqual(fitWithin(1200, 900, 600), { width: 600, height: 450 });
});

test('downscaleSteps halves while far from the target and ends on it', () => {
  assert.deepEqual(downscaleSteps({ width: 8064, height: 6048 }, { width: 2000, height: 1500 }), [
    { width: 4032, height: 3024 },
    { width: 2016, height: 1512 },
    { width: 2000, height: 1500 }
  ]);
  assert.deepEqual(downscaleSteps({ width: 3000, height: 2000 }, { width: 2000, height: 1333 }), [{ width: 2000, height: 1333 }]);
  assert.deepEqual(downscaleSteps({ width: 800, height: 600 }, { width: 800, height: 600 }), [{ width: 800, height: 600 }]);
});

test('encodeTypeFor keeps transparency formats and turns the rest into JPEG', () => {
  assert.equal(encodeTypeFor('image/png'), 'image/png');
  assert.equal(encodeTypeFor('image/webp'), 'image/webp');
  assert.equal(encodeTypeFor('image/jpeg'), 'image/jpeg');
  assert.equal(encodeTypeFor(''), 'image/jpeg');
});

// Last in the file: discardUnsavedWork stands the guards down for the rest of the page's life.
test('sign-out probe: unsaved guards report work, and after discard they let the page leave', () => {
  const page = new EventTarget();
  assert.equal(hasUnsavedWork(page), false);
  page.addEventListener('beforeunload', warnIfUnsaved);
  assert.equal(hasUnsavedWork(page), true);
  discardUnsavedWork();
  assert.equal(hasUnsavedWork(page), false);
});

const order = (orderId: string, status: 'confirmed' | 'packed' | 'shipped' | 'delivered') => ({ orderId, createdAt: '2026-11-29T10:00:00.000Z', status });
const isOpen = (s: string): boolean => s === 'confirmed' || s === 'packed';

test('order status picks: picking the saved status again is no pick', () => {
  const o = order('ZEV-A', 'confirmed');
  const picked = pickStatus(new Map(), o, 'shipped');
  assert.equal(picked.get('ZEV-A|2026-11-29T10:00:00.000Z'), 'shipped');
  assert.equal(pickStatus(picked, o, 'confirmed').size, 0);
});

test('order status picks: an order with an unsaved pick stays in view under any filter', () => {
  const a = order('ZEV-A', 'confirmed');
  const b = order('ZEV-B', 'confirmed');
  const picks = pickStatus(new Map(), a, 'shipped');
  const shown = shownOrders([a, b], (s) => s === 'delivered', new Set(), picks);
  assert.deepEqual(shown.map((o) => o.orderId), ['ZEV-A']);
  assert.deepEqual(shownOrders([a, b], isOpen, new Set(), new Map()).map((o) => o.orderId), ['ZEV-A', 'ZEV-B']);
  assert.deepEqual(shownOrders([a, b], () => false, new Set(['ZEV-B|2026-11-29T10:00:00.000Z']), new Map()).map((o) => o.orderId), ['ZEV-B']);
});

test('order status picks: a refresh keeps a pick unless the order now has that status or is gone', () => {
  const a = order('ZEV-A', 'confirmed');
  const b = order('ZEV-B', 'confirmed');
  const c = order('ZEV-C', 'confirmed');
  let picks = pickStatus(new Map(), a, 'shipped');
  picks = pickStatus(picks, b, 'packed');
  picks = pickStatus(picks, c, 'delivered');
  const after = livePicks(picks, [order('ZEV-A', 'confirmed'), order('ZEV-B', 'packed')]);
  assert.deepEqual([...after], [['ZEV-A|2026-11-29T10:00:00.000Z', 'shipped']]);
});
