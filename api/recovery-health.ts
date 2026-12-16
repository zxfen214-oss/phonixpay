// Read-only deployment probe. No user records, service credentials or sessions are returned.
// This endpoint is disabled on production deployments.
export default async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.VERCEL_ENV !== "preview" || req.method !== "GET") {
    return res.status(404).json({ status: "unavailable" });
  }
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (url !== "https://fmodxlwlybwqnptaizkg.supabase.co" || !key) {
    return res.status(503).json({ status: "configuration_missing" });
  }
  const origin = "https://phonixpay-git-recovery-preview-zxfen214-oss-projects.vercel.app";
  async function probe(path: string, init: RequestInit) {
    try {
      const response = await fetch(url + path, { ...init, signal: AbortSignal.timeout(5000), redirect: "error" });
      let code: string | null = null;
      try {
        const body = await response.json();
        if (typeof body?.code === "string" && /^[A-Z0-9_]{1,40}$/.test(body.code)) code = body.code;
      } catch {}
      return { http: response.status, code, originAllowed: response.headers.get("access-control-allow-origin") === origin };
    } catch { return { http: 0, code: null, originAllowed: false }; }
  }
  const headers = { apikey: key, "Content-Type": "application/json" };
  const [table, rpc, cors, invalidLogin, authSettings, unknownLogin] = await Promise.all([
    probe("/rest/v1/profiles?select=id&limit=0", { headers }),
    probe("/rest/v1/rpc/migration_my_dashboard", { method: "POST", headers, body: "{}" }),
    probe("/functions/v1/username-login", { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "apikey,content-type" } }),
    probe("/functions/v1/username-login", { method: "POST", headers: { ...headers, Origin: origin }, body: "{}" }),
    (async () => {
      try {
        const response = await fetch(url + "/auth/v1/settings", { headers, signal: AbortSignal.timeout(5000), redirect: "error" });
        const body = await response.json();
        return { http: response.status, signupDisabled: typeof body?.disable_signup === "boolean" ? body.disable_signup : null, emailEnabled: typeof body?.external?.email === "boolean" ? body.external.email : null };
      } catch { return { http: 0, signupDisabled: null, emailEnabled: null }; }
    })(),
    probe("/functions/v1/username-login", { method: "POST", headers: { ...headers, Origin: origin }, body: JSON.stringify({ username: "migration-fixture-nonexistent-20261216", password: "SyntheticInvalidCredentialOnly2026!" }) }),
  ]);
  return res.status(200).json({ mode: "preview", table, rpc, cors, invalidLogin, authSettings, unknownLogin, note: "No authenticated-user test was performed." });
}
