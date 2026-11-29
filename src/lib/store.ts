import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isOrderable, SEED_PRODUCTS, type Product } from '@/data/catalog';
import { phoneKey } from '@/lib/format';
import { canonicalOrderRef } from '@/lib/orderId';
import {
  isRecord,
  type ConciergeInquiryRecord,
  type NewsletterRecord,
  type OrderRecord,
  type OrderStatus
} from '@/types/commerce';

// Redis layout: zevora:order:<ID> = one order JSON (SET NX), zevora:products = hash id -> product JSON.
// zevora:orders is the legacy whole-list key from before one-record-per-order: read only, never written.
const ORDER_PREFIX = 'zevora:order:';
const LEGACY_ORDERS_KEY = 'zevora:orders';
const PRODUCTS_KEY = 'zevora:products';
const SAVE_FAILED = 'Unable to save right now. Please try again in a moment.';
const READ_FAILED = 'Unable to read orders right now. Please try again in a moment.';
const REDIS_TIMEOUT_MS = 3000;
const MGET_CHUNK = 100;

type RedisValue = string | number | null | RedisValue[];

export function getLocalDataDir(): string {
  // Vercel serverless filesystem under process.cwd() is read-only; use /tmp safely when on Vercel without Redis
  if (process.env.VERCEL === '1') {
    return path.join(os.tmpdir(), 'zevora-data');
  }
  return path.join(process.cwd(), '.data');
}

