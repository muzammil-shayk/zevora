import { NextResponse } from 'next/server';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '@/data/catalog';
import { sendOrderEmails } from '@/lib/email/orderMailer';
import { formatPKR } from '@/lib/format';
import { newOrderId } from '@/lib/orderId';
import { limitRequest } from '@/lib/rateLimit';
import { isOrderable, listProducts, saveOrder } from '@/lib/store';
import {
  isNonEmptyString,
  isRecord,
  type BagLineInput,
  type CheckoutApiResponse,
  type CustomerDetails,
  type OrderItem,
  type OrderPricing,
  type OrderRecord
} from '@/types/commerce';

export const maxDuration = 30;

function parseBagLines(raw: unknown): BagLineInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) return null;
  const lines: BagLineInput[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) return null;
    if (!isNonEmptyString(entry.productId) || !isNonEmptyString(entry.size)) return null;
    if (typeof entry.qty !== 'number' || !Number.isInteger(entry.qty) || entry.qty < 1 || entry.qty > 20) {
      return null;
    }
    lines.push({
      productId: entry.productId.trim(),
      size: entry.size.trim(),
      qty: entry.qty
    });
  }
  return lines;
}

function parseCustomer(raw: unknown): CustomerDetails | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonEmptyString(raw.fullName) ||
    !isNonEmptyString(raw.email) ||
    !isNonEmptyString(raw.phone) ||
    !isNonEmptyString(raw.address) ||
    !isNonEmptyString(raw.city)
  ) {
    return null;
  }
  const email = raw.email.trim();
  if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;

  const phoneDigits = raw.phone.replace(/\D/g, '');
  if (phoneDigits.length < 10) return null;

  const landmark = typeof raw.landmark === 'string' ? raw.landmark.trim().slice(0, 140) : undefined;
  const deliveryNotes =
    typeof raw.deliveryNotes === 'string' ? raw.deliveryNotes.trim().slice(0, 240) : undefined;

  return {
    fullName: raw.fullName.trim().slice(0, 120),
    email,
    phone: raw.phone.trim().slice(0, 40),
    address: raw.address.trim().slice(0, 400),
    city: raw.city.trim().slice(0, 80),
    landmark: landmark || undefined,
    deliveryNotes: deliveryNotes || undefined
  };
}

export async function POST(request: Request): Promise<NextResponse<CheckoutApiResponse>> {
  const limited = await limitRequest(request, 'checkout');
  if (!limited.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many orders from this connection. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } }
    );
  }

  try {
    const body: unknown = await request.json();
    if (!isRecord(body)) {
      return NextResponse.json({ ok: false, error: 'Invalid checkout payload.' }, { status: 400 });
    }

    // Cash on Delivery only: anything else is refused, never quietly treated as paid.
    if (body.paymentMethod !== undefined && body.paymentMethod !== 'cod') {
      return NextResponse.json(
        { ok: false, error: 'ZEVORA accepts Cash on Delivery only.' },
        { status: 400 }
      );
    }

    const lines = parseBagLines(body.items);
    if (!lines) {
      return NextResponse.json({ ok: false, error: 'Your shopping bag is empty or invalid.' }, { status: 400 });
    }

    const expectedTotal = body.expectedTotal;
    if (expectedTotal !== undefined && (typeof expectedTotal !== 'number' || !Number.isFinite(expectedTotal))) {
      return NextResponse.json({ ok: false, error: 'Invalid checkout payload.' }, { status: 400 });
    }

    const customer = parseCustomer(body.customer);
    if (!customer) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Please enter your full name, valid email, active mobile/WhatsApp number (10+ digits), city, and complete delivery address.'
        },
        { status: 400 }
      );
    }

    // Authoritative server-side PKR pricing from the product store
    const products = await listProducts();
    const orderItems: OrderItem[] = [];
    let subtotal = 0;

    for (const line of lines) {
      const product = products.find((p) => p.id === line.productId);
      if (!product || !isOrderable(product)) {
        return NextResponse.json(
          { ok: false, error: `${product?.name ?? 'A ring in your bag'} is not available to order right now.` },
          { status: 400 }
        );
      }
      if (product.ringSize !== line.size) {
        return NextResponse.json(
          { ok: false, error: `${product.name} comes in ${product.ringSize} only. Please update your bag.` },
          { status: 400 }
        );
      }
      const lineTotal = product.price * line.qty;
      subtotal += lineTotal;
      orderItems.push({
        productId: product.id,
        name: product.name,
        finishShort: product.finishShort,
        size: product.ringSize,
        qty: line.qty,
        unitPrice: product.price,
        lineTotal,
        image: product.images[0] ?? ''
      });
    }

    const rawPromo = typeof body.promoCode === 'string' ? body.promoCode.trim().toUpperCase() : '';
    const promoApplied = rawPromo === 'ZEVORA10' ? 'ZEVORA10' : null;
    const discount = promoApplied ? Math.round(subtotal * 0.1) : 0;
    const shipping = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
    const total = subtotal - discount + shipping;

    // The customer confirmed a different total (prices changed since the bag loaded): no order, show the new total.
    if (expectedTotal !== undefined && expectedTotal !== total) {
      return NextResponse.json(
        { ok: false, priceChanged: true, total, error: `Prices changed: your total is now ${formatPKR(total)} (was ${formatPKR(expectedTotal)}). Please check it and confirm again.` },
        { status: 409 }
      );
    }

    const pricing: OrderPricing = {
      currency: 'PKR',
      subtotal,
      discount,
      shipping,
      total,
      promoApplied
    };

    // 60-bit ids practically never collide; saveOrder refuses a taken id, so draw again.
    let order: OrderRecord | null = null;
    for (let attempt = 0; attempt < 3 && !order; attempt++) {
      const orderId = newOrderId();
      const draft: OrderRecord = {
        orderId,
        createdAt: new Date().toISOString(),
        status: 'confirmed',
        items: orderItems,
        pricing,
        customer,
        payment: {
          provider: 'zevora_cod',
          method: 'cod',
          status: 'pending_cod',
          transactionId: orderId,
          instructions: `Pay ${formatPKR(total)} in cash at your doorstep in ${customer.city}. Delivery takes 3–4 working days; our courier rider will call ${customer.phone} before delivery.`
        }
      };
      if (await saveOrder(draft)) order = draft;
    }
    if (!order) throw new Error('Unable to place your order right now. Please try again.');

    const emailNotification = await sendOrderEmails(order);

    return NextResponse.json({ ok: true, order, emailNotification }, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof SyntaxError) {
      return NextResponse.json({ ok: false, error: 'Invalid checkout payload.' }, { status: 400 });
    }
    // Fixed text: store errors can carry backend details that must not reach the browser.
    return NextResponse.json(
      { ok: false, error: 'Unable to place your order right now. Please try again in a moment.' },
      { status: 500 }
    );
  }
}
