'use client';

import Link from 'next/link';
import { FAQS, FREE_SHIPPING_THRESHOLD, type Product } from '@/data/catalog';
import { collectionTabs, inOption } from '@/lib/collections';
import { formatPKR } from '@/lib/format';
import { AccordionList } from './AccordionList';
import { COLLECTION_IMAGES, FAQ_INTRO, HERO, SERVICES, SIZE_BAND, VAULT, WHATSAPP_URL } from './content';
import { Icon } from './Icons';
import { ProductCard } from './ProductCard';
import { useStore } from './StoreShell';

const FEATURED_COUNT = 8;

export function HomeView({ products }: { products: Product[] }) {
  const { savedSize, openSizeFinder } = useStore();
  const collections = collectionTabs(products);
  const featured = products.slice(0, FEATURED_COUNT);
  const vault = products.find((p) => p.id === VAULT.productId);

  return (
    <>
      <section className="zv-hero" aria-labelledby="zv-hero-title">
        <div className="zv-hero-media">
          <img src={HERO.image} alt={HERO.imageAlt} width={1080} height={1350} fetchPriority="high" />
        </div>
        <div className="zv-hero-copy">
          <h1 id="zv-hero-title">{HERO.title}</h1>
          <p>{HERO.lead}</p>
          <div className="zv-hero-actions">
            <Link className="zv-btn zv-btn-gold" href="/shop">
              Shop all rings
            </Link>
            <button type="button" className="zv-btn zv-btn-quiet" onClick={openSizeFinder}>
              Find your size
            </button>
          </div>
        </div>
      </section>

      <section id="collections" className="zv-section zv-wrap" aria-labelledby="zv-col-title">
        {/* Earlier storefront anchor, kept so old links land here. */}
        <span id="lookbook" className="zv-alias" />
        <h2 id="zv-col-title" className="zv-h2">
          Shop by collection
        </h2>
        <ul className="zv-tiles">
          {collections.map((c) => {
            const inCollection = products.filter((p) => inOption(p.category, c.id, 'collection'));
            const img = COLLECTION_IMAGES[c.id] ?? inCollection[0]?.images[0];
            return (
              <li key={c.id}>
                <Link className="zv-tile" href={`/shop?collection=${encodeURIComponent(c.id)}`}>
                  <span className="zv-tile-media">{img && <img src={img} alt="" width={896} height={1120} loading="lazy" decoding="async" />}</span>
                  <span className="zv-tile-name">{c.label}</span>
                  <span className="zv-tile-count">
                    {inCollection.length} {inCollection.length === 1 ? 'ring' : 'rings'}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="collection" className="zv-section zv-wrap" aria-labelledby="zv-featured-title">
        <div className="zv-shop-head">
          <h2 id="zv-featured-title" className="zv-h2">
            Featured rings
          </h2>
          <Link className="zv-text-link" href="/shop">
            Shop all {products.length} <Icon name="arrow" size={16} />
          </Link>
        </div>
        <div className="zv-grid zv-grid-4">
          {featured.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      {vault && (
        <section className="zv-vault" aria-labelledby="zv-vault-title">
          <div className="zv-vault-media">
            <img src={VAULT.image} alt={VAULT.imageAlt} width={896} height={1120} loading="lazy" decoding="async" />
          </div>
          <div className="zv-vault-copy">
            <h2 id="zv-vault-title" className="zv-h2">
              {VAULT.title}
            </h2>
            <p>
              {VAULT.text}
              {vault.price >= FREE_SHIPPING_THRESHOLD ? VAULT.freeDelivery : ''}.
            </p>
            <p className="zv-vault-price">
              {formatPKR(vault.price)}
              {vault.badge && <span>{vault.badge}</span>}
            </p>
            <Link className="zv-btn zv-btn-gold" href={`/product/${vault.id}`}>
              View the set
            </Link>
          </div>
        </section>
      )}

      <section className="zv-services zv-wrap" aria-label="How ordering works">
        <span id="vision" className="zv-alias" />
        {SERVICES.map((s) => (
          <div key={s.title} className="zv-service">
            <Icon name={s.icon} size={24} />
            <h3>{s.title}</h3>
            <p>
              {s.icon === 'chat' ? (
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                  {s.text}
                </a>
              ) : (
                s.text
              )}
            </p>
          </div>
        ))}
      </section>

      <section className="zv-sizeband" aria-labelledby="zv-size-title">
        <div className="zv-wrap zv-sizeband-inner">
          <svg className="zv-sizeband-art" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
            <circle cx="60" cy="60" r="52" />
            <circle cx="60" cy="60" r="40" />
            <circle cx="60" cy="60" r="28" />
            <path d="M32 60h56" />
            <path d="M32 55v10M88 55v10" />
          </svg>
          <div>
            <h2 id="zv-size-title" className="zv-h2">
              {SIZE_BAND.title}
            </h2>
            <p>{SIZE_BAND.text}</p>
            <div className="zv-sizeband-actions">
              <button type="button" className="zv-btn zv-btn-gold" onClick={openSizeFinder}>
                Open the size finder
              </button>
              {savedSize && (
                <span className="zv-saved">
                  <Icon name="check" size={16} /> Your saved size: {savedSize}
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      <section id="faq" className="zv-section zv-wrap zv-faq" aria-labelledby="zv-faq-title">
        <span id="guidance" className="zv-alias" />
        <div className="zv-faq-intro">
          <div>
            <h2 id="zv-faq-title" className="zv-h2">
              {FAQ_INTRO.title}
            </h2>
            <p>{FAQ_INTRO.text}</p>
          </div>
          <a className="zv-btn zv-btn-quiet zv-btn-chat" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            <Icon name="whatsapp" size={18} /> Ask on WhatsApp
          </a>
        </div>
        <AccordionList items={FAQS.map((f) => ({ title: f.question, body: <p>{f.answer}</p> }))} />
      </section>
    </>
  );
}
