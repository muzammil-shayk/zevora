// Run: node --test src/lib/format.test.ts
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

const { phoneKey } = await import('./format');

test('Pakistani mobile in every common written form gives the same key', () => {
  const forms = ['03001234567', '0300-1234567', '0300 123 4567', '+923001234567', '+92 300 1234567', '923001234567', '00923001234567', '3001234567'];
  for (const form of forms) assert.equal(phoneKey(form), '923001234567', form);
});

test('a trunk zero written after the country code (+92 0300...) gives the same key', () => {
  for (const form of ['+92 0300 1234567', '920300-1234567', '0092 0300 1234567']) assert.equal(phoneKey(form), '923001234567', form);
});

test('different numbers give different keys', () => {
  assert.notEqual(phoneKey('03001234567'), phoneKey('03001234568'));
});

test('a non-Pakistani number keeps its digits', () => {
  assert.equal(phoneKey('+44 20 7946 0958'), '442079460958');
});

test('no digits gives an empty key', () => {
  assert.equal(phoneKey(' - '), '');
});
