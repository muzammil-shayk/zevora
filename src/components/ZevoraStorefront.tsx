'use client';

import { useState, useEffect, useMemo, useRef, type FormEvent } from 'react';
import {
  FAQS,
  FREE_SHIPPING_THRESHOLD,
  LOOKBOOK_TABS,
  isOrderable,
  STANDARD_SHIPPING_FEE,
  type Product,
  type RingSizeRow
} from '@/data/catalog';
import { formatPKR } from '@/lib/format';
import { bagView, restoreBag } from '@/lib/bag';
import { createSectionJump } from '@/lib/sectionJump';
import { collectionName, collectionTabs, finishDotClass, finishOptions, inOption } from '@/lib/collections';
import type {
  ConciergeApiResponse,
  OrderRecord
} from '@/types/commerce';
import { BrandMark } from './BrandMark';
import { ProductModal } from './ProductModal';
import { SizeFinderModal } from './SizeFinderModal';
import { BagDrawer, CheckoutModal, WishlistDrawer, type BagEntry } from './BagDrawer';
import { TrackOrderModal } from './TrackOrderModal';

const STORAGE_KEYS = {
  bag: 'zevora_pkr_bag_v1',
  wishlist: 'zevora_pkr_wishlist_v1',
  savedSize: 'zevora_pkr_size_v1',
  lastOrderId: 'zevora_pkr_last_order_v1'
};

type OverlayType =
  | 'none'
  | 'product'
  | 'size-finder'
  | 'concierge'
  | 'checkout'
  | 'track-order'
  | 'bag'
  | 'wishlist';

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

