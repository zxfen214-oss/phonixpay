import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "npm:zod@3.25.76";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key, x-checkout-code, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const appUrl = 'https://phonixpay.lovable.app';

const CreatePaymentSchema = z.object({
  amount: z.number().positive().max(1_000_000_000).optional(),
  currency: z.string().trim().min(3).max(10).optional(),
  webhook_url: z.string().url().max(2048).optional(),
  metadata: z.record(z.unknown()).optional(),
  expires_in_minutes: z.number().int().min(1).max(1440).optional(),
});

const CompletePaymentSchema = z.object({
  reference: z.string().trim().min(1),
  payment_method: z.enum(['card', 'phonixpay']),
  payer_name: z.string().trim().min(1).max(255).optional(),
  card_last_four: z.string().regex(/^\d{4}$/).optional(),
  card_type: z.string().trim().min(1).max(50).optional(),
  card_number: z.string().trim().min(12).max(25).optional(),
  expiry_month: z.string().trim().max(4).optional(),
  expiry_year: z.string().trim().max(4).optional(),
  cvv: z.string().trim().max(4).optional(),
  phonix_username: z.string().trim().min(1).max(255).optional(),
  phonix_password: z.string().trim().min(1).max(255).optional(),
});

// Club currency USD values (keep in sync with src/lib/currency.ts).
const CRS_USD = 277.8 * 0.000001;
const CLUB_USD: Record<string, number> = {
  iq: 0.000001, cc: 0.00000094, sus: 0.00000084, rlc: 0.00000071, mlc: 0.00000064,
  adb: 0.00000028, huz: 0.00000022, qi: CRS_USD / 3.45,
};
/** Units of a club's currency per 1 CRS (1 when the club has no own currency). */
function crsToClub(club?: string | null): number {
  const key = (club || '').toLowerCase().replace(/\s*city\s*$/, '').trim();
  const usd = CLUB_USD[key];
  return usd ? CRS_USD / usd : 1;
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function generateReference() {
  return 'PAY-' + crypto.randomUUID().split('-').slice(0, 2).join('').toUpperCase();
}

function getSubscriptionIntervalLabel(frequency?: string) {
  switch (frequency) {
    case 'daily': return 'day';
    case 'weekly': return 'week';
    default: return 'month';
  }
}

function buildReturnUrl(
  redirectUrl: string | null | undefined,
  reference: string,
  extras?: { amount?: number; currency?: string; product_name?: string; store_name?: string; payer_name?: string | null; method?: string }
) {
  if (!redirectUrl) return null;
  try {
    const url = new URL(redirectUrl);
    url.searchParams.set('ref', reference);
    url.searchParams.set('status', 'completed');
    if (extras?.amount) url.searchParams.set('amount', String(extras.amount));
    if (extras?.currency) url.searchParams.set('currency', extras.currency);
    if (extras?.product_name) url.searchParams.set('product', extras.product_name);
    if (extras?.store_name) url.searchParams.set('store', extras.store_name);
    if (extras?.payer_name) url.searchParams.set('payer', extras.payer_name);
    if (extras?.method) url.searchParams.set('method', extras.method);
    return url.toString();
  } catch {
    const params = new URLSearchParams({ ref: reference, status: 'completed' });
    if (extras?.amount) params.set('amount', String(extras.amount));
    if (extras?.currency) params.set('currency', extras.currency);
    if (extras?.product_name) params.set('product', extras.product_name);
    if (extras?.store_name) params.set('store', extras.store_name);
    if (extras?.payer_name) params.set('payer', extras.payer_name);
    if (extras?.method) params.set('method', extras.method);
    const separator = redirectUrl.includes('?') ? '&' : '?';
    return `${redirectUrl}${separator}${params.toString()}`;
  }
}

function getEffectivePaymentStatus(payment: { status: string; expires_at?: string | null }) {
  if (payment.status === 'completed' || payment.status === 'expired') return payment.status;
  if (payment.expires_at && new Date(payment.expires_at).getTime() <= Date.now()) return 'expired';
  return payment.status;
}

async function authenticateMerchant(supabase: ReturnType<typeof createClient>, apiKey: string) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, api_key')
    .eq('api_key', apiKey)
    .single();
  if (error || !data) return null;
  return data;
}

