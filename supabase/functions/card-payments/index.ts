import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);
  try {
    const b = await req.json().catch(() => null);
    const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
    if (!b || !str(b.checkout_id, 64) || !str(b.card_number, 30) || !str(b.expiry_month, 2) || !str(b.expiry_year, 4) || !str(b.cvv, 4)) {
      return json({ ok: false, error: 'Missing or invalid card details' }, 400);
    }
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: checkout } = await supabase.from('checkouts')
      .select('id, profile_id, product_name, price, is_active').eq('id', b.checkout_id).maybeSingle();
    if (!checkout || !checkout.is_active) return json({ ok: false, error: 'Checkout not found' }, 404);
    const { data, error } = await supabase.rpc('charge_card_atomic', {
      p_card_number: b.card_number, p_month: b.expiry_month, p_year: b.expiry_year, p_cvv: b.cvv,
      p_amount_crs: Number(checkout.price), p_merchant_id: checkout.profile_id,
      p_description: checkout.product_name, p_reference: 'CHK-' + crypto.randomUUID(),
    });
    if (error || !data?.ok) return json({ ok: false, error: error?.message || 'Card payment declined' }, 402);
    return json({ ok: true, cardType: data.cardType });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : 'Payment failed' }, 500);
  }
});
