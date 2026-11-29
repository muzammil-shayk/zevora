'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Product } from '@/data/catalog';
import { formatPKR } from '@/lib/format';
import { parsePrice, warnIfUnsaved } from '@/lib/adminUi';
import { suggestions } from '@/lib/collections';
import { errorText, useAdmin, type ProductResponse, type ProductsResponse } from './adminApi';
import { AdminIcon } from './AdminIcon';
import { ProductEditor } from './ProductEditor';

export const RING_SIZE_SUGGESTIONS = ['US 5', 'US 6', 'US 7', 'US 8', 'US 9', 'US 10', 'US 11', 'US 12', 'US 13'];

type Editing = { mode: 'new' } | { mode: 'edit'; product: Product } | null;

export function ProductsPanel() {
  const { call } = useAdmin();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Editing>(null);
  const [notice, setNotice] = useState('');
  const listScroll = useRef(0);
  const opener = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const openEditor = (next: Editing): void => {
    listScroll.current = window.scrollY;
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setEditing(next);
    window.scrollTo(0, 0);
  };
  // Back to the list where the owner left it, focus on the button that opened the editor
  // (or the list title when that ring is gone).
  const closeEditor = (): void => {
    setEditing(null);
    requestAnimationFrame(() => {
      window.scrollTo(0, listScroll.current);
      const back = opener.current?.isConnected ? opener.current : titleRef.current;
      back?.focus({ preventScroll: true });
    });
  };

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await call<ProductsResponse>('/api/admin/products');
      setProducts(data.products);
    } catch (e) {
      setError(errorText(e));
    }
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const replace = (p: Product): void => setProducts((list) => (list ? list.map((x) => (x.id === p.id ? p : x)) : list));

  const editor = editing && (
      <ProductEditor
        key={editing.mode === 'edit' ? editing.product.id : 'new'}
        product={editing.mode === 'edit' ? editing.product : null}
        products={products ?? []}
        onClose={closeEditor}
        onSaved={(p, created) => {
          setProducts((list) => (list ? (created ? [...list, p] : list.map((x) => (x.id === p.id ? p : x))) : [p]));
          setNotice(created ? `${p.name} was added.` : `${p.name} was saved.`);
          closeEditor();
        }}
        onUpdated={(p) => {
          replace(p);
          setEditing({ mode: 'edit', product: p });
        }}
        onDeleted={(id, name) => {
          setProducts((list) => (list ? list.filter((x) => x.id !== id) : list));
          setNotice(`${name} was deleted.`);
          closeEditor();
        }}
      />
  );

  const noSize = products?.filter((p) => !p.ringSize.trim()).length ?? 0;

  return (
    <>
    {editor}
    <section aria-labelledby="adm-products-title" hidden={Boolean(editing)}>
      <div className="adm-head">
        <div>
          <h1 id="adm-products-title" ref={titleRef} tabIndex={-1}>
            Rings
          </h1>
          <p className="adm-muted">{products ? `${products.length} ring${products.length === 1 ? '' : 's'} in the shop list` : ' '}</p>
        </div>
        <button type="button" className="adm-btn adm-btn--primary" onClick={() => openEditor({ mode: 'new' })}>
          <AdminIcon name="plus" />
          <span>Add a ring</span>
        </button>
      </div>

      <p className="adm-toast-slot" role="status" aria-live="polite">
        {notice && (
          <span className="adm-toast">
            <AdminIcon name="check" /> {notice}
          </span>
        )}
      </p>

      {error && (
        <div className="adm-msg adm-msg--error" role="alert">
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {!products && !error && (
        <p className="adm-muted adm-loading" role="status">
          <span className="adm-spinner" aria-hidden="true" /> Loading rings…
        </p>
      )}

      {products && noSize > 0 && (
        <div className="adm-msg adm-msg--warn">
          <AdminIcon name="alert" />
          <span>
            <strong>
              {noSize} ring{noSize === 1 ? ' has' : 's have'} no ring size,
            </strong>{' '}
            so customers cannot order {noSize === 1 ? 'it' : 'them'} yet. Type the size below and press Save.
          </span>
        </div>
      )}

      {products && products.length === 0 && (
        <div className="adm-empty">
          <p>No rings yet.</p>
          <p className="adm-muted">Press “Add a ring” to put the first one in the shop.</p>
        </div>
      )}

      {products && products.length > 0 && (
        <ul className="adm-list">
          {products.map((p) => (
            <ProductRow key={p.id} product={p} onChange={replace} onEdit={() => openEditor({ mode: 'edit', product: p })} />
          ))}
        </ul>
      )}
      <datalist id="adm-ring-sizes">
        {suggestions([...RING_SIZE_SUGGESTIONS, ...(products ?? []).map((p) => p.ringSize)]).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </section>
    </>
  );
}

function ProductRow({ product, onChange, onEdit }: { product: Product; onChange: (p: Product) => void; onEdit: () => void }) {
  const { call } = useAdmin();
  const id = useId();
  const [size, setSize] = useState(product.ringSize);
  const [price, setPrice] = useState(String(product.price));
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'hiding'>('idle');
  const [error, setError] = useState('');

  // A save from the full editor brings new values in.
  useEffect(() => {
    setSize(product.ringSize);
    setPrice(String(product.price));
  }, [product.ringSize, product.price]);

  const dirty = size.trim() !== product.ringSize || price.trim() !== String(product.price);
  const missingSize = !product.ringSize.trim();

  // A typed size or price that is not saved yet: leaving or reloading the page asks first.
  useEffect(() => {
    if (!dirty) return;
    window.addEventListener('beforeunload', warnIfUnsaved);
    return () => window.removeEventListener('beforeunload', warnIfUnsaved);
  }, [dirty]);

  useEffect(() => {
    if (state !== 'saved') return;
    const t = window.setTimeout(() => setState('idle'), 2500);
    return () => window.clearTimeout(t);
  }, [state]);

  const save = async (): Promise<void> => {
    const n = parsePrice(price);
    if (n === null) {
      setError('Price must be a whole number of rupees, for example 2450.');
      return;
    }
    setError('');
    setState('saving');
    try {
      const { product: saved } = await call<ProductResponse>(`/api/admin/products/${encodeURIComponent(product.id)}`, 'PATCH', {
        ringSize: size.trim(),
        price: n
      });
      onChange(saved);
      setSize(saved.ringSize);
      setPrice(String(saved.price));
      setState('saved');
    } catch (e) {
      setError(errorText(e));
      setState('idle');
    }
  };

  const toggleHidden = async (): Promise<void> => {
    setError('');
    setState('hiding');
    try {
      const { product: saved } = await call<ProductResponse>(`/api/admin/products/${encodeURIComponent(product.id)}`, 'PATCH', {
        hidden: !product.hidden
      });
      onChange(saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setState('idle');
    }
  };

  return (
    <li className={`adm-card adm-product${product.hidden ? ' is-hidden' : ''}`}>
      <div className="adm-product-top">
        <img className="adm-thumb" src={product.images[0]} alt="" width={72} height={72} loading="lazy" />
        <div className="adm-product-info">
          <h2 className="adm-product-name">{product.name}</h2>
          <p className="adm-muted adm-product-meta">
            {formatPKR(product.price)} · {product.ringSize.trim() || 'no size'} · {product.categoryLabel}
          </p>
          <div className="adm-pills">
            {product.hidden ? <span className="adm-pill adm-pill--muted">Hidden from shop</span> : <span className="adm-pill adm-pill--ok">In the shop</span>}
            {missingSize && <span className="adm-pill adm-pill--warn">No size: cannot be ordered</span>}
          </div>
        </div>
      </div>

      <form
        className="adm-quick"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="adm-field adm-field--inline">
          <label htmlFor={`${id}-size`}>Ring size</label>
          <input
            id={`${id}-size`}
            list="adm-ring-sizes"
            value={size}
            placeholder="e.g. US 7"
            maxLength={60}
            aria-invalid={missingSize && !size.trim() ? true : undefined}
            onChange={(e) => setSize(e.target.value)}
          />
        </div>
        <div className="adm-field adm-field--inline">
          <label htmlFor={`${id}-price`}>Price (Rs.)</label>
          <input id={`${id}-price`} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <button type="submit" className={`adm-btn adm-btn--primary adm-quick-save${state === 'saved' && !dirty ? ' is-saved' : ''}`} disabled={!dirty || state === 'saving'}>
          {state === 'saving' ? 'Saving…' : state === 'saved' && !dirty ? (
            <>
              <AdminIcon name="check" /> Saved
            </>
          ) : (
            'Save'
          )}
        </button>
      </form>
      {error && (
        <p className="adm-msg adm-msg--error" role="alert">
          {error}
        </p>
      )}

      <div className="adm-row-actions">
        <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={onEdit}>
          <AdminIcon name="edit" />
          <span>Edit details</span>
        </button>
        <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void toggleHidden()} disabled={state === 'hiding'}>
          <AdminIcon name={product.hidden ? 'eye' : 'eyeOff'} />
          <span>{state === 'hiding' ? 'Updating…' : product.hidden ? 'Show in shop' : 'Hide from shop'}</span>
        </button>
      </div>
    </li>
  );
}
