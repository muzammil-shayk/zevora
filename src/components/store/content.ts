import { FREE_SHIPPING_THRESHOLD, RING_SIZES, type RingSizeRow } from '@/data/catalog';
import { buildWhatsAppLink, formatPKR } from '@/lib/format';
import type { Product } from '@/data/catalog';

export const WHATSAPP_NUMBER = '923100111111';
export const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}`;

export function whatsappAbout(product: Product): string {
  return buildWhatsAppLink(WHATSAPP_NUMBER, `Hi ZEVORA, I have a question about the ${product.name}.`);
}

export const ANNOUNCEMENT = 'Cash on delivery · Delivered in 3–4 working days';

export const HERO = {
  title: 'Everyday rings with evening light',
  lead: '316L stainless steel and cut crystals in silver-tone, gold-color and two-tone finishes. Order online, pay in cash when it reaches your door.',
  image: '/images/products/02_cd_monogram_baguette_band/03_editorial_luxury.jpg',
  imageAlt: 'Silver-tone baguette band resting on ivory silk beside a marble column'
};

// Seed collection ids (src/lib/collections.ts) to a tile photo.
export const COLLECTION_IMAGES: Record<string, string> = {
  noir: '/images/products/01_hero_black_crystal_collection.jpg',
  gold: '/images/products/03b_etreinte_embrace_focus.jpg',
  architectural: '/images/products/01_black_open_bypass_cuff/03_editorial_luxury.jpg',
  mens: '/images/products/02_editorial_mens_onyx_signets.jpg'
};

export const VAULT = {
  productId: 'atelier-collectors-vault',
  title: 'Wear one, or wear three',
  text: "The Collector's 3-Ring Vault brings silver-tone crystal and gold-color sculptural rings together in one order",
  // Appended only while the set's own price reaches FREE_SHIPPING_THRESHOLD (the admin can change it).
  freeDelivery: ', with free delivery anywhere in Pakistan',
  image: '/images/products/04_lifestyle_curated_flatlay.jpg',
  imageAlt: 'Three stainless steel rings laid out on travertine'
};

export const SERVICES = [
  { icon: 'cash', title: 'Cash on delivery', text: 'Pay the rider when your order arrives. Nothing upfront.' },
  { icon: 'truck', title: '3–4 working days', text: `Delivered anywhere in Pakistan. Free from ${formatPKR(FREE_SHIPPING_THRESHOLD)}.` },
  { icon: 'drop', title: '316L stainless steel', text: 'Waterproof, sweat-proof and kind to sensitive skin.' },
  { icon: 'chat', title: 'Questions?', text: 'Chat with us on WhatsApp before you order.' }
] as const;

export const SIZE_BAND = {
  title: 'Know your size before you order',
  text: 'Every ring comes in one fixed size, listed on its page. Measure a ring you already wear, or your finger, in under a minute.'
};

export const FAQ_INTRO = {
  title: 'Questions, answered',
  text: 'Honest answers about materials, delivery and fit.'
};

export function sizeRow(size: string): RingSizeRow | undefined {
  const k = size.trim().toLowerCase();
  return RING_SIZES.find((r) => r.us.toLowerCase() === k || r.eu.toLowerCase() === k);
}

export const REVIEW_NOTE = 'Reviews appear here after the store approves them.';
