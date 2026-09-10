import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const FREQUENCY_MS: Record<string, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

const BUSINESS_MAX_BALANCE = 1_000_000;
const CRS_USD = 0.0002778;

const CLUB_CURRENCY_USD: Record<string, number> = {
  iq: 0.000001,
  cc: 0.00000094,
  sus: 0.00000084,
  rlc: 0.00000071,
  mlc: 0.00000064,
  adb: 0.00000028,
  huz: 0.00000022,
};

function crsLimitForClub(crsLimit: number, clubName?: string | null) {
  const clubKey = (clubName || '').toLowerCase().replace(/\s*city\s*$/, '').trim();
  const clubUsd = CLUB_CURRENCY_USD[clubKey];
  return clubUsd ? crsLimit * (CRS_USD / clubUsd) : crsLimit;
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  try {
    const body = await req.json().catch(() => ({}));
    const businessId: string | undefined = body?.business_profile_id;

    let query = supabase.from('business_employees').select('*').eq('is_active', true);
    if (businessId) query = query.eq('business_profile_id', businessId);

    const { data: employees, error } = await query;
    if (error) return json({ error: error.message }, 500);

    let paid = 0;
    let skipped = 0;
    const results: unknown[] = [];
    const now = Date.now();

    for (const emp of employees || []) {
      const interval = FREQUENCY_MS[emp.frequency] ?? FREQUENCY_MS.monthly;
      const base = new Date(emp.last_paid_at ?? emp.created_at).getTime();
      if (now - base < interval) {
        skipped++;
        continue;
      }

      const amount = Number(emp.amount) || 0;
      if (amount <= 0) { skipped++; continue; }

      const { data: business } = await supabase
        .from('profiles')
        .select('id, username, balance')
        .eq('id', emp.business_profile_id)
        .maybeSingle();

      const { data: employee } = await supabase
        .from('profiles')
        .select('id, username, balance, account_type, club_name')
        .eq('id', emp.employee_profile_id)
        .maybeSingle();

      if (!business || !employee) { skipped++; continue; }

      if (Number(business.balance) < amount) {
        skipped++;
        results.push({ employee: emp.employee_username, status: 'insufficient_business_balance' });
        continue;
      }

      const employeeCap = employee.account_type === 'business'
        ? crsLimitForClub(BUSINESS_MAX_BALANCE, employee.club_name)
        : Infinity;
      if (Number(employee.balance) + amount > employeeCap) {
        skipped++;
        results.push({ employee: emp.employee_username, status: 'employee_balance_cap_reached' });
        continue;
      }

      await supabase.from('profiles').update({ balance: Number(business.balance) - amount }).eq('id', business.id);
      await supabase.from('profiles').update({ balance: Number(employee.balance) + amount }).eq('id', employee.id);

      const transactionId = `PX${Date.now().toString().slice(-8)}`;
      await supabase.from('transactions').insert([
        {
          profile_id: business.id,
          type: 'sent',
          amount,
          recipient_username: employee.username,
          sender_username: business.username,
          transaction_id: transactionId,
          source: 'payroll',
        },
        {
          profile_id: employee.id,
          type: 'received',
          amount,
          recipient_username: employee.username,
          sender_username: `${business.username} (Payroll)`,
          transaction_id: transactionId,
          source: 'payroll',
        },
      ]);

      await supabase
        .from('business_employees')
        .update({ last_paid_at: new Date().toISOString() })
        .eq('id', emp.id);

      paid++;
      results.push({ employee: emp.employee_username, status: 'paid', amount });
    }

    return json({ success: true, paid, skipped, results });
  } catch (e) {
    console.error('process-payroll error', e);
    return json({ error: (e as Error).message }, 500);
  }
});
