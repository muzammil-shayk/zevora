import type { ReactNode } from 'react';
import { StoreShell } from '@/components/store/StoreShell';
import { shopCatalog } from './catalog';
import './shop.css';

// Products come from the store at request time (the admin edits them), not from the build.
export const dynamic = 'force-dynamic';

export default async function ShopLayout({ children }: { children: ReactNode }) {
  const { products, degraded } = await shopCatalog();
  return (
    <StoreShell products={products} degraded={degraded}>
      {children}
    </StoreShell>
  );
}
