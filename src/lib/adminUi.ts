import type { Product } from '@/data/catalog';
import type { OrderStatus } from '@/types/commerce';
import { collectionId, collectionLabel, collectionName, finishId, finishLabel, finishName, nameProblem } from '@/lib/collections';

// Pure helpers for the admin screens (no React, no fetch), so they can be tested with node --test.

// Where to go after sign-in: only an /admin path on this site, never the login page itself.
export function safeNext(raw: string | null | undefined): string {
  const next = (raw ?? '').trim();
  if (!/^\/admin(?:[/?#]|$)/.test(next) || next.includes('\\') || next.startsWith('//')) return '/admin';
  if (/^\/admin\/login(?:[/?#]|$)/.test(next)) return '/admin';
  return next;
}

export function retryAfterText(header: string | null): string {
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Too many tries. Please wait a few minutes and try again.';
  const minutes = Math.ceil(seconds / 60);
  return `Too many tries. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`;
}

// "2,450", "Rs 2450", " 2450 " -> 2450. null when it is not a whole number of rupees from 1 to 1,000,000.
export function parsePrice(raw: string): number | null {
  const cleaned = raw.replace(/rs\.?/i, '').replace(/[,\s]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n >= 1 && n <= 1_000_000 ? n : null;
}

export interface PictureDraft {
  key: string;
  url: string;
  label: string;
}

export interface ProductDraft {
  name: string;
  subtitle: string;
  category: string;
  categoryLabel: string;
  finish: string;
  finishLabel: string;
  finishShort: string;
  stoneSpec: string;
  price: string;
  badge: string;
  ringSize: string;
  hidden: boolean;
  pictures: PictureDraft[];
  description: string;
  highlights: string;
}

export interface ProductInput {
  name: string;
  subtitle: string;
  category: string;
  categoryLabel: string;
  finish: string;
  finishLabel: string;
  finishShort: string;
  stoneSpec: string;
  price: number;
  badge: string;
  ringSize: string;
  hidden: boolean;
  images: { url: string; label: string }[];
  description: string;
  highlights: string[];
}

export function emptyDraft(): ProductDraft {
  return {
    name: '',
    subtitle: '',
    category: '',
    categoryLabel: '',
    finish: '',
    finishLabel: '',
    finishShort: '',
    stoneSpec: '',
    price: '',
    badge: '',
    ringSize: '',
    hidden: false,
    pictures: [],
    description: '',
    highlights: ''
  };
}

export function draftFromProduct(p: Product): ProductDraft {
  return {
    name: p.name,
    subtitle: p.subtitle,
    // The editor shows names ("Noir Crystal"); the server maps them back to the stored ids.
    category: collectionName(p.category),
    categoryLabel: p.categoryLabel,
    finish: finishName(p.finish),
    finishLabel: p.finishLabel,
    finishShort: p.finishShort,
    stoneSpec: p.stoneSpec,
    price: String(p.price),
    badge: p.badge,
    ringSize: p.ringSize,
    hidden: p.hidden,
    pictures: p.images.map((url, i) => ({ key: `${i}-${url}`, url, label: p.imageLabels[i] ?? '' })),
    description: p.description,
    highlights: p.highlights.join('\n')
  };
}

// Typing a collection or finish moves its shop labels along, unless the owner typed their own label.
const defaultCategoryLabel = (typed: string): string => (typed.trim() ? collectionLabel(collectionId(typed)) : '');

export function withCategory(d: ProductDraft, category: string): ProductDraft {
  const keep = d.categoryLabel.trim() && d.categoryLabel !== defaultCategoryLabel(d.category);
  return { ...d, category, categoryLabel: keep ? d.categoryLabel : defaultCategoryLabel(category) };
}

const defaultFinish = (typed: string): { label: string; short: string } =>
  typed.trim() ? { label: finishLabel(finishId(typed)), short: finishName(finishId(typed)) } : { label: '', short: '' };

export function withFinish(d: ProductDraft, finish: string): ProductDraft {
  const old = defaultFinish(d.finish);
  const next = defaultFinish(finish);
  return {
    ...d,
    finish,
    finishLabel: d.finishLabel.trim() && d.finishLabel !== old.label ? d.finishLabel : next.label,
    finishShort: d.finishShort.trim() && d.finishShort !== old.short ? d.finishShort : next.short
  };
}

export type DraftCheck = { ok: true; value: ProductInput } | { ok: false; field: string; error: string };

// Quick checks in the browser with plain messages; the server checks everything again.
export function draftToInput(d: ProductDraft): DraftCheck {
  const name = d.name.trim();
  if (name.length < 2) return { ok: false, field: 'name', error: 'Give the ring a name (at least 2 letters).' };
  const price = parsePrice(d.price);
  if (price === null) return { ok: false, field: 'price', error: 'Price must be a whole number of rupees, for example 2450.' };
  if (d.pictures.length < 1) return { ok: false, field: 'pictures', error: 'Add at least one picture.' };
  if (d.pictures.length > 8) return { ok: false, field: 'pictures', error: 'A ring can have at most 8 pictures.' };
  const categoryProblem = nameProblem(d.category);
  if (categoryProblem) return { ok: false, field: 'category', error: `Collection ${categoryProblem}` };
  const finishProblem = nameProblem(d.finish);
  if (finishProblem) return { ok: false, field: 'finish', error: `Metal finish ${finishProblem}` };
  const highlights = d.highlights.split('\n').map((h) => h.trim()).filter(Boolean);
  if (highlights.length > 8) return { ok: false, field: 'highlights', error: 'Keep highlights to 8 lines or fewer.' };
  return {
    ok: true,
    value: {
      name,
      subtitle: d.subtitle.trim(),
      category: d.category.trim(),
      categoryLabel: d.categoryLabel.trim() || defaultCategoryLabel(d.category),
      finish: d.finish.trim(),
      finishLabel: d.finishLabel.trim() || defaultFinish(d.finish).label,
      finishShort: d.finishShort.trim() || defaultFinish(d.finish).short,
      stoneSpec: d.stoneSpec.trim(),
      price,
      badge: d.badge.trim(),
      ringSize: d.ringSize.trim(),
      hidden: d.hidden,
      images: d.pictures.map((p) => ({ url: p.url, label: p.label.trim() })),
      description: d.description.trim(),
      highlights
    }
  };
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
// Phone photos are shrunk in the browser before upload, so the picked file may be larger than the upload limit.
export const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
export const MAX_PICTURE_EDGE = 2000;

export function pictureProblem(file: { type: string; size: number; name: string }): string | null {
  if (!(PICTURE_TYPES as readonly string[]).includes(file.type)) {
    return `${file.name}: only JPG, PNG or WebP pictures. Save it as JPG first.`;
  }
  if (file.size > MAX_SOURCE_BYTES) return `${file.name} is larger than 40 MB. Use a smaller picture.`;
  return null;
}

// Size a picture so its long side is at most `max` px, keeping the shape. Never enlarges.
export function fitWithin(width: number, height: number, max = MAX_PICTURE_EDGE): { width: number; height: number } {
  if (!(width > 0 && height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Halving steps from the source size down to the target: one big drawImage jump looks jagged.
export function downscaleSteps(from: { width: number; height: number }, to: { width: number; height: number }): { width: number; height: number }[] {
  const steps: { width: number; height: number }[] = [];
  let { width, height } = from;
  while (width / 2 > to.width && height / 2 > to.height) {
    width = Math.round(width / 2);
    height = Math.round(height / 2);
    steps.push({ width, height });
  }
  steps.push(to);
  return steps;
}

// PNG and WebP keep their transparency; everything else becomes JPEG.
export function encodeTypeFor(type: string): 'image/png' | 'image/webp' | 'image/jpeg' {
  return type === 'image/png' || type === 'image/webp' ? type : 'image/jpeg';
}

// Unsaved-work guards register `warnIfUnsaved` on `beforeunload`. Sign-out asks the same guards first, so the
// owner can cancel before the session ends; after a yes, the guards stand down and the page leaves once.
let discardingUnsaved = false;

export function warnIfUnsaved(e: Event): void {
  if (!discardingUnsaved) e.preventDefault();
}

export function hasUnsavedWork(target: EventTarget): boolean {
  const probe = new Event('beforeunload', { cancelable: true });
  target.dispatchEvent(probe);
  return probe.defaultPrevented;
}

export function discardUnsavedWork(): void {
  discardingUnsaved = true;
}

// Orders panel: status picks not saved yet, by order row (orderId|createdAt; legacy 4-digit ids can repeat).
// They live in the panel, not the row, so a filter change or refresh never drops one.
interface OrderLike {
  orderId: string;
  createdAt: string;
  status: OrderStatus;
}
export type StatusPicks = ReadonlyMap<string, OrderStatus>;

export const orderRowKey = (o: { orderId: string; createdAt: string }): string => `${o.orderId}|${o.createdAt}`;

export function pickStatus(picks: StatusPicks, order: OrderLike, status: OrderStatus): StatusPicks {
  const next = new Map(picks);
  if (status === order.status) next.delete(orderRowKey(order));
  else next.set(orderRowKey(order), status);
  return next;
}

// After a refresh: a pick stays unless its order is gone or already has the picked status.
export function livePicks(picks: StatusPicks, orders: OrderLike[]): StatusPicks {
  const next = new Map<string, OrderStatus>();
  for (const o of orders) {
    const pick = picks.get(orderRowKey(o));
    if (pick && pick !== o.status) next.set(orderRowKey(o), pick);
  }
  return next;
}

// Rows in view: those matching the filter, plus rows changed here (kept) or holding an unsaved pick.
export function shownOrders<T extends OrderLike>(orders: T[], match: (s: OrderStatus) => boolean, kept: ReadonlySet<string>, picks: StatusPicks): T[] {
  return orders.filter((o) => picks.has(orderRowKey(o)) || kept.has(orderRowKey(o)) || match(o.status));
}
