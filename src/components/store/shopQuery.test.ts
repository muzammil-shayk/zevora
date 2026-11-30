// Run: node --test src/components/store/shopQuery.test.ts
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
const { parseShopQuery, shopHref, matchesQuery, sortProducts } = await import('./shopQuery');

test('parseShopQuery keeps known ids and drops stale ones', () => {
  const q = parseShopQuery({ collection: 'noir', finish: ['gold-steel', 'x'], sort: 'price-asc', q: '  onyx ' }, ['noir'], ['gold-steel']);
  assert.deepEqual(q, { collection: 'noir', finish: 'gold-steel', sort: 'price-asc', q: 'onyx' });
  assert.deepEqual(parseShopQuery({ collection: 'gone', finish: '', sort: 'cheap' }, ['noir'], []), { collection: 'all', finish: 'all', sort: 'featured', q: '' });
  assert.equal(parseShopQuery({ q: 'a'.repeat(200) }, [], []).q.length, 80);
});

test('matchesQuery searches name and details, case-insensitive', () => {
  const ring = SEED_PRODUCTS[0];
  assert.equal(matchesQuery(ring, '', ''), true);
  assert.equal(matchesQuery(ring, ring.name.toUpperCase(), ''), true);
  assert.equal(matchesQuery(ring, 'Noir Edit', 'Noir Edit'), true);
  assert.equal(matchesQuery(ring, 'zzzz-no-match', 'x'), false);
});

test('sortProducts orders by price or featured rank without mutating', () => {
  const list = [...SEED_PRODUCTS];
  const asc = sortProducts(list, 'price-asc');
  assert.ok(asc.every((p, i) => i === 0 || asc[i - 1].price <= p.price));
  const desc = sortProducts(list, 'price-desc');
  assert.ok(desc.every((p, i) => i === 0 || desc[i - 1].price >= p.price));
  const featured = sortProducts([...list].reverse(), 'featured');
  assert.ok(featured.every((p, i) => i === 0 || featured[i - 1].featuredRank <= p.featuredRank));
  assert.deepEqual(list, SEED_PRODUCTS);
});

test('shopHref writes what parseShopQuery reads back, and nothing for defaults', () => {
  assert.equal(shopHref({ collection: 'all', finish: 'all', sort: 'featured', q: '' }), '/shop');
  const q = { collection: 'custom:bridal sets', finish: 'gold-steel', sort: 'price-desc', q: 'onyx & gold' } as const;
  const href = shopHref(q);
  assert.equal(href, '/shop?collection=custom%3Abridal+sets&finish=gold-steel&sort=price-desc&q=onyx+%26+gold');
  const back = parseShopQuery(Object.fromEntries(new URL(href, 'https://x.test').searchParams), ['custom:bridal sets'], ['gold-steel']);
  assert.deepEqual(back, q);
});
