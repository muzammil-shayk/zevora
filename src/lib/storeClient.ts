import type { Product } from '@/data/catalog';
import { isRecord, type CheckoutApiResponse, type CheckoutRequest } from '@/types/commerce';

export interface ShopCatalog {
  products: Product[];
  degraded: boolean;
}

function looksLikeProduct(value: unknown): value is Product {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.price === 'number' &&
    typeof value.ringSize === 'string' &&
    Array.isArray(value.images)
  );
}

// The shop's current catalog, read without a page navigation. null on any failure: the caller keeps what it has.
export async function fetchCatalog(fetchImpl: typeof fetch = fetch): Promise<ShopCatalog | null> {
  try {
    const res = await fetchImpl('/api/catalog', { cache: 'no-store' });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    if (!isRecord(body) || typeof body.degraded !== 'boolean' || !Array.isArray(body.products) || !body.products.every(looksLikeProduct)) {
      return null;
    }
    return { products: body.products, degraded: body.degraded };
  } catch {
    return null;
  }
}

export async function postCheckout(payload: CheckoutRequest, fetchImpl: typeof fetch = fetch): Promise<CheckoutApiResponse> {
  try {
    const res = await fetchImpl('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return (await res.json()) as CheckoutApiResponse;
  } catch {
    return { ok: false, error: 'Network error while placing your Cash on Delivery order. Please try again.' };
  }
}
