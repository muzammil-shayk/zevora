'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReviewStatus } from '@/types/commerce';
import { errorText, formatDate, useAdmin, type AdminReview, type OkResponse, type ReviewResponse, type ReviewsResponse } from './adminApi';
import { AdminIcon } from './AdminIcon';

const TABS: { id: ReviewStatus; label: string; empty: string }[] = [
  { id: 'pending', label: 'Waiting', empty: 'No reviews are waiting. New reviews from customers appear here first.' },
  { id: 'approved', label: 'Approved', empty: 'No approved reviews yet. Approved reviews show on the ring’s page.' },
  { id: 'rejected', label: 'Rejected', empty: 'No rejected reviews.' }
];

const reviewKey = (r: AdminReview): string => `${r.productId}/${r.reviewId}`;

export function ReviewsPanel() {
  const { call } = useAdmin();
  const [reviews, setReviews] = useState<AdminReview[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<ReviewStatus>('pending');
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await call<ReviewsResponse>('/api/admin/reviews');
      setReviews(data.reviews);
      setKept(new Set());
    } catch (e) {
      setError(errorText(e));
    }
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  const pick = (id: ReviewStatus): void => {
    setTab(id);
    setKept(new Set());
  };
  const replace = (r: AdminReview): void => {
    setKept((k) => new Set(k).add(reviewKey(r)));
    setReviews((list) => (list ? list.map((x) => (reviewKey(x) === reviewKey(r) ? r : x)) : list));
  };
  const listRef = useRef<HTMLUListElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // After a delete, focus the next review's first button (or the one before, or the title when none are left).
  const drop = (r: AdminReview): void => {
    const index = shown.findIndex((x) => reviewKey(x) === reviewKey(r));
    setReviews((list) => (list ? list.filter((x) => reviewKey(x) !== reviewKey(r)) : list));
    requestAnimationFrame(() => {
      const rows = listRef.current?.children;
      const row = rows?.[index] ?? rows?.[index - 1];
      (row?.querySelector<HTMLElement>('button') ?? titleRef.current)?.focus({ preventScroll: true });
    });
  };

  const active = TABS.find((t) => t.id === tab) ?? TABS[0];
  const shown = reviews?.filter((r) => r.status === tab || kept.has(reviewKey(r))) ?? [];

  return (
    <section aria-labelledby="adm-reviews-title">
      <div className="adm-head">
        <div>
          <h1 id="adm-reviews-title" ref={titleRef} tabIndex={-1}>
            Reviews
          </h1>
          <p className="adm-muted">Only approved reviews are shown in the shop.</p>
        </div>
      </div>

      <div className="adm-segments" role="group" aria-label="Show reviews">
        {TABS.map((t) => (
          <button key={t.id} type="button" className="adm-segment" aria-pressed={tab === t.id} onClick={() => pick(t.id)}>
            {t.label}
            {reviews && <span className="adm-count">{reviews.filter((r) => r.status === t.id).length}</span>}
          </button>
        ))}
      </div>

      {error && (
        <div className="adm-msg adm-msg--error" role="alert">
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {!reviews && !error && (
        <p className="adm-muted adm-loading" role="status">
          <span className="adm-spinner" aria-hidden="true" /> Loading reviews…
        </p>
      )}
      {reviews && shown.length === 0 && (
        <div className="adm-empty">
          <p>{active.empty}</p>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="adm-list" ref={listRef}>
          {shown.map((r) => (
            <ReviewRow key={reviewKey(r)} review={r} onChange={replace} onDeleted={drop} />
          ))}
        </ul>
      )}
    </section>
  );
}

const DONE: Record<ReviewStatus, string> = {
  approved: 'Approved: it now shows in the shop.',
  rejected: 'Rejected: it stays hidden.',
  pending: 'Moved back to waiting.'
};

function ReviewRow({ review, onChange, onDeleted }: { review: AdminReview; onChange: (r: AdminReview) => void; onDeleted: (r: AdminReview) => void }) {
  const { call } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteBtn = useRef<HTMLButtonElement>(null);
  const keepBtn = useRef<HTMLButtonElement>(null);
  const askDelete = (open: boolean): void => {
    setConfirmDelete(open);
    // The pressed button disappears: move focus to the safe choice, or back to Delete.
    requestAnimationFrame(() => (open ? keepBtn.current : deleteBtn.current)?.focus({ preventScroll: true }));
  };
  const path = `/api/admin/reviews/${encodeURIComponent(review.productId)}/${encodeURIComponent(review.reviewId)}`;

  const setStatus = async (status: ReviewStatus): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      const res = await call<ReviewResponse>(path, 'PATCH', { status });
      onChange({ ...res.review, productName: review.productName });
      setNote(DONE[status]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      await call<OkResponse>(path, 'DELETE');
      onDeleted(review);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <li className="adm-card adm-review">
      <div className="adm-review-head">
        <span className="adm-stars" role="img" aria-label={`${review.rating} out of 5 stars`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n} className={n <= review.rating ? 'is-on' : ''}>
              <AdminIcon name="star" filled={n <= review.rating} />
            </span>
          ))}
        </span>
        {review.verifiedBuyer ? (
          <span className="adm-pill adm-pill--ok">
            <AdminIcon name="check" /> Verified buyer
          </span>
        ) : (
          <span className="adm-pill adm-pill--muted">Not verified</span>
        )}
      </div>
      <p className="adm-review-text">{review.text}</p>
      <p className="adm-muted adm-review-meta">
        <strong className="adm-review-name">{review.name}</strong> on {review.productName || <em>a deleted ring</em>} · {formatDate(review.createdAt)}
      </p>

      <p className="adm-toast-slot" role="status" aria-live="polite">
        {note && <span className="adm-msg adm-msg--ok adm-msg--inline">{note}</span>}
      </p>
      {error && (
        <p className="adm-msg adm-msg--error" role="alert">
          {error}
        </p>
      )}

      {!confirmDelete ? (
        <div className="adm-row-actions">
          {review.status !== 'approved' && (
            <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy} onClick={() => void setStatus('approved')}>
              <AdminIcon name="check" />
              <span>Approve</span>
            </button>
          )}
          {review.status !== 'rejected' && (
            <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={() => void setStatus('rejected')}>
              <AdminIcon name="close" />
              <span>{review.status === 'approved' ? 'Take down' : 'Reject'}</span>
            </button>
          )}
          {review.status !== 'pending' && (
            <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={() => void setStatus('pending')}>
              <span>Move to waiting</span>
            </button>
          )}
          <button type="button" ref={deleteBtn} className="adm-btn adm-btn--danger-ghost adm-btn--sm" disabled={busy} onClick={() => askDelete(true)}>
            <AdminIcon name="trash" />
            <span>Delete</span>
          </button>
        </div>
      ) : (
        <div className="adm-confirm" role="group" aria-label="Confirm delete">
          <p>
            <strong>Delete this review for good?</strong> To only hide it, reject it instead.
          </p>
          <div className="adm-confirm-actions">
            <button type="button" className="adm-btn adm-btn--danger adm-btn--sm" disabled={busy} onClick={() => void remove()}>
              {busy ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button type="button" ref={keepBtn} className="adm-btn adm-btn--ghost adm-btn--sm" disabled={busy} onClick={() => askDelete(false)}>
              Keep it
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