async function getOwnerSubscriptionConfig(supabase: ReturnType<typeof createClient>, profileId: string) {
  const { data } = await supabase
    .from('profiles')
    .select('salary_amount, salary_frequency')
    .eq('id', profileId)
    .maybeSingle();
  return {
    amount: Number(data?.salary_amount) || 0,
    interval: getSubscriptionIntervalLabel(data?.salary_frequency || 'monthly'),
  };
}

// HMAC-SHA256 signature for webhook verification
async function signPayload(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function sendPaymentWebhook(
  supabase: ReturnType<typeof createClient>,
  payment: any,
  checkout: any,
  payerName: string | null,
  completedAt: string,
  merchantApiKey: string,
  attemptNumber = 1
): Promise<boolean> {
  if (!payment.webhook_url) return false;

  const body = JSON.stringify({
    event: 'payment.completed',
    payment: {
      reference: payment.payment_reference,
      amount: payment.amount,
      currency: payment.currency,
      payer_name: payerName,
      status: 'completed',
      completed_at: completedAt,
      product_name: checkout.product_name,
      store_name: checkout.store_name,
      metadata: payment.metadata,
      return_url: buildReturnUrl(checkout.redirect_url, payment.payment_reference, { amount: payment.amount, currency: payment.currency, product_name: checkout.product_name, store_name: checkout.store_name, payer_name: payerName }),
      receipt_url: `${appUrl}/api-pay?ref=${payment.payment_reference}&receipt=true`,
    },
  });

  const signature = await signPayload(body, merchantApiKey);

  let statusCode: number | null = null;
  let responseBody: string | null = null;
  let errorMessage: string | null = null;
  let success = false;

  try {
    const response = await fetch(payment.webhook_url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-PhonixPay-Signature': signature,
        'X-PhonixPay-Event': 'payment.completed',
      },
      body,
    });

    statusCode = response.status;
    responseBody = await response.text().catch(() => null);
    success = response.ok;

    if (success) {
      await supabase.from('api_payments').update({ webhook_sent: true }).eq('id', payment.id);
    }
  } catch (error: any) {
    errorMessage = error?.message || 'Network error';
    console.error('Webhook delivery failed:', error);
  }

  // Log the attempt
  await supabase.from('webhook_logs').insert({
    api_payment_id: payment.id,
    attempt_number: attemptNumber,
    webhook_url: payment.webhook_url,
    status_code: statusCode,
    response_body: responseBody?.slice(0, 1000) || null,
    error_message: errorMessage,
    success,
  });

  return success;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/phonixpay-api\/?/, '');

    // ===== RESEND WEBHOOK (authenticated) =====
    if (path === 'resend-webhook' && req.method === 'POST') {
      const apiKey = req.headers.get('x-api-key');
      if (!apiKey) return jsonResponse({ error: 'Missing x-api-key header' }, 401);
      const merchant = await authenticateMerchant(supabase, apiKey);
      if (!merchant) return jsonResponse({ error: 'Invalid API key' }, 401);

      const rawBody = await req.json().catch(() => null);
      const paymentId = rawBody?.payment_id;
      if (!paymentId) return jsonResponse({ error: 'Missing payment_id' }, 400);

      const { data: payment } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name, redirect_url)')
        .eq('id', paymentId)
        .single();

      if (!payment) return jsonResponse({ error: 'Payment not found' }, 404);
      if ((payment as any).checkouts.profile_id !== merchant.id) return jsonResponse({ error: 'Unauthorized' }, 403);
      if (payment.status !== 'completed') return jsonResponse({ error: 'Payment not completed' }, 400);
      if (!payment.webhook_url) return jsonResponse({ error: 'No webhook URL configured' }, 400);

      // Get current attempt count
      const { count } = await supabase
        .from('webhook_logs')
        .select('*', { count: 'exact', head: true })
        .eq('api_payment_id', paymentId);

      const delivered = await sendPaymentWebhook(
        supabase, payment, (payment as any).checkouts,
        payment.payer_name, payment.completed_at || new Date().toISOString(),
        merchant.api_key, (count || 0) + 1
      );

      return jsonResponse({ success: true, delivered });
    }

    // ===== COMPLETE PAYMENT (public) =====
    if (path === 'complete-payment' && req.method === 'POST') {
      const rawBody = await req.json().catch(() => null);
      const parsedBody = CompletePaymentSchema.safeParse(rawBody);

      if (!parsedBody.success) {
        return jsonResponse({ error: 'Invalid payment payload', details: parsedBody.error.flatten() }, 400);
      }

      const { reference, payment_method, payer_name, card_last_four, card_type, phonix_username, phonix_password } = parsedBody.data;

      if (payment_method === 'card' && (!payer_name || !card_last_four || !card_type)) {
        return jsonResponse({ error: 'Missing card payment details' }, 400);
      }
      if (payment_method === 'phonixpay' && (!phonix_username || !phonix_password)) {
        return jsonResponse({ error: 'Missing PhonixPay credentials' }, 400);
      }

      const { data: payment, error: paymentError } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name, redirect_url)')
        .eq('payment_reference', reference)
        .single();

      if (paymentError || !payment) return jsonResponse({ error: 'Payment not found' }, 404);

      const effectiveStatus = getEffectivePaymentStatus(payment);
      if (effectiveStatus === 'expired') {
        if (payment.status !== 'expired') {
          await supabase.from('api_payments').update({ status: 'expired' }).eq('id', payment.id);
        }
        return jsonResponse({ error: 'Payment has expired' }, 400);
      }

      if (payment.status === 'completed') {
        // Idempotent: return the same success response without side effects
        return jsonResponse({
          success: true,
          idempotent: true,
          payment: {
            reference: payment.payment_reference,
            status: 'completed',
            amount: payment.amount,
            currency: payment.currency,
            completed_at: payment.completed_at,
            payer_name: payment.payer_name,
            webhook_sent: payment.webhook_sent,
            return_url: buildReturnUrl((payment as any).checkouts.redirect_url, payment.payment_reference, { amount: payment.amount, currency: payment.currency, product_name: (payment as any).checkouts.product_name, store_name: (payment as any).checkouts.store_name, payer_name: payment.payer_name }),
          },
        });
      }

      // Atomic status guard: only proceed if still pending (prevents race-condition double-completion)
      const { data: lockResult, error: lockErr } = await supabase
        .from('api_payments')
        .update({ status: 'processing' })
        .eq('id', payment.id)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle();

      if (lockErr || !lockResult) {
        // Another request already started processing this payment
        return jsonResponse({ error: 'Payment is already being processed' }, 409);
      }

      // Any failure after the lock must release it, otherwise retries get stuck on "already processing".
      const fail = async (message: string, status: number) => {
        await supabase.from('api_payments').update({ status: 'pending' }).eq('id', payment.id).eq('status', 'processing');
        return jsonResponse({ error: message }, status);
      };

      const merchantId = (payment as any).checkouts.profile_id;
      const merchantName = (payment as any).checkouts.store_name;
      const completedAt = new Date().toISOString();
      let resolvedPayerName: string | null = payer_name || null;
      let payerProfileId: string | null = null;
      const amountCrs = Number(payment.amount);

      try {
      if (payment_method === 'phonixpay') {
        const { data: payer } = await supabase
          .from('profiles')
          .select('id, username, balance, club_name')
          .ilike('username', phonix_username!)
          .eq('password', phonix_password!)
          .maybeSingle();

        if (!payer) return await fail('Invalid PhonixPay username or password', 401);
        // Balances are held in the payer's club currency; checkout prices are CRS.
        const cost = Math.round(amountCrs * crsToClub((payer as any).club_name) * 100) / 100;
        if (Number(payer.balance) < cost) return await fail('Insufficient PhonixPay balance', 402);

        const { data: payerUpd } = await supabase.from('profiles')
          .update({ balance: Math.round((Number(payer.balance) - cost) * 100) / 100 })
          .eq('id', payer.id).eq('balance', payer.balance).select('id');
        if (!payerUpd?.length) return await fail('Balance changed, please try again', 409);

        const { data: merchantProfile } = await supabase.from('profiles').select('balance, username, club_name').eq('id', merchantId).single();
        const credit = Math.round(amountCrs * crsToClub((merchantProfile as any)?.club_name) * 100) / 100;
        await supabase.from('profiles').update({ balance: Number(merchantProfile?.balance || 0) + credit }).eq('id', merchantId);

        const transactionId = `PX${Date.now().toString().slice(-8)}`;
        await supabase.from('transactions').insert([
          { profile_id: payer.id, type: 'sent', amount: cost, recipient_username: `Store: ${merchantName}`, sender_username: payer.username, transaction_id: transactionId, source: 'checkout' },
          { profile_id: merchantId, type: 'received', amount: credit, sender_username: payer.username, recipient_username: (merchantProfile as any)?.username || merchantName, transaction_id: transactionId, source: 'checkout' },
        ]);

        resolvedPayerName = payer.username;
        payerProfileId = payer.id;
      } else {
        // Real card check: the card must be a PhonixPay card with matching details and enough funds.
        const body = parsedBody.data as any;
        const number = String(body.card_number || '').replace(/\D/g, '');
        if (!number || !body.cvv || !body.expiry_month || !body.expiry_year) {
          return await fail('Full card details are required', 400);
        }
        const { data: allCards } = await supabase
          .from('cards')
          .select('id, profile_id, card_number, expiry_month, expiry_year, cvv, is_active, balance');
        const card: any = (allCards || []).find((c: any) => String(c.card_number).replace(/\D/g, '') === number);
        if (!card) return await fail('This card is not a PhonixPay card. Payment declined.', 402);
        const mm = (s: string) => String(parseInt(String(s), 10));
        const yy = (s: string) => String(s).trim().slice(-2);
        if (mm(card.expiry_month) !== mm(body.expiry_month) || yy(card.expiry_year) !== yy(body.expiry_year)) {
          return await fail('Expiry date does not match this card.', 402);
        }
        if (String(card.cvv).trim() !== String(body.cvv).trim()) {
          return await fail('Security code (CVV) is incorrect.', 402);
        }
        if (!card.is_active) return await fail('This card is frozen. Payment declined.', 402);

        const { data: owner } = await supabase.from('profiles').select('id, username, club_name').eq('id', card.profile_id).single();
        const cost = Math.round(amountCrs * crsToClub(owner?.club_name) * 100) / 100;
        if (Number(card.balance) < cost) return await fail('Insufficient card funds. Payment declined.', 402);

        const { data: upd } = await supabase.from('cards')
          .update({ balance: Math.round((Number(card.balance) - cost) * 100) / 100 })
          .eq('id', card.id).eq('balance', card.balance).select('id');
        if (!upd?.length) return await fail('Card balance changed, please try again', 409);

        const { data: merchantProfile } = await supabase.from('profiles').select('balance, username, club_name').eq('id', merchantId).single();
        const credit = Math.round(amountCrs * crsToClub((merchantProfile as any)?.club_name) * 100) / 100;
        await supabase.from('profiles').update({ balance: Number(merchantProfile?.balance || 0) + credit }).eq('id', merchantId);
        const txId = `PX${Date.now().toString().slice(-8)}`;
        await supabase.from('transactions').insert([
          { profile_id: card.profile_id, type: 'sent', amount: cost, recipient_username: `Store: ${merchantName} (Card •••• ${number.slice(-4)})`, sender_username: owner?.username || 'Card', transaction_id: txId, source: 'checkout' },
          { profile_id: merchantId, type: 'received', amount: credit, recipient_username: (merchantProfile as any)?.username || merchantName, sender_username: `${owner?.username || 'Card'} (Card •••• ${number.slice(-4)})`, transaction_id: txId, source: 'checkout' },
        ]);
        await supabase.from('checkout_payments').insert({
          checkout_id: payment.checkout_id,
          amount: payment.amount,
          card_last_four: number.slice(-4),
          card_type: card_type || 'card',
          payer_name: resolvedPayerName,
          status: 'completed',
        });
        if (!resolvedPayerName) resolvedPayerName = owner?.username || null;
      }
      } catch (e) {
        console.error('complete-payment failed', e);
        return await fail('Payment could not be processed. Please try again.', 500);
      }

      await supabase.from('api_payments').update({
        status: 'completed',
        payer_name: resolvedPayerName,
        payer_profile_id: payerProfileId,
        completed_at: completedAt,
      }).eq('id', payment.id);

      await supabase.from('sale_notifications').insert({
        profile_id: merchantId,
        product_name: (payment as any).checkouts.product_name,
        amount: payment.amount,
      });

      // Get merchant API key for signing
      const { data: merchantData } = await supabase.from('profiles').select('api_key').eq('id', merchantId).single();
      const merchantApiKey = merchantData?.api_key || '';

      const webhookDelivered = await sendPaymentWebhook(supabase, payment, (payment as any).checkouts, resolvedPayerName, completedAt, merchantApiKey);

      return jsonResponse({
        success: true,
        payment: {
          reference: payment.payment_reference,
          status: 'completed',
          amount: payment.amount,
          currency: payment.currency,
          completed_at: completedAt,
          payer_name: resolvedPayerName,
          webhook_sent: webhookDelivered,
          return_url: buildReturnUrl((payment as any).checkouts.redirect_url, payment.payment_reference, { amount: payment.amount, currency: payment.currency, product_name: (payment as any).checkouts.product_name, store_name: (payment as any).checkouts.store_name, payer_name: resolvedPayerName }),
        },
      });
    }

    // ===== PUBLIC RECEIPT (no auth) =====
    if (path === 'receipt' && req.method === 'GET') {
      const reference = url.searchParams.get('ref');
      if (!reference) return jsonResponse({ error: 'Missing ref parameter' }, 400);

      const { data: payment, error: payErr } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(product_name, store_name, store_logo_url, product_image_url, redirect_url, currency)')
        .eq('payment_reference', reference)
        .single();

      if (payErr || !payment) return jsonResponse({ error: 'Payment not found' }, 404);

      const effectiveStatus = getEffectivePaymentStatus(payment);

      return jsonResponse({
        success: true,
        receipt: {
          reference: payment.payment_reference,
          status: effectiveStatus,
          amount: payment.amount,
          currency: payment.currency,
          payer_name: payment.payer_name,
          completed_at: payment.completed_at,
          product_name: (payment as any).checkouts.product_name,
          store_name: (payment as any).checkouts.store_name,
          store_logo_url: (payment as any).checkouts.store_logo_url,
          product_image_url: (payment as any).checkouts.product_image_url,
        },
      });
    }

    const checkoutCode = req.headers.get('x-checkout-code');
    const apiKey = req.headers.get('x-api-key');

    if (!apiKey) return jsonResponse({ error: 'Missing x-api-key header' }, 401);

    const merchant = await authenticateMerchant(supabase, apiKey);
    if (!merchant) return jsonResponse({ error: 'Invalid API key' }, 401);

    if (path === 'create-payment' && req.method === 'POST') {
      const rawBody = await req.json().catch(() => ({} as Record<string, unknown>));

      // Accept the checkout code from the header, the query string, or the body
      // so integrations don't have to send a custom header.
      const resolvedCode =
        checkoutCode ||
        url.searchParams.get('checkout_code') ||
        (typeof (rawBody as any)?.checkout_code === 'string' ? (rawBody as any).checkout_code : null) ||
        (typeof (rawBody as any)?.checkoutCode === 'string' ? (rawBody as any).checkoutCode : null);

      let checkout: any = null;

      if (resolvedCode) {
        const { data } = await supabase
          .from('checkouts')
          .select('*')
          .eq('checkout_code', resolvedCode)
          .eq('profile_id', merchant.id)
          .maybeSingle();
        checkout = data;
      } else {
        // Fall back to the merchant's checkout when they only have one active.
        const { data: owned } = await supabase
          .from('checkouts')
          .select('*')
          .eq('profile_id', merchant.id)
          .eq('is_active', true)
          .order('created_at', { ascending: false });

        if (!owned || owned.length === 0) {
          return jsonResponse({ error: 'No active checkout found for this merchant. Create one first.' }, 404);
        }
        if (owned.length > 1) {
          return jsonResponse({
            error: 'Multiple checkouts found — specify which one via the x-checkout-code header, a ?checkout_code= query param, or a "checkout_code" field in the JSON body.',
            available_checkout_codes: owned.map((c: any) => c.checkout_code),
          }, 400);
        }
        checkout = owned[0];
      }

      if (!checkout) return jsonResponse({ error: 'Checkout not found or does not belong to this merchant' }, 404);
      if (!checkout.is_active) return jsonResponse({ error: 'Checkout is inactive' }, 400);


      const parsedBody = CreatePaymentSchema.safeParse(rawBody);
      if (!parsedBody.success) return jsonResponse({ error: 'Invalid payment payload', details: parsedBody.error.flatten() }, 400);

      const body = parsedBody.data;
      const ownerSubscription = await getOwnerSubscriptionConfig(supabase, checkout.profile_id);
      const amount = checkout.category === 'Subscriptions' && ownerSubscription.amount > 0 ? ownerSubscription.amount : body.amount || checkout.price;
      // Every PhonixPay checkout is priced in CRS (global currency).
      const currency = 'CRS';
      const webhookUrl = body.webhook_url || checkout.webhook_url;
      const metadata = body.metadata || {};
      const expiresInMinutes = body.expires_in_minutes || 30;
      const reference = generateReference();
      const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000).toISOString();
      const paymentUrl = `${appUrl}/api-pay?ref=${reference}`;

      const { error: insertErr } = await supabase.from('api_payments').insert({
        checkout_id: checkout.id,
        payment_reference: reference,
        amount,
        currency,
        status: 'pending',
        webhook_url: webhookUrl,
        metadata,
        expires_at: expiresAt,
      });

      if (insertErr) return jsonResponse({ error: 'Failed to create payment', details: insertErr.message }, 500);

      return jsonResponse({
        success: true,
        payment: {
          reference,
          amount,
          currency,
          status: 'pending',
          checkout_code: checkout.checkout_code,
          product_name: checkout.product_name,
          store_name: checkout.store_name,
          expires_at: expiresAt,
          payment_url: paymentUrl,
          billing_interval: checkout.category === 'Subscriptions' ? ownerSubscription.interval : null,
        },
      });
    }

    if (path === 'verify-payment' && req.method === 'GET') {
      const reference = url.searchParams.get('reference');
      if (!reference) return jsonResponse({ error: 'Missing reference parameter' }, 400);

      const { data: payment, error: payErr } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name, redirect_url, category)')
        .eq('payment_reference', reference)
        .single();

      if (payErr || !payment) return jsonResponse({ error: 'Payment not found' }, 404);
      if ((payment as any).checkouts.profile_id !== merchant.id) return jsonResponse({ error: 'Payment does not belong to this merchant' }, 403);

      const effectiveStatus = getEffectivePaymentStatus(payment);
      if (effectiveStatus === 'expired' && payment.status !== 'expired') {
        await supabase.from('api_payments').update({ status: 'expired' }).eq('id', payment.id);
      }

      const ownerSubscription = await getOwnerSubscriptionConfig(supabase, (payment as any).checkouts.profile_id);

      return jsonResponse({
        success: true,
        payment: {
          reference: payment.payment_reference,
          amount: payment.amount,
          currency: payment.currency,
          status: effectiveStatus,
          payer_name: payment.payer_name,
          product_name: (payment as any).checkouts.product_name,
          store_name: (payment as any).checkouts.store_name,
          created_at: payment.created_at,
          completed_at: payment.completed_at,
          metadata: payment.metadata,
          billing_interval: (payment as any).checkouts.category === 'Subscriptions' ? ownerSubscription.interval : null,
          return_url: buildReturnUrl((payment as any).checkouts.redirect_url, payment.payment_reference, { amount: payment.amount, currency: payment.currency, product_name: (payment as any).checkouts.product_name, store_name: (payment as any).checkouts.store_name, payer_name: payment.payer_name }),
        },
      });
    }

    // ===== WEBHOOK LOGS (authenticated) =====
    if (path === 'webhook-logs' && req.method === 'GET') {
      const paymentId = url.searchParams.get('payment_id');
      if (!paymentId) return jsonResponse({ error: 'Missing payment_id parameter' }, 400);

      // Verify ownership
      const { data: payment } = await supabase
        .from('api_payments')
        .select('checkouts!inner(profile_id)')
        .eq('id', paymentId)
        .single();

      if (!payment || (payment as any).checkouts.profile_id !== merchant.id) {
        return jsonResponse({ error: 'Not found' }, 404);
      }

      const { data: logs } = await supabase
        .from('webhook_logs')
        .select('*')
        .eq('api_payment_id', paymentId)
        .order('created_at', { ascending: false });

      return jsonResponse({ success: true, logs: logs || [] });
    }

    if (path === 'balance' && req.method === 'GET') {
      const { data: profile } = await supabase.from('profiles').select('balance, username').eq('id', merchant.id).single();
      return jsonResponse({ success: true, balance: profile?.balance || 0, username: profile?.username });
    }

    if (path === 'payments' && req.method === 'GET') {
      const status = url.searchParams.get('status');
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '50'), 100);

      let query = supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name, checkout_code)')
        .eq('checkouts.profile_id', merchant.id)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (status) query = query.eq('status', status);

      const { data: payments, error } = await query;
      if (error) return jsonResponse({ error: 'Failed to fetch payments' }, 500);

      return jsonResponse({
        success: true,
        payments: (payments || []).map((p: any) => ({
          reference: p.payment_reference,
          amount: p.amount,
          currency: p.currency,
          status: getEffectivePaymentStatus(p),
          payer_name: p.payer_name,
          product_name: p.checkouts.product_name,
          checkout_code: p.checkouts.checkout_code,
          created_at: p.created_at,
          completed_at: p.completed_at,
        })),
      });
    }

    // ===== SERVER-VERIFY (API-key authenticated, webhook-gated, idempotent) =====
    // Third-party backends call this to confirm a payment ref is genuinely completed.
    // `verified: true` requires BOTH status=completed AND webhook_sent=true.
    // Once verified, server_verified_at is stamped — subsequent calls return the
    // same result idempotently without side-effects.
    if (path === 'server-verify' && req.method === 'POST') {
      const rawBody = await req.json().catch(() => null);
      const reference = rawBody?.reference;
      if (!reference || typeof reference !== 'string' || reference.length > 100) {
        return jsonResponse({ error: 'Missing or invalid reference' }, 400);
      }

      // Only accept PAY- prefixed references to prevent enumeration
      if (!/^PAY-[A-Z0-9]+$/.test(reference)) {
        return jsonResponse({ error: 'Invalid reference format' }, 400);
      }

      const { data: payment, error: payErr } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name, redirect_url, category)')
        .eq('payment_reference', reference)
        .single();

      if (payErr || !payment) return jsonResponse({ error: 'Payment not found' }, 404);
      if ((payment as any).checkouts.profile_id !== merchant.id) {
        return jsonResponse({ error: 'Payment does not belong to this merchant' }, 403);
      }

      const effectiveStatus = getEffectivePaymentStatus(payment);
      if (effectiveStatus === 'expired' && payment.status !== 'expired') {
        await supabase.from('api_payments').update({ status: 'expired' }).eq('id', payment.id);
      }

      // Webhook-gated verification: both completed AND webhook delivered
      const verified = effectiveStatus === 'completed' && payment.webhook_sent === true;

      // Idempotent stamp — only write once
      if (verified && !payment.server_verified_at) {
        await supabase.from('api_payments')
          .update({ server_verified_at: new Date().toISOString() })
          .eq('id', payment.id);
      }

      return jsonResponse({
        success: true,
        verified,
        idempotent: !!payment.server_verified_at,
        payment: {
          reference: payment.payment_reference,
          amount: payment.amount,
          currency: payment.currency,
          status: effectiveStatus,
          payer_name: payment.payer_name,
          product_name: (payment as any).checkouts.product_name,
          store_name: (payment as any).checkouts.store_name,
          completed_at: payment.completed_at,
          webhook_sent: payment.webhook_sent,
          server_verified_at: payment.server_verified_at,
          metadata: payment.metadata,
        },
      });
    }



    return jsonResponse({ error: 'Not found. Available endpoints: create-payment, verify-payment, server-verify, balance, payments, complete-payment, resend-webhook, webhook-logs, receipt' }, 404);
  } catch (error) {
    console.error('API Error:', error);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
});