export function ZevoraStorefront({ products, catalogDegraded }: { products: Product[]; catalogDegraded: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Catalog Filters
  // 'all' or a filter id from collectionTabs / finishOptions (built from the rings in the shop).
  const [category, setCategory] = useState('all');
  const [finishFilter, setFinishFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');
  const [searchQuery, setSearchQuery] = useState('');

  // Sections State
  const [activeLookbookId, setActiveLookbookId] = useState(LOOKBOOK_TABS[0].id);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);

  // Persistent Commerce State
  const [bag, setBag] = useState<BagEntry[]>([]);
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [savedSize, setSavedSize] = useState<string | null>(null);
  const [lastOrderId, setLastOrderId] = useState<string>('');
  const [hydrated, setHydrated] = useState(false);

  // Bag options & Overlays
  const [promoApplied, setPromoApplied] = useState(false);
  const [activeOverlay, setActiveOverlay] = useState<OverlayType>('none');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  // Concierge live API state
  const [conciergeName, setConciergeName] = useState('');
  const [conciergeContact, setConciergeContact] = useState('');
  const [conciergeTopic, setConciergeTopic] = useState('Help choosing a meaningful gift');
  const [conciergeMessage, setConciergeMessage] = useState('');
  const [conciergeSending, setConciergeSending] = useState(false);
  const [conciergeError, setConciergeError] = useState('');
  const [conciergeRef, setConciergeRef] = useState<string | null>(null);


  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);

  useEffect(() => {
    try {
      const b = localStorage.getItem(STORAGE_KEYS.bag);
      const w = localStorage.getItem(STORAGE_KEYS.wishlist);
      const s = localStorage.getItem(STORAGE_KEYS.savedSize);
      const last = localStorage.getItem(STORAGE_KEYS.lastOrderId);

      if (b) {
        const parsed: unknown = JSON.parse(b);
        if (isBagEntryArray(parsed)) setBag(restoreBag(parsed, products, catalogDegraded));
      }
      if (w) {
        const parsed: unknown = JSON.parse(w);
        if (isStringArray(parsed)) setWishlist(parsed);
      }
      if (s) {
        const parsed: unknown = JSON.parse(s);
        if (typeof parsed === 'string') setSavedSize(parsed);
      }
      if (last) {
        const parsed: unknown = JSON.parse(last);
        if (typeof parsed === 'string') setLastOrderId(parsed);
      }
    } catch {
      // ignore storage failures
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.bag, JSON.stringify(bag));
    } catch {}
  }, [bag, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.wishlist, JSON.stringify(wishlist));
    } catch {}
  }, [wishlist, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.savedSize, JSON.stringify(savedSize));
    } catch {}
  }, [savedSize, hydrated]);

  useEffect(() => {
    if (!hydrated || !lastOrderId) return;
    try {
      localStorage.setItem(STORAGE_KEYS.lastOrderId, JSON.stringify(lastOrderId));
    } catch {}
  }, [lastOrderId, hydrated]);

  // True while a jump to a section runs: the header stays shown, so the target lands below it.
  const jumpingRef = useRef(false);
  const sectionJumpRef = useRef<ReturnType<typeof createSectionJump> | null>(null);

  // Where a jump lands the target's top edge: html scroll-padding plus the target's (negative) scroll-margin.
  const landingTop = (target: Element) => (): number =>
    (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) +
    (parseFloat(getComputedStyle(target).scrollMarginTop) || 0);

  // Buttons and search jump from code; `#` links scroll natively (focus, history) and only get the header pin.
  const jumpTo = (id: string, block: ScrollLogicalPosition = 'start', moveFocus = false): void => {
    const target = document.getElementById(id);
    if (!target) return;
    setMobileNavOpen(false);
    sectionJumpRef.current?.start(target, block === 'start' ? landingTop(target) : null);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Next frame: the mobile menu has closed, so the header is back to its own height.
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: reduce ? 'instant' : 'smooth', block });
      if (moveFocus) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    });
  };

  useEffect(() => {
    const jump = createSectionJump(window, (pinned) => {
      jumpingRef.current = pinned;
      if (pinned) setHeaderHidden(false);
    });
    sectionJumpRef.current = jump;
    const onAnchorClick = (e: MouseEvent): void => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href^="#"]');
      const id = link?.getAttribute('href')?.slice(1);
      // `#top` has no element on purpose: the browser then scrolls to the very top of the page.
      const target = id ? document.getElementById(id) : null;
      if (!target) return;
      setMobileNavOpen(false);
      jump.start(target, landingTop(target));
    };
    document.addEventListener('click', onAnchorClick);
    return () => {
      document.removeEventListener('click', onAnchorClick);
      jump.cancel();
      sectionJumpRef.current = null;
    };
  }, []);

  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      if (jumpingRef.current) {
        lastY = y;
        return;
      }
      // Header steps aside while reading down the page and returns on any scroll up.
      if (Math.abs(y - lastY) > 8) {
        setHeaderHidden(y > lastY && y > 520);
        lastY = y;
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveOverlay('none');
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle('no-scroll', activeOverlay !== 'none');
    return () => document.body.classList.remove('no-scroll');
  }, [activeOverlay]);

  const filterPillsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = filterPillsRef.current;
    const pill = row?.querySelector<HTMLElement>('.filter-pill.active');
    if (!row || !pill || row.scrollWidth <= row.clientWidth) return;
    row.scrollTo({
      left: pill.offsetLeft + pill.offsetWidth / 2 - row.clientWidth / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
  }, [category]);

  const showToast = (text: string): void => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      const matchCat = category === 'all' || inOption(p.category, category, 'collection');
      const matchFinish = finishFilter === 'all' || inOption(p.finish, finishFilter, 'finish');
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        collectionName(p.category).toLowerCase().includes(q) ||
        p.finishLabel.toLowerCase().includes(q) ||
        p.finishShort.toLowerCase().includes(q) ||
        p.stoneSpec.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return matchCat && matchFinish && matchQ;
    });

    if (sortBy === 'price-asc') return [...list].sort((a, b) => a.price - b.price);
    if (sortBy === 'price-desc') return [...list].sort((a, b) => b.price - a.price);
    return [...list].sort((a, b) => a.featuredRank - b.featuredRank);
  }, [products, category, finishFilter, sortBy, searchQuery]);

  const bagTotals = useMemo(() => {
    // Same rule as the bag drawer: during a store outage every saved line counts, no stand-in prices.
    const view = bagView(bag, products, catalogDegraded);
    const subtotal = view.subtotal ?? 0;
    const discount = promoApplied ? Math.round(subtotal * 0.1) : 0;
    const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
    return { subtotal, totalItems: view.totalItems, total: subtotal - discount + shipping };
  }, [products, bag, promoApplied, catalogDegraded]);

  const addToBag = (productId: string, size: string, openDrawer = false): void => {
    const p = products.find((item) => item.id === productId);
    if (!p || !isOrderable(p) || p.ringSize !== size) return;
    setBag((prev) => {
      const existing = prev.find((item) => item.productId === productId && item.size === size);
      if (existing) {
        return prev.map((item) =>
          item.productId === productId && item.size === size ? { ...item, qty: item.qty + 1 } : item
        );
      }
      return [...prev, { productId, size, qty: 1 }];
    });
    showToast(`Added ${p.name} (${size}) to your bag`);
    if (openDrawer) setActiveOverlay('bag');
  };

  const updateBagQty = (index: number, delta: number): void => {
    setBag((prev) =>
      prev
        .map((item, i) => (i === index ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  const removeBagItem = (index: number): void => {
    setBag((prev) => prev.filter((_, i) => i !== index));
  };

  const toggleWishlist = (productId: string): void => {
    const p = products.find((item) => item.id === productId);
    setWishlist((prev) => {
      const exists = prev.includes(productId);
      if (p) {
        showToast(exists ? `Removed ${p.name} from favorites` : `Saved ${p.name} to your favorites`);
      }
      return exists ? prev.filter((id) => id !== productId) : [...prev, productId];
    });
  };

  const openProduct = (productId: string): void => {
    setSelectedProductId(productId);
    setActiveOverlay('product');
  };

  const handleSaveSize = (row: RingSizeRow): void => {
    setSavedSize(row.us);
    setActiveOverlay('none');
    showToast(`Saved ${row.us} (${row.eu}) across the boutique`);
  };

  const tabs = useMemo(() => collectionTabs(products), [products]);
  const finishes = useMemo(() => finishOptions(products), [products]);

  // A mood card whose collection has no rings in the shop right now lands on All Pieces.
  const jumpToCategory = (cat: string): void => {
    setCategory(tabs.some((t) => t.id === cat) ? cat : 'all');
    jumpTo('collection', 'start', true);
  };

  const resetFilters = (): void => {
    setCategory('all');
    setFinishFilter('all');
    setSortBy('featured');
    setSearchQuery('');
  };

  const handleApplyPromo = (rawCode: string): string => {
    if (rawCode.trim().toUpperCase() === 'ZEVORA10') {
      setPromoApplied(true);
      return '✦ Welcome code ZEVORA10 applied — 10% off your order!';
    }
    return 'Try welcome code ZEVORA10 for 10% off your first piece.';
  };

  const handleOrderConfirmed = (order: OrderRecord): void => {
    setLastOrderId(order.orderId);
    setBag([]);
    setPromoApplied(false);
    showToast(`COD Order ${order.orderId} confirmed!`);
  };

  const handleOpenTrackOrder = (orderId?: string): void => {
    if (orderId) setLastOrderId(orderId);
    setActiveOverlay('track-order');
  };

  const handleConciergeSubmit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setConciergeError('');
    setConciergeSending(true);
    try {
      const res = await fetch('/api/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: conciergeName,
          contact: conciergeContact,
          topic: conciergeTopic,
          message: conciergeMessage
        })
      });
      const data = (await res.json()) as ConciergeApiResponse;
      if (!data.ok) {
        setConciergeError(data.error);
        return;
      }
      setConciergeRef(data.inquiryId);
      setConciergeName('');
      setConciergeContact('');
      setConciergeMessage('');
    } catch {
      setConciergeError('Unable to reach our concierge right now. Please try again.');
    } finally {
      setConciergeSending(false);
    }
  };

  const selectedProduct = selectedProductId ? products.find((p) => p.id === selectedProductId) || null : null;
  const activeLookbook = LOOKBOOK_TABS.find((t) => t.id === activeLookbookId) || LOOKBOOK_TABS[0];
  const hasFilters = category !== 'all' || finishFilter !== 'all' || searchQuery.trim() !== '';

  return (
    <>
      {/* Friendly Announcement Bar */}
      <div className="announcement-bar" role="region" aria-label="Boutique benefits">
        <div className="container announcement-inner">
          <span className="announcement-copy">
            <span className="announce-long">Cash on Delivery Across Pakistan</span>
            <span className="announce-short">COD Nationwide</span> · Free Delivery Over{' '}
            {formatPKR(FREE_SHIPPING_THRESHOLD)}
          </span>
          <span className="announcement-dot announcement-dot-lead" aria-hidden="true">
            ✦
          </span>
          <button type="button" className="announcement-link" onClick={() => setActiveOverlay('size-finder')}>
            <span className="announce-long">30-Second </span>Ring Size Finder →
          </button>
          <span className="announcement-dot" aria-hidden="true">
            ·
          </span>
          <button type="button" className="announcement-link" onClick={() => handleOpenTrackOrder()}>
            Track Order
          </button>
        </div>
      </div>

      {/* Sticky Header */}
      <header
        className={`site-header ${scrolled ? 'scrolled' : ''} ${
          headerHidden && !mobileNavOpen && !searchOpen ? 'header-hidden' : ''
        }`}
      >
        <div className="container header-inner">
          <button
            type="button"
            className="icon-btn mobile-menu-btn"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            aria-controls="mobile-nav"
            onClick={() => setMobileNavOpen((prev) => !prev)}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          <nav className="primary-nav" aria-label="Main navigation">
            <a href="#collection">Collection</a>
            <a href="#lookbook">Styling</a>
            <a href="#vision">Our Vision</a>
          </nav>

          <BrandMark />

          <div className="header-actions">
            <button
              type="button"
              className="nav-pill-btn desktop-only"
              onClick={() => setActiveOverlay('size-finder')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                <circle cx="12" cy="12" r="8" />
                <path d="M8 12h8M12 8v8" strokeOpacity="0.5" />
              </svg>
              <span>Size Finder</span>
            </button>

            <button
              type="button"
              className="icon-btn search-toggle"
              aria-label="Search jewellery"
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((prev) => !prev)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20L16.2 16.2" />
              </svg>
            </button>

            <button
              type="button"
              className="icon-btn badge-btn"
              aria-label="Open saved wishlist"
              onClick={() => setActiveOverlay('wishlist')}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                <path d="M12 20.5C12 20.5 4 15.2 4 9.2C4 6.5 6.1 4.5 8.7 4.5C10.2 4.5 11.4 5.3 12 6.4C12.6 5.3 13.8 4.5 15.3 4.5C17.9 4.5 20 6.5 20 9.2C20 15.2 12 20.5 12 20.5Z" />
              </svg>
              {wishlist.length > 0 && <span className="count-badge">{wishlist.length}</span>}
            </button>

            <button
              type="button"
              className="icon-btn badge-btn"
              aria-label="Open shopping bag"
              onClick={() => setActiveOverlay('bag')}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                <path d="M6 8H18L19.4 20H4.6L6 8Z" />
                <path d="M9 8V6.5C9 4.8 10.3 3.5 12 3.5C13.7 3.5 15 4.8 15 6.5V8" />
              </svg>
              {bagTotals.totalItems > 0 && <span className="count-badge">{bagTotals.totalItems}</span>}
            </button>
          </div>
        </div>

        {searchOpen && (
          <div className="header-search-bar">
            <div className="container header-search-inner">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20L16.2 16.2" />
              </svg>
              <input
                type="search"
                aria-label="Search jewellery"
                autoFocus
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim().length > 1) {
                    jumpTo('collection', 'nearest');
                  }
                }}
                placeholder="Search stainless steel rings (e.g., black crystal, gold-color buckle, baguette, signet)..."
              />
              <button
                type="button"
                className="text-link-btn"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery('');
                }}
              >
                Close
              </button>
            </div>
          </div>
        )}

        {mobileNavOpen && (
          <nav className="mobile-nav" id="mobile-nav" aria-label="Mobile navigation">
            <a href="#collection" className="mobile-nav-link" onClick={() => setMobileNavOpen(false)}>
              Shop Collection
            </a>
            <a href="#lookbook" className="mobile-nav-link" onClick={() => setMobileNavOpen(false)}>
              Style &amp; Occasions
            </a>
            <a href="#vision" className="mobile-nav-link" onClick={() => setMobileNavOpen(false)}>
              Our Brand Vision
            </a>
            <a href="#guidance" className="mobile-nav-link" onClick={() => setMobileNavOpen(false)}>
              Care &amp; FAQ
            </a>
            <div className="mobile-nav-actions">
              <button
                type="button"
                className="btn btn-gold btn-full"
                onClick={() => {
                  setMobileNavOpen(false);
                  setActiveOverlay('size-finder');
                }}
              >
                30-Second Ring Size Finder
              </button>
              <button
                type="button"
                className="btn btn-outline-light btn-full"
                onClick={() => {
                  setMobileNavOpen(false);
                  handleOpenTrackOrder();
                }}
              >
                Track Your Order
              </button>
            </div>
          </nav>
        )}
      </header>

      <main>
        {/* HERO SECTION */}
        <section className="hero-section">
          <div className="hero-ambient" aria-hidden="true" />
          <div className="container hero-grid">
            <div className="hero-copy">
              <p className="hero-eyebrow">
                <span aria-hidden="true">✦</span>
                <span>316L Stainless Steel · Pakistan COD</span>
              </p>
              <h1 className="hero-title">
                Jewellery <em>Beyond</em> Elegance.
              </h1>
              <p className="hero-lead">
                Sculptural silver-tone and gold-color stainless steel rings set with precision-cut black and clear
                crystals—ideal for waterproof everyday wear and delivered nationwide with Cash on Delivery.
              </p>

              <div className="hero-cta-group">
                <a href="#collection" className="btn btn-gold">
                  <span>Explore Collection</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M5 12H19M13 6L19 12L13 18" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </a>
                <button
                  type="button"
                  className="btn btn-outline-light"
                  onClick={() => setActiveOverlay('size-finder')}
                >
                  Find Your Ring Size
                </button>
              </div>

              <div className="hero-trust-strip">
                <div className="trust-item">
                  <span className="trust-icon" aria-hidden="true">
                    ◈
                  </span>
                  <div>
                    <strong>316L Stainless Steel</strong>
                    <span>Waterproof, hypoallergenic &amp; rust-free</span>
                  </div>
                </div>
                <div className="trust-item">
                  <span className="trust-icon" aria-hidden="true">
                    ◷
                  </span>
                  <div>
                    <strong>3–4 Day Delivery</strong>
                    <span>Working days, anywhere in Pakistan</span>
                  </div>
                </div>
                <div className="trust-item">
                  <span className="trust-icon" aria-hidden="true">
                    ∞
                  </span>
                  <div>
                    <strong>Nationwide COD</strong>
                    <span>Pay in cash at your doorstep across Pakistan</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="hero-visual">
              <div className="hero-frame">
                <img
                  src="/images/products/01_hero_black_crystal_collection.jpg"
                  alt="ZEVORA Stainless Steel & Black Crystal Ring Collection"
                  className="hero-main-img"
                  width={896}
                  height={1120}
                  fetchPriority="high"
                  decoding="async"
                />
                <div className="hero-seal-badge" aria-hidden="true">
                  <img src="/images/brand/zevora-emblem-badge-hd.png" alt="" width={1024} height={1024} />
                </div>
                <button
                  type="button"
                  className="hero-spotlight-card"
                  onClick={() => openProduct('noir-bypass-cuff')}
                >
                  <img
                    src="/images/products/01_black_open_bypass_cuff/01_hero_studio.jpg"
                    alt="Noir Architectural Bypass Cuff studio preview"
                    className="spotlight-thumb"
                    width={1080}
                    height={1350}
                  />
                  <div className="spotlight-meta">
                    <span className="spotlight-kicker">Signature Piece</span>
                    <strong>Noir Bypass Cuff</strong>
                    <span className="spotlight-price">{formatPKR(2250)} · 3 Studio Views →</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* MOOD STRIP */}
        <section className="mood-strip-section" aria-label="Shop by style">
          <div className="container">
            <div className="mood-grid">
              <button type="button" className="mood-card" onClick={() => jumpToCategory('noir')}>
                <img src="/images/products/01_hero_black_crystal_collection.jpg" alt="" width={896} height={1120} loading="lazy" decoding="async" />
                <div className="mood-card-text">
                  <span className="mood-kicker">01 · Evening Drama</span>
                  <strong>Noir Crystal</strong>
                </div>
              </button>

              <button type="button" className="mood-card" onClick={() => jumpToCategory('gold')}>
                <img
                  src="/images/products/03_macro_gold_sculptural_detail.jpg"
                  alt=""
                  width={896}
                  height={1120}
                  loading="lazy"
                  decoding="async"
                />
                <div className="mood-card-text">
                  <span className="mood-kicker">02 · Everyday Warmth</span>
                  <strong>Gold-Tone Steel</strong>
                </div>
              </button>

              <button type="button" className="mood-card" onClick={() => jumpToCategory('architectural')}>
                <img
                  src="/images/products/02_cd_monogram_baguette_band/03_editorial_luxury.jpg"
                  alt=""
                  width={1080}
                  height={1350}
                  loading="lazy"
                  decoding="async"
                />
                <div className="mood-card-text">
                  <span className="mood-kicker">03 · Modern Icon</span>
                  <strong>Architectural</strong>
                </div>
              </button>

              <button type="button" className="mood-card" onClick={() => jumpToCategory('mens')}>
                <img src="/images/products/02_editorial_mens_onyx_signets.jpg" alt="" width={896} height={1120} loading="lazy" decoding="async" />
                <div className="mood-card-text">
                  <span className="mood-kicker">04 · Bold Heritage</span>
                  <strong>Men’s Signets</strong>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* MAIN CATALOG */}
        <section className="catalog-section" id="collection" aria-labelledby="collection-title">
          <div className="container">
            <h2 className="sr-only" id="collection-title">
              The Collection
            </h2>

            {/* Filter Toolbar */}
            <div className="filter-bar">
              <div className="filter-pills" role="group" aria-label="Filter by category" ref={filterPillsRef}>
                {[{ id: 'all', label: 'All Pieces' }, ...tabs].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={category === tab.id}
                    className={`filter-pill ${category === tab.id ? 'active' : ''}`}
                    onClick={() => setCategory(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="filter-controls">
                <label className="select-wrap">
                  <span className="sr-only">Filter by steel finish</span>
                  <select
                    aria-label="Filter by steel finish"
                    value={finishFilter}
                    onChange={(e) => setFinishFilter(e.target.value)}
                  >
                    <option value="all">All Steel Finishes</option>
                    {finishes.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="select-wrap">
                  <span className="sr-only">Sort pieces</span>
                  <select
                    aria-label="Sort pieces"
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(e.target.value as 'featured' | 'price-asc' | 'price-desc')
                    }
                  >
                    <option value="featured">Sort: Featured</option>
                    <option value="price-asc">Price: Low to High</option>
                    <option value="price-desc">Price: High to Low</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="catalog-meta-row">
              <p className="results-count">
                {filteredProducts.length === 1
                  ? 'Showing 1 piece'
                  : `Showing ${filteredProducts.length} pieces`}
              </p>
              {hasFilters && (
                <button type="button" className="text-link-muted" onClick={resetFilters}>
                  Reset all filters
                </button>
              )}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="empty-catalog">
                <p className="empty-title">No pieces match those exact filters.</p>
                <p className="empty-sub">Try clearing your search or exploring the full ZEVORA collection.</p>
                <button type="button" className="btn btn-dark" onClick={resetFilters}>
                  View All Pieces
                </button>
              </div>
            ) : (
              <div className="product-grid">
                {filteredProducts.map((p) => {
                  const isWishlisted = wishlist.includes(p.id);
                  const hasSecond = p.images.length > 1;
                  const orderable = isOrderable(p);

                  return (
                    <article className="product-card" key={p.id}>
                      <div
                        className={`product-media ${hasSecond ? 'has-secondary' : ''}`}
                        onClick={() => openProduct(p.id)}
                      >
                        <img
                          src={p.images[0]}
                          alt={p.name}
                          className="img-primary"
                          width={1080}
                          height={1350}
                          loading="lazy"
                          decoding="async"
                        />
                        {hasSecond && (
                          <img
                            src={p.images[1]}
                            alt=""
                            aria-hidden="true"
                            className="img-secondary"
                            width={1080}
                            height={1350}
                            loading="lazy"
                            decoding="async"
                          />
                        )}
                        <span className="product-badge">{p.badge}</span>
                        <button
                          type="button"
                          className={`wishlist-toggle ${isWishlisted ? 'active' : ''}`}
                          aria-label={isWishlisted ? 'Remove from favorites' : 'Save to favorites'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleWishlist(p.id);
                          }}
                        >
                          <svg
                            width="17"
                            height="17"
                            viewBox="0 0 24 24"
                            fill={isWishlisted ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinejoin="round"
                          >
                            <path d="M12 20.5C12 20.5 4 15.2 4 9.2C4 6.5 6.1 4.5 8.7 4.5C10.2 4.5 11.4 5.3 12 6.4C12.6 5.3 13.8 4.5 15.3 4.5C17.9 4.5 20 6.5 20 9.2C20 15.2 12 20.5 12 20.5Z" />
                          </svg>
                        </button>
                        {p.images.length > 1 && (
                          <span className="angle-pill">{p.images.length} Studio Angles</span>
                        )}
                      </div>

                      <div className="product-body">
                        <div className="product-meta-top">
                          <span className="metal-chip">
                            <span className={`metal-dot ${finishDotClass(p.finish)}`} aria-hidden="true" />
                            {p.finishShort}
                          </span>
                        </div>
                        <h3 className="product-title">
                          <button type="button" className="product-title-btn" onClick={() => openProduct(p.id)}>
                            {p.name}
                          </button>
                        </h3>
                        <p className="product-sub">{p.subtitle}</p>
                        <div className="product-card-footer">
                          <span className="product-price">{formatPKR(p.price)}</span>
                          <div className="card-btn-group">
                            <button
                              type="button"
                              className="btn btn-outline-dark btn-sm"
                              onClick={() => openProduct(p.id)}
                            >
                              Details<span className="sr-only"> for {p.name}</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-dark btn-sm"
                              onClick={() => addToBag(p.id, p.ringSize)}
                              disabled={!orderable}
                            >
                              {orderable ? `Add · ${p.ringSize}` : 'Size coming soon'}
                              <span className="sr-only"> — {p.name} to bag</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* BRAND VISION & 4 PILLARS */}
        <section className="vision-section" id="vision">
          <div className="container">
            <div className="vision-top-grid">
              <div className="vision-crest-card">
                <img
                  src="/images/brand/zevora-logo-full-hd.png"
                  alt="ZEVORA — Jewellery Beyond Elegance official golden logo on dark silk"
                  className="vision-crest-img"
                />
              </div>

              <div className="vision-story">
                <span className="section-eyebrow gold">OUR BRAND IDENTITY &amp; VISION</span>
                <h2 className="section-title light">Everyday Luxury, Honestly Priced.</h2>
                <p className="vision-paragraph">
                  <strong>ZEVORA</strong> was created around a modern promise: extraordinary elegance shouldn’t require
                  a vault or delicate handling. Our rings pair <strong>316L stainless steel</strong> with luminous{' '}
                  <strong>simulated crystals &amp; AAA cubic zirconia</strong>, so you can wear them confidently from
                  daily routines to wedding festivities.
                </p>
                <p className="vision-paragraph">
                  Rooted in obsidian depth, warm champagne radiance, and enduring gold-tone polish, every ZEVORA piece
                  delivers timeless design with complete honesty and nationwide doorstep convenience.
                </p>
                <div className="vision-palette">
                  <span className="palette-label">Signature Palette</span>
                  <div className="palette-swatches" aria-label="ZEVORA brand color palette">
                    <span
                      className="swatch-dot"
                      style={{ background: 'linear-gradient(135deg, #f3dfac, #b88e3d)' }}
                      title="Gold-Tone Accent"
                    />
                    <span className="swatch-dot" style={{ background: '#f5ece0' }} title="Warm Champagne Ivory" />
                    <span
                      className="swatch-dot"
                      style={{ background: '#1d1916', borderColor: 'rgba(212,175,99,0.5)' }}
                      title="Velvet Espresso"
                    />
                    <span
                      className="swatch-dot"
                      style={{ background: '#090807', borderColor: 'rgba(212,175,99,0.7)' }}
                      title="Obsidian Black"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="pillars-grid">
              <article className="pillar-card">
                <div className="pillar-icon" aria-hidden="true">
                  <svg width="32" height="32" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.35">
                    <path d="M8 14L13 8H23L28 14L18 29L8 14Z" strokeLinejoin="round" />
                    <path d="M8 14H28M13 8L18 29L23 8M13 8L15 14L18 29L21 14L23 8" strokeOpacity="0.7" />
                  </svg>
                </div>
                <h3>Timeless Elegance</h3>
                <p>Sculptural silhouettes and balanced proportions inspired by haute-joaillerie classics.</p>
              </article>

              <article className="pillar-card">
                <div className="pillar-icon" aria-hidden="true">
                  <svg width="32" height="32" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.35">
                    <path d="M7 25L9.5 12L15 17L18 10L21 17L26.5 12L29 25H7Z" strokeLinejoin="round" />
                    <line x1="7" y1="28.5" x2="29" y2="28.5" strokeLinecap="round" />
                  </svg>
                </div>
                <h3>Premium Quality</h3>
                <p>Surgical-grade 316L stainless steel &amp; crisp AAA cubic zirconia checked before every dispatch.</p>
              </article>

              <article className="pillar-card">
                <div className="pillar-icon" aria-hidden="true">
                  <svg width="32" height="32" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.35">
                    <path
                      d="M13 13C9.7 13 7 15.2 7 18C7 20.8 9.7 23 13 23C16.8 23 19.2 13 23 13C26.3 13 29 15.2 29 18C29 20.8 26.3 23 23 23C19.2 23 16.8 13 13 13Z"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <h3>Lasting Beauty</h3>
                <p>Waterproof, sweat-resistant steel finishes engineered to resist fading and green skin.</p>
              </article>

              <article className="pillar-card">
                <div className="pillar-icon" aria-hidden="true">
                  <svg width="32" height="32" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.35">
                    <path
                      d="M18 6C18.9 13.4 22.6 17.1 30 18C22.6 18.9 18.9 22.6 18 30C17.1 22.6 13.4 18.9 6 18C13.4 17.1 17.1 13.4 18 6Z"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <h3>Made for You</h3>
                <p>Interactive ring sizing and Cash on Delivery across Pakistan.</p>
              </article>
            </div>
          </div>
        </section>

        {/* INTERACTIVE LOOKBOOK */}
        <section className="lookbook-section" id="lookbook">
          <div className="container">
            <div className="lookbook-header">
              <div>
                <span className="section-eyebrow">CURATED STYLING</span>
                <h2 className="section-title">Styled for Every Moment</h2>
              </div>
              <div className="lookbook-tabs" role="tablist" aria-label="Styling occasions">
                {LOOKBOOK_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={tab.id === activeLookbookId}
                    className={`lookbook-tab ${tab.id === activeLookbookId ? 'active' : ''}`}
                    onClick={() => setActiveLookbookId(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="lookbook-stage">
              <div className="lookbook-media">
                <img src={activeLookbook.image} alt={activeLookbook.title} className="lookbook-main-img" />
                <img
                  src={activeLookbook.secondaryImage}
                  alt={`${activeLookbook.label} detail`}
                  className="lookbook-sub-img"
                />
              </div>

              <div className="lookbook-copy">
                <span className="section-eyebrow">{activeLookbook.eyebrow}</span>
                <h3>{activeLookbook.title}</h3>
                <p className="lookbook-desc">{activeLookbook.description}</p>
                <div className="stylist-tip-box">
                  <strong>ZEVORA Stylist Note:</strong> {activeLookbook.stylistTip}
                </div>
                <div className="lookbook-pieces">
                  {activeLookbook.featuredIds.map((id) => {
                    const p = products.find((item) => item.id === id);
                    if (!p) return null;
                    return (
                      <div className="lookbook-piece-row" key={p.id}>
                        <div className="lookbook-piece-left">
                          <img src={p.images[0]} alt={p.name} />
                          <div>
                            <strong>{p.name}</strong>
                            <span>
                              {formatPKR(p.price)} · {p.finishShort}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline-dark btn-sm"
                          onClick={() => openProduct(p.id)}
                        >
                          View
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* GUIDANCE & FAQ */}
        <section className="guidance-section" id="guidance">
          <div className="container guidance-grid">
            <div className="guidance-intro">
              <span className="section-eyebrow">CARE &amp; HONESTY</span>
              <h2 className="section-title">Questions? We’re Right&nbsp;Here.</h2>
              <p className="section-subtitle">
                Clear materials, effortless sizing, and warm support across Pakistan—shopping for jewellery should feel
                genuinely relaxing.
              </p>

              <div className="concierge-card">
                <div className="concierge-seal">
                  <img src="/images/brand/zevora-emblem-badge-hd.png" alt="ZEVORA official emblem" />
                </div>
                <div className="concierge-copy">
                  <h3>Personal Stylist &amp; Gifting Concierge</h3>
                  <p>
                    Need help pairing silver-tone and gold-color rings, guessing a gift size, or tracking a parcel?
                    Reach out anytime.
                  </p>
                  <div className="concierge-actions">
                    <button
                      type="button"
                      className="btn btn-dark"
                      onClick={() => {
                        setConciergeRef(null);
                        setConciergeError('');
                        setActiveOverlay('concierge');
                      }}
                    >
                      Message Stylist
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline-dark"
                      onClick={() => handleOpenTrackOrder()}
                    >
                      Track Order
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="faq-list">
              {FAQS.map((faq, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div className={`faq-item ${isOpen ? 'open' : ''}`} key={faq.question}>
                    <h3 className="faq-heading">
                      <button
                        type="button"
                        className="faq-trigger"
                        id={`faq-trigger-${idx}`}
                        aria-expanded={isOpen}
                        aria-controls={`faq-panel-${idx}`}
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      >
                        <span>{faq.question}</span>
                        <span className="faq-chevron" aria-hidden="true" />
                      </button>
                    </h3>
                    {/* Always rendered so height can ease both ways; inert keeps a closed answer out of focus and the reading order. */}
                    <div
                      className="faq-panel"
                      id={`faq-panel-${idx}`}
                      role="region"
                      aria-labelledby={`faq-trigger-${idx}`}
                      inert={!isOpen}
                    >
                      <div className="faq-answer">
                        <p>{faq.answer}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="site-footer">
        <div className="container">
          <div className="footer-columns">
            <div className="footer-brand-col">
              <div className="footer-seal-row">
                <img
                  src="/images/brand/zevora-emblem-badge-hd.png"
                  alt="ZEVORA official emblem"
                  className="footer-seal-img"
                />
                <img
                  src="/images/brand/zevora-wordmark-hd.png"
                  alt="ZEVORA — Jewellery Beyond Elegance"
                  className="footer-wordmark-img"
                />
              </div>
              <p className="footer-desc">
                Honest 316L stainless steel &amp; AAA crystal jewellery for timeless elegance, lasting shine, and
                everyday comfort across Pakistan.
              </p>
            </div>

            <div className="footer-link-col">
              <h4>Explore</h4>
              <a href="#collection">All Pieces</a>
              <a href="#lookbook">Occasion Styling</a>
              <a href="#vision">Our Brand Vision</a>
            </div>

            <div className="footer-link-col">
              <h4>Client Care</h4>
              <button type="button" className="footer-btn-link" onClick={() => setActiveOverlay('size-finder')}>
                Interactive Size Finder
              </button>
              <button type="button" className="footer-btn-link" onClick={() => handleOpenTrackOrder()}>
                Track Your Order
              </button>
              <button
                type="button"
                className="footer-btn-link"
                onClick={() => {
                  setConciergeRef(null);
                  setConciergeError('');
                  setActiveOverlay('concierge');
                }}
              >
                Personal Stylist
              </button>
              <a href="#guidance">Material Honesty &amp; Care</a>
            </div>

            <div className="footer-link-col">
              <h4>Contact</h4>
              <a href="mailto:info@zevorastores.com">info@zevorastores.com</a>
              <span>Mon – Sat · 10:00 AM – 8:00 PM PKT</span>
              <span>Cash on Delivery · All Over Pakistan</span>
            </div>
          </div>

          <div className="footer-bottom">
            <span>© 2026 ZEVORA Jewellery. All rights reserved.</span>
            <span>316L Stainless Steel &amp; Simulated CZ Crystals · Pakistan (PKR)</span>
          </div>
        </div>
      </footer>

      {/* BACKDROP */}
      {activeOverlay !== 'none' && <div className="overlay-backdrop" onClick={() => setActiveOverlay('none')} />}

      {/* MODALS & DRAWERS */}
      <ProductModal
        product={activeOverlay === 'product' ? selectedProduct : null}
        isWishlisted={selectedProduct ? wishlist.includes(selectedProduct.id) : false}
        onClose={() => setActiveOverlay('none')}
        onAddToBag={(id, sz) => addToBag(id, sz, true)}
        onToggleWishlist={toggleWishlist}
        onOpenSizeFinder={() => setActiveOverlay('size-finder')}
      />

      <SizeFinderModal
        isOpen={activeOverlay === 'size-finder'}
        onClose={() => setActiveOverlay('none')}
        onSaveSize={handleSaveSize}
      />

      <TrackOrderModal
        isOpen={activeOverlay === 'track-order'}
        initialOrderId={lastOrderId}
        onClose={() => setActiveOverlay('none')}
      />

      {activeOverlay === 'concierge' && (
        <div className="modal concierge-modal" role="dialog" aria-modal="true" aria-labelledby="conciergeTitle">
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => setActiveOverlay('none')}
            aria-label="Close concierge"
          >
            ✕
          </button>
          <div className="concierge-modal-body">
            <span className="section-eyebrow">ZEVORA CONCIERGE</span>
            <h2 id="conciergeTitle">Ask a Personal Stylist</h2>
            <p className="modal-lead">
              Tell us the occasion, finish preference (silver-tone or gold-color steel), or gifting question—we’ll
              reply from info@zevorastores.com.
            </p>
            {conciergeRef ? (
              <div className="form-success-box">
                <span className="success-star" aria-hidden="true">
                  ✦
                </span>
                <h3>Thank You — Your Stylist Has Your Note</h3>
                <p>
                  Inquiry Reference <strong>{conciergeRef}</strong> saved. A ZEVORA specialist will reply shortly.
                </p>
                <button type="button" className="btn btn-dark" onClick={() => setActiveOverlay('none')}>
                  Continue Browsing
                </button>
              </div>
            ) : (
              <form className="styled-form" onSubmit={(e) => void handleConciergeSubmit(e)}>
                {conciergeError && <div className="form-error-banner">{conciergeError}</div>}
                <div className="form-row-2">
                  <label className="field-group">
                    <span>Your Name</span>
                    <input
                      type="text"
                      value={conciergeName}
                      onChange={(e) => setConciergeName(e.target.value)}
                      placeholder="e.g., Amina"
                      required
                    />
                  </label>
                  <label className="field-group">
                    <span>Email or WhatsApp</span>
                    <input
                      type="text"
                      value={conciergeContact}
                      onChange={(e) => setConciergeContact(e.target.value)}
                      placeholder="0300 1234567 or email"
                      required
                    />
                  </label>
                </div>
                <label className="field-group">
                  <span>How can we help?</span>
                  <select value={conciergeTopic} onChange={(e) => setConciergeTopic(e.target.value)}>
                    <option value="Help choosing a meaningful gift">Help choosing a meaningful gift</option>
                    <option value="Unsure about ring sizing">Unsure about ring sizing</option>
                    <option value="Mixing silver-tone & gold-color steel">Mixing silver-tone &amp; gold-color steel</option>
                    <option value="Custom 3-ring set inquiry">Custom 3-ring set inquiry</option>
                  </select>
                </label>
                <label className="field-group">
                  <span>Message</span>
                  <textarea
                    rows={3}
                    value={conciergeMessage}
                    onChange={(e) => setConciergeMessage(e.target.value)}
                    placeholder="Share any details (finish preference, occasion, recipient style)..."
                    required
                  />
                </label>
                <button type="submit" className="btn btn-gold btn-full" disabled={conciergeSending}>
                  {conciergeSending ? 'Sending to Stylist...' : 'Send to ZEVORA Stylist'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <BagDrawer
        isOpen={activeOverlay === 'bag'}
        products={products}
        bag={bag}
        catalogDegraded={catalogDegraded}
        promoApplied={promoApplied}
        onClose={() => setActiveOverlay('none')}
        onUpdateQty={updateBagQty}
        onRemove={removeBagItem}
        onApplyPromo={handleApplyPromo}
        onProceedCheckout={() => setActiveOverlay('checkout')}
      />

      <WishlistDrawer
        isOpen={activeOverlay === 'wishlist'}
        products={products}
        wishlist={wishlist}
        onClose={() => setActiveOverlay('none')}
        onRemoveWishlist={toggleWishlist}
        onOpenProduct={openProduct}
        onMoveToBag={(id, sz) => addToBag(id, sz, true)}
      />

      <CheckoutModal
        isOpen={activeOverlay === 'checkout'}
        bag={bag}
        promoApplied={promoApplied}
        totalItems={bagTotals.totalItems}
        total={bagTotals.total}
        onClose={() => setActiveOverlay('none')}
        onOrderConfirmed={handleOrderConfirmed}
        onTrackOrder={(orderId) => handleOpenTrackOrder(orderId)}
      />

      {/* TOASTS */}
      <div className="toast-container" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
}
