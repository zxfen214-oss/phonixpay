import { supabase } from '@/integrations/supabase/client';

/** Authoritative checkout amount, balances and benefits are resolved on the server. */
export async function chargePhonixCard(opts: {
  cardNumber: string; expiryMonth: string; expiryYear: string; cvv: string;
  amountCrs: number; merchantProfileId?: string | null; description: string; checkoutId: string;
}): Promise<{ ok: true; cardType: string } | { ok: false; error: string }> {
  const { data, error } = await supabase.functions.invoke('card-payments', { body: {
    checkout_id: opts.checkoutId, card_number: opts.cardNumber,
    expiry_month: opts.expiryMonth, expiry_year: opts.expiryYear, cvv: opts.cvv,
  } });
  if (error) {
    let message = error.message;
    if (error.context instanceof Response) { const body = await error.context.json().catch(() => null); message = body?.error || message; }
    return { ok: false, error: message };
  }
  return data?.ok ? { ok: true, cardType: data.cardType } : { ok: false, error: data?.error || 'Payment failed' };
}
