'use client';

import Form from 'next/form';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BagDrawer, CheckoutModal, WishlistDrawer, type BagEntry } from '@/components/BagDrawer';
import { ConciergeModal } from '@/components/ConciergeModal';
import { SizeFinderModal } from '@/components/SizeFinderModal';
import { TrackOrderModal } from '@/components/TrackOrderModal';
import { isOrderable, type Product, type RingSizeRow } from '@/data/catalog';
import { bagTotals, bagView, restoreBag } from '@/lib/bag';
import { fetchCatalog, type ShopCatalog } from '@/lib/storeClient';
import type { OrderRecord } from '@/types/commerce';
import { ANNOUNCEMENT, WHATSAPP_URL } from './content';
import { Icon } from './Icons';

// Same keys as the earlier storefront, so saved bags, favourites, sizes and the last order survive the move.
const STORAGE_KEYS = {
  bag: 'zevora_pkr_bag_v1',
  wishlist: 'zevora_pkr_wishlist_v1',
  savedSize: 'zevora_pkr_size_v1',
  lastOrderId: 'zevora_pkr_last_order_v1'
};

type Overlay = 'none' | 'size-finder' | 'concierge' | 'checkout' | 'track-order' | 'bag' | 'wishlist';

interface StoreContextValue {
  products: Product[];
  degraded: boolean;
  savedSize: string | null;
  wishlist: string[];
  addToBag: (product: Product) => void;
  toggleWishlist: (productId: string) => void;
  openSizeFinder: () => void;
  openTrackOrder: () => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export function useStore(): StoreContextValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore needs StoreShell');
  return value;
}

function isBagEntryArray(value: unknown): value is BagEntry[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>).productId === 'string' &&
        typeof (item as Record<string, unknown>).size === 'string' &&
        typeof (item as Record<string, unknown>).qty === 'number'
    )
  );
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function readStored(key: string): unknown {
  const raw = localStorage.getItem(key);
  return raw ? (JSON.parse(raw) as unknown) : null;
}

const NAV = [
  { href: '/shop', label: 'Shop' },
  { href: '/#collections', label: 'Collections' },
  { href: '/#faq', label: 'FAQ' }
];

