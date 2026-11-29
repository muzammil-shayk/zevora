export function formatPKR(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-PK')}`;
}

export function normalizePakistanPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('03') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  if (digits.startsWith('92')) {
    return digits;
  }
  return digits;
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const normalized = normalizePakistanPhone(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

// One comparable form for a phone number: Pakistani mobiles (03xx, +92 3xx, +92 03xx, 0092 3xx, 3xx) become 923xxxxxxxxx.
export function phoneKey(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 13 && digits.startsWith('920')) digits = `92${digits.slice(3)}`;
  if (digits.length === 11 && digits.startsWith('03')) return `92${digits.slice(1)}`;
  if (digits.length === 10 && digits.startsWith('3')) return `92${digits}`;
  return digits;
}
