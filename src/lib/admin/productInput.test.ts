// Run: node --test src/lib/admin/productInput.test.ts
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

const { parseProductInput, isAllowedImageUrl } = await import('./productInput');

const valid = {
  name: 'Lumen Solitaire',
  category: 'gold',
  finish: 'gold-steel',
  price: 2450,
  ringSize: 'US 7',
  images: [{ url: '/api/uploads/0f8fad5b-d9cb-469f-a165-70867728950e.webp', label: 'Studio' }]
};

test('a minimal create gets defaults for every optional field', () => {
  const r = parseProductInput(valid, false);
  assert.ok(r.ok, r.ok ? '' : r.error);
  assert.deepEqual(r.value, {
    name: 'Lumen Solitaire',
    subtitle: '',
    category: 'gold',
    categoryLabel: 'Gold-Tone Steel',
    finish: 'gold-steel',
    finishLabel: 'Gold-Color Stainless Steel',
    finishShort: 'Gold-Color Steel',
    stoneSpec: '',
    price: 2450,
    badge: '',
    ringSize: 'US 7',
    hidden: false,
    images: ['/api/uploads/0f8fad5b-d9cb-469f-a165-70867728950e.webp'],
    imageLabels: ['Studio'],
    description: '',
    highlights: []
  });
});

test('ring size is free text, so the 3-Ring Vault can list several sizes; empty = not orderable yet', () => {
  const r = parseProductInput({ ...valid, ringSize: '  US 6 / US 7 / US 8 ' }, false);
  assert.ok(r.ok);
  assert.equal(r.value.ringSize, 'US 6 / US 7 / US 8');
  const empty = parseProductInput({ ...valid, ringSize: '' }, false);
  assert.ok(empty.ok);
  assert.equal(empty.value.ringSize, '');
});

const badCases: [string, Record<string, unknown>][] = [
  ['missing name', { ...valid, name: undefined }],
  ['name too short', { ...valid, name: 'A' }],
  ['name over 120', { ...valid, name: 'x'.repeat(121) }],
  ['missing category', { ...valid, category: undefined }],
  ['empty category', { ...valid, category: '   ' }],
  ['category over 60', { ...valid, category: 'x'.repeat(61) }],
  ['category with markup', { ...valid, category: '<b>Bridal</b>' }],
  ['category as number', { ...valid, category: 5 }],
  ['missing finish', { ...valid, finish: undefined }],
  ['finish with a quote', { ...valid, finish: 'Rose "Gold"' }],
  ['finish on two lines', { ...valid, finish: 'Rose\nGold' }],
  ['price not integer', { ...valid, price: 10.5 }],
  ['price as string', { ...valid, price: '2450' }],
  ['price zero', { ...valid, price: 0 }],
  ['price over 1,000,000', { ...valid, price: 1_000_001 }],
  ['ring size over 60', { ...valid, ringSize: 'x'.repeat(61) }],
  ['description over 2000', { ...valid, description: 'x'.repeat(2001) }],
  ['9 highlights', { ...valid, highlights: Array(9).fill('ok') }],
  ['empty highlight', { ...valid, highlights: ['ok', '  '] }],
  ['no images', { ...valid, images: [] }],
  ['9 images', { ...valid, images: Array(9).fill(valid.images[0]) }],
  ['image as string', { ...valid, images: ['/images/a.jpg'] }],
  ['javascript: image', { ...valid, images: [{ url: 'javascript:alert(1)' }] }],
  ['hidden as string', { ...valid, hidden: 'true' }],
  ['badge over 40', { ...valid, badge: 'x'.repeat(41) }],
  ['unknown field', { ...valid, id: 'pick-my-own-id' }],
  ['control character in name', { ...valid, name: 'Lumen\u0000Ring' }]
];
for (const [label, body] of badCases) {
  test(`create refused: ${label}`, () => {
    const r = parseProductInput(body, false);
    assert.equal(r.ok, false);
    if (!r.ok) assert.ok(r.error.length > 0);
  });
}