export function StoreShell({ products: initialProducts, degraded: initialDegraded, children }: { products: Product[]; degraded: boolean; children: ReactNode }) {
  const router = useRouter();
  // The layout's catalog is from the first page load; opening the bag or checkout fetches the current one
  // (prices, sizes, outage state). A failed fetch keeps the last catalog and never leaves the page.
  const [catalog, setCatalog] = useState<ShopCatalog>({ products: initialProducts, degraded: initialDegraded });
  const loaded = catalog.products;
  const degraded = catalog.degraded;
  const [refreshing, setRefreshing] = useState(false);
  const refreshSeq = useRef(0);
  const refreshCatalog = useCallback(async () => {
    const seq = ++refreshSeq.current;
    setRefreshing(true);
    const fresh = await fetchCatalog();
    // Only the latest refresh lands, so an older answer never replaces a newer one.
    if (seq !== refreshSeq.current) return;
    if (fresh) setCatalog(fresh);
    setRefreshing(false);
  }, []);
  // Rings added from a product page, which is newer than the layout's catalog: the bag shows them as that page did
  // (new ring, new price) until the refresh lands, and the refreshed catalog then replaces them.
  const [added, setAdded] = useState<Product[]>([]);
  const [addedOn, setAddedOn] = useState(loaded);
  if (addedOn !== loaded) {
    setAddedOn(loaded);
    setAdded([]);
  }
  const products = useMemo(() => {
    if (added.length === 0) return loaded;
    const fresh = (p: Product) => added.find((a) => a.id === p.id) ?? p;
    return [...loaded.map(fresh), ...added.filter((a) => !loaded.some((p) => p.id === a.id))];
  }, [loaded, added]);
  // The bag total the customer saw when pressing checkout; checkout says so if the latest prices change it.
  const [quotedTotal, setQuotedTotal] = useState<number | null>(null);
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [bag, setBag] = useState<BagEntry[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [savedSize, setSavedSize] = useState<string | null>(null);
  const [lastOrderId, setLastOrderId] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  // Where focus goes back to when an overlay closes.
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      const b = readStored(STORAGE_KEYS.bag);
      if (isBagEntryArray(b)) setBag(restoreBag(b, products, degraded));
      const w = readStored(STORAGE_KEYS.wishlist);
      if (isStringArray(w)) setWishlist(w);
      const s = readStored(STORAGE_KEYS.savedSize);
      if (typeof s === 'string') setSavedSize(s);
      const last = readStored(STORAGE_KEYS.lastOrderId);
      if (typeof last === 'string') setLastOrderId(last);
    } catch {
      // Private mode or blocked storage: the store works without saved state.
    }
    setHydrated(true);
    // Saved state is read once per visit; the catalog it is checked against is the one this page loaded with.
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const pairs: [string, unknown][] = [
      [STORAGE_KEYS.bag, bag],
      [STORAGE_KEYS.wishlist, wishlist],
      [STORAGE_KEYS.savedSize, savedSize]
    ];
    if (lastOrderId) pairs.push([STORAGE_KEYS.lastOrderId, lastOrderId]);
    try {
      for (const [k, v] of pairs) localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // Not saved across visits; this visit keeps it.
    }
  }, [bag, wishlist, savedSize, lastOrderId, hydrated]);

  useEffect(() => {
    setMenuOpen(false);
    setSearchOpen(false);
    setOverlay('none');
  }, [pathname]);

  const closeOverlay = useCallback(() => {
    setOverlay('none');
    const el = returnFocus.current;
    returnFocus.current = null;
    if (el?.isConnected) requestAnimationFrame(() => el.focus({ preventScroll: true }));
  }, []);

  const open = useCallback(
    (next: Overlay) => {
      const at = document.activeElement;
      if (at instanceof HTMLElement && !at.closest('.zv-dialog')) {
        // The phone menu and search panel close as the dialog opens, so focus returns to the button that opened them.
        const panel = at.closest<HTMLElement>('#zv-menu, #zv-search');
        returnFocus.current = panel
          ? ([...document.querySelectorAll<HTMLElement>(`[aria-controls="${panel.id}"]`)].find((el) => el.checkVisibility()) ?? null)
          : at;
      }
      setMenuOpen(false);
      setSearchOpen(false);
      setOverlay(next);
      if (next === 'bag' || next === 'wishlist') void refreshCatalog();
    },
    [refreshCatalog]
  );

  useEffect(() => {
    document.body.classList.toggle('no-scroll', overlay !== 'none');
    if (overlay === 'none') return;
    // Move focus to the dialog itself (it names itself to screen readers) without opening a phone keyboard.
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.zv-dialog')?.focus({ preventScroll: true }));
    return () => document.body.classList.remove('no-scroll');
  }, [overlay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && overlay !== 'none') {
        // The page behind is inert; this keeps Tab cycling inside the dialog instead of leaving for the browser bar.
        const dialog = document.querySelector<HTMLElement>('.zv-dialog');
        if (!dialog) return;
        const items = [...dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])')].filter((el) =>
          el.checkVisibility()
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const at = document.activeElement;
        if (e.shiftKey && (at === first || at === dialog)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && at === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key !== 'Escape') return;
      if (overlay !== 'none') {
        closeOverlay();
        return;
      }
      if (menuOpen) {
        setMenuOpen(false);
        document.querySelector<HTMLButtonElement>('.zv-menu-btn')?.focus();
      }
      if (searchOpen) {
        setSearchOpen(false);
        // Phone and desktop each have a search button; only the one on screen can take focus.
        [...document.querySelectorAll<HTMLButtonElement>('.zv-search-btn')].find((el) => el.checkVisibility())?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, menuOpen, searchOpen, closeOverlay]);

  const showToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 2800);
  }, []);

  // Each ring has one size, so a bag line is that ring in its listed size.
  const addToBag = useCallback(
    (p: Product) => {
      if (!isOrderable(p)) return;
      setAdded((prev) => [...prev.filter((a) => a.id !== p.id), p]);
      const productId = p.id;
      const size = p.ringSize;
      setBag((prev) =>
        prev.some((item) => item.productId === productId && item.size === size)
          ? prev.map((item) => (item.productId === productId && item.size === size ? { ...item, qty: item.qty + 1 } : item))
          : [...prev, { productId, size, qty: 1 }]
      );
      showToast(`Added ${p.name} (${size}) to your bag`);
      open('bag');
    },
    [showToast, open]
  );

  const toggleWishlist = useCallback(
    (productId: string) => {
      const p = products.find((item) => item.id === productId);
      const exists = wishlist.includes(productId);
      if (p) showToast(exists ? `Removed ${p.name} from favourites` : `Saved ${p.name} to your favourites`);
      setWishlist((prev) => (exists ? prev.filter((id) => id !== productId) : [...prev, productId]));
    },
    [products, wishlist, showToast]
  );

  const openSizeFinder = useCallback(() => open('size-finder'), [open]);
  const openTrackOrder = useCallback(() => open('track-order'), [open]);

  const saveSize = (row: RingSizeRow) => {
    setSavedSize(row.us);
    closeOverlay();
    showToast(`Saved ${row.us} (${row.eu}) as your size`);
  };

  const totals = useMemo(() => {
    // Same rule as the bag drawer: during a store outage every saved line counts, no stand-in prices.
    const view = bagView(bag, products, degraded);
    return { totalItems: view.totalItems, total: bagTotals(view, promoApplied)?.total ?? null, canCheckout: view.canCheckout, notice: view.notice };
  }, [bag, products, degraded, promoApplied]);

  const applyPromo = (rawCode: string): string => {
    if (rawCode.trim().toUpperCase() === 'ZEVORA10') {
      setPromoApplied(true);
      return 'Code ZEVORA10 applied: 10% off your order.';
    }
    return 'That code did not work. Try ZEVORA10 for 10% off your order.';
  };

  const orderConfirmed = (order: OrderRecord) => {
    setLastOrderId(order.orderId);
    setBag([]);
    setPromoApplied(false);
    showToast(`COD Order ${order.orderId} confirmed!`);
  };

  const context = useMemo<StoreContextValue>(
    () => ({ products, degraded, savedSize, wishlist, addToBag, toggleWishlist, openSizeFinder, openTrackOrder }),
    [products, degraded, savedSize, wishlist, addToBag, toggleWishlist, openSizeFinder, openTrackOrder]
  );

  const bagLabel = `Bag, ${totals.totalItems} ${totals.totalItems === 1 ? 'item' : 'items'}`;
  const wishLabel = `Favourites, ${wishlist.length} saved`;

  return (
    <StoreContext.Provider value={context}>
      <div className="zv">
        <div className="zv-page" inert={overlay !== 'none'}>
        <a className="zv-skip" href="#zv-main">
          Skip to content
        </a>
        <p className="zv-announce">
          <span>{ANNOUNCEMENT}</span>
          <button type="button" onClick={openTrackOrder}>
            Track order
          </button>
        </p>

        <header className="zv-header">
          <div className="zv-header-inner">
            <div className="zv-header-start">
              <button
                type="button"
                className="zv-icon-btn zv-menu-btn"
                aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={menuOpen}
                aria-controls="zv-menu"
                onClick={(e) => {
                  setSearchOpen(false);
                  // The menu hangs under the header; at the top of the page the announcement bar pushes it lower, so it measures where it starts.
                  const header = e.currentTarget.closest('header');
                  if (header) header.style.setProperty('--zv-menu-top', `${Math.max(0, header.getBoundingClientRect().bottom)}px`);
                  setMenuOpen((v) => !v);
                }}
              >
                <Icon name={menuOpen ? 'close' : 'menu'} size={22} />
              </button>
              <nav className="zv-nav" aria-label="Main">
                {NAV.map((n) => (
                  <Link key={n.href} href={n.href} aria-current={n.href === pathname ? 'page' : undefined}>
                    {n.label}
                  </Link>
                ))}
                <button type="button" onClick={openSizeFinder}>
                  Size finder
                </button>
              </nav>
              <button
                type="button"
                className="zv-icon-btn zv-search-btn zv-phone-only"
                aria-label="Search rings"
                aria-expanded={searchOpen}
                aria-controls="zv-search"
                onClick={() => {
                  setMenuOpen(false);
                  setSearchOpen((v) => !v);
                }}
              >
                <Icon name="search" size={21} />
              </button>
            </div>

            <Link href="/" className="zv-logo" aria-label="ZEVORA home">
              <img src="/images/brand/zevora-wordmark-hd.png" alt="ZEVORA, Jewellery Beyond Elegance" width={1600} height={546} />
            </Link>

            <div className="zv-header-actions">
              <a className="zv-chat-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                <Icon name="whatsapp" size={18} />
                <span>Chat on WhatsApp</span>
              </a>
              <button
                type="button"
                className="zv-icon-btn zv-search-btn zv-desk-only"
                aria-label="Search rings"
                aria-expanded={searchOpen}
                aria-controls="zv-search"
                onClick={() => setSearchOpen((v) => !v)}
              >
                <Icon name="search" size={21} />
              </button>
              <button type="button" className="zv-icon-btn" aria-label={wishLabel} onClick={() => open('wishlist')}>
                <Icon name="heart" size={21} />
                {wishlist.length > 0 && (
                  <span className="zv-bag-count" aria-hidden="true">
                    {wishlist.length}
                  </span>
                )}
              </button>
              <button type="button" className="zv-icon-btn zv-bag-btn" aria-label={bagLabel} onClick={() => open('bag')}>
                <Icon name="bag" size={22} />
                {totals.totalItems > 0 && (
                  <span className="zv-bag-count" aria-hidden="true">
                    {totals.totalItems}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div id="zv-search" className="zv-search" data-open={searchOpen} inert={!searchOpen}>
            <Form action="/shop" className="zv-search-form" role="search" onSubmit={() => setSearchOpen(false)}>
              <Icon name="search" size={18} />
              <input
                key={String(searchOpen)}
                type="search"
                name="q"
                aria-label="Search rings"
                placeholder="Search rings, finishes, stones"
                autoFocus={searchOpen}
                enterKeyHint="search"
              />
              <button type="submit" className="zv-btn zv-btn-gold">
                Search
              </button>
            </Form>
          </div>

          <div id="zv-menu" className="zv-menu" data-open={menuOpen} inert={!menuOpen}>
            <div className="zv-menu-inner">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} onClick={() => setMenuOpen(false)}>
                  {n.label}
                </Link>
              ))}
              <button type="button" onClick={openSizeFinder}>
                Ring size finder
              </button>
              <button type="button" onClick={openTrackOrder}>
                Track your order
              </button>
              <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className="zv-menu-chat">
                <Icon name="whatsapp" size={18} /> Chat on WhatsApp
              </a>
            </div>
          </div>
        </header>

        <main id="zv-main" tabIndex={-1}>
          {children}
        </main>

        <footer className="zv-footer">
          <div className="zv-wrap zv-footer-grid">
            <div className="zv-footer-brand">
              <img src="/images/brand/zevora-wordmark-hd.png" alt="ZEVORA" width={1600} height={546} loading="lazy" />
              <p>Stainless steel and crystal rings, delivered across Pakistan. Cash on delivery only.</p>
            </div>
            <div>
              <h2>Shop</h2>
              <ul>
                <li>
                  <Link href="/shop">All rings</Link>
                </li>
                <li>
                  <Link href="/#collections">Collections</Link>
                </li>
                <li>
                  <button type="button" onClick={() => open('wishlist')}>
                    Your favourites
                  </button>
                </li>
              </ul>
            </div>
            <div>
              <h2>Help</h2>
              <ul>
                <li>
                  <button type="button" onClick={openSizeFinder}>
                    Ring size finder
                  </button>
                </li>
                <li>
                  <button type="button" onClick={openTrackOrder}>
                    Track your order
                  </button>
                </li>
                <li>
                  <Link href="/#faq">FAQ</Link>
                </li>
                <li>
                  <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                    Chat on WhatsApp
                  </a>
                </li>
                <li>
                  <button type="button" onClick={() => open('concierge')}>
                    Send us a message
                  </button>
                </li>
                <li>
                  <a href="mailto:info@zevorastores.com">info@zevorastores.com</a>
                </li>
                <li>
                  <span>Mon – Sat · 10:00 AM – 8:00 PM PKT</span>
                </li>
              </ul>
            </div>
          </div>
          <div className="zv-wrap zv-footer-bottom">
            <span>Cash on delivery · Delivery in 3–4 working days</span>
            <span>© 2026 ZEVORA</span>
          </div>
        </footer>

        <a className="zv-float-chat" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" aria-label="Chat on WhatsApp">
          <Icon name="whatsapp" size={24} />
          <span>Chat on WhatsApp</span>
        </a>
        </div>

        {overlay !== 'none' && <div className="zv-backdrop" onClick={closeOverlay} />}

        <SizeFinderModal isOpen={overlay === 'size-finder'} onClose={closeOverlay} onSaveSize={saveSize} />
        <TrackOrderModal isOpen={overlay === 'track-order'} initialOrderId={lastOrderId} onClose={closeOverlay} />
        <ConciergeModal isOpen={overlay === 'concierge'} onClose={closeOverlay} />
        <BagDrawer
          isOpen={overlay === 'bag'}
          products={products}
          bag={bag}
          catalogDegraded={degraded}
          refreshing={refreshing}
          promoApplied={promoApplied}
          onClose={closeOverlay}
          onUpdateQty={(index, delta) =>
            setBag((prev) => prev.map((item, i) => (i === index ? { ...item, qty: item.qty + delta } : item)).filter((item) => item.qty > 0))
          }
          onRemove={(index) => setBag((prev) => prev.filter((_, i) => i !== index))}
          onApplyPromo={applyPromo}
          onProceedCheckout={() => {
            setQuotedTotal(totals.total);
            setOverlay('checkout');
            void refreshCatalog();
          }}
        />
        <WishlistDrawer
          isOpen={overlay === 'wishlist'}
          products={products}
          wishlist={wishlist}
          onClose={closeOverlay}
          onRemoveWishlist={toggleWishlist}
          onOpenProduct={(id) => {
            // Closing first also covers "Details" on the ring already open, where the route does not change.
            closeOverlay();
            router.push(`/product/${id}`);
          }}
          onMoveToBag={(id) => {
            const p = products.find((item) => item.id === id);
            if (p) addToBag(p);
          }}
        />
        <CheckoutModal
          isOpen={overlay === 'checkout'}
          bag={bag}
          promoApplied={promoApplied}
          totalItems={totals.totalItems}
          total={totals.total}
          refreshing={refreshing}
          canConfirm={totals.canCheckout}
          notice={totals.notice}
          previousTotal={totals.total !== null && quotedTotal !== null && quotedTotal !== totals.total ? quotedTotal : null}
          onClose={closeOverlay}
          onPriceChanged={(sentTotal) => {
            // The server refused the total the customer confirmed: fetch the new prices and show both totals.
            setQuotedTotal(sentTotal);
            void refreshCatalog();
          }}
          onReopen={() => setOverlay('checkout')}
          onOrderConfirmed={orderConfirmed}
          onTrackOrder={(orderId) => {
            setLastOrderId(orderId);
            setOverlay('track-order');
          }}
        />

        {/* While a dialog is open it shows the result itself, so the toast is only announced, never drawn over its buttons. */}
        <div className="zv-toasts" aria-live="polite" data-quiet={overlay !== 'none'}>
          {toasts.map((t) => (
            <div className="zv-toast" key={t.id}>
              {t.text}
            </div>
          ))}
        </div>
      </div>
    </StoreContext.Provider>
  );
}
