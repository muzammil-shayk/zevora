'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { livePicks, orderRowKey as rowKey, pickStatus, shownOrders, warnIfUnsaved, type StatusPicks } from '@/lib/adminUi';
import { buildWhatsAppLink, formatPKR } from '@/lib/format';
import { ORDER_STATUSES, type OrderRecord, type OrderStatus } from '@/types/commerce';
import { errorText, formatDate, useAdmin, type OrderResponse, type OrdersResponse } from './adminApi';
import { AdminIcon } from './AdminIcon';

export const STATUS_LABELS: Record<OrderStatus, string> = {
  confirmed: 'New order',
  inspecting: 'Quality check',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled'
};

const OPEN: readonly OrderStatus[] = ['confirmed', 'inspecting', 'packed'];

const FILTERS = [
  { id: 'open', label: 'To send', match: (s: OrderStatus) => OPEN.includes(s) },
  { id: 'shipped', label: 'Shipped', match: (s: OrderStatus) => s === 'shipped' },
  { id: 'delivered', label: 'Delivered', match: (s: OrderStatus) => s === 'delivered' },
  { id: 'cancelled', label: 'Cancelled', match: (s: OrderStatus) => s === 'cancelled' },
  { id: 'all', label: 'All', match: () => true }
] as const;
type FilterId = (typeof FILTERS)[number]['id'];

