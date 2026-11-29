import { isOrderable, type Product } from '@/data/catalog';
import type { BagLineInput } from '@/types/commerce';

// Keep only lines that can still be ordered in the ring's one size (drops old multi-size bags).
// A degraded catalog (store outage, no sizes) proves nothing about the lines, so the bag is kept whole.
export function restoreBag(saved: BagLineInput[], products: Product[], catalogDegraded: boolean): BagLineInput[] {
  if (catalogDegraded) return saved;
  return saved.filter((entry) => {
    const p = products.find((item) => item.id === entry.productId);
    return p !== undefined && isOrderable(p) && p.ringSize === entry.size;
  });
}

export interface BagViewLine {
  index: number;
  entry: BagLineInput;
  // null = this ring is not in the catalog the page got (store outage, or since removed).
  product: Product | null;
  lineTotal: number | null;
}

export interface BagView {
  lines: BagViewLine[];
  totalItems: number;
  // null while the catalog is degraded: the stand-in seed prices are not real prices.
  subtotal: number | null;
  canCheckout: boolean;
  notice: string;
}

export const DEGRADED_BAG_NOTICE = 'Prices are not loading right now. Your bag is saved: reload the page in a moment to check out.';

export function bagView(bag: BagLineInput[], products: Product[], catalogDegraded: boolean): BagView {
  const lines = bag.map((entry, index) => {
    const product = products.find((p) => p.id === entry.productId) ?? null;
    return { index, entry, product, lineTotal: !catalogDegraded && product ? product.price * entry.qty : null };
  });
  const priced = lines.every((l) => l.lineTotal !== null);
  return {
    lines,
    totalItems: bag.reduce((sum, e) => sum + e.qty, 0),
    subtotal: priced ? lines.reduce((sum, l) => sum + (l.lineTotal ?? 0), 0) : null,
    canCheckout: bag.length > 0 && priced,
    notice: bag.length > 0 && !priced ? DEGRADED_BAG_NOTICE : ''
  };
}
