import { ZevoraStorefront } from '@/components/ZevoraStorefront';
import { listShopProducts } from '@/lib/store';

// Products come from the store at request time (the admin edits them), not from the build.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const { products, degraded } = await listShopProducts();
  return <ZevoraStorefront products={products} catalogDegraded={degraded} />;
}