export function OrdersPanel() {
  const { call } = useAdmin();
  const [orders, setOrders] = useState<OrderRecord[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterId>('open');
  const [refreshing, setRefreshing] = useState(false);
  // An order changed here stays in view until the filter changes, so it does not vanish mid-task.
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [picks, setPicks] = useState<StatusPicks>(new Map());

  const load = useCallback(async () => {
    setError('');
    setRefreshing(true);
    try {
      const data = await call<OrdersResponse>('/api/admin/orders');
      setOrders(data.orders);
      setPicks((p) => livePicks(p, data.orders));
      setKept(new Set());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setRefreshing(false);
    }
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  // A picked status that is not saved yet: leaving or reloading the page asks first.
  const dirty = picks.size > 0;
  useEffect(() => {
    if (!dirty) return;
    window.addEventListener('beforeunload', warnIfUnsaved);
    return () => window.removeEventListener('beforeunload', warnIfUnsaved);
  }, [dirty]);

  const pickFilter = (id: FilterId): void => {
    setFilter(id);
    setKept(new Set());
  };
  const replace = (o: OrderRecord): void => {
    setKept((k) => new Set(k).add(rowKey(o)));
    setPicks((p) => pickStatus(p, o, o.status));
    setOrders((list) => (list ? list.map((x) => (rowKey(x) === rowKey(o) ? o : x)) : list));
  };
  const active = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];
  const shown = orders ? shownOrders(orders, active.match, kept, picks) : [];
  const count = (id: FilterId): number => orders?.filter((o) => (FILTERS.find((f) => f.id === id) ?? FILTERS[4]).match(o.status)).length ?? 0;

  return (
    <section aria-labelledby="adm-orders-title">
      <div className="adm-head">
        <div>
          <h1 id="adm-orders-title">Orders</h1>
          <p className="adm-muted">Newest first. Cash on delivery.</p>
        </div>
        <button type="button" className="adm-btn adm-btn--ghost" onClick={() => void load()} disabled={refreshing}>
          <AdminIcon name="refresh" />
          <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </div>

      <div className="adm-segments" role="group" aria-label="Show orders">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="adm-segment" aria-pressed={filter === f.id} onClick={() => pickFilter(f.id)}>
            {f.label}
            {orders && <span className="adm-count">{count(f.id)}</span>}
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
      {!orders && !error && (
        <p className="adm-muted adm-loading" role="status">
          <span className="adm-spinner" aria-hidden="true" /> Loading orders…
        </p>
      )}
      {orders && shown.length === 0 && (
        <div className="adm-empty">
          <p>{orders.length === 0 ? 'No orders yet.' : `No orders in “${active.label}”.`}</p>
          {orders.length === 0 && <p className="adm-muted">New orders appear here as soon as a customer checks out.</p>}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="adm-list">
          {shown.map((o) => (
            <OrderRow
              key={rowKey(o)}
              order={o}
              status={picks.get(rowKey(o)) ?? o.status}
              onPick={(s) => setPicks((p) => pickStatus(p, o, s))}
              onChange={replace}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function OrderRow({
  order,
  status,
  onPick,
  onChange
}: {
  order: OrderRecord;
  status: OrderStatus;
  onPick: (s: OrderStatus) => void;
  onChange: (o: OrderRecord) => void;
}) {
  const { call } = useAdmin();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const c = order.customer;
  const itemCount = order.items.reduce((n, i) => n + i.qty, 0);

  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => setSaved(false), 2500);
    return () => window.clearTimeout(t);
  }, [saved]);

  const saveStatus = async (): Promise<void> => {
    setSaving(true);
    setError('');
    try {
      const res = await call<OrderResponse>('/api/admin/orders', 'PATCH', { orderId: order.orderId, createdAt: order.createdAt, status });
      onChange(res.order);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="adm-card adm-order">
      <button type="button" className="adm-order-sum" aria-expanded={open} aria-controls={`${id}-detail`} onClick={() => setOpen((v) => !v)}>
        <span className="adm-order-main">
          <span className="adm-order-ref">{order.orderId}</span>
          <span className="adm-order-who">
            {c.fullName} · {c.city}
          </span>
          <span className="adm-muted adm-order-when">
            {formatDate(order.createdAt)} · {itemCount} item{itemCount === 1 ? '' : 's'}
          </span>
        </span>
        <span className="adm-order-side">
          <span className={`adm-pill adm-status adm-status--${order.status}`}>{STATUS_LABELS[order.status]}</span>
          {status !== order.status && <span className="adm-pill adm-pill--warn">Unsaved: {STATUS_LABELS[status]}</span>}
          <strong className="adm-order-total">{formatPKR(order.pricing.total)}</strong>
        </span>
        <span className="adm-order-chev" aria-hidden="true">
          <AdminIcon name="chevron" />
        </span>
      </button>

      <div id={`${id}-detail`} className="adm-order-detail" hidden={!open}>
        <form
          className="adm-status-form"
          onSubmit={(e) => {
            e.preventDefault();
            void saveStatus();
          }}
        >
          <div className="adm-field">
            <label htmlFor={`${id}-status`}>Order status</label>
            <select id={`${id}-status`} value={status} onChange={(e) => onPick(e.target.value as OrderStatus)}>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="adm-btn adm-btn--primary" disabled={saving || status === order.status}>
            {saving ? 'Saving…' : saved && status === order.status ? (
              <>
                <AdminIcon name="check" /> Saved
              </>
            ) : (
              'Update status'
            )}
          </button>
        </form>
        <p className="adm-hint">The customer sees the new status when they track the order. No message is sent to them.</p>
        {error && (
          <p className="adm-msg adm-msg--error" role="alert">
            {error}
          </p>
        )}

        <h3 className="adm-sub">Items</h3>
        <ul className="adm-items">
          {order.items.map((item, i) => (
            <li key={`${item.productId}-${item.size}-${i}`} className="adm-item">
              {item.image ? <img src={item.image} alt="" width={48} height={48} loading="lazy" /> : <span className="adm-item-ph" />}
              <span className="adm-item-text">
                <strong>{item.name}</strong>
                <span className="adm-muted">
                  Size {item.size || 'none'} · {item.qty} × {formatPKR(item.unitPrice)}
                </span>
              </span>
              <strong>{formatPKR(item.lineTotal)}</strong>
            </li>
          ))}
        </ul>
        <dl className="adm-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatPKR(order.pricing.subtotal)}</dd>
          </div>
          {order.pricing.discount > 0 && (
            <div>
              <dt>Discount{order.pricing.promoApplied ? ` (${order.pricing.promoApplied})` : ''}</dt>
              <dd>−{formatPKR(order.pricing.discount)}</dd>
            </div>
          )}
          <div>
            <dt>Delivery</dt>
            <dd>{order.pricing.shipping === 0 ? 'Free' : formatPKR(order.pricing.shipping)}</dd>
          </div>
          <div className="adm-totals-sum">
            <dt>Collect on delivery</dt>
            <dd>{formatPKR(order.pricing.total)}</dd>
          </div>
        </dl>

        <h3 className="adm-sub">Customer</h3>
        <dl className="adm-dl">
          <div>
            <dt>Name</dt>
            <dd>{c.fullName}</dd>
          </div>
          <div>
            <dt>Phone</dt>
            <dd className="adm-phone">
              <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a>
              <a
                className="adm-btn adm-btn--ghost adm-btn--sm"
                href={buildWhatsAppLink(c.phone, `Assalam o Alaikum ${c.fullName}, this is ZEVORA about your order ${order.orderId}.`)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <AdminIcon name="chat" />
                <span>WhatsApp</span>
              </a>
            </dd>
          </div>
          {c.email && (
            <div>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${c.email}`}>{c.email}</a>
              </dd>
            </div>
          )}
          <div>
            <dt>Address</dt>
            <dd>
              {c.address}
              <br />
              {c.city}
            </dd>
          </div>
          {c.landmark && (
            <div>
              <dt>Landmark</dt>
              <dd>{c.landmark}</dd>
            </div>
          )}
          {c.deliveryNotes && (
            <div>
              <dt>Delivery notes</dt>
              <dd>{c.deliveryNotes}</dd>
            </div>
          )}
          {order.giftNote && (
            <div>
              <dt>Gift note</dt>
              <dd>{order.giftNote}</dd>
            </div>
          )}
        </dl>
      </div>
    </li>
  );
}
