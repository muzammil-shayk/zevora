import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getLocalDataDir, getRedisConfig, redisCommand } from '@/lib/store';
import type { ReviewRecord, ReviewStatus } from '@/types/commerce';

// One record per review, so parallel submits and admin edits never overwrite each other.
// Redis: hash zevora:reviews:<productId>, field reviewId -> JSON (HSETNX to add, HSET one field to edit).
// Files: .data/reviews/<productId>/<reviewId>.json. Product and review ids are server-made, [a-z0-9-] only.
const KEY_PREFIX = 'zevora:reviews:';
const SAVE_FAILED = 'Unable to save right now. Please try again in a moment.';
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;

function parse(raw: unknown): ReviewRecord | null {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as ReviewRecord;
  } catch {
    return null;
  }
}

function dirFor(productId: string): string {
  return path.join(getLocalDataDir(), 'reviews', productId);
}

function assertIds(productId: string, reviewId?: string): void {
  if (!SAFE_ID.test(productId) || (reviewId !== undefined && !SAFE_ID.test(reviewId))) throw new Error('Bad review id');
}

export async function saveReview(review: ReviewRecord): Promise<void> {
  assertIds(review.productId, review.reviewId);
  const cfg = getRedisConfig();
  if (cfg) {
    let added;
    try {
      added = await redisCommand(cfg, ['HSETNX', `${KEY_PREFIX}${review.productId}`, review.reviewId, JSON.stringify(review)]);
    } catch {
      throw new Error(SAVE_FAILED);
    }
    if (added !== 1) throw new Error(SAVE_FAILED);
    return;
  }
  await fs.mkdir(dirFor(review.productId), { recursive: true });
  await fs.writeFile(path.join(dirFor(review.productId), `${review.reviewId}.json`), JSON.stringify(review, null, 2), { flag: 'wx' });
}

async function readDir(dir: string): Promise<ReviewRecord[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const out: ReviewRecord[] = [];
  for (const n of names.filter((x) => x.endsWith('.json'))) {
    const r = parse(await fs.readFile(path.join(dir, n), 'utf-8').catch(() => null));
    if (r) out.push(r);
  }
  return out;
}

function fromFlatHash(flat: unknown): ReviewRecord[] {
  const out: ReviewRecord[] = [];
  if (Array.isArray(flat)) {
    for (let i = 1; i < flat.length; i += 2) {
      const r = parse(flat[i]);
      if (r) out.push(r);
    }
  }
  return out;
}

const newestFirst = (a: ReviewRecord, b: ReviewRecord): number => b.createdAt.localeCompare(a.createdAt);

export async function listReviews(productId: string): Promise<ReviewRecord[]> {
  assertIds(productId);
  const cfg = getRedisConfig();
  const all = cfg ? fromFlatHash(await redisCommand(cfg, ['HGETALL', `${KEY_PREFIX}${productId}`])) : await readDir(dirFor(productId));
  return all.sort(newestFirst);
}

export async function listAllReviews(): Promise<ReviewRecord[]> {
  const cfg = getRedisConfig();
  const out: ReviewRecord[] = [];
  if (cfg) {
    const keys = new Set<string>();
    let cursor = '0';
    do {
      const page = await redisCommand(cfg, ['SCAN', cursor, 'MATCH', `${KEY_PREFIX}*`, 'COUNT', 1000]);
      if (!Array.isArray(page) || !Array.isArray(page[1])) throw new Error('Bad SCAN reply');
      cursor = String(page[0]);
      for (const k of page[1]) if (typeof k === 'string') keys.add(k);
    } while (cursor !== '0');
    for (const key of keys) out.push(...fromFlatHash(await redisCommand(cfg, ['HGETALL', key])));
  } else {
    let products: string[] = [];
    try {
      products = await fs.readdir(path.join(getLocalDataDir(), 'reviews'));
    } catch {
      products = [];
    }
    for (const p of products.filter((x) => SAFE_ID.test(x))) out.push(...(await readDir(dirFor(p))));
  }
  return out.sort(newestFirst);
}

async function readOne(productId: string, reviewId: string): Promise<ReviewRecord | null> {
  const cfg = getRedisConfig();
  if (cfg) return parse(await redisCommand(cfg, ['HGET', `${KEY_PREFIX}${productId}`, reviewId]));
  return parse(await fs.readFile(path.join(dirFor(productId), `${reviewId}.json`), 'utf-8').catch(() => null));
}

// null = no such review. Writes only this one review's record.
export async function setReviewStatus(productId: string, reviewId: string, status: ReviewStatus): Promise<ReviewRecord | null> {
  assertIds(productId, reviewId);
  const current = await readOne(productId, reviewId);
  if (!current) return null;
  const updated: ReviewRecord = { ...current, status };
  const cfg = getRedisConfig();
  if (cfg) {
    try {
      await redisCommand(cfg, ['HSET', `${KEY_PREFIX}${productId}`, reviewId, JSON.stringify(updated)]);
    } catch {
      throw new Error(SAVE_FAILED);
    }
  } else {
    await fs.writeFile(path.join(dirFor(productId), `${reviewId}.json`), JSON.stringify(updated, null, 2));
  }
  return updated;
}

export async function deleteReview(productId: string, reviewId: string): Promise<boolean> {
  assertIds(productId, reviewId);
  const cfg = getRedisConfig();
  if (cfg) return (await redisCommand(cfg, ['HDEL', `${KEY_PREFIX}${productId}`, reviewId])) === 1;
  try {
    await fs.unlink(path.join(dirFor(productId), `${reviewId}.json`));
    return true;
  } catch {
    return false;
  }
}
