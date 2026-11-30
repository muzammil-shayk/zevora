import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProductView } from '@/components/store/ProductView';
import { CURRENCY_CODE, isOrderable } from '@/data/catalog';
import { inOption } from '@/lib/collections';
import { shopCatalog } from '../../catalog';

export const dynamic = 'force-dynamic';

type Params = Promise<{ id: string }>;

// Same base as metadataBase in the root layout; JSON-LD is not resolved against it, so image URLs are made absolute here.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://zevorastores.com';

async function findProduct(id: string) {
  const { products } = await shopCatalog();
  return { products, product: products.find((p) => p.id === id) };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { product } = await findProduct((await params).id);
  if (!product) return { title: 'Ring not found' };
  const description = `${product.finishShort} · ${product.stoneSpec}. ${product.description}`.slice(0, 160);
  const image = product.images[0];
  return {
    title: product.name,
    description,
    alternates: { canonical: `/product/${product.id}` },
    openGraph: { type: 'website', title: product.name, description, url: `/product/${product.id}`, images: image ? [{ url: image, alt: product.name }] : undefined },
    twitter: { card: 'summary_large_image', title: product.name, description, images: image ? [image] : undefined }
  };
}

export default async function ProductPage({ params }: { params: Params }) {
  const { products, product } = await findProduct((await params).id);
  if (!product) notFound();

  const others = products.filter((p) => p.id !== product.id);
  const related = [
    ...others.filter((p) => inOption(p.category, product.category, 'collection')),
    ...others.filter((p) => !inOption(p.category, product.category, 'collection'))
  ].slice(0, 4);

  // Product data for search engines; no rating is claimed here.
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description,
    image: product.images.map((src) => new URL(src, SITE_URL).href),
    sku: product.id,
    brand: { '@type': 'Brand', name: 'ZEVORA' },
    offers: {
      '@type': 'Offer',
      price: product.price,
      priceCurrency: CURRENCY_CODE,
      availability: isOrderable(product) ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'
    }
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <ProductView key={product.id} product={product} related={related} />
    </>
  );
}
