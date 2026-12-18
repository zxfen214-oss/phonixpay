import { parseCRSInput } from '@/lib/compactMoney';

/** Helpful field errors; the database remains authoritative for permissions and policy. */
export function validateCardProduct(data: Record<string, unknown>, activeRegions: string[]): Record<string, string> {
  const errors: Record<string, string> = {};
  const id = String(data.id || '');
  if (!/^[a-z0-9_-]{2,64}$/.test(id)) errors.id = 'Use 2–64 lowercase letters, numbers, hyphens or underscores, for example msb-platinum.';
  const name = String(data.name || '').trim();
  if (!name || name.length > 120) errors.name = 'Enter a card name between 1 and 120 characters.';
  if (!activeRegions.includes(String(data.region || ''))) errors.region = 'Choose an available region.';
  try { parseCRSInput(String(data.price_crs ?? '')); } catch (cause) { errors.price_crs = cause instanceof Error ? cause.message : 'Enter a valid purchase price.'; }
  if (!['visa', 'mastercard'].includes(String(data.network || '').toLowerCase())) errors.network = 'Choose Visa or Mastercard.';
  for (const [field, cap] of [['cashback_percent', id === 'msb-platinum' ? 35 : 25], ['discount_percent', 50]] as const) {
    const value = String(data[field] ?? '').trim();
    if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)) || Number(value) > cap) errors[field] = `Enter a percentage from 0 to ${cap}.`;
  }
  if (String(data.benefits || '').length > 2000) errors.benefits = 'Keep benefit details within 2,000 characters.';
  return errors;
}
