import { NextResponse } from 'next/server';
import { shopCatalog } from '@/app/(shop)/catalog';

// Read only: the bag and checkout refresh prices, sizes and the outage flag here instead of re-rendering the page.
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const { products, degraded } = await shopCatalog();
  return NextResponse.json({ ok: true, products, degraded }, { headers: { 'Cache-Control': 'no-store' } });
}
