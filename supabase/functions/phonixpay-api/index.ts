import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key, x-checkout-code, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

function jsonResponse(data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function generateReference(): string {
  return 'PAY-' + crypto.randomUUID().split('-').slice(0, 2).join('').toUpperCase();
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/phonixpay-api\/?/, '');
    const apiKey = req.headers.get('x-api-key');
    const checkoutCode = req.headers.get('x-checkout-code');

    // All endpoints require API key
    if (!apiKey) {
      return jsonResponse({ error: 'Missing x-api-key header' }, 401);
    }

    // Verify API key belongs to a profile
    const { data: merchant, error: merchantErr } = await supabase
      .from('profiles')
      .select('id, username')
      .eq('api_key', apiKey)
      .single();

    if (merchantErr || !merchant) {
      return jsonResponse({ error: 'Invalid API key' }, 401);
    }

    // ===== CREATE PAYMENT =====
    if (path === 'create-payment' && req.method === 'POST') {
      if (!checkoutCode) {
        return jsonResponse({ error: 'Missing x-checkout-code header' }, 400);
      }

      const { data: checkout, error: checkoutErr } = await supabase
        .from('checkouts')
        .select('*')
        .eq('checkout_code', checkoutCode)
        .eq('profile_id', merchant.id)
        .single();

      if (checkoutErr || !checkout) {
        return jsonResponse({ error: 'Checkout not found or does not belong to this merchant' }, 404);
      }

      if (!checkout.is_active) {
        return jsonResponse({ error: 'Checkout is inactive' }, 400);
      }

      const body = await req.json().catch(() => ({}));
      const amount = body.amount || checkout.price;
      const currency = body.currency || checkout.currency || 'USD';
      const webhookUrl = body.webhook_url || checkout.webhook_url;
      const metadata = body.metadata || {};
      const expiresInMinutes = body.expires_in_minutes || 30;

      const reference = generateReference();
      const expiresAt = new Date(Date.now() + expiresInMinutes * 60 * 1000).toISOString();

      const projectId = Deno.env.get('SUPABASE_URL')!.match(/https:\/\/(.+)\.supabase\.co/)?.[1];
      const paymentUrl = `https://${projectId}.supabase.co/functions/v1/phonixpay-api/pay?ref=${reference}`;

      const { error: insertErr } = await supabase
        .from('api_payments')
        .insert({
          checkout_id: checkout.id,
          payment_reference: reference,
          amount,
          currency,
          status: 'pending',
          webhook_url: webhookUrl,
          metadata,
          expires_at: expiresAt,
        });

      if (insertErr) {
        return jsonResponse({ error: 'Failed to create payment', details: insertErr.message }, 500);
      }

      return jsonResponse({
        success: true,
        payment: {
          reference,
          amount,
          currency,
          status: 'pending',
          checkout_code: checkoutCode,
          product_name: checkout.product_name,
          store_name: checkout.store_name,
          expires_at: expiresAt,
          payment_url: paymentUrl,
        },
      });
    }

    // ===== VERIFY PAYMENT =====
    if (path === 'verify-payment' && req.method === 'GET') {
      const reference = url.searchParams.get('reference');
      if (!reference) {
        return jsonResponse({ error: 'Missing reference parameter' }, 400);
      }

      const { data: payment, error: payErr } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name)')
        .eq('payment_reference', reference)
        .single();

      if (payErr || !payment) {
        return jsonResponse({ error: 'Payment not found' }, 404);
      }

      // Only the merchant who owns the checkout can verify
      if ((payment as any).checkouts.profile_id !== merchant.id) {
        return jsonResponse({ error: 'Payment does not belong to this merchant' }, 403);
      }

      return jsonResponse({
        success: true,
        payment: {
          reference: payment.payment_reference,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          payer_name: payment.payer_name,
          product_name: (payment as any).checkouts.product_name,
          store_name: (payment as any).checkouts.store_name,
          created_at: payment.created_at,
          completed_at: payment.completed_at,
          metadata: payment.metadata,
        },
      });
    }

    // ===== GET BALANCE =====
    if (path === 'balance' && req.method === 'GET') {
      const { data: profile } = await supabase
        .from('profiles')
        .select('balance, username')
        .eq('id', merchant.id)
        .single();

      return jsonResponse({
        success: true,
        balance: profile?.balance || 0,
        username: profile?.username,
      });
    }

    // ===== COMPLETE PAYMENT (internal - called from checkout page) =====
    if (path === 'complete-payment' && req.method === 'POST') {
      const body = await req.json();
      const { reference, payer_name, payer_profile_id } = body;

      if (!reference) {
        return jsonResponse({ error: 'Missing reference' }, 400);
      }

      const { data: payment, error: payErr } = await supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id)')
        .eq('payment_reference', reference)
        .eq('status', 'pending')
        .single();

      if (payErr || !payment) {
        return jsonResponse({ error: 'Payment not found or already completed' }, 404);
      }

      // Check expiry
      if (payment.expires_at && new Date(payment.expires_at) < new Date()) {
        await supabase
          .from('api_payments')
          .update({ status: 'expired' })
          .eq('id', payment.id);
        return jsonResponse({ error: 'Payment has expired' }, 400);
      }

      // Mark completed
      await supabase
        .from('api_payments')
        .update({
          status: 'completed',
          payer_name: payer_name || null,
          payer_profile_id: payer_profile_id || null,
          completed_at: new Date().toISOString(),
        })
        .eq('id', payment.id);

      // Send webhook if configured
      if (payment.webhook_url) {
        try {
          await fetch(payment.webhook_url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event: 'payment.completed',
              payment: {
                reference: payment.payment_reference,
                amount: payment.amount,
                currency: payment.currency,
                payer_name: payer_name,
                status: 'completed',
                completed_at: new Date().toISOString(),
                metadata: payment.metadata,
              },
            }),
          });

          await supabase
            .from('api_payments')
            .update({ webhook_sent: true })
            .eq('id', payment.id);
        } catch (e) {
          console.error('Webhook delivery failed:', e);
        }
      }

      return jsonResponse({ success: true, status: 'completed' });
    }

    // ===== LIST PAYMENTS =====
    if (path === 'payments' && req.method === 'GET') {
      const status = url.searchParams.get('status');
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '50'), 100);

      let query = supabase
        .from('api_payments')
        .select('*, checkouts!inner(profile_id, product_name, store_name, checkout_code)')
        .eq('checkouts.profile_id', merchant.id)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (status) {
        query = query.eq('status', status);
      }

      const { data: payments, error } = await query;

      if (error) {
        return jsonResponse({ error: 'Failed to fetch payments' }, 500);
      }

      return jsonResponse({
        success: true,
        payments: (payments || []).map((p: any) => ({
          reference: p.payment_reference,
          amount: p.amount,
          currency: p.currency,
          status: p.status,
          payer_name: p.payer_name,
          product_name: p.checkouts.product_name,
          checkout_code: p.checkouts.checkout_code,
          created_at: p.created_at,
          completed_at: p.completed_at,
        })),
      });
    }

    return jsonResponse({ error: 'Not found. Available endpoints: create-payment, verify-payment, balance, payments' }, 404);

  } catch (error) {
    console.error('API Error:', error);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
});
