import crypto from 'node:crypto';

// Crockford base32: no I, L, O or U, so a ref read aloud or typed by hand has one spelling.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LEGACY_REF = /^ZEV-2026-\d{4}$/;

// 12 characters = 60 random bits, written ZEV-XXXX-XXXX-XXXX.
export function newOrderId(): string {
  const bytes = crypto.randomBytes(12);
  let body = '';
  for (const byte of bytes) body += ALPHABET[byte & 31];
  return `ZEV-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8)}`;
}

export function canonicalOrderRef(input: string): string {
  const upper = input.trim().toUpperCase();
  if (LEGACY_REF.test(upper)) return upper;
  const compact = upper.replace(/[\s-]/g, '').replace(/^ZEV/, '');
  if (/^2026\d{4}$/.test(compact)) return `ZEV-2026-${compact.slice(4)}`;
  const body = compact
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (body.length === 12 && [...body].every((ch) => ALPHABET.includes(ch))) {
    return `ZEV-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8)}`;
  }
  return upper;
}
