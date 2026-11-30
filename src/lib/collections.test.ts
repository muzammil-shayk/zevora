// Run: node --test src/lib/collections.test.ts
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

const {
  cleanName,
  nameProblem,
  collectionId,
  collectionName,
  collectionLabel,
  finishId,
  finishName,
  finishLabel,
  sameKey,
  collectionTabs,
  finishOptions,
  suggestions,
  inOption,
  optionLabel
} = await import('./collections');
const { SEED_PRODUCTS } = await import('@/data/catalog');

test('cleanName trims and collapses spaces; nameProblem refuses empty, too long and odd characters', () => {
  assert.equal(cleanName('  Bridal   Sets '), 'Bridal Sets');
  assert.equal(nameProblem(''), 'is required.');
  assert.equal(nameProblem('   '), 'is required.');
  assert.equal(nameProblem('x'.repeat(61)), 'can be at most 60 characters.');
  assert.equal(nameProblem('x'.repeat(60)), null);
  for (const bad of ['<b>Bold</b>', 'a"b', 'a{b}', 'a;b', 'a\\b', 'a`b', '---', 'a\tb', 'a\nb', '\u0007x']) {
    assert.ok(nameProblem(bad), `should refuse ${JSON.stringify(bad)}`);
  }
  for (const good of ["Men's Signets", 'Men’s Signets', 'Rose & Gold', 'Two-Tone (Matte)', 'Size 7/8', 'Brass+Steel', 'Nikah Edit 2026', 'Gold-Color Steel.', 'خاص']) {
    assert.equal(nameProblem(good), null, good);
  }
});

test('seed collections keep their ids; names and aliases map back to them, any case', () => {
  assert.equal(collectionId('noir'), 'noir');
  assert.equal(collectionId('Noir Crystal'), 'noir');
  assert.equal(collectionId('  noir   crystal '), 'noir');
  assert.equal(collectionId('Architectural Rings'), 'architectural');
  assert.equal(collectionId('Architectural'), 'architectural');
  assert.equal(collectionId('Men’s Signets'), 'mens');
  assert.equal(collectionId('gold-tone steel'), 'gold');
  assert.equal(collectionId('  Bridal   Sets '), 'Bridal Sets');
  assert.equal(collectionName('noir'), 'Noir Crystal');
  assert.equal(collectionName('architectural'), 'Architectural');
  assert.equal(collectionName('Bridal Sets'), 'Bridal Sets');
  assert.equal(collectionLabel('architectural'), 'Architectural Rings');
  assert.equal(collectionLabel('Bridal Sets'), 'Bridal Sets');
});

test('seed finishes keep their ids; custom finishes stay as typed and get no colour class', () => {
  assert.equal(finishId('Silver-Tone Steel'), 'silver-steel');
  assert.equal(finishId('Polished Silver-Tone Stainless Steel'), 'silver-steel');
  assert.equal(finishId('two-tone-steel'), 'two-tone-steel');
  assert.equal(finishId('Rose Gold  Plated'), 'Rose Gold Plated');
  assert.equal(finishName('gold-steel'), 'Gold-Color Steel');
  assert.equal(finishLabel('gold-steel'), 'Gold-Color Stainless Steel');
  assert.equal(finishName('Rose Gold Plated'), 'Rose Gold Plated');
  assert.ok(sameKey('Bridal Sets', 'bridal  sets'));
  assert.ok(!sameKey('Bridal', 'Bridal Sets'));
});

test('seed shop: tabs keep the old labels and order, no empty tab', () => {
  assert.deepEqual(collectionTabs(SEED_PRODUCTS), [
    { id: 'noir', label: 'Noir Crystal' },
    { id: 'gold', label: 'Gold-Tone Steel' },
    { id: 'architectural', label: 'Architectural' },
    { id: 'mens', label: "Men's Signets" }
  ]);
  assert.deepEqual(finishOptions(SEED_PRODUCTS), [
    { id: 'silver-steel', label: 'Silver-Tone Steel' },
    { id: 'gold-steel', label: 'Gold-Color Steel' },
    { id: 'two-tone-steel', label: 'Two-Tone Steel' }
  ]);
});

test('custom collections and finishes appear after the seed ones, grouped regardless of case; missing ones vanish', () => {
  const base = SEED_PRODUCTS[0];
  const products = [
    { ...base, id: 'b', category: 'bridal sets', finish: 'Rose Gold', featuredRank: 9 },
    { ...base, id: 'a', category: 'Bridal Sets', finish: 'rose gold', featuredRank: 2 },
    { ...base, id: 'c', category: 'mens', finish: 'silver-steel', featuredRank: 1 },
    { ...base, id: 'd', category: 'Anklets', finish: 'Brass', featuredRank: 5 }
  ];
  assert.deepEqual(collectionTabs(products), [
    { id: 'mens', label: "Men's Signets" },
    { id: 'custom:bridal sets', label: 'Bridal Sets' },
    { id: 'custom:anklets', label: 'Anklets' }
  ]);
  assert.deepEqual(finishOptions(products), [
    { id: 'silver-steel', label: 'Silver-Tone Steel' },
    { id: 'custom:rose gold', label: 'rose gold' },
    { id: 'custom:brass', label: 'Brass' }
  ]);
});

test('optionLabel shows the typed name for a custom filter id, never the id', () => {
  const options = [
    { id: 'mens', label: "Men's Signets" },
    { id: 'custom:bridal sets', label: 'Bridal Sets' }
  ];
  assert.equal(optionLabel(options, 'custom:bridal sets'), 'Bridal Sets');
  assert.equal(optionLabel(options, 'mens'), "Men's Signets");
});

test('inOption matches stored values to filter ids', () => {
  assert.ok(inOption('noir', 'noir', 'collection'));
  assert.ok(inOption('Bridal  Sets', 'custom:bridal sets', 'collection'));
  assert.ok(!inOption('gold', 'noir', 'collection'));
  assert.ok(inOption('silver-steel', 'silver-steel', 'finish'));
  assert.ok(inOption('Rose Gold', 'custom:rose gold', 'finish'));
});

test('a custom collection or finish named "All" (any case) never takes the shop "all" filter id', () => {
  const base = SEED_PRODUCTS[0];
  const products = [
    { ...base, id: 'a', category: 'All', finish: 'ALL', featuredRank: 1 },
    { ...base, id: 'b', category: 'noir', finish: 'silver-steel', featuredRank: 2 }
  ];
  for (const options of [collectionTabs(products), finishOptions(products)]) {
    const ids = options.map((o) => o.id);
    assert.ok(!ids.some((id) => id.toLowerCase() === 'all'), JSON.stringify(ids));
    assert.equal(new Set(ids).size, ids.length);
  }
  const allTab = collectionTabs(products).find((t) => t.label === 'All');
  assert.ok(allTab && inOption('all', allTab.id, 'collection'));
  assert.ok(allTab && !inOption('noir', allTab.id, 'collection'));
  const allFinish = finishOptions(products).find((f) => f.label === 'ALL');
  assert.ok(allFinish && inOption('All', allFinish.id, 'finish'));
  assert.ok(allFinish && !inOption('silver-steel', allFinish.id, 'finish'));
});

test('suggestions: distinct non-empty values, first spelling wins, sorted', () => {
  assert.deepEqual(suggestions(['Signature', '', ' signature ', 'Bestseller', 'New']), ['Bestseller', 'New', 'Signature']);
});
