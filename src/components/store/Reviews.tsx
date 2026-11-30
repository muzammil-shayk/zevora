'use client';

import { useEffect, useState, type FormEvent } from 'react';
import type { ApiErrorResponse, PublicReview, PublicReviewsResponse } from '@/types/commerce';
import { REVIEW_NOTE } from './content';
import { Icon } from './Icons';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ready'; reviews: PublicReview[]; average: number | null };
type Send = { state: 'idle' } | { state: 'sending' } | { state: 'sent' } | { state: 'error'; message: string };

const SEND_FAILED = 'Your review could not be sent. Please check your connection and try again.';

function Stars({ rating, label }: { rating: number; label: string }) {
  return (
    <span className="zv-stars" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon key={n} name="star" size={15} className={n <= Math.round(rating) ? 'on' : ''} />
      ))}
    </span>
  );
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

// Only approved reviews come back from the API; new ones wait for the store to approve them.
export function Reviews({ productId }: { productId: string }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [send, setSend] = useState<Send>({ state: 'idle' });

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    fetch(`/api/reviews?productId=${encodeURIComponent(productId)}`)
      .then((res) => res.json() as Promise<PublicReviewsResponse | ApiErrorResponse>)
      .then((data) => {
        if (!live) return;
        setLoad(data.ok ? { state: 'ready', reviews: data.reviews, average: data.average } : { state: 'error' });
      })
      .catch(() => live && setLoad({ state: 'error' }));
    return () => {
      live = false;
    };
  }, [productId, attempt]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setSend({ state: 'sending' });
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId,
          rating: Number(data.get('rating')),
          name: String(data.get('name') ?? ''),
          text: String(data.get('text') ?? ''),
          orderRef: String(data.get('ref') ?? ''),
          phone: String(data.get('phone') ?? '')
        })
      });
      const body = (await res.json()) as { ok: true } | ApiErrorResponse;
      if (!body.ok) {
        setSend({ state: 'error', message: body.error });
        return;
      }
      form.reset();
      setSend({ state: 'sent' });
    } catch {
      setSend({ state: 'error', message: SEND_FAILED });
    }
  };

  const reviews = load.state === 'ready' ? load.reviews : [];
  const average = load.state === 'ready' ? load.average : null;

  return (
    <section className="zv-wrap zv-section zv-reviews" aria-labelledby="zv-reviews-title">
      <div className="zv-reviews-head">
        <h2 id="zv-reviews-title" className="zv-h2">
          Reviews
        </h2>
        {load.state === 'ready' && (
          <span className="zv-reviews-count">
            {average !== null && <Stars rating={average} label={`Average ${average} out of 5 stars`} />}
            {average !== null && `${average} · `}
            {reviews.length} {reviews.length === 1 ? 'review' : 'reviews'}
          </span>
        )}
        <button
          type="button"
          className="zv-btn zv-btn-quiet"
          aria-expanded={formOpen}
          aria-controls="zv-review-form"
          onClick={() => {
            setFormOpen((v) => !v);
            if (send.state === 'sent') setSend({ state: 'idle' });
          }}
        >
          Write a review
        </button>
      </div>

      {load.state === 'loading' && <p className="zv-muted" aria-live="polite">Loading reviews…</p>}
      {load.state === 'error' && (
        <div className="zv-reviews-empty" role="status">
          <p>Reviews could not load right now.</p>
          <button type="button" className="zv-link-btn" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {load.state === 'ready' && reviews.length === 0 && (
        <div className="zv-reviews-empty">
          <p>No reviews yet. If you bought this ring, tell others how it wears.</p>
          <p className="zv-muted">{REVIEW_NOTE}</p>
        </div>
      )}
      {reviews.length > 0 && (
        <ul className="zv-review-list">
          {reviews.map((r) => (
            <li key={r.reviewId} className="zv-review">
              <div className="zv-review-top">
                <Stars rating={r.rating} label={`${r.rating} out of 5 stars`} />
                <time dateTime={r.createdAt}>{DATE.format(new Date(r.createdAt))}</time>
              </div>
              <p>{r.text}</p>
              <p className="zv-review-by">
                {r.name}
                {r.verifiedBuyer && (
                  <span className="zv-verified">
                    <Icon name="check" size={14} /> Verified buyer
                  </span>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}

      <div id="zv-review-form" className="zv-review-form-wrap" data-open={formOpen} inert={!formOpen}>
        {send.state === 'sent' ? (
          <div className="zv-review-form zv-review-thanks" role="status">
            <p>
              <Icon name="check" size={18} /> Thank you. Your review was sent and will appear here once the store approves it.
            </p>
          </div>
        ) : (
          <form className="zv-review-form" onSubmit={(e) => void submit(e)}>
            <fieldset className="zv-rate">
              <legend>Your rating</legend>
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n}>
                  <input type="radio" name="rating" value={n} required />
                  <span>{n}</span>
                  <span className="sr-only"> out of 5</span>
                </label>
              ))}
            </fieldset>
            <label>
              Name
              <input name="name" autoComplete="name" required maxLength={60} />
            </label>
            <label className="zv-span2">
              Review
              <textarea name="text" rows={4} required minLength={10} maxLength={1500} />
            </label>
            <label>
              <span>
                Order number <span className="zv-muted">(optional)</span>
              </span>
              <input name="ref" autoComplete="off" maxLength={40} />
            </label>
            <label>
              <span>
                Phone used for the order <span className="zv-muted">(optional)</span>
              </span>
              <input name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={40} />
            </label>
            <p className="zv-span2 zv-muted">Add your order number and phone to show “Verified buyer” once your order is delivered. {REVIEW_NOTE}</p>
            <div className="zv-span2 zv-form-end">
              <button type="submit" className="zv-btn zv-btn-gold" disabled={send.state === 'sending'}>
                {send.state === 'sending' ? 'Sending…' : 'Send review'}
              </button>
              <span aria-live="polite" className={send.state === 'error' ? 'zv-form-error' : undefined}>
                {send.state === 'error' ? send.message : ''}
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
