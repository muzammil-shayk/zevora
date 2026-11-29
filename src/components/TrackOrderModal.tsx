'use client';

import { useState, useEffect, useRef, type FormEvent } from 'react';
import { formatPKR } from '@/lib/format';
import type { OrderLookupApiResponse, OrderLookupRequest, OrderRecord } from '@/types/commerce';

interface TrackOrderModalProps {
  isOpen: boolean;
  initialOrderId: string;
  onClose: () => void;
}

const ORDER_STEPS = [
  { key: 'confirmed', label: 'Order Confirmed' },
  { key: 'inspecting', label: 'Quality Check' },
  { key: 'packed', label: 'Packed' },
  { key: 'shipped', label: 'Courier Dispatched' },
  { key: 'delivered', label: 'Delivered' }
] as const;

export function TrackOrderModal({ isOpen, initialOrderId, onClose }: TrackOrderModalProps) {
  const [query, setQuery] = useState(initialOrderId);
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<OrderRecord | null>(null);
  // Bumped on every lookup and on close, so a late answer for an older lookup is dropped.
  const lookupSeq = useRef(0);

  const runLookup = async (): Promise<void> => {
    const payload: OrderLookupRequest = { ref: query.trim(), phone: phone.trim() };
    if (!payload.ref || !payload.phone) return;
    const seq = ++lookupSeq.current;
    setLoading(true);
    setError('');
    try {
      // POST keeps the phone number out of the URL.
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = (await res.json()) as OrderLookupApiResponse;
      if (seq !== lookupSeq.current) return;
      if (!data.ok) {
        setOrder(null);
        setError(data.error);
      } else {
        setOrder(data.order);
      }
    } catch {
      if (seq !== lookupSeq.current) return;
      setOrder(null);
      setError('Unable to reach order tracker right now.');
    } finally {
      if (seq === lookupSeq.current) setLoading(false);
    }
  };

  // Prefill the last ref only; tracking also needs the phone, so nothing runs until submit.
  useEffect(() => {
    if (isOpen) {
      if (initialOrderId) setQuery(initialOrderId);
      return;
    }
    // Closed: drop the phone, any shown order and any lookup still in flight, so the next visitor on this device sees none of them.
    lookupSeq.current += 1;
    setLoading(false);
    setPhone('');
    setOrder(null);
    setError('');
  }, [isOpen, initialOrderId]);

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    void runLookup();
  };

  const activeStepIdx = order
    ? Math.max(
        0,
        ORDER_STEPS.findIndex((s) => s.key === order.status)
      )
    : 0;

  return (
    <div className="modal checkout-modal" role="dialog" aria-modal="true" aria-labelledby="trackOrderTitle">
      <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close order tracker">
        ✕
      </button>

      <div className="checkout-modal-body">
        <span className="section-eyebrow">LIVE ORDER STATUS</span>
        <h2 id="trackOrderTitle">Track Your ZEVORA Order</h2>
        <p className="modal-lead">
          Enter your order reference (e.g. <strong>ZEV-7K3M-9QX2-H4TB</strong>) and the phone number you used at
          checkout to see your Cash on Delivery order.
        </p>

        <form className="promo-row track-order-form" onSubmit={handleSubmit} style={{ marginBottom: '1rem' }}>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ZEV-XXXX-XXXX-XXXX"
            aria-label="ZEVORA order reference"
            required
          />
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="03XX XXXXXXX"
            aria-label="Phone number used on the order"
            required
          />
          <button type="submit" className="btn btn-gold btn-sm" disabled={loading}>
            {loading ? 'Checking...' : 'Track Order'}
          </button>
        </form>

        {error && <div className="form-error-banner">{error}</div>}

        {order && (
          <div className="receipt-card">
            <div className="receipt-header">
              <div>
                <span className="receipt-label">Order Reference</span>
                <strong>{order.orderId}</strong>
              </div>
              <span className="payment-status-pill pending_cod">Cash on Delivery (COD)</span>
            </div>

            {order.status === 'cancelled' ? (
              <div className="form-error-banner order-cancelled-note" role="status">
                This order was cancelled. Nothing will be delivered or collected. Questions? Chat with us on WhatsApp.
              </div>
            ) : (
              <ol className="order-timeline" aria-label="Order progress">
                {ORDER_STEPS.map((step, idx) => (
                  <li
                    className={`timeline-step ${idx <= activeStepIdx ? 'active' : ''}`}
                    key={step.key}
                    aria-current={idx === activeStepIdx ? 'step' : undefined}
                  >
                    <span className="timeline-dot" aria-hidden="true" />
                    <span>{step.label}</span>
                  </li>
                ))}
              </ol>
            )}

            <div className="receipt-items">
              {order.items.map((item) => (
                <div className="receipt-item-row" key={`${item.productId}-${item.size}`}>
                  <span>
                    {item.qty}× {item.name} ({item.size})
                  </span>
                  <strong>{formatPKR(item.lineTotal)}</strong>
                </div>
              ))}
            </div>

            <div className="receipt-meta-grid">
              <div>
                <span>Recipient</span>
                <strong>{order.customer.fullName}</strong>
              </div>
              <div>
                <span>City</span>
                <strong>{order.customer.city}</strong>
              </div>
              <div>
                <span>Phone</span>
                <strong>{order.customer.phone}</strong>
              </div>
              <div>
                <span>COD Total</span>
                <strong>{formatPKR(order.pricing.total)}</strong>
              </div>
            </div>

            {order.payment.instructions && (
              <div className="size-tips-box" style={{ marginTop: '0.85rem', marginBottom: 0 }}>
                {order.payment.instructions}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
