import type { MetadataRoute } from 'next';
import { listShopProducts } from '@/lib/store';

const SITE = 'https://zevorastores.com';

// Built per request so rings the admin adds or hides show up without a deploy.
export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { products } = await listShopProducts();
  const now = new Date();
  return [
    { url: SITE, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/shop`, lastModified: now, changeFrequency: 'weekly', priority: 0.9 },
    ...products.map((p) => ({ url: `${SITE}/product/${p.id}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.8 }))
  ];
}
