import { amountCents } from './cardMoney';
import { formatCRS } from './freshData';
import type { CardEligibilityCode, RestoredCardProduct } from './restoredCardTypes';

/** Compact exact whole-unit requirements; expanded amounts remain available in the picker. */
export function cardMinimumLabel(value: string): string {
  const cents = amountCents(value);
  if (cents !== null) {
    for (const [divisor, suffix] of [[100000000000000n, 'T'], [100000000000n, 'B'], [100000000n, 'M'], [100000n, 'K']] as const) {
      if (cents >= divisor && cents % divisor === 0n) return `${cents / divisor}${suffix}`;
    }
  }
  return formatCRS(value);
}

export function cardPurchaseAvailability(product: RestoredCardProduct, balance: string, accountRegion: string): {
  eligible: boolean; code: CardEligibilityCode | null; reason: string | null;
} {
  const rejected = (code: CardEligibilityCode, reason: string) => ({ eligible: false, code, reason });
  if (!product.is_active) return rejected('unavailable', 'This card is not available for purchase.');
  if (product.allowed_regions && !product.allowed_regions.includes(accountRegion)) {
    return rejected('region', accountRegion
      ? `Available to ${product.allowed_regions.join(', ')} accounts only. Your account is in ${accountRegion}.`
      : 'Your account region could not be verified. Refresh the cards to continue.');
  }
  const funds = amountCents(balance);
  const price = amountCents(product.price_crs);
  const minimum = amountCents(product.minimum_balance_crs ?? '0');
  if (funds === null || price === null || minimum === null) return rejected('unavailable', 'Card requirements could not be verified. Refresh the cards to continue.');
  if (minimum > funds) return rejected('minimum_balance', `Requires at least ${cardMinimumLabel(product.minimum_balance_crs!)} CRS in your main account before purchase.`);
  if (price > funds) return rejected('price', 'Insufficient balance for the purchase price.');
  // Balance changes can arrive from the main account refresh after the catalogue
  // snapshot. Recompute those two requirements exactly; retain other server gates.
  if (product.purchase_eligible === false && !['minimum_balance', 'price'].includes(product.eligibility_code ?? '')) {
    return rejected(product.eligibility_code ?? 'unavailable', product.eligibility_reason || 'This card is not currently available to your account.');
  }
  return { eligible: true, code: null, reason: null };
}
