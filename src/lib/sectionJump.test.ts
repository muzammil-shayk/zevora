// Run: node --test src/lib/sectionJump.test.ts (Node 22.18+ strips types natively).
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { JumpHost } from './sectionJump';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch {
      return nextResolve(`${specifier}.ts`, context);
    }
  }
});

const { createSectionJump, JUMP_STOP_EVENTS } = await import('./sectionJump');

function fakeHost() {
  const listeners = new Map<string, Set<() => void>>();
  const timers = new Map<number, { at: number; fn: () => void }>();
  let frames: (() => void)[] = [];
  let now = 0;
  let nextId = 1;
  const scrolls: number[] = [];
  const host: JumpHost = {
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
    setTimeout: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    requestAnimationFrame: (fn) => {
      frames.push(fn);
      return nextId++;
    },
    scrollBy: (o) => {
      scrolls.push(o.top ?? 0);
    }
  };
  const fire = (type: string): void => {
    for (const fn of [...(listeners.get(type) ?? [])]) fn();
  };
  const advance = (ms: number): void => {
    now += ms;
    for (const [id, t] of [...timers]) {
      if (t.at <= now && timers.has(id)) {
        timers.delete(id);
        t.fn();
      }
    }
  };
  const frame = (): void => {
    const run = frames;
    frames = [];
    run.forEach((fn) => fn());
  };
  const count = (type: string): number => listeners.get(type)?.size ?? 0;
  return { host, fire, advance, frame, count, scrolls, timers };
}

function setup(top = 300) {
  const h = fakeHost();
  const pins: boolean[] = [];
  const jump = createSectionJump(h.host, (p) => pins.push(p));
  const target = { top, getBoundingClientRect() { return { top: this.top }; } };
  return { ...h, pins, jump, target };
}

test('pins the header, corrects a late shift once the scroll settles, then unpins', () => {
  const t = setup(110);
  t.jump.start(t.target, () => 88);
  assert.deepEqual(t.pins, [true]);
  t.fire('scroll');
  t.advance(100);
  t.fire('scroll');
  t.advance(159);
  assert.deepEqual(t.scrolls, []);
  t.advance(1);
  assert.deepEqual(t.scrolls, [22]);
  assert.deepEqual(t.pins, [true]);
  t.frame();
  assert.deepEqual(t.pins, [true, false]);
  assert.equal(t.count('scroll'), 0);
  for (const type of JUMP_STOP_EVENTS) assert.equal(t.count(type), 0);
});

test('no correction when already in place or when padTop is null', () => {
  const a = setup(89);
  a.jump.start(a.target, () => 88);
  a.advance(400);
  assert.deepEqual(a.scrolls, []);
  const b = setup(500);
  b.jump.start(b.target, null);
  b.advance(400);
  assert.deepEqual(b.scrolls, []);
  b.frame();
  assert.deepEqual(b.pins, [true, false]);
});

for (const type of JUMP_STOP_EVENTS) {
  test(`user ${type} during the jump cancels it: no pull back, header unpinned, nothing left behind`, () => {
    const t = setup(400);
    t.jump.start(t.target, () => 88);
    t.fire('scroll');
    t.fire(type);
    assert.deepEqual(t.pins, [true, false]);
    t.advance(2000);
    t.frame();
    assert.deepEqual(t.scrolls, []);
    assert.equal(t.timers.size, 0);
    assert.equal(t.count('scroll'), 0);
    for (const s of JUMP_STOP_EVENTS) assert.equal(t.count(s), 0);
  });
}

test('repeated jumps keep one set of listeners and one timer; only the last one corrects', () => {
  const t = setup(150);
  const other = { top: 900, getBoundingClientRect() { return { top: this.top }; } };
  t.jump.start(other, () => 88);
  t.jump.start(other, () => 88);
  t.jump.start(t.target, () => 88);
  assert.equal(t.count('scroll'), 1);
  for (const s of JUMP_STOP_EVENTS) assert.equal(t.count(s), 1);
  assert.equal(t.timers.size, 1);
  t.advance(400);
  assert.deepEqual(t.scrolls, [62]);
});

test('a large offset with no user input (e.g. Back moved the page) is left alone', () => {
  const t = setup(400);
  t.jump.start(t.target, () => 88);
  t.advance(400);
  assert.deepEqual(t.scrolls, []);
  t.frame();
  assert.deepEqual(t.pins, [true, false]);
  const edge = setup(288);
  edge.jump.start(edge.target, () => 88);
  edge.advance(400);
  assert.deepEqual(edge.scrolls, [200]);
});

test("a finished jump's late unpin does not unpin a newer jump", () => {
  const t = setup(88);
  t.jump.start(t.target, () => 88);
  t.advance(400);
  t.jump.start(t.target, () => 88);
  const before = t.pins.length;
  t.frame();
  assert.equal(t.pins.length, before);
  assert.equal(t.pins.at(-1), true);
});

test('cancel (unmount) clears everything and is safe when idle', () => {
  const t = setup(400);
  t.jump.cancel();
  assert.deepEqual(t.pins, []);
  t.jump.start(t.target, () => 88);
  t.jump.cancel();
  assert.equal(t.timers.size, 0);
  assert.equal(t.count('scroll'), 0);
  t.advance(1000);
  assert.deepEqual(t.scrolls, []);
});
