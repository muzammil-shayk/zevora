'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE, isOrderable, type Product } from '@/data/catalog';
import { collectionName } from '@/lib/collections';
import { formatPKR } from '@/lib/format';
import { AccordionList } from './AccordionList';
import { sizeRow, whatsappAbout } from './content';
import { Icon } from './Icons';
import { ProductCard } from './ProductCard';
import { Reviews } from './Reviews';
import { useStore } from './StoreShell';

export function ProductView({ product, related }: { product: Product; related: Product[] }) {
  const { savedSize, openSizeFinder, addToBag, toggleWishlist, wishlist, degraded } = useStore();
  const [active, setActive] = useState(0);
  const [barVisible, setBarVisible] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);

  const size = product.ringSize.trim();
  const row = size ? sizeRow(size) : undefined;
  const saved = savedSize ? sizeRow(savedSize) : undefined;
  const orderable = isOrderable(product);
  const isFav = wishlist.includes(product.id);

  let fit: { tone: 'match' | 'off'; text: string } | null = null;
  if (row && saved) {
    if (row.us === saved.us) fit = { tone: 'match', text: `Matches your saved size (${saved.us})` };
    else fit = { tone: 'off', text: `${row.diameterMm < saved.diameterMm ? 'Smaller' : 'Larger'} than your saved size (${saved.us})` };
  }

  useEffect(() => {
    const el = ctaRef.current;
    if (!el) return;
    // The huge bottom margin counts "still below the screen" as intersecting, so an instant jump past the buttons
    // (End key, anchor, restored scroll) still flips the state; -60px is the phone header the buttons slide under.
    const io = new IntersectionObserver(([entry]) => setBarVisible(!entry.isIntersecting), { root: document, rootMargin: '-60px 0px 100000px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const goTo = (i: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: i * track.clientWidth });
    setActive(i);
  };

  const onTrackScroll = () => {
    const track = trackRef.current;
    if (track && track.clientWidth) setActive(Math.round(track.scrollLeft / track.clientWidth));
  };

  const category = collectionName(product.category);

  return (
    <div className="zv-product">
      <nav className="zv-wrap zv-crumbs" aria-label="Breadcrumb">
        <ol>
          <li>
            <Link href="/">Home</Link>
          </li>
          <li>
            <Link href="/shop">Shop</Link>
          </li>
          <li aria-current="page">{product.name}</li>
        </ol>
      </nav>

      <div className="zv-wrap zv-pdp">
        <div className="zv-gallery">
          <div className="zv-gallery-track" ref={trackRef} onScroll={onTrackScroll} tabIndex={0} aria-label="Product photos, scroll sideways">
            {product.images.map((src, i) => (
              <img
                key={src + i}
                src={src}
                alt={`${product.name}, ${product.imageLabels[i] ?? `photo ${i + 1}`}`}
                width={1080}
                height={1350}
                loading={i === 0 ? 'eager' : 'lazy'}
                fetchPriority={i === 0 ? 'high' : undefined}
                decoding="async"
              />
            ))}
          </div>
          {product.images.length > 1 && (
            <div className="zv-thumbs" role="group" aria-label="Choose photo">
              {product.images.map((src, i) => (
                <button key={src + i} type="button" aria-pressed={active === i} aria-label={`Photo ${i + 1}: ${product.imageLabels[i] ?? ''}`} onClick={() => goTo(i)}>
                  <img src={src} alt="" width={1080} height={1350} loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="zv-info">
          <p className="zv-pdp-kicker">{category}</p>
          <h1 className="zv-pdp-name">{product.name}</h1>
          <p className="zv-pdp-finish">
            {product.finishShort} · {product.stoneSpec}
          </p>
          <p className="zv-pdp-price">{formatPKR(product.price)}</p>

          <div className="zv-size" data-state={size ? 'set' : 'unset'}>
            <div className="zv-size-head">
              <h2 className="zv-size-label">Ring size</h2>
            </div>
            {size ? (
              <>
                <p className="zv-size-value">
                  {size}
                  {row && (
                    <span>
                      {row.eu} · {row.diameterMm} mm inside diameter
                    </span>
                  )}
                </p>
                <p className="zv-size-note">This ring comes in this one size only.</p>
                {fit && (
                  <p className={`zv-fit zv-fit-${fit.tone}`}>
                    {fit.tone === 'match' && <Icon name="check" size={16} />}
                    {fit.text}
                  </p>
                )}
              </>
            ) : (
              <p className="zv-size-note">
                {degraded
                  ? 'Sizes are not loading right now, so this ring cannot be ordered at the moment. Please try again shortly, or ask us on WhatsApp.'
                  : 'The size for this ring is not listed yet, so it cannot be ordered. Ask us on WhatsApp.'}
              </p>
            )}
            <button type="button" className="zv-link-btn" onClick={openSizeFinder}>
              <Icon name="ruler" size={16} />
              {savedSize ? 'Measure again' : 'Not sure of your size? Measure it'}
            </button>
          </div>

          <div className="zv-buy" ref={ctaRef}>
            <div className="zv-buy-row">
              <button type="button" className="zv-btn zv-btn-gold zv-btn-block" disabled={!orderable} onClick={() => addToBag(product)}>
                <Icon name="bag" size={18} /> {orderable ? 'Add to bag' : 'Not available yet'}
              </button>
              <button
                type="button"
                className="zv-btn zv-btn-quiet zv-wish-btn"
                aria-pressed={isFav}
                aria-label={isFav ? 'Remove from favourites' : 'Save to favourites'}
                onClick={() => toggleWishlist(product.id)}
              >
                <Icon name="heart" size={20} />
              </button>
            </div>
            <a className="zv-btn zv-btn-quiet zv-btn-block zv-btn-chat" href={whatsappAbout(product)} target="_blank" rel="noopener noreferrer">
              <Icon name="whatsapp" size={18} /> Chat on WhatsApp about this ring
            </a>
          </div>

          <ul className="zv-assure">
            <li>
              <Icon name="cash" size={20} />
              <span>
                <strong>Cash on delivery.</strong> Pay the rider when it arrives.
              </span>
            </li>
            <li>
              <Icon name="truck" size={20} />
              <span>
                <strong>Delivered in 3–4 working days</strong> anywhere in Pakistan. {formatPKR(STANDARD_SHIPPING_FEE)}, free from{' '}
                {formatPKR(FREE_SHIPPING_THRESHOLD)}.
              </span>
            </li>
          </ul>

          <h2 className="sr-only">About this ring</h2>
          <AccordionList
            className="zv-details"
            defaultOpen={0}
            items={[
              { title: 'Description', body: <p>{product.description}</p> },
              {
                title: 'Details',
                body: (
                  <>
                    <dl>
                      <dt>Finish</dt>
                      <dd>{product.finishLabel}</dd>
                      <dt>Stones</dt>
                      <dd>{product.stoneSpec}</dd>
                      <dt>Collection</dt>
                      <dd>{category}</dd>
                    </dl>
                    {product.highlights.length > 0 && (
                      <ul>
                        {product.highlights.map((h) => (
                          <li key={h}>{h}</li>
                        ))}
                      </ul>
                    )}
                  </>
                )
              },
              {
                title: 'Delivery and payment',
                body: (
                  <p>
                    Cash on delivery is the only way to pay. Orders reach you in 3–4 working days anywhere in Pakistan. Delivery is {formatPKR(STANDARD_SHIPPING_FEE)}, free on
                    orders of {formatPKR(FREE_SHIPPING_THRESHOLD)} or more.
                  </p>
                )
              }
            ]}
          />
        </div>
      </div>

      <Reviews productId={product.id} />

      {related.length > 0 && (
        <section className="zv-wrap zv-section" aria-labelledby="zv-related-title">
          <h2 id="zv-related-title" className="zv-h2">
            You may also like
          </h2>
          <div className="zv-grid zv-grid-4">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}

      <div className="zv-buybar" data-visible={barVisible} aria-hidden={!barVisible} inert={!barVisible}>
        <div>
          <strong>{formatPKR(product.price)}</strong>
          <span>{size || 'Size not listed'}</span>
        </div>
        <a className="zv-icon-btn zv-buybar-chat" href={whatsappAbout(product)} target="_blank" rel="noopener noreferrer" aria-label="Chat on WhatsApp about this ring">
          <Icon name="whatsapp" size={22} />
        </a>
        <button type="button" className="zv-btn zv-btn-gold" disabled={!orderable} onClick={() => addToBag(product)}>
          {orderable ? 'Add to bag' : 'Not available'}
        </button>
      </div>
    </div>
  );
}
