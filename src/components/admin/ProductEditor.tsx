'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Product } from '@/data/catalog';
import { collectionName, finishName, seedCollectionNames, seedFinishNames, suggestions } from '@/lib/collections';
import { draftFromProduct, draftToInput, emptyDraft, withCategory, withFinish, warnIfUnsaved, type PictureDraft, type ProductDraft } from '@/lib/adminUi';
import { errorText, useAdmin, type OkResponse, type ProductResponse } from './adminApi';
import { AdminIcon } from './AdminIcon';
import { PictureManager } from './PictureManager';

interface ProductEditorProps {
  product: Product | null;
  // Every ring in the list, for the typing suggestions.
  products: Product[];
  onClose: () => void;
  onSaved: (product: Product, created: boolean) => void;
  // A change saved while the editor stays open (Hide instead with other edits still unsaved).
  onUpdated: (product: Product) => void;
  onDeleted: (id: string, name: string) => void;
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="adm-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && (
        <p className="adm-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="adm-field-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export function ProductEditor({ product, products, onClose, onSaved, onUpdated, onDeleted }: ProductEditorProps) {
  const { call } = useAdmin();
  const id = useId();
  const isNew = product === null;
  const initial = useRef<ProductDraft>(product ? draftFromProduct(product) : emptyDraft());
  const [draft, setDraft] = useState<ProductDraft>(initial.current);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [badField, setBadField] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const deleteBtn = useRef<HTMLButtonElement>(null);
  const confirmText = useRef<HTMLParagraphElement>(null);

  // Opening the editor puts focus on its title, so keyboard and screen-reader users start at the top.
  useEffect(() => titleRef.current?.focus({ preventScroll: true }), []);

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial.current);

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!dirty && !uploading) return;
    window.addEventListener('beforeunload', warnIfUnsaved);
    return () => window.removeEventListener('beforeunload', warnIfUnsaved);
  }, [dirty, uploading]);

  const set = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]): void => setDraft((d) => ({ ...d, [key]: value }));
  const setPictures = useCallback((update: (pictures: PictureDraft[]) => PictureDraft[]) => setDraft((d) => ({ ...d, pictures: update(d.pictures) })), []);

  const showError = (text: string, field = ''): void => {
    setError(text);
    setBadField(field);
    // Bad field: focus it (screen readers hear its error). Other errors: bring the banner into view.
    requestAnimationFrame(() => {
      const target = field ? document.getElementById(`${id}-${field}`) : errorRef.current;
      target?.scrollIntoView({ block: 'center' });
      if (field) target?.focus({ preventScroll: true });
    });
  };

  const save = async (): Promise<void> => {
    if (uploading) return showError('Wait for the pictures to finish uploading, then press Save.');
    const checked = draftToInput(draft);
    if (!checked.ok) return showError(checked.error, checked.field);
    setSaving(true);
    setError('');
    setBadField('');
    try {
      const res = isNew
        ? await call<ProductResponse>('/api/admin/products', 'POST', checked.value)
        : await call<ProductResponse>(`/api/admin/products/${encodeURIComponent(product.id)}`, 'PATCH', checked.value);
      initial.current = draft;
      onSaved(res.product, isNew);
    } catch (e) {
      showError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (): Promise<void> => {
    if (!product) return;
    setDeleting(true);
    try {
      await call<OkResponse>(`/api/admin/products/${encodeURIComponent(product.id)}`, 'DELETE');
      initial.current = draft;
      onDeleted(product.id, product.name);
    } catch (e) {
      showError(errorText(e));
      setDeleting(false);
    }
  };

  // Hides only. Other unsaved edits stay in the form (and stay unsaved) instead of being dropped.
  const hide = async (): Promise<void> => {
    if (!product) return;
    const otherEdits = JSON.stringify({ ...draft, hidden: true }) !== JSON.stringify({ ...initial.current, hidden: true });
    setDeleting(true);
    try {
      const res = await call<ProductResponse>(`/api/admin/products/${encodeURIComponent(product.id)}`, 'PATCH', { hidden: true });
      if (!otherEdits) {
        initial.current = { ...draft, hidden: true };
        onSaved(res.product, false);
        return;
      }
      initial.current = { ...initial.current, hidden: true };
      setDraft((d) => ({ ...d, hidden: true }));
      setConfirmDelete(false);
      setDeleting(false);
      setNotice(`${res.product.name} is now hidden from the shop. Your other changes are not saved yet: press Save changes to keep them.`);
      onUpdated(res.product);
      requestAnimationFrame(() => deleteBtn.current?.focus({ preventScroll: true }));
    } catch (e) {
      showError(errorText(e));
      setDeleting(false);
    }
  };

  const askDelete = (open: boolean): void => {
    setConfirmDelete(open);
    // The button that was pressed disappears: keep focus in the same spot.
    requestAnimationFrame(() => (open ? confirmText.current : deleteBtn.current)?.focus({ preventScroll: true }));
  };

  const cancel = (): void => {
    if (dirty && !window.confirm('Leave without saving? Your changes will be lost.')) return;
    onClose();
  };

  const lists = {
    category: suggestions([...seedCollectionNames(), ...products.map((p) => collectionName(p.category))]),
    finish: suggestions([...seedFinishNames(), ...products.map((p) => finishName(p.finish))]),
    stone: suggestions(products.map((p) => p.stoneSpec)),
    badge: suggestions(products.map((p) => p.badge))
  };

  const err = (field: string): string | undefined => (badField === field ? error : undefined);
  const aria = (field: string) => (badField === field ? { 'aria-invalid': true, 'aria-describedby': `${id}-${field}-error` } : {});

  return (
    <section className="adm-editor" aria-labelledby={`${id}-title`}>
      <div className="adm-editor-head">
        <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={cancel}>
          <AdminIcon name="back" />
          <span>All rings</span>
        </button>
        <h1 id={`${id}-title`} ref={titleRef} tabIndex={-1}>{isNew ? 'Add a ring' : `Edit ${product.name}`}</h1>
      </div>

      <form
        className="adm-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {notice && (
          <div className="adm-msg adm-msg--warn" role="status">
            <AdminIcon name="alert" />
            <span>{notice}</span>
          </div>
        )}

        {error && !badField && (
          <div className="adm-msg adm-msg--error" role="alert" ref={errorRef}>
            <span>{error}</span>
          </div>
        )}

        <fieldset className="adm-card adm-fieldset" id={`${id}-pictures`} tabIndex={-1}>
          <legend>Pictures</legend>
          <PictureManager pictures={draft.pictures} onChange={setPictures} invalid={badField === 'pictures'} onBusyChange={setUploading} />
          {badField === 'pictures' && (
            <p className="adm-field-error" role="alert">
              {error}
            </p>
          )}
        </fieldset>

        <fieldset className="adm-card adm-fieldset">
          <legend>Price and size</legend>
          <div className="adm-grid-2">
            <Field id={`${id}-price`} label="Price (Rs.)" hint="Whole rupees, for example 2450." error={err('price')}>
              <input id={`${id}-price`} inputMode="numeric" value={draft.price} onChange={(e) => set('price', e.target.value)} {...aria('price')} />
            </Field>
            <Field id={`${id}-size`} label="Ring size" hint="The one size you have, e.g. US 7. Empty = customers cannot order it.">
              <input id={`${id}-size`} list="adm-ring-sizes" placeholder="e.g. US 7" maxLength={60} value={draft.ringSize} onChange={(e) => set('ringSize', e.target.value)} />
            </Field>
          </div>
        </fieldset>

        <fieldset className="adm-card adm-fieldset">
          <legend>About the ring</legend>
          <Field id={`${id}-name`} label="Name" error={err('name')}>
            <input id={`${id}-name`} maxLength={120} value={draft.name} onChange={(e) => set('name', e.target.value)} {...aria('name')} />
          </Field>
          <Field id={`${id}-subtitle`} label="Short line under the name (optional)">
            <input id={`${id}-subtitle`} maxLength={160} value={draft.subtitle} onChange={(e) => set('subtitle', e.target.value)} />
          </Field>
          <div className="adm-grid-2">
            <Field id={`${id}-category`} label="Collection" hint="Type any name. To pick one you used before, clear the field first." error={err('category')}>
              <input
                id={`${id}-category`}
                list={`${id}-category-list`}
                maxLength={60}
                autoComplete="off"
                value={draft.category}
                onChange={(e) => setDraft((d) => withCategory(d, e.target.value))}
                {...aria('category')}
              />
            </Field>
            <Field id={`${id}-finish`} label="Metal finish" hint="e.g. Silver-Tone Steel, or your own. To pick one you used before, clear the field first." error={err('finish')}>
              <input
                id={`${id}-finish`}
                list={`${id}-finish-list`}
                maxLength={60}
                autoComplete="off"
                value={draft.finish}
                onChange={(e) => setDraft((d) => withFinish(d, e.target.value))}
                {...aria('finish')}
              />
            </Field>
          </div>
          <div className="adm-grid-2">
            <Field id={`${id}-stone`} label="Stones (optional)" hint="e.g. AAA clear cubic zirconia">
              <input id={`${id}-stone`} list={`${id}-stone-list`} autoComplete="off" maxLength={160} value={draft.stoneSpec} onChange={(e) => set('stoneSpec', e.target.value)} />
            </Field>
            <Field id={`${id}-badge`} label="Badge (optional)" hint="A short tag like New or Bestseller">
              <input id={`${id}-badge`} list={`${id}-badge-list`} autoComplete="off" maxLength={40} value={draft.badge} onChange={(e) => set('badge', e.target.value)} />
            </Field>
          </div>
          <Field id={`${id}-desc`} label="Description (optional)">
            <textarea id={`${id}-desc`} rows={5} maxLength={2000} value={draft.description} onChange={(e) => set('description', e.target.value)} />
          </Field>
          <Field id={`${id}-highlights`} label="Highlights (optional)" hint="One per line, up to 8 lines." error={err('highlights')}>
            <textarea id={`${id}-highlights`} rows={4} value={draft.highlights} onChange={(e) => set('highlights', e.target.value)} {...aria('highlights')} />
          </Field>

          <details className="adm-more">
            <summary>
              <AdminIcon name="chevron" />
              Shop labels (optional, filled in for you)
            </summary>
            <Field id={`${id}-catlabel`} label="Collection label shown in the shop">
              <input id={`${id}-catlabel`} maxLength={60} value={draft.categoryLabel} onChange={(e) => set('categoryLabel', e.target.value)} />
            </Field>
            <Field id={`${id}-finlabel`} label="Full finish name">
              <input id={`${id}-finlabel`} maxLength={120} value={draft.finishLabel} onChange={(e) => set('finishLabel', e.target.value)} />
            </Field>
            <Field id={`${id}-finshort`} label="Short finish name">
              <input id={`${id}-finshort`} maxLength={60} value={draft.finishShort} onChange={(e) => set('finishShort', e.target.value)} />
            </Field>
          </details>
        </fieldset>

        <fieldset className="adm-card adm-fieldset">
          <legend>In the shop</legend>
          <label className="adm-check">
            <input type="checkbox" checked={draft.hidden} onChange={(e) => set('hidden', e.target.checked)} />
            <span>
              <strong>Hide this ring from the shop</strong>
              <span className="adm-muted">Customers will not see it. You can show it again any time.</span>
            </span>
          </label>
        </fieldset>

        {!isNew && (
          <div className="adm-card adm-danger">
            {!confirmDelete ? (
              <button type="button" ref={deleteBtn} className="adm-btn adm-btn--danger-ghost adm-btn--sm" onClick={() => askDelete(true)}>
                <AdminIcon name="trash" />
                <span>Delete this ring</span>
              </button>
            ) : (
              <div className="adm-confirm" role="group" aria-labelledby={`${id}-del`}>
                <p id={`${id}-del`} ref={confirmText} tabIndex={-1}>
                  <strong>Delete {product.name} for good?</strong> This cannot be undone. Past orders keep their copy. If you
                  may sell it again, hide it instead{dirty ? ' (your other unsaved changes stay in the form)' : ''}.
                </p>
                <div className="adm-confirm-actions">
                  <button type="button" className="adm-btn adm-btn--danger" onClick={() => void remove()} disabled={deleting}>
                    {deleting ? 'Working…' : 'Yes, delete for good'}
                  </button>
                  {!product.hidden && (
                    <button type="button" className="adm-btn adm-btn--ghost" onClick={() => void hide()} disabled={deleting}>
                      Hide instead
                    </button>
                  )}
                  <button type="button" className="adm-btn adm-btn--ghost" onClick={() => askDelete(false)} disabled={deleting}>
                    Keep it
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(Object.keys(lists) as (keyof typeof lists)[]).map((name) => (
          <datalist key={name} id={`${id}-${name}-list`}>
            {lists[name].map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        ))}

        <div className="adm-savebar">
          <span className="adm-muted adm-savebar-note" aria-live="polite">
            {uploading ? 'Uploading pictures…' : dirty ? 'Unsaved changes' : 'No changes yet'}
          </span>
          <button type="button" className="adm-btn adm-btn--ghost" onClick={cancel}>
            Cancel
          </button>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={saving}>
            {saving ? 'Saving…' : isNew ? 'Add ring' : 'Save changes'}
          </button>
        </div>
      </form>
    </section>
  );
}
