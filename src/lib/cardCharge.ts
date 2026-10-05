import { supabase } from '@/integrations/supabase/client';
import { CRS_CURRENCY, convertCurrency, currencyForClub, formatWithCurrency } from '@/lib/currency';

/**
 * Charge a real PhonixPay card for a checkout priced in CRS.
 * The card must exist in PhonixPay, details must match, the card must be active,
 * and it must hold enough funds (cards hold the owner's club currency).
 * Funds are taken from the card and credited to the merchant in their own currency.
 */
export async function chargePhonixCard(opts: {
  cardNumber: string;
  expiryMonth: string;
  expiryYear: string;
  cvv: string;
  amountCrs: number;
  merchantProfileId?: string | null;
  description: string;
}): Promise<{ ok: true; cardType: string } | { ok: false; error: string }> {
  const number = opts.cardNumber.replace(/\D/g, '');
  const { data: matches } = await supabase
    .from('cards')
    .select('id, profile_id, card_number, expiry_month, expiry_year, cvv, is_active, balance, type, nickname');
  const card = (matches || []).find(
    (c: any) => String(c.card_number).replace(/\D/g, '') === number
  ) as any;

  if (!card) return { ok: false, error: 'This card is not a PhonixPay card. Payment declined.' };
  const mm = (s: string) => String(parseInt(s, 10));
  const yy = (s: string) => String(s).slice(-2);
  if (mm(card.expiry_month) !== mm(opts.expiryMonth) || yy(card.expiry_year) !== yy(opts.expiryYear) || String(card.cvv) !== opts.cvv.trim()) {
    return { ok: false, error: 'Card details do not match. Payment declined.' };
  }
  if (!card.is_active) return { ok: false, error: 'This card is frozen. Payment declined.' };

  const { data: owner } = await supabase
    .from('profiles').select('id, username, club_name').eq('id', card.profile_id).maybeSingle();
  if (!owner) return { ok: false, error: 'Card owner not found.' };

  const ownerCurrency = currencyForClub((owner as any).club_name);
  const cost = Math.round(convertCurrency(opts.amountCrs, CRS_CURRENCY, ownerCurrency) * 100) / 100;
  const cardBal = Number(card.balance || 0);
  if (cardBal < cost) {
    return { ok: false, error: `Insufficient card funds. Needs ${formatWithCurrency(cost, ownerCurrency)}.` };
  }

  // Re-check balance hasn't changed since read (basic optimistic lock).
  const { data: updated, error: updErr } = await supabase
    .from('cards')
    .update({ balance: Math.round((cardBal - cost) * 100) / 100 } as any)
    .eq('id', card.id)
    .eq('balance', card.balance)
    .select('id');
  if (updErr || !updated?.length) return { ok: false, error: 'Card balance changed, please try again.' };

  const txId = `PX${Date.now().toString().slice(-8)}`;
  let merchantName = 'Merchant';

  if (opts.merchantProfileId) {
    const { data: merchant } = await supabase
      .from('profiles').select('id, username, balance, club_name').eq('id', opts.merchantProfileId).maybeSingle();
    if (merchant) {
      merchantName = merchant.username;
      const credit = Math.round(convertCurrency(opts.amountCrs, CRS_CURRENCY, currencyForClub((merchant as any).club_name)) * 100) / 100;
      await supabase.from('profiles').update({ balance: Number(merchant.balance) + credit }).eq('id', merchant.id);
      await supabase.from('transactions').insert({
        profile_id: merchant.id,
        type: 'received',
        amount: credit,
        recipient_username: merchant.username,
        sender_username: `${owner.username} (Card •••• ${number.slice(-4)})`,
        transaction_id: txId,
        source: 'checkout',
      } as any);
    }
  }

  await supabase.from('transactions').insert({
    profile_id: owner.id,
    type: 'sent',
    amount: cost,
    recipient_username: `${merchantName} — ${opts.description} (Card •••• ${number.slice(-4)})`,
    sender_username: owner.username,
    transaction_id: txId,
    source: 'checkout',
  } as any);

  return { ok: true, cardType: card.type };
}
