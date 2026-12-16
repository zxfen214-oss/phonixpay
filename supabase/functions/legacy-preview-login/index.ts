import { createClient } from "npm:@supabase/supabase-js@2.89.0";

const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

Deno.serve(async (req) => {
  const respond = (status: number, data: object) => new Response(JSON.stringify(data), {
    status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
  const invalid = () => respond(401, { error: "Invalid username or password." });
  const unavailable = () => respond(503, { error: "Sign-in temporarily unavailable." });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed." });
  const gate = req.headers.get("x-phonix-preview-key") || "";
  if (!/^[0-9a-f]{64}$/.test(gate)) return respond(403, { error: "Preview access required." });
  try {
    const admin = createClient(url, service, opts);
    const permitted = await admin.rpc("migration_preview_gate", { p_gate: gate });
    if (permitted.error || permitted.data !== true) return respond(403, { error: "Preview access required." });
    const reader = req.body?.getReader();
    if (!reader) return invalid();
    const parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8192) { await reader.cancel(); return respond(413, { error: "Request too large." }); }
      parts.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof body?.username !== "string" || typeof body?.password !== "string") return invalid();
    const username = body.username.trim();
    const password = body.password;
    if (!username || username.length > 100 || !password || password.length > 1024) return invalid();
    const allowed = await admin.rpc("migration_login_allowed", { p_username: username });
    if (allowed.error) return unavailable();
    if (allowed.data !== true) return respond(429, { error: "Too many attempts. Try later." });
    const lookup = await admin.rpc("migration_preview_login_email", { p_username: username, p_gate: gate });
    if (lookup.error) return unavailable();
    const auth = createClient(url, anon, opts);
    let email = lookup.data as string | null;
    if (!email) {
      const candidate = await admin.rpc("migration_legacy_candidate", {
        p_username: username, p_password: password, p_gate: gate
      });
      if (candidate.error) return unavailable();
      if (!candidate.data?.profile_id || !candidate.data?.email) return invalid();
      const profileId = String(candidate.data.profile_id);
      email = String(candidate.data.email);
      if (!/^[0-9a-f]{32}@phonixpay\.invalid$/.test(email)) return unavailable();
      // Try an already-created identity first, for safe recovery after a partial provisioning.
      let attempt = await auth.auth.signInWithPassword({ email, password });
      if (!attempt.data?.session) {
        await admin.auth.admin.createUser({
          email, password, email_confirm: true, app_metadata: { phonix_preview_profile: profileId }
        });
        attempt = await auth.auth.signInWithPassword({ email, password });
      }
      if (attempt.error || !attempt.data.session || !attempt.data.user
          || attempt.data.user.app_metadata.phonix_preview_profile !== profileId) return unavailable();
      const linked = await admin.rpc("migration_preview_link", {
        p_profile_id: profileId, p_auth_id: attempt.data.user.id, p_gate: gate
      });
      if (linked.error || linked.data !== true) {
        await auth.auth.signOut();
        return unavailable();
      }
      return respond(200, { access_token: attempt.data.session.access_token, refresh_token: attempt.data.session.refresh_token });
    }
    const result = await auth.auth.signInWithPassword({ email, password });
    if (result.error || !result.data.session) return invalid();
    return respond(200, { access_token: result.data.session.access_token, refresh_token: result.data.session.refresh_token });
  } catch { return unavailable(); }
});
