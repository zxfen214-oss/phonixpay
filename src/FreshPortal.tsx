import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import PhonixLogo from "@/components/PhonixLogo";
import AdminRestorePanel from "./AdminRestorePanel";

const regions = ["CC","ADB","IQ","QI","NEX","MLC","HUZ","SUS"];
const field = "w-full h-12 rounded-xl border border-border bg-background px-3";
const primary = "w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50";
type Account = { username:string; email:string; region:string; balance:string; role:"admin"|"user" };

export default function FreshPortal() {
  const [mode,setMode] = useState<"login"|"register">("login");
  const [session,setSession] = useState<Session|null>(null);
  const [ready,setReady] = useState(false);
  const [account,setAccount] = useState<Account|null>(null);
  const [loading,setLoading] = useState(true);
  const [reload,setReload] = useState(0);
  const [username,setUsername] = useState("");
  const [email,setEmail] = useState("");
  const [identifier,setIdentifier] = useState("");
  const [password,setPassword] = useState("");
  const [region,setRegion] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");

  useEffect(() => {
    localStorage.removeItem("phoenixpay_user");
    localStorage.removeItem("phoenixpay_logged_in");
    const {data} = supabase.auth.onAuthStateChange((_event,next) => {
      setSession(old => {
        if(old?.user.id!==next?.user.id) { setAccount(null); setLoading(true); }
        return next;
      });
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  },[]);
  useEffect(() => {
    if(!session) return;
    let active=true;
    setLoading(true);
    (async()=>{
      try {
        const result=await (supabase as any).rpc("phonix_my_account");
        if(!active) return;
        if(result.error) throw result.error;
        setAccount(result.data??null);
        if(!result.data) {
          const m=session.user.user_metadata;
          setUsername(typeof m?.phonix_username==="string"?m.phonix_username:"");
          setRegion(regions.includes(m?.phonix_region)?m.phonix_region:"");
        }
      } catch { if(active) setNotice("Could not load your account. Please retry."); }
      finally { if(active) setLoading(false); }
    })();
    return ()=>{active=false;};
  },[session?.user.id,reload]);

  async function finishProfile(e:React.FormEvent) {
    e.preventDefault(); if(busy||!session) return; setBusy(true); setNotice("");
    try {
      const result=await (supabase as any).rpc("phonix_register_profile",{p_username:username.trim(),p_region:region});
      if(result.error || result.data!==true) throw new Error();
      setReload(x=>x+1);
    } catch {setNotice("Choose a valid, available username and region.");}
    finally {setBusy(false);}
  }
  async function submit(e:React.FormEvent) {
    e.preventDefault(); if(busy) return; setBusy(true); setNotice("");
    try {
      if(mode==="register") {
        if(!/^[A-Za-z0-9_.-]{3,32}$/.test(username.trim())||!regions.includes(region)||password.length<8) throw new Error("invalid");
        const {data,error}=await supabase.auth.signUp({
          email:email.trim(),password,options:{data:{phonix_username:username.trim(),phonix_region:region}}
        });
        if(error) throw error;
        if(!data.session) {setNotice("Account created, but the project's email confirmation setting is still enabled. Ask the administrator to configure immediate registration before signing in.");return;}
        const result=await (supabase as any).rpc("phonix_register_profile",{p_username:username.trim(),p_region:region});
        if(result.error||result.data!==true) setNotice("Your sign-in is created. Select an available username to finish setup.");
        setReload(x=>x+1);
      } else if(identifier.includes("@")) {
        const {error}=await supabase.auth.signInWithPassword({email:identifier.trim(),password});
        if(error) throw error;
      } else {
        const {data,error}=await supabase.functions.invoke("username-login",{body:{username:identifier.trim(),password}});
        if(error||!data?.access_token||!data?.refresh_token) throw new Error();
        const result=await supabase.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
        if(result.error) throw result.error;
      }
    } catch {setNotice(mode==="register"?"Registration failed. Check the email, password, or account availability.":"Invalid login or sign-in temporarily unavailable.");}
    finally {setPassword("");setBusy(false);}
  }
  async function logout(){setAccount(null);setNotice("");const {error}=await supabase.auth.signOut();if(error){setNotice("Could not sign out.");setReload(x=>x+1);}}
  const regionField=<label className="block space-y-1">Region<select className={field} value={region} onChange={e=>setRegion(e.target.value)} required><option value="">Select your region</option>{regions.map(r=><option key={r}>{r}</option>)}</select></label>;
  const usernameField=<label className="block space-y-1">Username<input className={field} value={username} onChange={e=>setUsername(e.target.value)} pattern="[A-Za-z0-9_.-]{3,32}" minLength={3} maxLength={32} autoComplete="username" required /></label>;
  if(!ready)return <main className="p-8 text-center">Loading PhonixPay…</main>;
  return <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-5"><section className="w-full max-w-md space-y-5">
    <PhonixLogo size="lg" className="mx-auto"/>
    <div className="text-center"><h1 className="text-3xl font-bold">PhonixPay</h1><p className="text-muted-foreground">A fresh start for the CON community</p></div>
    {session ? loading ? <p>Loading account…</p> : account ? <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <div className="flex justify-between"><h2 className="text-xl font-bold">{account.username}</h2><span className="text-sm">{account.role==="admin"?"Administrator":"Member"}</span></div>
      <p className="text-sm text-muted-foreground">{account.region} · {account.email}</p><p className="text-muted-foreground">Balance (CRS)</p><p className="text-4xl font-bold">{account.balance}</p>
      <p className="text-sm">New account. Payments, cards and other financial features are not yet enabled in this fresh release.</p>
      <button onClick={()=>setReload(x=>x+1)} className={primary}>Refresh account</button>
    {account.role==="admin" && <AdminRestorePanel onRestored={()=>setReload(x=>x+1)}/>}
    </div> : <form onSubmit={finishProfile} className="rounded-2xl border p-5 space-y-4"><h2 className="font-bold">Complete account setup</h2>{usernameField}{regionField}<button className={primary} disabled={busy}>Create profile</button></form>
    : <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5 space-y-4">
      <h2 className="text-xl font-bold">{mode==="register"?"Create an account":"Sign in"}</h2>
      {mode==="register"?<><label className="block space-y-1">Email<input type="email" className={field} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required /></label>{usernameField}{regionField}</>:<label className="block space-y-1">Username or email<input className={field} value={identifier} onChange={e=>setIdentifier(e.target.value)} autoComplete="username" required /></label>}
      <label className="block space-y-1">Password<input type="password" className={field} value={password} onChange={e=>setPassword(e.target.value)} minLength={mode==="register"?8:1} maxLength={72} autoComplete={mode==="register"?"new-password":"current-password"} required /></label>
      <button className={primary} disabled={busy}>{busy?"Working…":mode==="register"?"Register":"Sign in"}</button>
      <button type="button" onClick={()=>{setMode(mode==="login"?"register":"login");setNotice("");setPassword("");}} className="w-full underline text-primary">{mode==="login"?"New here? Register":"Already registered? Sign in"}</button>
    </form>}
    {notice&&<p role="status" className="text-sm text-center">{notice}</p>}
    {session&&<button className="w-full underline" onClick={logout}>Sign out</button>}
    <p className="text-xs text-muted-foreground text-center">Fictional currency platform. CRS is the only active currency. New registrations start with a zero balance.</p>
  </section></main>;
}
