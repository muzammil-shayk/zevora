'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FREE_SHIPPING_THRESHOLD, PAKISTAN_CITIES, isOrderable, type Product } from '@/data/catalog';
import { useCodCheckout } from '@/hooks/useCodCheckout';
import { bagTotals, bagView } from '@/lib/bag';
import { formatPKR } from '@/lib/format';
import type { BagLineInput, OrderRecord } from '@/types/commerce';
import { Icon } from '@/components/store/Icons';

export type BagEntry = BagLineInput;

interface BagDrawerProps {
  isOpen: boolean;
  products: Product[];
  bag: BagEntry[];
  // Store outage: the page got a stand-in catalog, so no prices are shown and checkout waits for a reload.
  catalogDegraded: boolean;
  // True while the latest prices are being fetched: checkout waits so the total shown is the one charged.
  refreshing: boolean;
  promoApplied: boolean;
  onClose: () => void;
  onUpdateQty: (index: number, delta: number) => void;
  onRemove: (index: number) => void;
  onApplyPromo: (code: string) => string;
  onProceedCheckout: () => void;
}

export function BagDrawer({
  isOpen,
  products,
  bag,
  catalogDegraded,
  refreshing,
  promoApplied,
  onClose,
  onUpdateQty,
  onRemove,
  onApplyPromo,
  onProceedCheckout
}: BagDrawerProps) {
  const [promoCode, setPromoCode] = useState('');
  const [promoFeedback, setPromoFeedback] = useState('');

  if (!isOpen) return null;

  const view = bagView(bag, products, catalogDegraded);
  const { totalItems } = view;
  // null while checkout cannot confirm (outage, ring no longer available): no amounts shown then.
  const totals = bagTotals(view, promoApplied);
  const remaining = totals ? Math.max(0, FREE_SHIPPING_THRESHOLD - totals.subtotal) : 0;
  const progressPct = totals ? Math.min(100, Math.round((totals.subtotal / FREE_SHIPPING_THRESHOLD) * 100)) : 0;

  return (
    <aside className="zv-dialog zv-drawer" role="dialog" aria-modal="true" aria-labelledby="zv-bag-title" tabIndex={-1}>
      <div className="zv-dialog-head">
        <div>
          <h2 id="zv-bag-title">Your ZEVORA Bag</h2>
          <p className="zv-dialog-sub">{totalItems === 1 ? '1 piece selected' : `${totalItems} pieces selected`}</p>
        </div>
        <button type="button" className="zv-icon-btn" onClick={onClose} aria-label="Close bag">
          <Icon name="close" size={22} />
        </button>
      </div>

      {totals && (
        <div className="zv-ship">
          <p>
            {remaining === 0 ? (
              <>Free delivery across Pakistan is unlocked.</>
            ) : (
              <>
                Add <strong>{formatPKR(remaining)}</strong> more for free delivery across Pakistan.
              </>
            )}
          </p>
          <div className="zv-ship-track" aria-hidden="true">
            <span style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      <div className="zv-dialog-body">
        {bag.length === 0 ? (
          <div className="zv-dialog-empty">
            <strong>Your ZEVORA bag is waiting.</strong>
            <p>
              Explore our silver-tone &amp; gold-color stainless steel rings, delivered with Cash on Delivery across
              Pakistan.
            </p>
            <button type="button" className="zv-btn zv-btn-gold" onClick={onClose}>
              Explore Collection
            </button>
          </div>
        ) : (
          <ul className="zv-lines">
            {view.lines.map(({ index: idx, entry, product: p, lineTotal, unavailable }) => (
              <li className="zv-line" key={`${entry.productId}-${entry.size}`}>
                {p ? <img src={p.images[0]} alt={p.name} width={1080} height={1350} /> : <div className="zv-line-ph" aria-hidden="true" />}
                <div className="zv-line-info">
                  <div className="zv-line-top">
                    <h3>{p?.name ?? (unavailable ? 'Ring no longer available' : 'Saved ring')}</h3>
                    <button type="button" className="zv-line-remove" onClick={() => onRemove(idx)} aria-label={`Remove ${p?.name ?? (unavailable ? 'unavailable ring' : 'saved ring')}`}>
                      Remove
                    </button>
                  </div>
                  <p className="zv-line-meta">
                    {unavailable ? 'No longer available. Please remove it from your bag.' : p ? `${entry.size} · ${p.finishShort}` : entry.size}
                  </p>
                  <div className="zv-line-bottom">
                    <div className="zv-qty" role="group" aria-label="Quantity">
                      <button type="button" onClick={() => onUpdateQty(idx, -1)} aria-label="Decrease quantity">
                        −
                      </button>
                      <span aria-live="polite">{entry.qty}</span>
                      <button type="button" onClick={() => onUpdateQty(idx, 1)} aria-label="Increase quantity">
                        +
                      </button>
                    </div>
                    <strong>{lineTotal === null ? '—' : formatPKR(lineTotal)}</strong>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {bag.length > 0 && (
        <div className="zv-dialog-foot">
          <div className="zv-promo">
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
              placeholder="Promo code (try ZEVORA10)"
              aria-label="Promo code"
              autoComplete="off"
            />
            <button type="button" className="zv-btn zv-btn-quiet zv-btn-sm" onClick={() => setPromoFeedback(onApplyPromo(promoCode))}>
              Apply
            </button>
          </div>
          <p className="zv-promo-note" role="status">
            {promoFeedback}
          </p>

          {view.notice && (
            <p className="zv-alert" role="status">
              {view.notice}
            </p>
          )}

          {totals && (
            <dl className="zv-totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{formatPKR(totals.subtotal)}</dd>
              </div>
              {promoApplied && (
                <div className="zv-totals-off">
                  <dt>Promo ZEVORA10 (10% off)</dt>
                  <dd>-{formatPKR(totals.discount)}</dd>
                </div>
              )}
              <div>
                <dt>Courier Delivery</dt>
                <dd>{totals.shipping === 0 ? 'Free' : formatPKR(totals.shipping)}</dd>
              </div>
              <div className="zv-totals-grand">
                <dt>Cash on Delivery Total</dt>
                <dd>{formatPKR(totals.total)}</dd>
              </div>
            </dl>
          )}

          <button type="button" className="zv-btn zv-btn-gold zv-btn-block" onClick={onProceedCheckout} disabled={!view.canCheckout || refreshing}>
            {refreshing ? 'Checking the latest prices…' : 'Proceed to Cash on Delivery Checkout'}
          </button>
        </div>
      )}
    </aside>
  );
}

interface WishlistDrawerProps {
  isOpen: boolean;
  products: Product[];
  wishlist: string[];
  onClose: () => void;
  onRemoveWishlist: (id: string) => void;
  onOpenProduct: (id: string) => void;
  onMoveToBag: (id: string, size: string) => void;
}

export function WishlistDrawer({
  isOpen,
  products,
  wishlist,
  onClose,
  onRemoveWishlist,
  onOpenProduct,
  onMoveToBag
}: WishlistDrawerProps) {
  if (!isOpen) return null;

  return (
    <aside className="zv-dialog zv-drawer" role="dialog" aria-modal="true" aria-labelledby="zv-wish-title" tabIndex={-1}>
      <div className="zv-dialog-head">
        <div>
          <h2 id="zv-wish-title">Saved Favourites</h2>
          <p className="zv-dialog-sub">
            {wishlist.length === 0
              ? 'Curate your personal shortlist'
              : `${wishlist.length} saved piece${wishlist.length === 1 ? '' : 's'}`}
          </p>
        </div>
        <button type="button" className="zv-icon-btn" onClick={onClose} aria-label="Close favourites">
          <Icon name="close" size={22} />
        </button>
      </div>

      <div className="zv-dialog-body">
        {wishlist.length === 0 ? (
          <div className="zv-dialog-empty">
            <strong>No favourites saved yet.</strong>
            <p>Tap the heart on a ring’s page to save it here and compare your shortlist anytime.</p>
            <button type="button" className="zv-btn zv-btn-quiet" onClick={onClose}>
              Browse Jewellery
            </button>
          </div>
        ) : (
          <ul className="zv-lines">
            {wishlist.map((id) => {
              const p = products.find((item) => item.id === id);
              if (!p) return null;
              const orderable = isOrderable(p);
              return (
                <li className="zv-line" key={p.id}>
                  <img src={p.images[0]} alt={p.name} width={1080} height={1350} />
                  <div className="zv-line-info">
                    <div className="zv-line-top">
                      <h3>{p.name}</h3>
                      <button type="button" className="zv-line-remove" onClick={() => onRemoveWishlist(p.id)} aria-label={`Remove ${p.name} from favourites`}>
                        Remove
                      </button>
                    </div>
                    <p className="zv-line-meta">
                      {formatPKR(p.price)} · {p.finishShort}
                    </p>
                    <div className="zv-line-actions">
                      <button type="button" className="zv-btn zv-btn-quiet zv-btn-sm" onClick={() => onOpenProduct(p.id)}>
                        Details
                      </button>
                      <button type="button" className="zv-btn zv-btn-gold zv-btn-sm" onClick={() => onMoveToBag(p.id, p.ringSize)} disabled={!orderable}>
                        {orderable ? 'Move to Bag' : 'Size coming soon'}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}

interface CheckoutModalProps {
  isOpen: boolean;
  bag: BagEntry[];
  promoApplied: boolean;
  totalItems: number;
  // null while checkout cannot confirm: no amount is shown then.
  total: number | null;
  refreshing: boolean;
  // False when the latest catalog cannot price every line (store outage, ring removed).
  canConfirm: boolean;
  notice: string;
  // The total the bag showed when the customer pressed checkout, if the latest prices changed it.
  previousTotal: number | null;
  onClose: () => void;
  onOrderConfirmed: (order: OrderRecord) => void;
  onTrackOrder: (orderId: string) => void;
  // The server refused the total sent (prices changed); gets the total the customer confirmed.
  onPriceChanged: (sentTotal: number) => void;
  // An order sent before checkout was closed failed: checkout opens again so the error is seen.
  onReopen: () => void;
}

export function CheckoutModal({
  isOpen,
  bag,
  promoApplied,
  totalItems,
  total,
  refreshing,
  canConfirm,
  notice,
  previousTotal,
  onClose,
  onOrderConfirmed,
  onTrackOrder,
  onPriceChanged,
  onReopen
}: CheckoutModalProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState<string>(PAKISTAN_CITIES[0]);
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  const { submitting, error, confirmedOrder, emailNotification, submitCodOrder, resetCheckout } =
    useCodCheckout();
  const successRef = useRef<HTMLHeadingElement>(null);
  // Read when an order answer lands, which can be after the customer closed checkout.
  const openRef = useRef(isOpen);
  useEffect(() => {
    openRef.current = isOpen;
  }, [isOpen]);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    // Closed by Escape or the backdrop too: the next checkout starts on the form, not the last receipt.
    // An order still being sent is settled when its answer lands (handleSubmit).
    if (!isOpen && !submitting) resetCheckout();
  }

  useEffect(() => {
    // The form the customer was in is gone; the confirmation heading takes focus so it is read out.
    if (confirmedOrder) successRef.current?.focus({ preventScroll: true });
  }, [confirmedOrder]);

  if (!isOpen) return null;

  const handleClose = (): void => {
    resetCheckout();
    onClose();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (total === null) return;
    const res = await submitCodOrder({
      items: bag,
      customer: {
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city,
        address: address.trim(),
        landmark: landmark.trim() || undefined,
        deliveryNotes: deliveryNotes.trim() || undefined
      },
      promoCode: promoApplied ? 'ZEVORA10' : undefined,
      expectedTotal: total
    });

    if (res.ok) {
      onOrderConfirmed(res.order);
      // Closed while sending: the toast tells the customer; the next checkout starts on the form.
      if (!openRef.current) resetCheckout();
      return;
    }
    if ('priceChanged' in res) onPriceChanged(total);
    if (!openRef.current) onReopen();
  };

  return (
    <div className="zv-dialog zv-modal" role="dialog" aria-modal="true" aria-labelledby="checkoutTitle" tabIndex={-1}>
      <div className="zv-modal-bar">
        <button type="button" className="zv-icon-btn" onClick={handleClose} aria-label="Close checkout">
          <Icon name="close" size={22} />
        </button>
      </div>

      <div className="zv-modal-body">
        {confirmedOrder ? (
          <div className="zv-success">
            <span className="zv-success-mark" aria-hidden="true">
              <Icon name="check" size={26} />
            </span>
            <h2 id="checkoutTitle" className="zv-modal-title" ref={successRef} tabIndex={-1}>
              Order Placed Successfully
            </h2>
            <p className="zv-modal-lead">
              Order Reference <strong>{confirmedOrder.orderId}</strong> · Payable on Delivery:{' '}
              <strong>{formatPKR(confirmedOrder.pricing.total)}</strong>
            </p>
            <div className="zv-receipt">
              <div className="zv-receipt-head">
                <div>
                  <span className="zv-label">Delivery To</span>
                  <strong>
                    {confirmedOrder.customer.fullName} · {confirmedOrder.customer.city}
                  </strong>
                </div>
                <span className="zv-pill">Cash on Delivery</span>
              </div>
              {confirmedOrder.payment.instructions && <p className="zv-receipt-note">{confirmedOrder.payment.instructions}</p>}
              <p className="zv-receipt-fine">
                {emailNotification?.merchantNotified
                  ? 'Order details sent to ZEVORA & confirmation emailed to you.'
                  : 'Order recorded in ZEVORA dispatch queue. Keep your order reference handy to track status.'}
              </p>
            </div>
            <div className="zv-dialog-actions">
              <button
                type="button"
                className="zv-btn zv-btn-gold"
                onClick={() => {
                  const id = confirmedOrder.orderId;
                  resetCheckout();
                  onTrackOrder(id);
                }}
              >
                Track Live Order Status
              </button>
              <button type="button" className="zv-btn zv-btn-quiet" onClick={handleClose}>
                Continue Shopping
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="zv-eyebrow">ZEVORA Pakistan · Cash on Delivery</p>
            <h2 id="checkoutTitle" className="zv-modal-title">
              Delivery Details
            </h2>
            <p className="zv-modal-lead">
              {totalItems} piece{totalItems === 1 ? '' : 's'}
              {total !== null && (
                <>
                  {' '}
                  · Total <strong>{formatPKR(total)}</strong>
                </>
              )}{' '}
              · Pay cash at your doorstep.
            </p>

            {previousTotal !== null && total !== null && !refreshing && !error && (
              <p className="zv-alert" role="alert">
                Prices changed since you opened your bag. Your total is now <strong>{formatPKR(total)}</strong> (was {formatPKR(previousTotal)}).
              </p>
            )}
            {notice && !refreshing && (
              <p className="zv-alert" role="status">
                {notice}
              </p>
            )}
            {error && (
              <p className="zv-alert" role="alert">
                {error}
              </p>
            )}

            <form className="zv-form" onSubmit={(e) => void handleSubmit(e)}>
              <div className="zv-form-2">
                <label className="zv-field" htmlFor="checkout-full-name">
                  <span>Full Name</span>
                  <input
                    id="checkout-full-name"
                    name="fullName"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full name"
                  />
                </label>
                <label className="zv-field" htmlFor="checkout-phone">
                  <span>Mobile / WhatsApp Number</span>
                  <input
                    id="checkout-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="03XX XXXXXXX"
                  />
                </label>
              </div>

              <div className="zv-form-2">
                <label className="zv-field" htmlFor="checkout-email">
                  <span>Email (For Order Receipt)</span>
                  <input
                    id="checkout-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </label>
                <label className="zv-field" htmlFor="checkout-city">
                  <span>City (Pakistan)</span>
                  <select
                    id="checkout-city"
                    name="city"
                    autoComplete="address-level2"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  >
                    {PAKISTAN_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="zv-field" htmlFor="checkout-address">
                <span>Complete Street / House / Sector Address</span>
                <input
                  id="checkout-address"
                  name="address"
                  type="text"
                  autoComplete="street-address"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House no., street, area"
                />
              </label>

              <div className="zv-form-2">
                <label className="zv-field" htmlFor="checkout-landmark">
                  <span>Nearest Landmark (Optional)</span>
                  <input
                    id="checkout-landmark"
                    name="landmark"
                    type="text"
                    autoComplete="off"
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    placeholder="Near a well-known place"
                  />
                </label>
                <label className="zv-field" htmlFor="checkout-delivery-notes">
                  <span>Courier Note (Optional)</span>
                  <input
                    id="checkout-delivery-notes"
                    name="deliveryNotes"
                    type="text"
                    autoComplete="off"
                    value={deliveryNotes}
                    onChange={(e) => setDeliveryNotes(e.target.value)}
                    placeholder="Any note for the rider"
                  />
                </label>
              </div>

              <div className="zv-cod">
                <div>
                  <span className="zv-label">Active Payment Method</span>
                  <strong>Cash on Delivery (COD) — Pay {total === null ? '' : `${formatPKR(total)} `}at Doorstep</strong>
                  <span className="zv-cod-sub">Zero advance payment required · Delivery in 3–4 working days anywhere in Pakistan</span>
                </div>
                <span className="zv-pill zv-pill-ok">
                  <Icon name="check" size={14} /> Selected
                </span>
              </div>

              <button type="submit" className="zv-btn zv-btn-gold zv-btn-block" disabled={submitting || refreshing || !canConfirm || total === null}>
                {submitting
                  ? 'Placing Your COD Order...'
                  : refreshing
                    ? 'Checking the latest prices…'
                    : total === null
                      ? 'Confirm Cash on Delivery Order'
                      : `Confirm Cash on Delivery Order — ${formatPKR(total)}`}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
