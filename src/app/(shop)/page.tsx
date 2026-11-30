import { HomeView } from '@/components/store/HomeView';
import { shopCatalog } from './catalog';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const { products } = await shopCatalog();
  return <HomeView products={products} />;
}
