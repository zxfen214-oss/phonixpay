/** CRS is stored as decimal text. Never round a balance through a JavaScript Number. */
export type MoneyValue = string | number | null | undefined;

const SCALES = { K: 3, M: 6, B: 9, T: 12 } as const;

export function parseCRSInput(input: string): string {
  const match = input.trim().match(/^(\d[\d,]*)(?:\.(\d+))?\s*([KMBT])?$/i);
  if (!match) throw new Error('Enter a CRS amount such as 1,250.50, 1M or 2.5M.');
  const grouped = match[1];
  // Accept ordinary comma groups and Indian digit groups, but never silently repair malformed input.
  if (grouped.includes(',') && !/^\d{1,3}(?:,\d{3})+$/.test(grouped) && !/^\d{1,2}(?:,\d{2})*,\d{3}$/.test(grouped)) {
    throw new Error('Check the comma groups in this amount, or enter it without commas.');
  }
  const whole = grouped.replaceAll(',', '');
  const scale = SCALES[(match[3] || '').toUpperCase() as keyof typeof SCALES] || 0;
  const fraction = match[2] || '';
  if (fraction.length > scale + 2) throw new Error('The expanded amount may have no more than two decimal places.');
  if (whole.length + fraction.length > 40) throw new Error('This amount is too large.');
  const cents = BigInt(whole + fraction) * 10n ** BigInt(scale + 2 - fraction.length);
  if (cents >= 10n ** 24n) throw new Error('This amount is too large.');
  return decimalFromCents(cents);
}

export function tryParseCRSInput(input: string): string | null {
  try { return parseCRSInput(input); } catch { return null; }
}

export function moneyCents(value: MoneyValue): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER / 100)) return null;
  const match = String(value).match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
  if (!match || match[2].length > 24) return null;
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] || '').padEnd(2, '0'));
  return match[1] ? -cents : cents;
}

export function decimalFromCents(cents: bigint): string {
  const absolute = cents < 0n ? -cents : cents;
  return `${cents < 0n ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

export function formatExactCRS(value: MoneyValue): string {
  const cents = moneyCents(value);
  if (cents === null) return '—';
  const [whole, fraction] = decimalFromCents(cents).split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction;
}

export function formatCompactCRS(value: MoneyValue, maxFractionDigits = 2): string {
  const cents = moneyCents(value);
  if (cents === null) return '—';
  const absolute = cents < 0n ? -cents : cents;
  const units = [{ suffix: 'T', cents: 100_000_000_000_000n }, { suffix: 'B', cents: 100_000_000_000n }, { suffix: 'M', cents: 100_000_000n }, { suffix: 'K', cents: 100_000n }];
  const places = Number.isFinite(maxFractionDigits) ? Math.min(6, Math.max(0, Math.trunc(maxFractionDigits))) : 2;
  const precision = 10n ** BigInt(places);
  let unit = units.find(u => absolute >= u.cents);
  if (!unit) return formatExactCRS(value);
  let rounded = (absolute * precision + unit.cents / 2n) / unit.cents;
  const larger = units[units.indexOf(unit) - 1];
  if (larger && rounded >= 1000n * precision) {
    unit = larger;
    rounded = (absolute * precision + unit.cents / 2n) / unit.cents;
  }
  const isRounded = rounded * unit.cents !== absolute * precision;
  const remainder = String(rounded % precision).padStart(places, '0').replace(/0+$/, '');
  return `${isRounded ? '≈' : ''}${cents < 0n ? '-' : ''}${rounded / precision}${remainder ? '.' + remainder : ''}${unit.suffix}`;
}

export function subtractCRS(amount: MoneyValue, deduction: MoneyValue): string | null {
  const left = moneyCents(amount), right = moneyCents(deduction);
  return left === null || right === null ? null : decimalFromCents(left - right);
}
