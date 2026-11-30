import { cache } from 'react';
import { listShopProducts } from '@/lib/store';

// One store read per request, shared by the layout, the page and its metadata.
export const shopCatalog = cache(async () => {
  const { products, degraded } = await listShopProducts();
  return { products: [...products].sort((a, b) => a.featuredRank - b.featuredRank), degraded };
});
