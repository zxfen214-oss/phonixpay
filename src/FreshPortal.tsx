import { useEffect, useState, useRef } from "react";
import { BrowserRouter, Link, useLocation, useNavigate } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { HapticButton } from "@/components/HapticButton";
import { TrendingUp, Eye, EyeOff, ArrowUpRight, ArrowDownLeft } from "lucide-react";
import SplashScreen from "@/components/SplashScreen";
import FreshAppLayout from "@/components/FreshAppLayout";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import PhonixLogo from "@/components/PhonixLogo";
import AdminRestorePanel from "./AdminRestorePanel";
import OriginalTransfer from "./pages/OriginalTransfer";
import OriginalReceive from "./pages/OriginalReceive";
import OriginalStockMarket from "./pages/OriginalStockMarket";
import OriginalCards from "./pages/OriginalCards";
import OriginalLoans from "./pages/OriginalLoans";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";

const regions = ["CC","ADB","IQ","QI","NEX","MLC","HUZ","SUS"];
const field = "w-full h-12 rounded-xl border border-border bg-background px-3";
const primary = "w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50";
type Activity = { credits_crs:string; debits_crs:string; items:{id:string;kind:string;delta_crs:string;balance_crs:string;created_at:string}[] };
type Account = { username:string; email:string; region:string; balance:string; role:"admin"|"user" };

