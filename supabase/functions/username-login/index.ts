import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
// Exact, verified Vercel recovery-preview origins only. No wildcard subdomains.
// CORS is a browser control, not authentication; the DB-backed throttle remains mandatory.
const allowedOrigins = new Set([
  "https://phonixpay-git-recovery-preview-zxfen214-oss-projects.vercel.app",
  "https://phonixpay-8qcyriejy-zxfen214-oss-projects.vercel.app",
  ...(Deno.env.get("PHONIX_WEB_ORIGINS") || "").split(",").map(x => x.trim()).filter(Boolean),
]);
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins.has(origin)) return new Response(null, { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Vary": "Origin",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const respond = (status: number, data: object) => new Response(JSON.stringify(data), { status, headers });
  const invalid = () => respond(401, { error: "Unable to sign in. Verify your credentials or contact support." });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });
  try {
    const declaredLength = Number(req.headers.get("content-length") || "0");
    if (declaredLength > 8192) return respond(413, { error: "Request too large" });
    const reader = req.body?.getReader();
    if (!reader) return invalid();
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) { await reader.cancel(); return respond(413, { error: "Request too large" }); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body.username !== "string" || typeof body.password !== "string") return invalid();
    const username = body.username.trim();
    const password = body.password;
    if (!username || username.length > 100 || !password || password.length > 1024) return invalid();
    const admin = createClient(url, serviceKey, opts);
    const allowed = await admin.rpc("migration_login_allowed", { p_username: username });
    if (allowed.error) return respond(503, { error: "Sign-in is temporarily unavailable." });
    if (allowed.data !== true) return respond(429, { error: "Too many attempts. Try again later." });
    const lookup = await admin.rpc("migration_login_email", { p_username: username });
    if (lookup.error) return respond(503, { error: "Sign-in is temporarily unavailable." });
    // Do not expose the resolved email or create sessions for unlinked profiles.
    const email = typeof lookup.data === "string" && lookup.data ? lookup.data : "not-linked@invalid.example";
    const auth = createClient(url, anonKey, opts);
    const { data, error } = await auth.auth.signInWithPassword({ email, password });
    if (error || !lookup.data || !data.session) return invalid();
    return respond(200, { access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  } catch {
    return respond(400, { error: "Unable to process sign-in." });
  }
});
