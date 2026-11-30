'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Product } from '@/data/catalog';
import { collectionName, collectionTabs, finishOptions, inOption, optionLabel } from '@/lib/collections';
import { Icon } from './Icons';
import { ProductCard } from './ProductCard';
import { ALL, SORTS, matchesQuery, parseShopQuery, shopHref, sortProducts, type ShopQuery, type SortId } from './shopQuery';

export function ShopListing({ products }: { products: Product[] }) {
  const params = useSearchParams();
  const collections = useMemo(() => collectionTabs(products), [products]);
  const finishes = useMemo(() => finishOptions(products), [products]);
  // The URL is the only filter state, so Back, header search and plain links always show what the address says.
  const read = (from: Iterable<[string, string]>) =>
    parseShopQuery(
      Object.fromEntries(from),
      collections.map((c) => c.id),
      finishes.map((f) => f.id)
    );
  const query = read(params);
  // Only the half-typed search box is local; a new q from outside (header search, a link) replaces it.
  const [search, setSearch] = useState(query.q);
  const [shownQ, setShownQ] = useState(query.q);
  if (query.q !== shownQ) {
    setShownQ(query.q);
    if (query.q !== search.trim()) setSearch(query.q);
  }

  // Next keeps useSearchParams in step with replaceState, without a server round trip. Reading the live address
  // (not this render's copy) keeps two quick changes, such as clearing the box then picking a chip, from undoing each other.
  const update = (patch: Partial<ShopQuery>) =>
    window.history.replaceState(null, '', shopHref({ ...read(new URLSearchParams(window.location.search)), ...patch }));

  const chipsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On phones the chip row scrolls sideways: bring the chosen collection to the middle.
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo({
      left: row.scrollLeft + chip.getBoundingClientRect().left - row.getBoundingClientRect().left + chip.offsetWidth / 2 - row.clientWidth / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
  }, [query.collection]);

  const shown = sortProducts(
    products.filter(
      (p) =>
        (query.collection === ALL || inOption(p.category, query.collection, 'collection')) &&
        (query.finish === ALL || inOption(p.finish, query.finish, 'finish')) &&
        matchesQuery(p, query.q, collectionName(p.category))
    ),
    query.sort
  );
  const filtered = query.collection !== ALL || query.finish !== ALL || query.q !== '';
  const title = query.collection === ALL ? 'All rings' : optionLabel(collections, query.collection);

  return (
    <section className="zv-section zv-wrap zv-shop" aria-labelledby="zv-shop-title">
      <div className="zv-shop-head">
        <h1 id="zv-shop-title" className="zv-h2">
          {title}
        </h1>
        <p className="zv-shop-count" aria-live="polite">
          {shown.length} {shown.length === 1 ? 'ring' : 'rings'}
        </p>
      </div>

      <div className="zv-filters" role="group" aria-label="Filter by collection" ref={chipsRef}>
        {[{ id: ALL, label: 'All collections' }, ...collections].map((c) => (
          <button key={c.id} type="button" className="zv-chip" aria-pressed={query.collection === c.id} onClick={() => update({ collection: c.id })}>
            {c.label}
          </button>
        ))}
      </div>

      <div className="zv-shop-tools">
        <div className="zv-filters zv-filters-quiet" role="group" aria-label="Filter by finish">
          {[{ id: ALL, label: 'All Finishes' }, ...finishes].map((f) => (
            <button key={f.id} type="button" className="zv-chip" aria-pressed={query.finish === f.id} onClick={() => update({ finish: f.id })}>
              {f.label}
            </button>
          ))}
        </div>
        <form
          className="zv-shop-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            update({ q: search.trim() });
          }}
        >
          <Icon name="search" size={18} />
          <input
            type="search"
            aria-label="Search rings"
            placeholder="Search rings"
            value={search}
            enterKeyHint="search"
            onChange={(e) => {
              setSearch(e.target.value);
              update({ q: e.target.value.trim() });
            }}
          />
        </form>
        <label className="zv-sort">
          <span>Sort</span>
          <select value={query.sort} onChange={(e) => update({ sort: e.target.value as SortId })}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {shown.length > 0 ? (
        <div className="zv-grid zv-grid-4">
          {shown.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      ) : (
        <div className="zv-empty">
          <p>{query.q ? `No rings match “${query.q}” with these filters.` : 'No rings match these filters yet.'}</p>
          {filtered && (
            <button
              type="button"
              className="zv-btn zv-btn-quiet"
              onClick={() => {
                setSearch('');
                update({ collection: ALL, finish: ALL, q: '' });
              }}
            >
              Show all rings
            </button>
          )}
        </div>
      )}
    </section>
  );
}
