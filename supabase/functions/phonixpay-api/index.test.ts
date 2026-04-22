import "https://deno.land/std@0.224.0/dotenv/load.ts";
import {
  assertEquals,
  assertExists,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("VITE_SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("VITE_SUPABASE_PUBLISHABLE_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const API_BASE = `${SUPABASE_URL}/functions/v1/phonixpay-api`;

// Helper: create a service-role supabase client for test setup/teardown
function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY || SUPABASE_ANON_KEY);
}

// Helper: call server-verify
async function serverVerify(apiKey: string, reference: string) {
  const res = await fetch(`${API_BASE}/server-verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({ reference }),
  });
  const body = await res.json();
  return { status: res.status, body };
}

// ───── Test 1: Missing API key returns 401 ─────
Deno.test("server-verify rejects request without API key", async () => {
  const res = await fetch(`${API_BASE}/server-verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reference: "PAY-FAKEFAKE1234" }),
  });
  const body = await res.json();
  assertEquals(res.status, 401);
  assertExists(body.error);
  await res.body?.cancel().catch(() => {});
});

// ───── Test 2: Invalid API key returns 401 ─────
Deno.test("server-verify rejects invalid API key", async () => {
  const { status, body } = await serverVerify(
    "ppay_invalid_key_does_not_exist",
    "PAY-FAKEFAKE1234"
  );
  assertEquals(status, 401);
  assertExists(body.error);
});

// ───── Test 3: Spoofed/non-existent reference returns 404 ─────
Deno.test("server-verify returns 404 for spoofed reference", async () => {
  // We need a real API key for this test. Create a temp merchant profile.
  const supabase = adminClient();
  const testApiKey = `ppay_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const { data: profile } = await supabase.from("profiles").insert({
    username: `test_svfy_${Date.now()}`,
    password: "test123",
    club_name: "CC City",
    api_key: testApiKey,
    balance: 0,
  }).select("id").single();

  try {
    const { status, body } = await serverVerify(testApiKey, "PAY-DOESNOTEXIST99");
    assertEquals(status, 404);
    assertExists(body.error);
  } finally {
    // Cleanup
    if (profile) {
      await supabase.from("profiles").delete().eq("id", profile.id);
    }
  }
});

// ───── Test 4: Invalid reference format is rejected ─────
Deno.test("server-verify rejects malformed reference format", async () => {
  const supabase = adminClient();
  const testApiKey = `ppay_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const { data: profile } = await supabase.from("profiles").insert({
    username: `test_svfy_fmt_${Date.now()}`,
    password: "test123",
    club_name: "CC City",
    api_key: testApiKey,
    balance: 0,
  }).select("id").single();

  try {
    // Try SQL injection style reference
    const { status: s1, body: b1 } = await serverVerify(testApiKey, "' OR 1=1 --");
    assertEquals(s1, 400);
    assertExists(b1.error);

    // Try reference without PAY- prefix
    const { status: s2, body: b2 } = await serverVerify(testApiKey, "NOTAPAYREF");
    assertEquals(s2, 400);
    assertExists(b2.error);
  } finally {
    if (profile) {
      await supabase.from("profiles").delete().eq("id", profile.id);
    }
  }
});

