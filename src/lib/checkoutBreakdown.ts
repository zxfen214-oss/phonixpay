import { decimalFromCents, moneyCents, subtractCRS } from '@/lib/compactMoney';

export type CheckoutAmounts = { amount_crs: string; discount_crs?: string; cashback_crs?: string; merchant_crs?: string };

/** Derive display-only totals from the server receipt, never from a product's current settings. */
export function checkoutBreakdown(receipt: CheckoutAmounts) {
  const gross = moneyCents(receipt.amount_crs);
  const discount = moneyCents(receipt.discount_crs);
  const cashback = moneyCents(receipt.cashback_crs);
  const merchant = moneyCents(receipt.merchant_crs);
  const listed = gross === null || discount === null ? null : decimalFromCents(gross + discount);
  const net = gross === null || cashback === null ? null : decimalFromCents(gross - cashback);
  const subsidy = net !== null && merchant !== null && merchant > (moneyCents(net) ?? 0n) ? subtractCRS(receipt.merchant_crs, net) : null;
  return { listed, gross: receipt.amount_crs, discount: receipt.discount_crs, cashback: receipt.cashback_crs, net, merchant: receipt.merchant_crs, subsidy };
}
