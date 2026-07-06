// PhonixPay Connect - external site integration API
// Lets other websites connect a user's PhonixPay account (OAuth-style),
// then charge / credit balance and read basic account info via a scoped token.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-connection-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(supabaseUrl, serviceKey);
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/phonix-connect\/?/, "");

  try {
    // ---------- Load connection from token ----------
    const token = req.headers.get("x-connection-token");
    const loadConnection = async () => {
      if (!token) return null;
      const { data } = await supabase
        .from("connections")
        .select("*, profiles!inner(id, username, balance)")
        .eq("connection_token", token)
        .is("revoked_at", null)
        .maybeSingle();
      return data as any;
    };

    // ---------- GET /me : return user info ----------
    if (path === "me" && req.method === "GET") {
      const conn = await loadConnection();
      if (!conn) return json({ error: "Invalid or revoked connection token" }, 401);
      await supabase.from("connections").update({ last_used_at: new Date().toISOString() }).eq("id", conn.id);
      return json({
        success: true,
        user: {
          username: conn.profiles.username,
          balance: Number(conn.profiles.balance),
        },
        app_name: conn.app_name,
        scopes: conn.scopes,
      });
    }

    // ---------- POST /charge : merchant charges connected user ----------
    // body: { amount, description?, merchant_username }
    if (path === "charge" && req.method === "POST") {
      const conn = await loadConnection();
      if (!conn) return json({ error: "Invalid connection token" }, 401);
      if (!conn.scopes.includes("charge")) return json({ error: "Missing scope: charge" }, 403);

      const body = await req.json().catch(() => null);
      const amount = Number(body?.amount);
      const merchantUsername = String(body?.merchant_username || "").trim();
      const description = String(body?.description || conn.app_name).slice(0, 200);
      if (!amount || amount <= 0) return json({ error: "Invalid amount" }, 400);
      if (!merchantUsername) return json({ error: "Missing merchant_username" }, 400);

      const { data: merchant } = await supabase
        .from("profiles").select("id, username, balance").eq("username", merchantUsername).maybeSingle();
      if (!merchant) return json({ error: "Merchant account not found" }, 404);

      const payer = conn.profiles;
      if (Number(payer.balance) < amount) return json({ error: "Insufficient balance" }, 400);

      await supabase.from("profiles").update({ balance: Number(payer.balance) - amount }).eq("id", payer.id);
      await supabase.from("profiles").update({ balance: Number(merchant.balance) + amount }).eq("id", merchant.id);

      const txId = `CX${Date.now().toString().slice(-8)}`;
      await supabase.from("transactions").insert([
        { profile_id: payer.id, type: "sent", amount, recipient_username: `${conn.app_name}: ${description}`, sender_username: payer.username, transaction_id: txId },
        { profile_id: merchant.id, type: "received", amount, sender_username: payer.username, recipient_username: merchant.username, transaction_id: txId },
      ]);
      await supabase.from("connections").update({ last_used_at: new Date().toISOString() }).eq("id", conn.id);
      return json({ success: true, transaction_id: txId, new_balance: Number(payer.balance) - amount });
    }

    // ---------- POST /credit : merchant pays the connected user (sale/payout) ----------
    // body: { amount, description?, merchant_username }
    if (path === "credit" && req.method === "POST") {
      const conn = await loadConnection();
      if (!conn) return json({ error: "Invalid connection token" }, 401);
      if (!conn.scopes.includes("credit")) return json({ error: "Missing scope: credit" }, 403);

      const body = await req.json().catch(() => null);
      const amount = Number(body?.amount);
      const merchantUsername = String(body?.merchant_username || "").trim();
      const description = String(body?.description || conn.app_name).slice(0, 200);
      if (!amount || amount <= 0) return json({ error: "Invalid amount" }, 400);
      if (!merchantUsername) return json({ error: "Missing merchant_username" }, 400);

      const { data: merchant } = await supabase
        .from("profiles").select("id, username, balance").eq("username", merchantUsername).maybeSingle();
      if (!merchant) return json({ error: "Merchant account not found" }, 404);
      if (Number(merchant.balance) < amount) return json({ error: "Merchant has insufficient balance" }, 400);

      const recipient = conn.profiles;
      await supabase.from("profiles").update({ balance: Number(merchant.balance) - amount }).eq("id", merchant.id);
      await supabase.from("profiles").update({ balance: Number(recipient.balance) + amount }).eq("id", recipient.id);

      const txId = `CX${Date.now().toString().slice(-8)}`;
      await supabase.from("transactions").insert([
        { profile_id: merchant.id, type: "sent", amount, recipient_username: recipient.username, sender_username: merchant.username, transaction_id: txId },
        { profile_id: recipient.id, type: "received", amount, sender_username: `${conn.app_name}: ${description}`, recipient_username: recipient.username, transaction_id: txId },
      ]);
      await supabase.from("connections").update({ last_used_at: new Date().toISOString() }).eq("id", conn.id);
      return json({ success: true, transaction_id: txId, new_balance: Number(recipient.balance) + amount });
    }

    // ---------- POST /revoke : called by external site or user ----------
    if (path === "revoke" && req.method === "POST") {
      const conn = await loadConnection();
      if (!conn) return json({ error: "Invalid token" }, 401);
      await supabase.from("connections").update({ revoked_at: new Date().toISOString() }).eq("id", conn.id);
      return json({ success: true });
    }

    return json({ error: "Not found", path }, 404);
  } catch (e: any) {
    console.error("phonix-connect error", e);
    return json({ error: e?.message || "Internal error" }, 500);
  }
});
