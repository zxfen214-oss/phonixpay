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

function adminClient() {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY || SUPABASE_ANON_KEY);
}

async function serverVerify(apiKey: string, reference: string) {
  const res = await fetch(`${API_BASE}/server-verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({ reference }),
  });
  const text = await res.text();
  let body: any;
  try {
    body = JSON.parse(text);
  } catch {
    body = { _raw: text };
  }
  return { status: res.status, body };
}

// Helper to create a test merchant + checkout + payment
async function createTestFixture(opts: {
  paymentStatus?: string;
  webhookSent?: boolean;
  completedAt?: string | null;
}) {
  const supabase = adminClient();
  const testApiKey = `ppay_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const testRef = `PAY-TEST${crypto.randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;
  const ts = Date.now();

  const { data: profile } = await supabase.from("profiles").insert({
    username: `test_svfy_${ts}`,
    password: "test123",
    club_name: "CC City",
    api_key: testApiKey,
    balance: 0,
  }).select("id").single();

  const { data: checkout } = await supabase.from("checkouts").insert({
    profile_id: profile!.id,
    product_name: "Test Product",
    price: 10,
    checkout_code: `TEST${ts}`,
    store_name: "Test Store",
  }).select("id").single();

  const { data: payment } = await supabase.from("api_payments").insert({
    checkout_id: checkout!.id,
    payment_reference: testRef,
    amount: 10,
    currency: "USD",
    status: opts.paymentStatus || "pending",
    webhook_sent: opts.webhookSent ?? false,
    completed_at: opts.completedAt ?? null,
  }).select("id").single();

  return {
    apiKey: testApiKey,
    ref: testRef,
    profileId: profile!.id,
    checkoutId: checkout!.id,
    paymentId: payment!.id,
    async cleanup() {
      await supabase.from("api_payments").delete().eq("id", payment!.id);
      await supabase.from("checkouts").delete().eq("id", checkout!.id);
      await supabase.from("profiles").delete().eq("id", profile!.id);
    },
  };
}

// ───── Test 1: Missing API key returns 401 ─────
Deno.test({
  name: "server-verify rejects request without API key",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const res = await fetch(`${API_BASE}/server-verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference: "PAY-FAKEFAKE1234" }),
    });
    const body = await res.text();
    assertEquals(res.status, 401);
  },
});

// ───── Test 2: Invalid API key returns 401 ─────
Deno.test({
  name: "server-verify rejects invalid API key",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const { status } = await serverVerify("ppay_invalid_key_xxx", "PAY-FAKEFAKE1234");
    assertEquals(status, 401);
  },
});

// ───── Test 3: Spoofed/non-existent reference returns 404 ─────
Deno.test({
  name: "server-verify returns 404 for spoofed reference",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fixture = await createTestFixture({ paymentStatus: "pending" });
    try {
      const { status, body } = await serverVerify(fixture.apiKey, "PAY-DOESNOTEXIST99");
      assertEquals(status, 404);
      assertExists(body.error);
    } finally {
      await fixture.cleanup();
    }
  },
});

// ───── Test 4: Invalid reference format is rejected ─────
Deno.test({
  name: "server-verify rejects malformed reference format",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fixture = await createTestFixture({ paymentStatus: "pending" });
    try {
      // SQL injection style — should be rejected (400 format check or 403/404)
      const { status: s1 } = await serverVerify(fixture.apiKey, "' OR 1=1 --");
      assertEquals(s1 >= 400 && s1 < 500, true, `SQL injection should be rejected, got ${s1}`);

      // No PAY- prefix — should be caught by format check (400)
      const { status: s2 } = await serverVerify(fixture.apiKey, "NOTAPAYREF");
      assertEquals(s2, 400, "Non-PAY- reference should be rejected by format validation");

      // Empty reference
      const { status: s3 } = await serverVerify(fixture.apiKey, "");
      assertEquals(s3, 400, "Empty reference should be rejected");
    } finally {
      await fixture.cleanup();
    }
  },
});

// ───── Test 5: Pending payment returns verified:false ─────
Deno.test({
  name: "server-verify returns verified:false for pending payment",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fixture = await createTestFixture({ paymentStatus: "pending", webhookSent: false });
    try {
      const { status, body } = await serverVerify(fixture.apiKey, fixture.ref);
      assertEquals(status, 200);
      assertEquals(body.verified, false);
      assertEquals(body.payment.status, "pending");
    } finally {
      await fixture.cleanup();
    }
  },
});

// ───── Test 6: Completed but webhook NOT sent → verified:false ─────
Deno.test({
  name: "server-verify returns verified:false when completed but webhook not sent",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fixture = await createTestFixture({
      paymentStatus: "completed",
      webhookSent: false,
      completedAt: new Date().toISOString(),
    });
    try {
      const { status, body } = await serverVerify(fixture.apiKey, fixture.ref);
      assertEquals(status, 200);
      assertEquals(body.verified, false, "Should NOT be verified without webhook delivery");
      assertEquals(body.payment.webhook_sent, false);
    } finally {
      await fixture.cleanup();
    }
  },
});

// ───── Test 7: Completed + webhook sent → verified:true + idempotent ─────
Deno.test({
  name: "server-verify returns verified:true only when completed AND webhook sent, is idempotent",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const fixture = await createTestFixture({
      paymentStatus: "completed",
      webhookSent: true,
      completedAt: new Date().toISOString(),
    });
    try {
      // First call — verified, not yet idempotent
      const { status, body } = await serverVerify(fixture.apiKey, fixture.ref);
      assertEquals(status, 200);
      assertEquals(body.verified, true);
      assertEquals(body.idempotent, false);

      // Second call — same result, now idempotent
      const { status: s2, body: b2 } = await serverVerify(fixture.apiKey, fixture.ref);
      assertEquals(s2, 200);
      assertEquals(b2.verified, true);
      assertEquals(b2.idempotent, true);
      assertExists(b2.payment.server_verified_at);
    } finally {
      await fixture.cleanup();
    }
  },
});