test('null is refused for every field, on create and on patch (null is not "leave out")', () => {
  for (const field of ['name', 'subtitle', 'category', 'categoryLabel', 'finish', 'finishLabel', 'finishShort', 'stoneSpec', 'price', 'badge', 'ringSize', 'hidden', 'images', 'description', 'highlights']) {
    assert.equal(parseProductInput({ ...valid, [field]: null }, false).ok, false, `create ${field}: null`);
    assert.equal(parseProductInput({ [field]: null }, true).ok, false, `patch ${field}: null`);
  }
});

test('not an object is refused', () => {
  for (const body of [null, 'x', [], 5]) assert.equal(parseProductInput(body, false).ok, false);
});

test('patch takes only the fields sent (hide/unhide is { hidden })', () => {
  const r = parseProductInput({ hidden: true }, true);
  assert.ok(r.ok);
  assert.deepEqual(r.value, { hidden: true });
  const p = parseProductInput({ price: 1999, ringSize: 'US 8' }, true);
  assert.ok(p.ok);
  assert.deepEqual(p.value, { price: 1999, ringSize: 'US 8' });
});

test('patch with nothing in it, or a bad field, is refused', () => {
  assert.equal(parseProductInput({}, true).ok, false);
  assert.equal(parseProductInput({ price: -1 }, true).ok, false);
  assert.equal(parseProductInput({ images: [] }, true).ok, false);
});

test('description keeps line breaks; other text fields are one line', () => {
  const r = parseProductInput({ ...valid, description: 'Line one\nLine two' }, false);
  assert.ok(r.ok);
  assert.equal(r.value.description, 'Line one\nLine two');
  assert.equal(parseProductInput({ ...valid, subtitle: 'a\nb' }, false).ok, false);
});

test('image urls: site images, local uploads and Vercel Blob product images only', () => {
  for (const ok of [
    '/images/products/01_black_open_bypass_cuff/01_hero_studio.jpg',
    '/api/uploads/0f8fad5b-d9cb-469f-a165-70867728950e.png',
    'https://abc123xyz.public.blob.vercel-storage.com/products/0f8fad5b-d9cb-469f-a165-70867728950e-AbC123.webp'
  ]) {
    assert.equal(isAllowedImageUrl(ok), true, ok);
  }
  for (const bad of [
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'http://abc.public.blob.vercel-storage.com/products/a.jpg',
    'https://evil.test/products/a.jpg',
    'https://abc.public.blob.vercel-storage.com.evil.test/products/a.jpg',
    'https://abc.public.blob.vercel-storage.com/other/a.jpg',
    'https://abc.public.blob.vercel-storage.com/products/a.svg',
    '/images/../api/admin/x.jpg',
    '/images/a.svg',
    '/api/uploads/../../secret.png',
    '//evil.test/a.jpg'
  ]) {
    assert.equal(isAllowedImageUrl(bad), false, bad);
  }
});

test('collection and finish are free text: seed names map to the old ids, custom text is kept cleaned', () => {
  const seed = parseProductInput({ ...valid, category: 'Noir Crystal', finish: 'Silver-Tone Steel' }, false);
  assert.ok(seed.ok);
  assert.equal(seed.value.category, 'noir');
  assert.equal(seed.value.categoryLabel, 'Noir Crystal');
  assert.equal(seed.value.finish, 'silver-steel');
  assert.equal(seed.value.finishShort, 'Silver-Tone Steel');
  assert.equal(seed.value.finishLabel, 'Polished Silver-Tone Stainless Steel');

  const custom = parseProductInput({ ...valid, category: '  Bridal   Sets ', finish: 'Rose Gold Plated' }, false);
  assert.ok(custom.ok);
  assert.equal(custom.value.category, 'Bridal Sets');
  assert.equal(custom.value.categoryLabel, 'Bridal Sets');
  assert.equal(custom.value.finish, 'Rose Gold Plated');
  assert.equal(custom.value.finishShort, 'Rose Gold Plated');
  assert.equal(custom.value.finishLabel, 'Rose Gold Plated');

  const patch = parseProductInput({ category: 'mens', finish: 'Brass & Steel' }, true);
  assert.ok(patch.ok);
  assert.deepEqual(patch.value, { category: 'mens', finish: 'Brass & Steel' });
});