const featureNames:Record<string,string>={"/transfer":"Send Money","/virtual-cards":"Cards","/bills":"Bills","/loans":"Loans","/stocks":"Stocks","/admin":"Admin","/exchange":"Unavailable"};
function formatBalance(n:string){const [a,b]=n.split(".");return a.replace(/\B(?=(\d{3})+(?!\d))/g,",")+(b?"."+b:"");}
export default function FreshPortal(){return <TooltipProvider><Sonner/><BrowserRouter><SplashScreen><Portal/></SplashScreen></BrowserRouter></TooltipProvider>;}
function Portal(){
  const navigate=useNavigate();const location=useLocation();
  const mode=location.pathname==="/register"?"register":"login";
  const [hideBalance,setHideBalance]=useState(true);
  const lastUser=useRef<string|undefined>();
  async function copyUsername(){if(!account)return;try{await navigator.clipboard.writeText("@"+account.username);setNotice("Username copied");}catch{setNotice("Could not copy username.");}}
  const [session,setSession] = useState<Session|null>(null);
  const [ready,setReady] = useState(false);
  const [account,setAccount] = useState<Account|null>(null);
  const [activity,setActivity] = useState<Activity|null>(null);
  const [syncError,setSyncError] = useState(false);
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
      if(lastUser.current!==next?.user.id){setAccount(null);setActivity(null);setSyncError(false);setLoading(true);lastUser.current=next?.user.id;}
      setSession(next);
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  },[]);
  useEffect(() => {
    if(!session) return;
    let active=true, inFlight=false;
    async function refresh() {
      if(!active||inFlight)return;
      inFlight=true;
      try {
        const [result,history]=await Promise.all([
          (supabase as any).rpc("phonix_my_account"),
          (supabase as any).rpc("phonix_my_activity")
        ]);
        if(!active)return;
        if(result.error)throw result.error;
        setAccount(result.data??null);
        setActivity(history.error?null:history.data??null);
        setSyncError(false);
        if(!result.data) {
          const m=session!.user.user_metadata;
          setUsername(typeof m?.phonix_username==="string"?m.phonix_username:"");
          setRegion(regions.includes(m?.phonix_region)?m.phonix_region:"");
        }
      } catch { if(active)setSyncError(true); }
      finally {inFlight=false;if(active)setLoading(false);}
    }
    void refresh();
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void refresh();},10000);
    const onVisible=()=>{if(document.visibilityState==="visible")void refresh();};
    window.addEventListener("focus",onVisible);
    document.addEventListener("visibilitychange",onVisible);
    return ()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",onVisible);document.removeEventListener("visibilitychange",onVisible);};
  },[session?.user.id,reload]);

  useEffect(()=>{if(session&&account&&["/","/login","/register"].includes(location.pathname))navigate("/home",{replace:true});},[session,account,location.pathname,navigate]);
  useEffect(()=>{setNotice("");setPassword("");},[mode]);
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
  async function logout(){setAccount(null);setNotice("");const {error}=await supabase.auth.signOut();if(error){setNotice("Could not sign out.");setReload(x=>x+1);}else navigate("/",{replace:true});}
  const regionField=<div className="space-y-2"><Label>Region <span className="text-destructive">*</span></Label><Select value={region} onValueChange={setRegion}><SelectTrigger className="h-12 rounded-xl"><SelectValue placeholder="Select your region"/></SelectTrigger><SelectContent>{regions.map(r=><SelectItem key={r} value={r}>{r} City</SelectItem>)}</SelectContent></Select></div>;
  const usernameField=<div className="space-y-2"><Label htmlFor="username">Username</Label><Input id="username" placeholder="Enter your username" className="h-12 rounded-xl" value={username} onChange={e=>setUsername(e.target.value)} pattern="[A-Za-z0-9_.-]{3,32}" minLength={3} maxLength={32} autoComplete="username" required/></div>;
  if(!ready)return <main className="p-8 text-center">Loading PhonixPay…</main>;
  if(session && account && !loading) return <FreshAppLayout isAdmin={account.role==="admin"} onLogout={logout}>
    <div className={["/transfer","/receive","/stocks","/virtual-cards","/loans"].includes(location.pathname)?"":"p-4 md:p-8 max-w-3xl mx-auto space-y-5"}>
      {location.pathname==="/transfer"?<OriginalTransfer key={session.user.id} user={account} userId={session.user.id} onCommitted={()=>setReload(x=>x+1)}/>:location.pathname==="/stocks"?<OriginalStockMarket key={session.user.id} userId={session.user.id} onCommitted={()=>setReload(x=>x+1)}/>:location.pathname==="/virtual-cards"?<OriginalCards key={session.user.id} userId={session.user.id} balance={account.balance} onCommitted={()=>setReload(x=>x+1)}/>:location.pathname==="/loans"?<OriginalLoans/>:location.pathname==="/admin" && account.role==="admin"?<AdminRestorePanel onRestored={()=>setReload(x=>x+1)}/>:location.pathname==="/settings"?<><h1 className="text-2xl font-bold">Settings</h1><div className="glass-card rounded-2xl p-5 space-y-3"><p className="font-semibold">{account.username}</p><p>{account.email}</p><p>{account.region} City · CRS</p><p>{account.role==="admin"?"Administrator":"Member"}</p><HapticButton onClick={logout} variant="outline">Log Out</HapticButton></div></>:location.pathname==="/receive"?<OriginalReceive user={account}/>:location.pathname==="/transactions"?<><h1 className="text-2xl font-bold">Transaction History</h1><div className="glass-card rounded-2xl p-8 text-center">{activity?.items.length?activity.items.map(item=><div key={item.id} className="flex justify-between gap-3 border-b border-border py-3 text-left"><div><p className="font-semibold capitalize">{item.kind.replace(/_/g," ")}</p><p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p></div><p className="font-semibold tabular-nums">{formatBalance(item.delta_crs)} CRS</p></div>):<p>{activity?"No committed balance activity yet":"Activity unavailable"}</p>}</div></>:!["/","/home","/login","/register"].includes(location.pathname)?<div className="glass-card rounded-2xl p-8 space-y-4"><h1 className="text-xl font-bold">{featureNames[location.pathname]||"Feature unavailable"}</h1><p className="text-muted-foreground">This feature is not enabled in the fresh account release. No money can be moved here yet.</p><HapticButton onClick={()=>navigate("/home")}>Back to Home</HapticButton></div>:<>
        <div className="flex items-end justify-between gap-3"><div><p className="text-sm text-muted-foreground">{new Date().getHours()<12?"Good morning":new Date().getHours()<18?"Good afternoon":"Good evening"},</p><h1 className="text-2xl font-bold text-foreground">{account.username}</h1></div><button onClick={copyUsername} className="text-xs font-semibold rounded-full border border-border bg-card px-3 py-1.5">Copy @{account.username}</button></div>
        <div className="relative overflow-hidden gradient-primary text-white rounded-2xl p-5 md:p-6 animate-balance-in shadow-[0_20px_60px_-20px_hsl(var(--primary)/0.55),0_0_0_1px_hsl(var(--primary)/0.25)]">
          <div className="absolute inset-0 bg-gradient-to-br from-white/15 to-transparent pointer-events-none"/><div className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-white/10 blur-2xl pointer-events-none"/>
          <div className="relative z-10 space-y-3"><div className="flex items-center gap-2"><p className="text-xs uppercase tracking-wider opacity-90 font-semibold">Total Balance</p><span className="inline-flex items-center gap-1 bg-white/20 rounded-full px-2 py-0.5 text-[10px] font-semibold"><TrendingUp className="w-2.5 h-2.5"/>Active</span><span className="ml-auto rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold">CRS</span><button aria-label={hideBalance?"Show balance":"Hide balance"} onClick={()=>setHideBalance(v=>!v)} className="inline-flex items-center justify-center h-7 w-7 rounded-full bg-white/15">{hideBalance?<EyeOff className="w-3.5 h-3.5"/>:<Eye className="w-3.5 h-3.5"/>}</button></div>
          <p className="font-display font-bold tracking-tight tabular-nums leading-none text-3xl md:text-4xl break-all">{hideBalance?"••••••":formatBalance(account.balance)+" CRS"}</p><p className="text-xs opacity-80">{account.region} City · CRS</p></div>
          <div className="relative z-10 grid grid-cols-2 gap-2.5 mt-5"><HapticButton className="h-11 rounded-xl bg-white text-primary hover:bg-white/95 font-semibold gap-2 shadow-md" onClick={()=>navigate("/transfer")}><ArrowUpRight className="w-4 h-4"/>Send Money</HapticButton><HapticButton className="h-11 rounded-xl bg-white/15 text-white border border-white/30 font-semibold gap-2" onClick={()=>navigate("/receive")}><ArrowDownLeft className="w-4 h-4"/>Receive</HapticButton></div>
        </div>
        <div className="grid grid-cols-3 gap-2">{[["Cards","/virtual-cards"],["Stocks","/stocks"],["Bills","/bills"]].map(([label,to])=><button key={to} onClick={()=>navigate(to)} className="rounded-2xl border border-border bg-card py-3 text-sm font-semibold">{label}</button>)}</div>
        <div className="grid grid-cols-2 gap-3">{["Account credits this month","Account debits this month"].map((t,i)=><div key={t} className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{t}</p><p className={"text-lg font-bold "+(i?"text-destructive":"text-success")}>{hideBalance?"••••":activity?formatBalance(i?activity.debits_crs:activity.credits_crs)+" CRS":"—"}</p></div>)}</div>
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Recent Activity</h2><HapticButton variant="link" onClick={()=>navigate("/transactions")}>View All</HapticButton></div>
        <div className="text-center py-12 glass-card rounded-2xl">{activity?.items.length?activity.items.slice(0,10).map(item=><div key={item.id} className="flex justify-between gap-2 border-b border-border/50 px-4 py-3 text-left"><div><p className="font-semibold capitalize">{item.kind.replace(/_/g," ")}</p><p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString()}</p></div><p className="font-semibold tabular-nums">{hideBalance?"••••":formatBalance(item.delta_crs)+" CRS"}</p></div>):<><p className="text-muted-foreground font-medium">{activity?"No transactions yet":"Activity unavailable"}</p><p className="text-sm text-muted-foreground mt-1">Committed balance changes appear here.</p></>}</div>
        <HapticButton variant="outline" className="w-full rounded-xl" onClick={()=>setReload(x=>x+1)}>Refresh balance</HapticButton>
      </>}
      {syncError&&<p role="status" className="text-sm text-center text-amber-600">Could not refresh. Displayed balance may be out of date.</p>}
      {notice&&<p role="status" className="text-sm text-center">{notice}</p>}
    </div>
  </FreshAppLayout>;
  if(!session && location.pathname==="/")return <div className="min-h-screen bg-background flex items-center justify-center p-4 gradient-mesh"><div className="w-full max-w-sm space-y-12 text-center"><div className="space-y-6 animate-fade-in"><div className="relative inline-block bounce-in"><PhonixLogo size="xl" className="mx-auto"/><div className="absolute inset-0 rounded-3xl glow-ring pointer-events-none"/></div><div className="space-y-3 animate-fade-in-up"><h1 className="text-4xl font-bold text-foreground tracking-tight">PhonixPay</h1><p className="text-muted-foreground text-base">Secure · Seamless · Instant</p></div></div><div className="space-y-4"><HapticButton className="w-full h-14 text-base font-semibold rounded-2xl gradient-primary hover:opacity-90 shadow-lg" onClick={()=>navigate("/register")}>Create Account</HapticButton><HapticButton variant="outline" className="w-full h-14 text-base font-semibold rounded-2xl glass-card border-0" onClick={()=>navigate("/login")}>Log In</HapticButton></div></div></div>;
  return <div className={"min-h-screen bg-background flex items-center justify-center p-4 "+(mode==="login"?"gradient-mesh":"")}><div className="w-full max-w-sm space-y-8">
    <div className="text-center space-y-4 animate-fade-in">{mode==="register"&&<PhonixLogo size="lg" className="mx-auto"/>}<div><h1 className="text-2xl font-bold text-foreground">{session?"Complete Account Setup":mode==="register"?"Create Account":"Welcome Back"}</h1><p className="text-sm text-muted-foreground mt-1">{mode==="register"?"Join PhonixPay today":"Log in to PhonixPay"}</p></div></div>
    {session?loading?<p>Loading account…</p>:<form onSubmit={finishProfile} className="space-y-4">{usernameField}{regionField}<HapticButton type="submit" className="w-full h-12 rounded-xl gradient-primary font-semibold" disabled={busy||!region}>Create profile</HapticButton><HapticButton type="button" variant="outline" onClick={logout}>Log Out</HapticButton></form>:
    <form onSubmit={submit} className={mode==="login"?"glass-card-strong rounded-3xl p-6 space-y-5 animate-fade-in-up":"space-y-4"}>
      {mode==="register"?<>{usernameField}{regionField}<div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" placeholder="Enter your email" className="h-12 rounded-xl" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required/></div></>:<div className="space-y-2"><Label htmlFor="identifier">Username</Label><Input id="identifier" placeholder="Enter your username or email" className="h-12 rounded-xl bg-background/50 border-border/50 transition-all duration-200 focus:scale-[1.01]" value={identifier} onChange={e=>setIdentifier(e.target.value)} autoComplete="username" required/></div>}
      <div className="space-y-2"><Label htmlFor="password">Password</Label><Input id="password" type="password" placeholder={mode==="register"?"Create a password":"Enter your password"} className="h-12 rounded-xl bg-background/50 border-border/50" value={password} onChange={e=>setPassword(e.target.value)} minLength={mode==="register"?8:1} maxLength={72} autoComplete={mode==="register"?"new-password":"current-password"} required/></div>
      {notice&&<p role="status" className="text-sm text-destructive text-center font-medium">{notice}</p>}
      <HapticButton type="submit" className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold shadow-lg" disabled={busy||(mode==="register"&&!region)}>{busy?(mode==="login"?"Logging in...":"Creating account..."):"Continue"}</HapticButton>
      {mode==="login"&&<div className="text-center pt-1"><button type="button" onClick={()=>setNotice("Contact the administrator for account recovery. Email ownership has not been verified.")} className="text-sm text-primary hover:underline font-medium">Forgot Password?</button></div>}
    </form>}
    {!session&&<p className="text-center text-sm text-muted-foreground animate-fade-in">{mode==="login"?"Don't have an account? ":"Already have an account? "}<Link to={mode==="login"?"/register":"/login"} className="text-primary hover:underline font-medium">{mode==="login"?"Register":"Log in"}</Link></p>}
    {session&&syncError&&<p role="status" className="text-sm text-center">Could not load your account. <button type="button" className="underline" onClick={()=>setReload(x=>x+1)}>Retry</button></p>}
    {session&&notice&&<p role="status" className="text-sm text-center">{notice}</p>}
    {!session&&<Link to="/" className="block text-center text-sm text-muted-foreground">Back</Link>}
  </div></div>;
}
