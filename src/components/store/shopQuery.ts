import type { Product } from '@/data/catalog';

export const ALL = 'all';

export const SORTS = [
  { id: 'featured', label: 'Featured' },
  { id: 'price-asc', label: 'Price, low to high' },
  { id: 'price-desc', label: 'Price, high to low' }
] as const;

export type SortId = (typeof SORTS)[number]['id'];

export interface ShopQuery {
  collection: string;
  finish: string;
  sort: SortId;
  q: string;
}

type Params = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

// Unknown or stale ids in a shared link fall back to "all" instead of an empty page.
export function parseShopQuery(params: Params, collectionIds: string[], finishIds: string[]): ShopQuery {
  const collection = one(params.collection);
  const finish = one(params.finish);
  const sort = one(params.sort);
  return {
    collection: collectionIds.includes(collection) ? collection : ALL,
    finish: finishIds.includes(finish) ? finish : ALL,
    sort: SORTS.find((s) => s.id === sort)?.id ?? 'featured',
    q: one(params.q).slice(0, 80)
  };
}

// The listing URL for a query; defaults are left out so a plain /shop stays plain.
export function shopHref(query: ShopQuery): string {
  const params = new URLSearchParams();
  if (query.collection !== ALL) params.set('collection', query.collection);
  if (query.finish !== ALL) params.set('finish', query.finish);
  if (query.sort !== 'featured') params.set('sort', query.sort);
  if (query.q) params.set('q', query.q);
  const qs = params.toString();
  return qs ? `/shop?${qs}` : '/shop';
}

export function matchesQuery(p: Product, q: string, collectionLabel: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [p.name, p.subtitle, p.categoryLabel, collectionLabel, p.finishLabel, p.finishShort, p.stoneSpec, p.description].some((field) =>
    field.toLowerCase().includes(needle)
  );
}

export function sortProducts(list: Product[], sort: SortId): Product[] {
  if (sort === 'price-asc') return [...list].sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') return [...list].sort((a, b) => b.price - a.price);
  return [...list].sort((a, b) => a.featuredRank - b.featuredRank);
}
