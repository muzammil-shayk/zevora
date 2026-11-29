'use client';

import { useState, useEffect } from 'react';
import { isOrderable, type Product } from '@/data/catalog';
import { formatPKR } from '@/lib/format';

interface ProductModalProps {
  product: Product | null;
  isWishlisted: boolean;
  onClose: () => void;
  onAddToBag: (productId: string, size: string) => void;
  onToggleWishlist: (productId: string) => void;
  onOpenSizeFinder: () => void;
}

export function ProductModal({
  product,
  isWishlisted,
  onClose,
  onAddToBag,
  onToggleWishlist,
  onOpenSizeFinder
}: ProductModalProps) {
  const [activeImgIdx, setActiveImgIdx] = useState(0);

  useEffect(() => {
    if (product) setActiveImgIdx(0);
  }, [product]);

  if (!product) return null;
  const orderable = isOrderable(product);

  return (
    <div
      className="modal product-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modalProductTitle"
    >
      <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Close product details">
        ✕
      </button>

      <div className="product-modal-grid">
        <div className="modal-gallery">
          <div className="modal-gallery-main">
            <img src={product.images[activeImgIdx]} alt={product.name} />
          </div>
          {product.images.length > 1 && (
            <div className="modal-thumbs">
              {product.images.map((src, idx) => (
                <button
                  key={src}
                  type="button"
                  className={`modal-thumb-btn ${idx === activeImgIdx ? 'active' : ''}`}
                  onClick={() => setActiveImgIdx(idx)}
                >
                  <img src={src} alt={product.imageLabels[idx] || `View ${idx + 1}`} />
                  <span className="modal-thumb-label">{product.imageLabels[idx] || `View ${idx + 1}`}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="modal-product-info">
          <span className="section-eyebrow">
            {product.categoryLabel} · {product.badge}
          </span>
          <h2 id="modalProductTitle">{product.name}</h2>

          <div className="modal-price-row">
            <span className="modal-price">{formatPKR(product.price)}</span>
          </div>

          <div className="modal-material-spec">
            <strong>Material Spec:</strong> {product.finishLabel} · {product.stoneSpec} · Cash on Delivery
            Nationwide
          </div>

          <p className="modal-description">{product.description}</p>

          <div className="size-picker-header">
            <span>
              Ring Size: <strong>{orderable ? product.ringSize : 'Coming soon'}</strong>
            </span>
            <button type="button" className="text-link-gold" onClick={onOpenSizeFinder}>
              Unsure? 30-Second Size Finder
            </button>
          </div>


          <div className="modal-cta-stack">
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => onAddToBag(product.id, product.ringSize)}
              disabled={!orderable}
            >
              {orderable ? `Add to ZEVORA Bag — ${formatPKR(product.price)}` : 'Ring size coming soon'}
            </button>
            <button
              type="button"
              className="btn btn-outline-dark"
              onClick={() => onToggleWishlist(product.id)}
              aria-label="Save to favorites"
            >
              {isWishlisted ? '♥ Saved' : '♡ Save'}
            </button>
          </div>

          <ul className="modal-highlights">
            {product.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