// Upstash names first, then the KV_REST_API_* names Vercel's Upstash integration creates.
// A url and token are only used as a pair from the same set; the read-only KV token cannot write.
export function getRedisConfig(): { url: string; token: string } | null {
  const pairs = [
    [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
    [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN]
  ];
  for (const [rawUrl, rawToken] of pairs) {
    const url = rawUrl?.trim();
    const token = rawToken?.trim();
    if (url && token) return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

async function upstash(cfg: { url: string; token: string }, pathname: string, body: unknown): Promise<unknown> {
  const res = await fetch(`${cfg.url}${pathname}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    // A hung Redis must fail like a down one, not hold the request until the platform kills it.
    signal: AbortSignal.timeout(REDIS_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  return res.json();
}

function resultOf(entry: unknown): RedisValue {
  if (!isRecord(entry) || 'error' in entry) throw new Error('Redis command failed');
  return (entry.result ?? null) as RedisValue;
}

// One Upstash REST command, e.g. ['SET', key, value, 'NX']. Throws on any failure.
export async function redisCommand(cfg: { url: string; token: string }, command: (string | number)[]): Promise<RedisValue> {
  return resultOf(await upstash(cfg, '/', command.map(String)));
}

// Several commands in one round trip (not atomic). Throws if any command failed.
export async function redisPipeline(
  cfg: { url: string; token: string },
  commands: (string | number)[][]
): Promise<RedisValue[]> {
  const payload = await upstash(cfg, '/pipeline', commands.map((c) => c.map(String)));
  if (!Array.isArray(payload)) throw new Error('Redis pipeline failed');
  return payload.map(resultOf);
}

function parseJson<T>(raw: unknown): T | null {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function readFileJson<T>(file: string): Promise<T | null> {
  try {
    return parseJson<T>(await fs.readFile(file, 'utf-8'));
  } catch {
    return null;
  }
}

async function readDirJson<T>(dir: string): Promise<T[]> {
  let names: string[] = [];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const items = await Promise.all(
    names.filter((n) => n.endsWith('.json')).map((n) => readFileJson<T>(path.join(dir, n)))
  );
  return items.filter((item): item is NonNullable<typeof item> => item !== null);
}

// File names come from canonical order refs / product ids; keep them to a safe character set.
function safeFileName(id: string): string {
  return `${id.replace(/[^A-Za-z0-9_-]/g, '_')}.json`;
}

// ---------------------------------------------------------------------------------------------
// Orders

async function readLegacyOrders(): Promise<OrderRecord[]> {
  const cfg = getRedisConfig();
  const parsed = cfg
    ? parseJson<unknown>(await redisCommand(cfg, ['GET', LEGACY_ORDERS_KEY]))
    : await readFileJson<unknown>(path.join(getLocalDataDir(), 'orders.json'));
  return Array.isArray(parsed) ? (parsed as OrderRecord[]) : [];
}

// Returns false (and changes nothing) when an order with this id already exists.
export async function saveOrder(order: OrderRecord): Promise<boolean> {
  const cfg = getRedisConfig();
  if (cfg) {
    let result: RedisValue;
    try {
      result = await redisCommand(cfg, ['SET', `${ORDER_PREFIX}${order.orderId}`, JSON.stringify(order), 'NX']);
    } catch {
      // Redis configured but the write failed: a /tmp copy would vanish with the instance, so fail loudly.
      throw new Error(SAVE_FAILED);
    }
    return result === 'OK';
  }
  const dir = path.join(getLocalDataDir(), 'orders');
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.writeFile(path.join(dir, safeFileName(order.orderId)), JSON.stringify(order, null, 2), { flag: 'wx' });
    return true;
  } catch (err: unknown) {
    if (isRecord(err) && err.code === 'EEXIST') return false;
    throw err;
  }
}

// recordId = the part after zevora:order: (the order id, or a legacy twin's id@createdAt-ms).
async function writeOrderRecord(recordId: string, order: OrderRecord): Promise<void> {
  const cfg = getRedisConfig();
  if (cfg) {
    try {
      await redisCommand(cfg, ['SET', `${ORDER_PREFIX}${recordId}`, JSON.stringify(order)]);
    } catch {
      throw new Error(SAVE_FAILED);
    }
    return;
  }
  const dir = path.join(getLocalDataDir(), 'orders');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, safeFileName(recordId)), JSON.stringify(order, null, 2));
}

async function readOrderRecord(recordId: string): Promise<OrderRecord | null> {
  const cfg = getRedisConfig();
  return cfg
    ? parseJson<OrderRecord>(await redisCommand(cfg, ['GET', `${ORDER_PREFIX}${recordId}`]))
    : readFileJson<OrderRecord>(path.join(getLocalDataDir(), 'orders', safeFileName(recordId)));
}

// Legacy 4-digit ids can repeat, so an order is known by id + createdAt (a record made from a
// legacy order keeps its createdAt and replaces only that one).
function orderIdentity(o: OrderRecord): string {
  return `${o.orderId.toUpperCase()}|${o.createdAt}`;
}

interface RefMatch {
  order: OrderRecord;
  // Where this order's own record lives (or will be written).
  recordId: string;
}

// A legacy id shared by several legacy orders ("twins"): each twin's record gets its own key,
// id@createdAt-ms, so updating one twin can never overwrite the other.
function twinRecordId(o: OrderRecord): string {
  return `${o.orderId.toUpperCase()}@${Date.parse(o.createdAt)}`;
}

// Every order that answers to this ref: its own record first, then legacy orders (or their twin
// records) that record does not replace.
async function lookupRef(ref: string): Promise<RefMatch[]> {
  const orderId = canonicalOrderRef(ref);
  if (!orderId) return [];
  try {
    const own = await readOrderRecord(orderId);
    const legacy = (await readLegacyOrders()).filter((o) => o.orderId.toUpperCase() === orderId);
    const twins = legacy.length > 1;
    const matches: RefMatch[] = own ? [{ order: own, recordId: orderId }] : [];
    for (const l of legacy) {
      if (own && orderIdentity(own) === orderIdentity(l)) continue;
      if (!twins) {
        matches.push({ order: l, recordId: orderId });
        continue;
      }
      const recordId = twinRecordId(l);
      matches.push({ order: (await readOrderRecord(recordId)) ?? l, recordId });
    }
    return matches;
  } catch {
    throw new Error(READ_FAILED);
  }
}

async function ordersForRef(ref: string): Promise<OrderRecord[]> {
  return (await lookupRef(ref)).map((m) => m.order);
}

export async function findOrderById(ref: string): Promise<OrderRecord | null> {
  return (await ordersForRef(ref))[0] ?? null;
}

// Tracking lookup: the order with this ref placed with this phone number.
export async function findOrder(ref: string, phone: string): Promise<OrderRecord | null> {
  const key = phoneKey(phone);
  if (!key) return null;
  return (await ordersForRef(ref)).find((o) => phoneKey(o.customer.phone) === key) ?? null;
}

// Every order, newest first: per-order records plus legacy-list orders that have no record of their own.
export async function listOrders(): Promise<OrderRecord[]> {
  const cfg = getRedisConfig();
  let own: OrderRecord[] = [];
  try {
    if (cfg) {
      // SCAN may return a key more than once, hence the Set.
      const keySet = new Set<string>();
      let cursor = '0';
      do {
        const page = await redisCommand(cfg, ['SCAN', cursor, 'MATCH', `${ORDER_PREFIX}*`, 'COUNT', 1000]);
        if (!Array.isArray(page) || !Array.isArray(page[1])) throw new Error('Bad SCAN reply');
        cursor = String(page[0]);
        for (const key of page[1]) if (typeof key === 'string') keySet.add(key);
      } while (cursor !== '0');
      const keys = [...keySet];
      for (let i = 0; i < keys.length; i += MGET_CHUNK) {
        const raw = await redisCommand(cfg, ['MGET', ...keys.slice(i, i + MGET_CHUNK)]);
        for (const v of Array.isArray(raw) ? raw : []) {
          const o = parseJson<OrderRecord>(v);
          if (o) own.push(o);
        }
      }
    } else {
      own = await readDirJson<OrderRecord>(path.join(getLocalDataDir(), 'orders'));
    }
    const replaced = new Set(own.map(orderIdentity));
    const legacy = (await readLegacyOrders()).filter((o) => !replaced.has(orderIdentity(o)));
    return [...own, ...legacy].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    throw new Error(READ_FAILED);
  }
}

// Read-modify-write of ONE order record. A legacy order gets its own record; the legacy list is untouched.
// Refused when the ref is shared (legacy 4-digit ids): one record key cannot hold two orders.
export async function updateOrderStatus(ref: string, status: OrderStatus): Promise<OrderRecord | null> {
  const matches = await lookupRef(ref);
  if (matches.length === 0) return null;
  if (matches.length > 1) throw new Error(`More than one order uses ${canonicalOrderRef(ref)}; update refused.`);
  const updated: OrderRecord = { ...matches[0].order, status };
  await writeOrderRecord(matches[0].recordId, updated);
  return updated;
}

// The admin's update: the order is named by id AND createdAt, so legacy twins are told apart.
export async function updateOrderStatusAt(ref: string, createdAt: string, status: OrderStatus): Promise<OrderRecord | null> {
  const match = (await lookupRef(ref)).find((m) => m.order.createdAt === createdAt);
  if (!match) return null;
  const updated: OrderRecord = { ...match.order, status };
  await writeOrderRecord(match.recordId, updated);
  return updated;
}

// ---------------------------------------------------------------------------------------------
// Products: stored records override the catalog seed by id. Nothing is written until an admin saves.

export { isOrderable };

// A deleted product is kept as a tombstone under its id, so a seed ring never comes back and the id
// is never reused. Orders hold their own copy of name, price and image, so they stay intact.
interface ProductTombstone {
  id: string;
  deleted: true;
  deletedAt: string;
}
type StoredProduct = Product | ProductTombstone;

function isTombstone(p: StoredProduct): p is ProductTombstone {
  return 'deleted' in p && p.deleted === true;
}

async function readStoredProducts(): Promise<StoredProduct[]> {
  const cfg = getRedisConfig();
  if (!cfg) return readDirJson<StoredProduct>(path.join(getLocalDataDir(), 'products'));
  const flat = await redisCommand(cfg, ['HGETALL', PRODUCTS_KEY]);
  const stored: StoredProduct[] = [];
  if (Array.isArray(flat)) {
    for (let i = 1; i < flat.length; i += 2) {
      const p = parseJson<StoredProduct>(flat[i]);
      if (p) stored.push(p);
    }
  }
  return stored;
}

function mergeProducts(stored: StoredProduct[]): Product[] {
  const byId = new Map(stored.map((p) => [p.id, p]));
  const out: Product[] = [];
  for (const seed of SEED_PRODUCTS) {
    const s = byId.get(seed.id);
    if (!s) out.push({ ...seed });
    else if (!isTombstone(s)) out.push(s);
  }
  for (const s of stored) {
    if (!isTombstone(s) && !SEED_PRODUCTS.some((seed) => seed.id === s.id)) out.push(s);
  }
  return out;
}

export async function listProducts(): Promise<Product[]> {
  return mergeProducts(await readStoredProducts());
}

// What the homepage shows. A product-store outage must not take the shop down: it shows the seed
// catalog with no ring sizes, so nothing can be added to the bag. Checkout uses listProducts and fails closed.
// `degraded` tells the storefront not to prune saved bags against this stand-in catalog.
export async function listShopProducts(): Promise<{ products: Product[]; degraded: boolean }> {
  let products: Product[];
  let degraded = false;
  try {
    products = await listProducts();
  } catch (err: unknown) {
    console.error(`[store] product read failed, showing seed catalog unorderable: ${err instanceof Error ? err.message : 'unknown'}`);
    products = SEED_PRODUCTS.map((seed) => ({ ...seed, ringSize: '' }));
    degraded = true;
  }
  return { products: products.filter((p) => !p.hidden), degraded };
}

export async function getProduct(id: string): Promise<Product | null> {
  return (await listProducts()).find((p) => p.id === id) ?? null;
}

// createOnly = HSETNX / flag wx: returns false and writes nothing when the id is already stored.
async function writeStoredProduct(entry: StoredProduct, createOnly: boolean): Promise<boolean> {
  const cfg = getRedisConfig();
  if (cfg) {
    let result: RedisValue;
    try {
      result = await redisCommand(cfg, [createOnly ? 'HSETNX' : 'HSET', PRODUCTS_KEY, entry.id, JSON.stringify(entry)]);
    } catch {
      throw new Error(SAVE_FAILED);
    }
    return !createOnly || result === 1;
  }
  const dir = path.join(getLocalDataDir(), 'products');
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.writeFile(path.join(dir, safeFileName(entry.id)), JSON.stringify(entry, null, 2), { flag: createOnly ? 'wx' : 'w' });
    return true;
  } catch (err: unknown) {
    if (createOnly && isRecord(err) && err.code === 'EEXIST') return false;
    throw err;
  }
}

export async function saveProduct(product: Product): Promise<Product> {
  await writeStoredProduct(product, false);
  return product;
}

function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'ring';
}

export async function createProduct(fields: Omit<Product, 'id' | 'featuredRank'>): Promise<Product> {
  const stored = await readStoredProducts();
  const products = mergeProducts(stored);
  const featuredRank = Math.max(0, ...products.map((p) => p.featuredRank)) + 1;
  const taken = new Set([...stored.map((p) => p.id), ...SEED_PRODUCTS.map((p) => p.id)]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = `${slugify(fields.name)}-${crypto.randomBytes(3).toString('hex')}`;
    if (taken.has(id)) continue;
    const product: Product = { ...fields, id, featuredRank };
    if (await writeStoredProduct(product, true)) return product;
  }
  throw new Error(SAVE_FAILED);
}

// null = no such product (or it was deleted).
export async function updateProduct(id: string, patch: Partial<Omit<Product, 'id' | 'featuredRank'>>): Promise<Product | null> {
  const current = await getProduct(id);
  if (!current) return null;
  const updated: Product = { ...current, ...patch, id: current.id };
  await writeStoredProduct(updated, false);
  return updated;
}

// false = no such product (or already deleted).
export async function deleteProduct(id: string): Promise<boolean> {
  if (!(await getProduct(id))) return false;
  await writeStoredProduct({ id, deleted: true, deletedAt: new Date().toISOString() }, false);
  return true;
}

// ---------------------------------------------------------------------------------------------
// Inquiries and subscribers: one atomic write per record, so parallel requests never lose one.
// Redis: zevora:inquiry-log (list, LPUSH), zevora:newsletter (hash email -> record, HSETNX).
// Files: .data/inquiries/<one file each>, .data/subscribers/<sha256 of email>.json (flag wx).
// The old whole-list keys zevora:inquiries / zevora:subscribers (and .data/*.json) are read only, never deleted.

const INQUIRY_LOG_KEY = 'zevora:inquiry-log';
const NEWSLETTER_KEY = 'zevora:newsletter';
const LEGACY_SUBSCRIBERS_KEY = 'zevora:subscribers';

async function isLegacySubscriber(email: string): Promise<boolean> {
  const cfg = getRedisConfig();
  let parsed: unknown;
  if (cfg) {
    try {
      parsed = parseJson<unknown>(await redisCommand(cfg, ['GET', LEGACY_SUBSCRIBERS_KEY]));
    } catch {
      throw new Error(SAVE_FAILED);
    }
  } else {
    parsed = await readFileJson<unknown>(path.join(getLocalDataDir(), 'subscribers.json'));
  }
  return Array.isArray(parsed) && parsed.some((item) => isRecord(item) && item.email === email);
}

export async function saveConciergeInquiry(
  record: ConciergeInquiryRecord
): Promise<ConciergeInquiryRecord> {
  const cfg = getRedisConfig();
  if (cfg) {
    try {
      await redisCommand(cfg, ['LPUSH', INQUIRY_LOG_KEY, JSON.stringify(record)]);
    } catch {
      throw new Error(SAVE_FAILED);
    }
    return record;
  }
  const dir = path.join(getLocalDataDir(), 'inquiries');
  await fs.mkdir(dir, { recursive: true });
  // inquiryId is only 4 digits, so the file name adds a random part.
  const name = safeFileName(`${record.createdAt}-${record.inquiryId}-${crypto.randomUUID()}`);
  await fs.writeFile(path.join(dir, name), JSON.stringify(record, null, 2), { flag: 'wx' });
  return record;
}

export async function saveNewsletterSubscriber(
  email: string
): Promise<{ alreadySubscribed: boolean; record: NewsletterRecord }> {
  const normalized = email.trim().toLowerCase();
  const record: NewsletterRecord = {
    email: normalized,
    subscribedAt: new Date().toISOString()
  };
  if (await isLegacySubscriber(normalized)) return { alreadySubscribed: true, record };

  const cfg = getRedisConfig();
  if (cfg) {
    let added: RedisValue;
    try {
      added = await redisCommand(cfg, ['HSETNX', NEWSLETTER_KEY, normalized, JSON.stringify(record)]);
    } catch {
      throw new Error(SAVE_FAILED);
    }
    return { alreadySubscribed: added !== 1, record };
  }
  const dir = path.join(getLocalDataDir(), 'subscribers');
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.writeFile(path.join(dir, `${crypto.createHash('sha256').update(normalized).digest('hex')}.json`), JSON.stringify(record, null, 2), {
      flag: 'wx'
    });
    return { alreadySubscribed: false, record };
  } catch (err: unknown) {
    if (isRecord(err) && err.code === 'EEXIST') return { alreadySubscribed: true, record };
    throw err;
  }
}
