// Collections (category) and metal finishes are free text typed in the admin.
// The seed ones keep their old ids (stored data, CSS dot colours) and their old shop order;
// any other text is its own collection or finish, grouped regardless of case and spacing.

interface SeedName {
  id: string;
  // Filter tab / dropdown name.
  name: string;
  // Default label shown on the ring.
  label: string;
}

const SEED_COLLECTIONS: SeedName[] = [
  { id: 'noir', name: 'Noir Crystal', label: 'Noir Crystal' },
  { id: 'gold', name: 'Gold-Tone Steel', label: 'Gold-Tone Steel' },
  { id: 'architectural', name: 'Architectural', label: 'Architectural Rings' },
  { id: 'mens', name: "Men's Signets", label: "Men's Signets" }
];

const SEED_FINISHES: SeedName[] = [
  { id: 'silver-steel', name: 'Silver-Tone Steel', label: 'Polished Silver-Tone Stainless Steel' },
  { id: 'gold-steel', name: 'Gold-Color Steel', label: 'Gold-Color Stainless Steel' },
  { id: 'two-tone-steel', name: 'Two-Tone Steel', label: 'Two-Tone Silver & Gold-Color Stainless Steel' }
];

export const NAME_MAX = 60;
// Letters (any script), digits, spaces and a few punctuation marks; must hold at least one letter or digit.
const NAME_CHARS = /^[\p{L}\p{M}\p{N} '’&.,()/+-]+$/u;

export function cleanName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

// Problem text to follow the field name ("Collection is required."), or null when fine.
export function nameProblem(raw: string): string | null {
  if (/[\r\n\t]/.test(raw)) return 'has characters that are not allowed.';
  const v = cleanName(raw);
  if (!v) return 'is required.';
  if (v.length > NAME_MAX) return `can be at most ${NAME_MAX} characters.`;
  if (!NAME_CHARS.test(v) || !/[\p{L}\p{N}]/u.test(v)) return "can use letters, numbers, spaces and . , ' & ( ) / + - only.";
  return null;
}

function key(raw: string): string {
  return cleanName(raw).replace(/’/g, "'").toLowerCase();
}

export function sameKey(a: string, b: string): boolean {
  return key(a) === key(b);
}

// Filter id for a custom (non-seed) value. The prefix keeps typed text such as "All" apart from the shop's 'all' id.
function customOptionId(raw: string): string {
  return `custom:${key(raw)}`;
}

function seedFor(list: SeedName[], raw: string): SeedName | undefined {
  const k = key(raw);
  return list.find((s) => [s.id, s.name, s.label].some((n) => key(n) === k));
}

// What to store: the seed id when the text names a seed collection, else the cleaned text.
export function collectionId(raw: string): string {
  return seedFor(SEED_COLLECTIONS, raw)?.id ?? cleanName(raw);
}

export function collectionName(id: string): string {
  return seedFor(SEED_COLLECTIONS, id)?.name ?? id;
}

export function collectionLabel(id: string): string {
  return seedFor(SEED_COLLECTIONS, id)?.label ?? id;
}

export function finishId(raw: string): string {
  return seedFor(SEED_FINISHES, raw)?.id ?? cleanName(raw);
}

export function finishName(id: string): string {
  return seedFor(SEED_FINISHES, id)?.name ?? id;
}

export function finishLabel(id: string): string {
  return seedFor(SEED_FINISHES, id)?.label ?? id;
}

export interface FilterOption {
  id: string;
  label: string;
}

interface Ranked {
  featuredRank: number;
}

// Options for the shop filters, from the rings actually in the shop: seed ones in their old order,
// then custom ones in featured order (first spelling wins). Nothing for a collection with no rings.
function optionsFrom<T extends Ranked>(products: T[], value: (p: T) => string, seeds: SeedName[]): FilterOption[] {
  const custom = new Map<string, string>();
  const seen = new Set<string>();
  for (const p of [...products].sort((a, b) => a.featuredRank - b.featuredRank)) {
    const raw = value(p);
    const seed = seedFor(seeds, raw);
    if (seed) seen.add(seed.id);
    else if (cleanName(raw) && !custom.has(customOptionId(raw))) custom.set(customOptionId(raw), cleanName(raw));
  }
  return [
    ...seeds.filter((s) => seen.has(s.id)).map((s) => ({ id: s.id, label: s.name })),
    ...[...custom].map(([id, label]) => ({ id, label }))
  ];
}

export function collectionTabs<T extends Ranked & { category: string }>(products: T[]): FilterOption[] {
  return optionsFrom(products, (p) => p.category, SEED_COLLECTIONS);
}

export function finishOptions<T extends Ranked & { finish: string }>(products: T[]): FilterOption[] {
  return optionsFrom(products, (p) => p.finish, SEED_FINISHES);
}

// Label shown for a picked filter id (a custom id like "custom:bridal sets" is not a label).
export function optionLabel(options: FilterOption[], id: string): string {
  return options.find((o) => o.id === id)?.label ?? id;
}

// Does a ring's stored value belong to a filter option id?
export function inOption(value: string, optionId: string, kind: 'collection' | 'finish'): boolean {
  const seeds = kind === 'collection' ? SEED_COLLECTIONS : SEED_FINISHES;
  return (seedFor(seeds, value)?.id ?? customOptionId(value)) === optionId;
}

// Datalist suggestions: distinct non-empty values (first spelling wins), sorted.
export function suggestions(values: string[]): string[] {
  const out = new Map<string, string>();
  for (const v of values) if (cleanName(v) && !out.has(key(v))) out.set(key(v), cleanName(v));
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}

export function seedCollectionNames(): string[] {
  return SEED_COLLECTIONS.map((s) => s.name);
}

export function seedFinishNames(): string[] {
  return SEED_FINISHES.map((s) => s.name);
}