// ───── Test 5: Pending payment (no webhook) returns verified:false ─────
Deno.test("server-verify returns verified:false for pending payment without webhook", async () => {
  const supabase = adminClient();
  const testApiKey = `ppay_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const testRef = `PAY-TEST${Date.now().toString().slice(-8)}`;

  // Create merchant
  const { data: profile } = await supabase.from("profiles").insert({
    username: `test_svfy_pend_${Date.now()}`,
    password: "test123",
    club_name: "CC City",
    api_key: testApiKey,
    balance: 0,
  }).select("id").single();

  // Create checkout
  const { data: checkout } = await supabase.from("checkouts").insert({
    profile_id: profile!.id,
    product_name: "Test Product",
    price: 10,
    checkout_code: `TEST${Date.now()}`,
    store_name: "Test Store",
  }).select("id").single();

  // Create pending payment
  const { data: payment } = await supabase.from("api_payments").insert({
    checkout_id: checkout!.id,
    payment_reference: testRef,
    amount: 10,
    currency: "USD",
    status: "pending",
    webhook_sent: false,
  }).select("id").single();

  try {
    const { status, body } = await serverVerify(testApiKey, testRef);
    assertEquals(status, 200);
    assertEquals(body.verified, false);
    assertEquals(body.payment.status, "pending");
  } finally {
    if (payment) await supabase.from("api_payments").delete().eq("id", payment.id);
    if (checkout) await supabase.from("checkouts").delete().eq("id", checkout.id);
    if (profile) await supabase.from("profiles").delete().eq("id", profile.id);
  }
});

// ───── Test 6: Completed but webhook NOT sent returns verified:false ─────
Deno.test("server-verify returns verified:false when completed but webhook not sent", async () => {
  const supabase = adminClient();
  const testApiKey = `ppay_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const testRef = `PAY-TEST${Date.now().toString().slice(-8)}`;

  const { data: profile } = await supabase.from("profiles").insert({
    username: `test_svfy_nowh_${Date.now()}`,
    password: "test123",
    club_name: "CC City",
    api_key: testApiKey,
    balance: 0,
  }).select("id").single();

  const { data: checkout } = await supabase.from("checkouts").insert({
    profile_id: profile!.id,
    product_name: "Test Product",
    price: 10,
    checkout_code: `TEST${Date.now()}`,
    store_name: "Test Store",
  }).select("id").single();

  // Payment is completed but webhook_sent = false (e.g. webhook delivery failed)
  const { data: payment } = await supabase.from("api_payments").insert({
    checkout_id: checkout!.id,
    payment_reference: testRef,
    amount: 10,
    currency: "USD",
    status: "completed",
    completed_at: new Date().toISOString(),
    webhook_sent: false,
  }).select("id").single();

  try {
    const { status, body } = await serverVerify(testApiKey, testRef);
    assertEquals(status, 200);
    // KEY: Even though status=completed, verified must be false without webhook
    assertEquals(body.verified, false);
    assertEquals(body.payment.webhook_sent, false);
  } finally {
    if (payment) await supabase.from("api_payments").delete().eq("id", payment.id);
    if (checkout) await supabase.from("checkouts").delete().eq("id", checkout.id);
    if (profile) await supabase.from("profiles").delete().eq("id", profile.id);
  }
});

// ───── Test 7: Completed + webhook sent returns verified:true ─────
Deno.test("server-verify returns verified:true only when completed AND webhook sent", async () => {
  const supabase = adminClient();
  const testApiKey = `ppay_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const testRef = `PAY-TEST${Date.now().toString().slice(-8)}`;

  const { data: profile } = await supabase.from("profiles").insert({
    username: `test_svfy_full_${Date.now()}`,
    password: "test123",
    club_name: "CC City",
    api_key: testApiKey,
    balance: 0,
  }).select("id").single();

  const { data: checkout } = await supabase.from("checkouts").insert({
    profile_id: profile!.id,
    product_name: "Test Product",
    price: 10,
    checkout_code: `TEST${Date.now()}`,
    store_name: "Test Store",
  }).select("id").single();

  const { data: payment } = await supabase.from("api_payments").insert({
    checkout_id: checkout!.id,
    payment_reference: testRef,
    amount: 10,
    currency: "USD",
    status: "completed",
    completed_at: new Date().toISOString(),
    webhook_sent: true,
  }).select("id").single();

  try {
    // First call — should verify and stamp server_verified_at
    const { status, body } = await serverVerify(testApiKey, testRef);
    assertEquals(status, 200);
    assertEquals(body.verified, true);
    assertEquals(body.idempotent, false);

    // Second call — idempotent, same result
    const { status: s2, body: b2 } = await serverVerify(testApiKey, testRef);
    assertEquals(s2, 200);
    assertEquals(b2.verified, true);
    assertEquals(b2.idempotent, true);
    assertExists(b2.payment.server_verified_at);
  } finally {
    if (payment) await supabase.from("api_payments").delete().eq("id", payment.id);
    if (checkout) await supabase.from("checkouts").delete().eq("id", checkout.id);
    if (profile) await supabase.from("profiles").delete().eq("id", profile.id);
  }
});
