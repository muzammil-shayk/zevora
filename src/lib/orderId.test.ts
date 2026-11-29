// Run: node --test src/lib/orderId.test.ts
import { registerHooks } from 'node:module';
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
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { newOrderId, canonicalOrderRef } = await import('./orderId');

const NEW_FORMAT = /^ZEV-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

test('new order ids are ZEV- plus three groups of four Crockford base32 characters', () => {
  for (let i = 0; i < 200; i++) assert.match(newOrderId(), NEW_FORMAT);
});

test('new order ids do not repeat across many draws', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 5000; i++) seen.add(newOrderId());
  assert.equal(seen.size, 5000);
});

test('a new id typed in lower case, with spaces or without dashes maps back to itself', () => {
  const id = 'ZEV-7K3M-9QX2-H4TB';
  for (const typed of ['zev-7k3m-9qx2-h4tb', ' ZEV 7K3M 9QX2 H4TB ', 'ZEV7K3M9QX2H4TB', '7K3M-9QX2-H4TB']) {
    assert.equal(canonicalOrderRef(typed), id, typed);
  }
});

test('dictation mix-ups O->0 and I/L->1 are read as the digits', () => {
  assert.equal(canonicalOrderRef('ZEV-O0IL-9QX2-H4TB'), 'ZEV-0011-9QX2-H4TB');
});

test('legacy ZEV-2026-NNNN refs stay as they are (upper-cased, trimmed)', () => {
  assert.equal(canonicalOrderRef('  zev-2026-4821 '), 'ZEV-2026-4821');
});

test('anything else is returned upper-cased and trimmed so it simply finds nothing', () => {
  assert.equal(canonicalOrderRef(' abc '), 'ABC');
});

test('a legacy ref typed without dashes or with spaces maps to ZEV-2026-NNNN', () => {
  for (const typed of ['ZEV20264821', 'zev 2026 4821', 'ZEV-20264821', ' zev2026-4821 ']) {
    assert.equal(canonicalOrderRef(typed), 'ZEV-2026-4821', typed);
  }
});
