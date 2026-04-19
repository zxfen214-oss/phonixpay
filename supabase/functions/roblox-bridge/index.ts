// Roblox <-> PhonixPay bridge
// Auth: every request from Roblox must include header `x-roblox-key: <ROBLOX_API_KEY>`
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-roblox-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const ROBLOX_API_KEY = Deno.env.get("ROBLOX_API_KEY")!;

function makeTxnId() {
  return "TX-" + crypto.randomUUID().slice(0, 8).toUpperCase();
}

async function findProfileByRoblox(robloxUserId: number) {
  const { data } = await supabase
    .from("profiles")
    .select("id, username, balance, roblox_user_id, roblox_username")
    .eq("roblox_user_id", robloxUserId)
    .maybeSingle();
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Auth (skip for /link which needs to be callable from game with key too — still required)
  const key = req.headers.get("x-roblox-key");
  if (!key || key !== ROBLOX_API_KEY) {
    return json({ error: "Unauthorized" }, 401);
  }

  const url = new URL(req.url);
  const path = url.pathname.split("/").pop() || "";

  try {
    // POST /link  body: { code, robloxUserId, robloxUsername }
    if (path === "link" && req.method === "POST") {
      const { code, robloxUserId, robloxUsername } = await req.json();
      if (!code || !robloxUserId) return json({ error: "Missing code or robloxUserId" }, 400);

      const { data: link } = await supabase
        .from("roblox_link_requests")
        .select("*")
        .eq("code", String(code).toUpperCase())
        .eq("claimed", false)
        .maybeSingle();

      if (!link) return json({ error: "Invalid or already claimed code" }, 404);
      if (new Date(link.expires_at) < new Date()) {
        return json({ error: "Code expired" }, 410);
      }

      // Update profile with roblox info
      const { error: upErr } = await supabase
        .from("profiles")
        .update({
          roblox_user_id: Number(robloxUserId),
          roblox_username: robloxUsername || null,
        })
        .eq("id", link.profile_id);
      if (upErr) return json({ error: upErr.message }, 500);

      await supabase
        .from("roblox_link_requests")
        .update({
          claimed: true,
          claimed_roblox_user_id: Number(robloxUserId),
          claimed_roblox_username: robloxUsername || null,
        })
        .eq("id", link.id);

      const { data: profile } = await supabase
        .from("profiles")
        .select("id, username, balance, club_name")
        .eq("id", link.profile_id)
        .single();

      return json({ success: true, profile });
    }

    // GET /balance?robloxUserId=123
    if (path === "balance" && req.method === "GET") {
      const robloxUserId = Number(url.searchParams.get("robloxUserId"));
      if (!robloxUserId) return json({ error: "Missing robloxUserId" }, 400);
      const profile = await findProfileByRoblox(robloxUserId);
      if (!profile) return json({ error: "Account not linked" }, 404);
      return json({
        success: true,
        balance: Number(profile.balance),
        username: profile.username,
      });
    }

    // POST /credit  body: { robloxUserId, amount, note? }
    if (path === "credit" && req.method === "POST") {
      const { robloxUserId, amount, note } = await req.json();
      if (!robloxUserId || !amount || amount <= 0) {
        return json({ error: "Invalid robloxUserId or amount" }, 400);
      }
      const profile = await findProfileByRoblox(Number(robloxUserId));
      if (!profile) return json({ error: "Account not linked" }, 404);

      const newBal = Number(profile.balance) + Number(amount);
      const { error: balErr } = await supabase
        .from("profiles")
        .update({ balance: newBal })
        .eq("id", profile.id);
      if (balErr) return json({ error: balErr.message }, 500);

      await supabase.from("transactions").insert({
        profile_id: profile.id,
        type: "received",
        amount: Number(amount),
        sender_username: note || "Roblox Game",
        recipient_username: profile.username,
        transaction_id: makeTxnId(),
        source: "roblox",
      });
      return json({ success: true, balance: newBal });
    }

    // POST /debit  body: { robloxUserId, amount, note? }
    if (path === "debit" && req.method === "POST") {
      const { robloxUserId, amount, note } = await req.json();
      if (!robloxUserId || !amount || amount <= 0) {
        return json({ error: "Invalid robloxUserId or amount" }, 400);
      }
      const profile = await findProfileByRoblox(Number(robloxUserId));
      if (!profile) return json({ error: "Account not linked" }, 404);

      if (Number(profile.balance) < Number(amount)) {
        return json({ error: "Insufficient balance" }, 402);
      }

      const newBal = Number(profile.balance) - Number(amount);
      const { error: balErr } = await supabase
        .from("profiles")
        .update({ balance: newBal })
        .eq("id", profile.id);
      if (balErr) return json({ error: balErr.message }, 500);

      await supabase.from("transactions").insert({
        profile_id: profile.id,
        type: "sent",
        amount: Number(amount),
        sender_username: profile.username,
        recipient_username: note || "Roblox Game",
        transaction_id: makeTxnId(),
        source: "roblox",
      });
      return json({ success: true, balance: newBal });
    }

    // POST /transfer  body: { fromRobloxId, toRobloxId, amount }
    if (path === "transfer" && req.method === "POST") {
      const { fromRobloxId, toRobloxId, amount } = await req.json();
      if (!fromRobloxId || !toRobloxId || !amount || amount <= 0) {
        return json({ error: "Invalid params" }, 400);
      }
      const sender = await findProfileByRoblox(Number(fromRobloxId));
      const recipient = await findProfileByRoblox(Number(toRobloxId));
      if (!sender) return json({ error: "Sender not linked" }, 404);
      if (!recipient) return json({ error: "Recipient not linked" }, 404);
      if (Number(sender.balance) < Number(amount)) {
        return json({ error: "Insufficient balance" }, 402);
      }

      const txId = makeTxnId();
      await supabase
        .from("profiles")
        .update({ balance: Number(sender.balance) - Number(amount) })
        .eq("id", sender.id);
      await supabase
        .from("profiles")
        .update({ balance: Number(recipient.balance) + Number(amount) })
        .eq("id", recipient.id);

      await supabase.from("transactions").insert([
        {
          profile_id: sender.id,
          type: "sent",
          amount: Number(amount),
          sender_username: sender.username,
          recipient_username: recipient.username,
          transaction_id: txId,
          source: "roblox",
        },
        {
          profile_id: recipient.id,
          type: "received",
          amount: Number(amount),
          sender_username: sender.username,
          recipient_username: recipient.username,
          transaction_id: txId,
          source: "roblox",
        },
      ]);

      return json({ success: true, transaction_id: txId });
    }

    return json({ error: "Unknown endpoint" }, 404);
  } catch (e) {
    console.error("roblox-bridge error", e);
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
