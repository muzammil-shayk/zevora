import type { Product } from '@/data/catalog';
import { collectionId, collectionLabel, finishId, finishLabel, finishName, nameProblem } from '@/lib/collections';
import { isRecord } from '@/types/commerce';

// What the admin may set. id and featuredRank are given by the server.
export type ProductFields = Omit<Product, 'id' | 'featuredRank'>;
export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const IMAGE_URL_RES = [
  /^\/images\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.(?:jpe?g|png|webp)$/,
  new RegExp(`^/api/uploads/${UUID}\\.(?:jpg|png|webp)$`),
  /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/products\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/
];

export function isAllowedImageUrl(url: string): boolean {
  return IMAGE_URL_RES.some((re) => re.test(url));
}

const FIELDS = [
  'name', 'subtitle', 'category', 'categoryLabel', 'finish', 'finishLabel', 'finishShort', 'stoneSpec',
  'price', 'badge', 'ringSize', 'hidden', 'images', 'description', 'highlights'
] as const;

// Control characters are refused; tabs and newlines only where a field allows them.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

class Invalid extends Error {}

function text(raw: unknown, field: string, min: number, max: number, multiline = false): string {
  if (typeof raw !== 'string') throw new Invalid(`${field} must be text.`);
  const v = raw.trim();
  if (CONTROL.test(v) || (!multiline && /[\r\n\t]/.test(v))) throw new Invalid(`${field} has characters that are not allowed.`);
  if (v.length < min) throw new Invalid(min <= 1 ? `${field} is required.` : `${field} needs at least ${min} characters.`);
  if (v.length > max) throw new Invalid(`${field} can be at most ${max} characters.`);
  return v;
}

// Collection and finish: free text with a strict character set; seed names map to their old ids.
function name(raw: unknown, field: string, toId: (v: string) => string): string {
  if (typeof raw !== 'string') throw new Invalid(`${field} must be text.`);
  const problem = nameProblem(raw);
  if (problem) throw new Invalid(`${field} ${problem}`);
  return toId(raw);
}

function parseImages(raw: unknown): { images: string[]; imageLabels: string[] } {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 8) throw new Invalid('images needs 1 to 8 pictures.');
  const images: string[] = [];
  const imageLabels: string[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.url !== 'string' || !isAllowedImageUrl(item.url)) {
      throw new Invalid('Each picture must be { url, label } with an uploaded image url.');
    }
    images.push(item.url);
    imageLabels.push(item.label === undefined ? '' : text(item.label, 'image label', 0, 60));
  }
  return { images, imageLabels };
}

function parseHighlights(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length > 8) throw new Invalid('highlights can hold at most 8 lines.');
  return raw.map((h) => text(h, 'highlight', 1, 200));
}

function parsePrice(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 1_000_000) {
    throw new Invalid('price must be a whole number of rupees from 1 to 1,000,000.');
  }
  return raw;
}

function parseFields(body: Record<string, unknown>, partial: boolean): Partial<ProductFields> {
  // null is sent, not left out: it reaches the type checks below and is refused.
  const has = (k: string): boolean => body[k] !== undefined;
  const out: Partial<ProductFields> = {};
  if (has('name') || !partial) out.name = text(body.name, 'name', 2, 120);
  if (has('subtitle')) out.subtitle = text(body.subtitle, 'subtitle', 0, 160);
  if (has('category') || !partial) out.category = name(body.category, 'category', collectionId);
  if (has('categoryLabel')) out.categoryLabel = text(body.categoryLabel, 'categoryLabel', 1, 60);
  if (has('finish') || !partial) out.finish = name(body.finish, 'finish', finishId);
  if (has('finishLabel')) out.finishLabel = text(body.finishLabel, 'finishLabel', 1, 120);
  if (has('finishShort')) out.finishShort = text(body.finishShort, 'finishShort', 1, 60);
  if (has('stoneSpec')) out.stoneSpec = text(body.stoneSpec, 'stoneSpec', 0, 160);
  if (has('price') || !partial) out.price = parsePrice(body.price);
  if (has('badge')) out.badge = text(body.badge, 'badge', 0, 40);
  if (has('ringSize') || !partial) out.ringSize = text(has('ringSize') ? body.ringSize : '', 'ringSize', 0, 60);
  if (has('hidden')) {
    if (typeof body.hidden !== 'boolean') throw new Invalid('hidden must be true or false.');
    out.hidden = body.hidden;
  }
  if (has('images') || !partial) Object.assign(out, parseImages(body.images));
  if (has('description')) out.description = text(body.description, 'description', 0, 2000, true);
  if (has('highlights')) out.highlights = parseHighlights(body.highlights);
  return out;
}

export function parseProductInput(raw: unknown, partial: false): ParseResult<ProductFields>;
export function parseProductInput(raw: unknown, partial: true): ParseResult<Partial<ProductFields>>;
export function parseProductInput(raw: unknown, partial: boolean): ParseResult<Partial<ProductFields>> {
  if (!isRecord(raw)) return { ok: false, error: 'Send the product as a JSON object.' };
  const unknown = Object.keys(raw).find((k) => !(FIELDS as readonly string[]).includes(k));
  if (unknown) return { ok: false, error: `Unknown field: ${unknown.slice(0, 40)}.` };
  try {
    const fields = parseFields(raw, partial);
    if (partial) {
      if (Object.keys(fields).length === 0) return { ok: false, error: 'Nothing to change.' };
      return { ok: true, value: fields };
    }
    const category = fields.category ?? '';
    const finish = fields.finish ?? '';
    const value: ProductFields = {
      name: fields.name ?? '',
      subtitle: fields.subtitle ?? '',
      category,
      categoryLabel: fields.categoryLabel ?? collectionLabel(category),
      finish,
      finishLabel: fields.finishLabel ?? finishLabel(finish),
      finishShort: fields.finishShort ?? finishName(finish),
      stoneSpec: fields.stoneSpec ?? '',
      price: fields.price ?? 0,
      badge: fields.badge ?? '',
      ringSize: fields.ringSize ?? '',
      hidden: fields.hidden ?? false,
      images: fields.images ?? [],
      imageLabels: fields.imageLabels ?? [],
      description: fields.description ?? '',
      highlights: fields.highlights ?? []
    };
    return { ok: true, value };
  } catch (err: unknown) {
    if (err instanceof Invalid) return { ok: false, error: err.message };
    throw err;
  }
}
