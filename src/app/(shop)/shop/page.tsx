import type { Metadata } from 'next';
import { ShopListing } from '@/components/store/ShopListing';
import { shopCatalog } from '../catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Shop all rings',
  description: '316L stainless steel and crystal rings in silver-tone, gold-color and two-tone finishes. Cash on delivery across Pakistan.',
  alternates: { canonical: '/shop' }
};

export default async function ShopPage() {
  const { products } = await shopCatalog();
  // Filters come from the URL inside ShopListing (useSearchParams), so this page needs no query of its own.
  return <ShopListing products={products} />;
}
