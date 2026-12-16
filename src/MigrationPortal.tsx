import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import PhonixLogo from "@/components/PhonixLogo";

type Dashboard = {
  profile: { id: string; username: string; club_name: string; balance: string; preferred_currency: string; account_type: string };
  cards: { id: string; type: string; nickname: string | null; cardholder_name: string; last_four: string; balance: string; is_active: boolean; product_name: string | null; region: string | null }[];
  transactions: { id: string; type: string; amount: string; amount_crs: string | null; sender_username: string | null; recipient_username: string | null; transaction_id: string; created_at: string }[];
  checkouts: { id: string; product_name: string; store_name: string; price: string; currency: string; is_active: boolean }[];
  loans: { id: string; amount_crs: string; repaid_crs: string; status: string }[];
  holdings: { company_name: string; ticker: string; shares: number; avg_buy_price: string }[];
};

const inputClass = "w-full h-12 rounded-xl border border-border bg-background px-3";
const buttonClass = "w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50";
const panelClass = "rounded-2xl border border-border bg-card p-5 space-y-3";
const initialRecovery = /(?:^|[&#])type=(?:recovery|invite)(?:&|$)/.test(window.location.hash);

function amount(value: string) {
  // Preserve numeric precision; do not convert the stored ledger balance to JS Number.
  const [whole, fraction] = value.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? "." + fraction : "");
}

export default function MigrationPortal() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [mode, setMode] = useState<"login" | "reset" | "password">(initialRecovery ? "password" : "login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const current = useRef<Session | null>(null);

  useEffect(() => {
    localStorage.removeItem("phoenixpay_user");
    localStorage.removeItem("phoenixpay_logged_in");
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (current.current?.user.id !== next?.user.id) {
        setDashboard(null);
        setLoaded(false);
      }
      current.current = next;
      setSession(next);
      setReady(true);
      if (event === "PASSWORD_RECOVERY") setMode("password");
      if (event === "SIGNED_OUT") setMode("login");
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || mode === "password") return;
    let active = true;
    setLoaded(false);
    // Generated database types do not yet include migration-only RPCs.
    (async () => {
      try {
        const { data, error } = await (supabase as any).rpc("migration_my_dashboard");
        if (!active) return;
        setDashboard(error ? null : data as Dashboard | null);
        setNotice(error ? "Account data is temporarily unavailable." : "");
      } catch {
        if (active) { setDashboard(null); setNotice("Unable to load account data."); }
      } finally { if (active) setLoaded(true); }
    })();
    return () => { active = false; };
  }, [session, mode, reload]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + "/" });
        setNotice(error ? "Unable to request recovery. Please try again later." : "If this verified email is eligible, check your inbox for a recovery link.");
      } else if (mode === "password") {
        if (!session || password.length < 12) throw new Error("invalid");
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setMode("login");
        setNotice("Password updated.");
      } else {
        const { data, error } = await supabase.functions.invoke("username-login", { body: { username, password } });
        if (error || typeof data?.access_token !== "string" || typeof data?.refresh_token !== "string") throw new Error("invalid");
        const { error: sessionError } = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token });
        if (sessionError) throw sessionError;
      }
    } catch {
      setNotice(mode === "password" ? "Unable to update password. Use a new password of at least 12 characters and a valid recovery link." : "Unable to sign in. Check your credentials or contact support.");
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  async function logout() {
    setDashboard(null);
    setBusy(true);
    const { error } = await supabase.auth.signOut();
    setBusy(false);
    if (error) { setNotice("Sign-out failed. Please retry."); setReload(v => v + 1); }
    else { setNotice(""); setMode("login"); }
  }

  if (!ready) return <main className="p-8 text-center">Loading PhonixPay…</main>;

  if (!session || mode === "password") return (
    <main className="min-h-screen bg-background flex items-center justify-center p-5">
      <section className="w-full max-w-sm space-y-5">
        <PhonixLogo size="lg" className="mx-auto" />
        <h1 className="text-2xl font-bold text-center">PhonixPay account recovery preview</h1>
        <p className="text-sm text-muted-foreground text-center">Payments are disabled during the migration. Existing accounts require verified ownership before access is restored.</p>
        {mode === "password" && !session ? <p>Your recovery link is invalid or expired. Request a new link.</p> : (
          <form className={panelClass} onSubmit={submit}>
            {mode === "login" && <label className="block">Username<input className={inputClass} autoComplete="username" required maxLength={100} value={username} onChange={e => setUsername(e.target.value)} /></label>}
            {mode === "reset" && <label className="block">Verified email<input className={inputClass} type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>}
            {mode !== "reset" && <label className="block">{mode === "password" ? "New password" : "Password"}<input className={inputClass} type="password" autoComplete={mode === "password" ? "new-password" : "current-password"} minLength={mode === "password" ? 12 : 1} maxLength={1024} required value={password} onChange={e => setPassword(e.target.value)} /></label>}
            <button className={buttonClass} disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "reset" ? "Request recovery link" : "Set password"}</button>
          </form>
        )}
        {notice && <p role="status" className="text-sm text-center">{notice}</p>}
        <button className="text-primary w-full underline" onClick={() => { setNotice(""); setPassword(""); setMode(mode === "login" ? "reset" : "login"); }}>{mode === "login" ? "Forgot password?" : "Back to sign in"}</button>
        {session && <button className="w-full underline" onClick={logout} disabled={busy}>Sign out</button>}
      </section>
    </main>
  );

  return <main className="min-h-screen bg-background p-5 max-w-4xl mx-auto space-y-5">
    <header className="flex items-center justify-between gap-4"><PhonixLogo size="md" /><button onClick={logout} disabled={busy} className="underline">Sign out</button></header>
    <p className="rounded-xl border border-border p-3 text-sm">Private recovery preview · read-only · no payments or balance changes</p>
    {notice && <p role="status">{notice}</p>}
    {!loaded ? <p>Loading account…</p> : !dashboard ? <section className={panelClass}><h1 className="font-bold">Account access unavailable</h1><p>Contact the administrator to verify and link your existing profile. Your old account records are not replaced.</p></section> : <>
      <section className={panelClass}><h1 className="text-2xl font-bold">{dashboard.profile.username}</h1><p>{dashboard.profile.club_name} · {dashboard.profile.account_type}</p><p className="text-muted-foreground">Stored ledger balance (original units)</p><p className="text-3xl font-bold break-all">{amount(dashboard.profile.balance)}</p><p className="text-sm">Currency preference: {dashboard.profile.preferred_currency}. No currency conversion applied.</p></section>
      <section className={panelClass}><h2 className="text-xl font-bold">Virtual cards</h2>{dashboard.cards.length === 0 && <p>No cards.</p>}<div className="grid gap-3 sm:grid-cols-2">{dashboard.cards.map(c => <article key={c.id} className="rounded-2xl bg-slate-800 text-white p-5 space-y-3"><p className="font-bold">{c.product_name || c.nickname || c.type}</p><p>{c.region || dashboard.profile.club_name}</p><p>•••• {c.last_four}</p><p>{c.cardholder_name}</p><p>{amount(c.balance)} · original units</p><p>{c.is_active ? "Active in original records" : "Frozen"}</p></article>)}</div><p className="text-xs text-muted-foreground">Original artwork and card reissuance are pending.</p></section>
      <section className={panelClass}><h2 className="text-xl font-bold">Recent transactions (up to 100)</h2>{dashboard.transactions.length === 0 && <p>No transactions.</p>}{dashboard.transactions.map(t => <article key={t.id} className="border-b border-border py-2"><p className="font-medium">{t.type === "sent" ? "Sent to " + (t.recipient_username || "—") : "Received from " + (t.sender_username || "—")}</p><p>{amount(t.amount)} · original units {t.amount_crs !== null && " / " + amount(t.amount_crs) + " CRS"}</p><p className="text-xs text-muted-foreground break-all">{t.transaction_id} · {new Date(t.created_at).toLocaleString()}</p></article>)}</section>
      <section className={panelClass}><h2 className="text-xl font-bold">Merchant checkouts</h2>{dashboard.checkouts.length === 0 && <p>No checkouts.</p>}{dashboard.checkouts.map(c => <p key={c.id}>{c.product_name} · {amount(c.price)} {c.currency}</p>)}</section>
      <section className={panelClass}><h2 className="text-xl font-bold">Loans</h2>{dashboard.loans.length === 0 && <p>No loans.</p>}{dashboard.loans.map(l => <p key={l.id}>{amount(l.amount_crs)} CRS · repaid {amount(l.repaid_crs)} CRS · {l.status}</p>)}</section>
      <section className={panelClass}><h2 className="text-xl font-bold">Stock holdings</h2>{dashboard.holdings.length === 0 && <p>No holdings.</p>}{dashboard.holdings.map(h => <p key={h.ticker}>{h.company_name} ({h.ticker}) · {h.shares} shares</p>)}</section>
    </>}
    <button className={buttonClass} onClick={() => { setNotice(""); setReload(v => v + 1); }}>Refresh account</button>
  </main>;
}
