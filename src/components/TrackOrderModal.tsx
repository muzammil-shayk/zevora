'use client';

import { useState, useEffect, useRef, type FormEvent } from 'react';
import { formatPKR } from '@/lib/format';
import { Icon } from '@/components/store/Icons';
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
    <div className="zv-dialog zv-modal" role="dialog" aria-modal="true" aria-labelledby="trackOrderTitle" tabIndex={-1}>
      <div className="zv-modal-bar">
        <button type="button" className="zv-icon-btn" onClick={onClose} aria-label="Close order tracker">
          <Icon name="close" size={22} />
        </button>
      </div>

      <div className="zv-modal-body">
        <p className="zv-eyebrow">Live order status</p>
        <h2 id="trackOrderTitle" className="zv-modal-title">
          Track Your ZEVORA Order
        </h2>
        <p className="zv-modal-lead">
          Enter your order reference (e.g. <strong>ZEV-7K3M-9QX2-H4TB</strong>) and the phone number you used at
          checkout to see your Cash on Delivery order.
        </p>

        <form className="zv-form zv-track-form" onSubmit={handleSubmit}>
          <label className="zv-field">
            <span>Order reference</span>
            <input type="text" name="orderRef" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ZEV-XXXX-XXXX-XXXX" required />
          </label>
          <label className="zv-field">
            <span>Phone number used on the order</span>
            <input
              type="tel"
              name="phone"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="03XX XXXXXXX"
              required
            />
          </label>
          <button type="submit" className="zv-btn zv-btn-gold zv-btn-block" disabled={loading}>
            {loading ? 'Checking...' : 'Track Order'}
          </button>
        </form>

        {error && (
          <p className="zv-alert" role="alert">
            {error}
          </p>
        )}

        {order && (
          <div className="zv-receipt" role="status">
            <div className="zv-receipt-head">
              <div>
                <span className="zv-label">Order Reference</span>
                <strong>{order.orderId}</strong>
              </div>
              <span className="zv-pill">Cash on Delivery (COD)</span>
            </div>

            {order.status === 'cancelled' ? (
              <p className="zv-alert">
                This order was cancelled. Nothing will be delivered or collected. Questions? Chat with us on WhatsApp.
              </p>
            ) : (
              <ol className="zv-steps" aria-label="Order progress">
                {ORDER_STEPS.map((step, idx) => (
                  <li data-done={idx <= activeStepIdx} key={step.key} aria-current={idx === activeStepIdx ? 'step' : undefined}>
                    <span className="zv-steps-dot" aria-hidden="true" />
                    <span>{step.label}</span>
                  </li>
                ))}
              </ol>
            )}

            <ul className="zv-receipt-items">
              {order.items.map((item) => (
                <li key={`${item.productId}-${item.size}`}>
                  <span>
                    {item.qty}× {item.name} ({item.size})
                  </span>
                  <strong>{formatPKR(item.lineTotal)}</strong>
                </li>
              ))}
            </ul>

            <dl className="zv-receipt-meta">
              <div>
                <dt>Recipient</dt>
                <dd>{order.customer.fullName}</dd>
              </div>
              <div>
                <dt>City</dt>
                <dd>{order.customer.city}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{order.customer.phone}</dd>
              </div>
              <div>
                <dt>COD Total</dt>
                <dd>{formatPKR(order.pricing.total)}</dd>
              </div>
            </dl>

            {order.payment.instructions && <p className="zv-tip">{order.payment.instructions}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
