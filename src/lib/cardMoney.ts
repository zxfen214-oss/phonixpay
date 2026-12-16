// Keep CRS amounts exact while preparing requests and checking form limits.
// PostgreSQL remains authoritative for all balance and eligibility decisions.
export function amountCents(value: string): bigint | null {
  const clean = value.trim().replace(/,/g, '');
  if (!/^\d{1,22}(?:\.\d{1,2})?$/.test(clean)) return null;
  const [whole, fraction = ''] = clean.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function centsAmount(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

export function positiveAmount(value: string): string | null {
  const cents = amountCents(value);
  return cents !== null && cents > 0n ? centsAmount(cents) : null;
}

export function amountRemaining(total: string, paid: string): string {
  const remaining = (amountCents(total) ?? 0n) - (amountCents(paid) ?? 0n);
  return centsAmount(remaining > 0n ? remaining : 0n);
}

export function amountFraction(value: string, numerator: number, denominator = 100): string {
  return centsAmount(((amountCents(value) ?? 0n) * BigInt(numerator)) / BigInt(denominator));
}

export function amountExceeds(value: string, limit: string): boolean {
  const cents = amountCents(value);
  const cap = amountCents(limit);
  return cents !== null && cap !== null && cents > cap;
}
