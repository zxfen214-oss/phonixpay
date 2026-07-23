// PhonixPay Bank Transfer API
// External sites POST transfers to a user's PhonixPay checking account.
// Auth: none required — the account number + routing number acts like real bank
// details. Any site with them can deposit funds (like ACH/wire IRL).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(supabaseUrl, serviceKey);
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/bank-transfer\/?/, "");

  try {
    // ---------- GET /lookup — verify an account exists (for external site "add account" screens)
    // /lookup?account_number=...&routing_number=...  OR  /lookup?iban=...
    if (path === "lookup" && req.method === "GET") {
      const iban = url.searchParams.get("iban")?.trim();
      const accountNumber = url.searchParams.get("account_number")?.trim();
      const routingNumber = url.searchParams.get("routing_number")?.trim();

      let query = supabase
        .from("checking_accounts")
        .select("account_name, account_number, routing_number, iban, currency, is_active, profiles!inner(username)")
        .eq("is_active", true);

      if (iban) query = query.eq("iban", iban);
      else if (accountNumber && routingNumber)
        query = query.eq("account_number", accountNumber).eq("routing_number", routingNumber);
      else return json({ error: "Provide iban OR (account_number AND routing_number)" }, 400);

      const { data, error } = await query.maybeSingle();
      if (error || !data) return json({ error: "Account not found" }, 404);
      return json({
        success: true,
        account: {
          account_name: data.account_name,
          account_number: data.account_number,
          routing_number: data.routing_number,
          iban: data.iban,
          currency: data.currency,
          holder_username: (data as any).profiles.username,
        },
      });
    }

    // ---------- POST /transfer — deposit money into a checking account
    // body: { account_number, routing_number, amount, sender_name, description?, external_reference? }
    //   OR: { iban, amount, sender_name, description?, external_reference? }
    if (path === "transfer" && req.method === "POST") {
      const body = await req.json().catch(() => null);
      if (!body) return json({ error: "Invalid JSON body" }, 400);

      const amount = Number(body.amount);
      const senderName = String(body.sender_name || "").trim();
      const description = String(body.description || "External transfer").slice(0, 200);
      const externalRef = String(body.external_reference || "").slice(0, 100);
      const iban = body.iban ? String(body.iban).trim() : null;
      const accountNumber = body.account_number ? String(body.account_number).trim() : null;
      const routingNumber = body.routing_number ? String(body.routing_number).trim() : null;

      if (!amount || amount <= 0) return json({ error: "Invalid amount" }, 400);
      if (!senderName) return json({ error: "sender_name is required" }, 400);
      if (!iban && !(accountNumber && routingNumber))
        return json({ error: "Provide iban OR (account_number AND routing_number)" }, 400);

      let query = supabase
        .from("checking_accounts")
        .select("id, profile_id, account_name, is_active, profiles!inner(id, username, balance)")
        .eq("is_active", true);
      if (iban) query = query.eq("iban", iban);
      else query = query.eq("account_number", accountNumber!).eq("routing_number", routingNumber!);

      const { data: account, error: lookupErr } = await query.maybeSingle();
      if (lookupErr || !account) return json({ error: "Checking account not found or inactive" }, 404);

      const recipient = (account as any).profiles;
      const newBalance = Number(recipient.balance) + amount;

      const { error: balErr } = await supabase
        .from("profiles").update({ balance: newBalance }).eq("id", recipient.id);
      if (balErr) return json({ error: "Failed to credit balance" }, 500);

      const txId = `EX${Date.now().toString().slice(-8)}`;
      const senderLabel = externalRef
        ? `${senderName} • ${description} (Ref: ${externalRef})`
        : `${senderName} • ${description}`;
      await supabase.from("transactions").insert({
        profile_id: recipient.id,
        type: "received",
        amount,
        sender_username: senderLabel,
        recipient_username: recipient.username,
        transaction_id: txId,
        source: "external",
      });

      return json({
        success: true,
        transaction_id: txId,
        amount,
        currency: "USD",
        recipient: recipient.username,
        new_balance: newBalance,
        message: `Successfully deposited $${amount.toLocaleString()} to ${account.account_name}`,
      });
    }

    return json({ error: "Not found", path, hint: "Use GET /lookup or POST /transfer" }, 404);
  } catch (e: any) {
    console.error("bank-transfer error", e);
    return json({ error: e?.message || "Internal error" }, 500);
  }
});
