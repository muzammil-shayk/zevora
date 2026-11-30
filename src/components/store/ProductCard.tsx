import Link from 'next/link';
import { isOrderable, type Product } from '@/data/catalog';
import { formatPKR } from '@/lib/format';

export function ProductCard({ product }: { product: Product }) {
  const [first, second] = product.images;
  return (
    <article className="zv-card">
      <Link href={`/product/${product.id}`} className="zv-card-link">
        <div className={`zv-card-media${second ? ' has-second' : ''}`}>
          {first && <img src={first} alt={`${product.name}, ${product.imageLabels[0] ?? 'photo'}`} width={1080} height={1350} loading="lazy" decoding="async" />}
          {second && <img className="zv-card-second" src={second} alt="" width={1080} height={1350} loading="lazy" decoding="async" />}
          {product.badge && <span className="zv-card-badge">{product.badge}</span>}
        </div>
        <h3 className="zv-card-name">{product.name}</h3>
      </Link>
      <p className="zv-card-meta">
        {product.finishShort}
        {product.ringSize && ` · ${product.ringSize}`}
      </p>
      <p className="zv-card-price">
        {formatPKR(product.price)}
        {!isOrderable(product) && <span className="zv-card-off">Not available yet</span>}
      </p>
    </article>
  );
}
