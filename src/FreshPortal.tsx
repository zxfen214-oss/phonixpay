import { useEffect, useState, useRef, useCallback, lazy, Suspense } from "react";
import { BrowserRouter, Link, useLocation, useNavigate } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { HapticButton } from "@/components/HapticButton";
import SplashScreen from "@/components/SplashScreen";
import FreshAppLayout from "@/components/FreshAppLayout";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import PhonixLogo from "@/components/PhonixLogo";
const OriginalAdmin = lazy(() => import("./pages/OriginalAdmin"));
import OriginalHome from "./pages/OriginalHome";
const OriginalBusiness = lazy(() => import("./pages/OriginalBusiness"));
const Community = lazy(() => import("./pages/Community"));
const OriginalCheckoutPay = lazy(() => import("./pages/OriginalCheckoutPay"));
const OriginalSalesHistory = lazy(() => import("./pages/OriginalSalesHistory"));
const OriginalCRSManagement = lazy(() => import("./pages/OriginalCRSManagement"));
const OriginalApiDocs = lazy(() => import("./pages/OriginalApiDocs"));
const OriginalTransactionLookup = lazy(() => import("./pages/OriginalTransactionLookup"));
const OriginalConnect = lazy(() => import("./pages/OriginalConnect"));
import { useRegions, normalizeRegion, regionLabel } from "@/lib/regions";
import { type FreshAccount, type FreshActivity, activityTitle, formatCRS } from "@/lib/freshData";
import type { CommunityAccess } from "@/lib/community";
import { sendNotification } from "@/lib/notifications";
const OriginalTransfer = lazy(() => import("./pages/OriginalTransfer"));
const OriginalReceive = lazy(() => import("./pages/OriginalReceive"));
const OriginalStockMarket = lazy(() => import("./pages/OriginalStockMarket"));
const OriginalCards = lazy(() => import("./pages/OriginalCards"));
const OriginalLoans = lazy(() => import("./pages/OriginalLoans"));
const OriginalBills = lazy(() => import("./pages/OriginalBills"));
const OriginalTransactions = lazy(() => import("./pages/OriginalTransactions"));
const OriginalSettings = lazy(() => import("./pages/OriginalSettings"));
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getPreference, removePreference } from '@/lib/preferences';
import { migratePendingOperations } from '@/lib/freshOperations';
import PendingOperationRecovery from '@/components/PendingOperationRecovery';
import { initializePWAIcon } from '@/lib/pwaIcon';
import FeatureBoundary from '@/components/FeatureBoundary';
import { loginFailureMessage, usernameLoginFailure } from '@/lib/loginErrors';

const screenLoading = <div className="p-8 text-sm text-center text-muted-foreground" role="status">Loading screen…</div>;


type Activity = FreshActivity;
type Account = FreshAccount;

export default function FreshPortal(){return <TooltipProvider><Sonner/><BrowserRouter><SplashScreen><FeatureBoundary><Suspense fallback={screenLoading}><Portal/></Suspense></FeatureBoundary></SplashScreen></BrowserRouter></TooltipProvider>;}
function Portal(){
  const navigate=useNavigate();const location=useLocation();
  const regions=useRegions();
  const notificationIds=useRef<Set<string>|null>(null);
  const returnPath = new URLSearchParams(location.search).get('redirect');
  const safeReturnPath = returnPath && /^(?:\/pay\/[A-Za-z0-9_-]+|\/connect)(?:\?[^#]*)?$/.test(returnPath) ? returnPath : '/home';
  const mode=location.pathname==="/register"?"register":"login";
  const lastUser=useRef<string|undefined>();
  const [session,setSession] = useState<Session|null>(null);
  const [ready,setReady] = useState(false);
  const [account,setAccount] = useState<Account|null>(null);
  const [activity,setActivity] = useState<Activity|null>(null);
  const [communityAccess,setCommunityAccess] = useState<CommunityAccess|null>(null);
  const [syncError,setSyncError] = useState(false);
  const [loading,setLoading] = useState(true);
  const refreshRef = useRef<(reason: string) => void>(() => {});
  const requestRefresh = useCallback((reason = 'manual') => refreshRef.current(reason), []);
  const [username,setUsername] = useState("");
  const [email,setEmail] = useState("");
  const [identifier,setIdentifier] = useState("");
  const [password,setPassword] = useState("");
  const [region,setRegion] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [recovering,setRecovering] = useState(false);
  const [newPassword,setNewPassword] = useState("");
  const [confirmPassword,setConfirmPassword] = useState("");

  useEffect(() => {
    initializePWAIcon();
    removePreference("phoenixpay_user");
    removePreference("phoenixpay_logged_in");
    const {data} = supabase.auth.onAuthStateChange((event,next) => {
      if(event==="PASSWORD_RECOVERY" && window.location.pathname==="/reset-password") setRecovering(true);
      if(event==="SIGNED_OUT") setRecovering(false);
      if(lastUser.current!==next?.user.id){setAccount(null);setActivity(null);setCommunityAccess(null);setSyncError(false);setLoading(true);notificationIds.current=null;lastUser.current=next?.user.id;}
      setSession(next);
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  },[]);
  useEffect(() => {
    if (!session) return;
    const userId = session.user.id;
    let active = true, inFlight = false, followUp = false;
    let scheduled: number | undefined;
    void migratePendingOperations(userId).catch(() => { /* the pending panel shows storage/recovery guidance */ });
    async function refresh(reason: string) {
      if (!active) return;
      if (inFlight) { if (reason === 'operation' || reason === 'manual' || reason === 'profile') followUp = true; return; }
      if (!navigator.onLine) { setSyncError(true); setLoading(false); return; }
      inFlight = true;
      window.dispatchEvent(new CustomEvent('phonix:data-refresh', { detail: { userId, reason } }));
      try {
        const [result, history, community] = await Promise.all([
          (supabase as any).rpc('phonix_my_account'),
          (supabase as any).rpc('phonix_my_activity'),
          Promise.resolve((supabase as any).rpc('phonix_community_access')).catch(() => ({ data: null, error: true }))
        ]);
        if (!active) return;
        if (result.error) throw result.error;
        setAccount(result.data ?? null);
        setCommunityAccess(community.error ? null : community.data ?? null);
        if (!history.error && history.data) {
          const nextActivity = history.data;
          setActivity(nextActivity);
          if (notificationIds.current && getPreference('phonix_notifications_enabled') === 'true') {
            const newItems = nextActivity.items.filter((item: any) => !notificationIds.current!.has(item.id));
            for (const item of newItems.slice(0, 3)) sendNotification(activityTitle(item), { body: formatCRS(item.delta_crs) + ' CRS', tag: 'phonix-' + item.id });
          }
          notificationIds.current = new Set(nextActivity.items.map((item: any) => item.id));
        }
        setSyncError(!!history.error);
        if (!result.data) {
          const metadata = session!.user.user_metadata;
          setUsername(typeof metadata?.phonix_username === 'string' ? metadata.phonix_username : '');
          setRegion(regions.includes(normalizeRegion(metadata?.phonix_region || '')) ? normalizeRegion(metadata?.phonix_region || '') : '');
        }
      } catch { if (active) setSyncError(true); }
      finally {
        inFlight = false;
        if (active) {
          setLoading(false);
          if (followUp) { followUp = false; schedule('operation'); }
        }
      }
    }
    function schedule(reason: string) {
      if (!active) return;
      if (inFlight) { if (reason === 'operation' || reason === 'manual' || reason === 'profile') followUp = true; return; }
      // Focus and visibility events often arrive together. Coalesce one read cycle.
      if (scheduled !== undefined) window.clearTimeout(scheduled);
      scheduled = window.setTimeout(() => { scheduled = undefined; void refresh(reason); }, 40);
    }
    refreshRef.current = schedule;
    void refresh('initial');
    const onVisible = () => { if (document.visibilityState === 'visible') schedule('resume'); };
    const onOperation = (event: Event) => { const detail = (event as CustomEvent).detail; if (!detail?.userId || detail.userId === userId) schedule('operation'); };
    const onOnline = () => schedule('online');
    const onOffline = () => setSyncError(true);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') schedule('poll'); }, 10000);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('phonix-operation-completed', onOperation);
    window.addEventListener('phonix-native-checkout-completed', onOperation);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false; refreshRef.current = () => {};
      window.clearInterval(timer); if (scheduled !== undefined) window.clearTimeout(scheduled);
      window.removeEventListener('focus', onVisible); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline);
      window.removeEventListener('phonix-operation-completed', onOperation); window.removeEventListener('phonix-native-checkout-completed', onOperation);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session?.user.id]);

  useEffect(()=>{if(!recovering&&session&&account&&["/","/login","/register"].includes(location.pathname))navigate(safeReturnPath,{replace:true});},[recovering,session,account,location.pathname,safeReturnPath,navigate]);
  useEffect(()=>{if(ready&&!session&&location.pathname==='/connect')navigate('/login?redirect='+encodeURIComponent(location.pathname+location.search),{replace:true});},[ready,session,location.pathname,location.search,navigate]);
  useEffect(()=>{setNotice("");setPassword("");},[mode]);
  async function finishProfile(e:React.FormEvent) {
    e.preventDefault(); if(busy||!session) return; setBusy(true); setNotice("");
    try {
      const result=await (supabase as any).rpc("phonix_register_profile",{p_username:username.trim(),p_region:region});
      if(result.error || result.data!==true) throw new Error();
      requestRefresh('manual');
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
        requestRefresh('manual');
      } else if(identifier.includes("@")) {
        const {error}=await supabase.auth.signInWithPassword({email:identifier.trim(),password});
        if(error) throw error;
      } else {
        const {data,error}=await supabase.functions.invoke("username-login",{body:{username:identifier.trim(),password}});
        if(error||!data?.access_token||!data?.refresh_token) throw await usernameLoginFailure(error);
        const result=await supabase.auth.setSession({access_token:data.access_token,refresh_token:data.refresh_token});
        if(result.error) throw result.error;
      }
    } catch(error) {
      setNotice(loginFailureMessage(error, mode === 'register'));
    }
    finally {setPassword("");setBusy(false);}
  }
  async function requestPasswordReset() {
    if(busy)return;
    const address=identifier.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)){setNotice("Enter your account email in the username field, then select Forgot Password again.");return;}
    if(window.location.origin!=="https://phonixpay.vercel.app"){setNotice("Open the official PhonixPay website to request a password reset.");return;}
    setBusy(true);setNotice("");
    try {
      const {error}=await supabase.auth.resetPasswordForEmail(address,{redirectTo:"https://phonixpay.vercel.app/reset-password"});
      if(error)throw error;
      setNotice("If this email has an account, check your inbox for a password reset link.");
    }catch{setNotice("Could not request a reset email. Check the email or try again later.");}
    finally{setBusy(false);}
  }
  async function completePasswordReset(e:React.FormEvent) {
    e.preventDefault();if(busy||!session||!recovering)return;
    if(newPassword.length<8||newPassword!==confirmPassword){setNotice("Use at least 8 characters and make both passwords match.");return;}
    setBusy(true);setNotice("");
    try{
      const {error}=await supabase.auth.updateUser({password:newPassword});if(error)throw error;
      setNewPassword("");setConfirmPassword("");
      const result=await supabase.auth.signOut();if(result.error)throw result.error;
      setRecovering(false);navigate("/login",{replace:true});
      setNotice("Password updated. Log in with your new password.");
    }catch{setNotice("Could not complete the reset. Request a new reset link if this link has expired.");}
    finally{setBusy(false);}
  }
  async function logout(){setAccount(null);setCommunityAccess(null);setNotice("");const {error}=await supabase.auth.signOut();if(error){setNotice("Could not sign out.");requestRefresh('manual');}else navigate("/",{replace:true});}
  const regionField=<div className="space-y-2"><Label>Region <span className="text-destructive">*</span></Label><Select value={region} onValueChange={setRegion}><SelectTrigger className="h-12 rounded-xl"><SelectValue placeholder="Select your region"/></SelectTrigger><SelectContent>{regions.map(r=><SelectItem key={r} value={r}>{regionLabel(r)}</SelectItem>)}</SelectContent></Select></div>;
  const usernameField=<div className="space-y-2"><Label htmlFor="username">Username</Label><Input id="username" placeholder="Enter your username" className="h-12 rounded-xl" value={username} onChange={e=>setUsername(e.target.value)} pattern="[A-Za-z0-9_.-]{3,32}" minLength={3} maxLength={32} autoComplete="username" required/></div>;
  if(!ready || (session && loading && !account && !recovering))return <main className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background"><PhonixLogo size="lg"/><p className="text-sm text-muted-foreground" role="status">Loading PhonixPay…</p></main>;
  if(recovering||location.pathname==="/reset-password")return <div className="min-h-screen bg-background flex items-center justify-center p-4 gradient-mesh"><div className="w-full max-w-sm space-y-8"><div className="text-center space-y-4 animate-fade-in"><PhonixLogo size="lg" className="mx-auto"/><h1 className="text-2xl font-bold text-foreground">Reset Password</h1></div>{recovering&&session?<form onSubmit={completePasswordReset} className="glass-card-strong rounded-3xl p-6 space-y-5 animate-fade-in-up"><div className="space-y-2"><Label htmlFor="new-password">New password</Label><Input id="new-password" type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} minLength={8} maxLength={72} autoComplete="new-password" className="h-12 rounded-xl" required/></div><div className="space-y-2"><Label htmlFor="confirm-password">Confirm new password</Label><Input id="confirm-password" type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} minLength={8} maxLength={72} autoComplete="new-password" className="h-12 rounded-xl" required/></div><HapticButton type="submit" disabled={busy} className="w-full h-12 rounded-xl gradient-primary font-semibold">{busy?"Updating...":"Update password"}</HapticButton></form>:<p className="text-center text-sm text-muted-foreground">Open a fresh password reset link from your email to continue.</p>}{notice&&<p role="status" className="text-sm text-center">{notice}</p>}<HapticButton type="button" variant="outline" className="w-full" disabled={busy} onClick={async()=>{await supabase.auth.signOut();setRecovering(false);navigate("/login",{replace:true});}}>Back to Log In</HapticButton></div></div>;
  if(location.pathname.startsWith('/pay/')) return <OriginalCheckoutPay key={location.pathname+session?.user.id} code={decodeURIComponent(location.pathname.split('/')[2]||'')} userId={account?session?.user.id:undefined} onCommitted={()=>requestRefresh('manual')}/>;
  if(session && !account && syncError && !recovering)return <main className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center"><PhonixLogo size="lg"/><p>Unable to load your account.</p><PendingOperationRecovery userId={session.user.id}/><HapticButton onClick={()=>{setLoading(true);requestRefresh('manual');}}>Try again</HapticButton><HapticButton variant="outline" onClick={logout}>Log out</HapticButton></main>;
  if(session&&account&&!loading&&location.pathname==='/connect')return <OriginalConnect userId={session.user.id} account={account}/>;
  if(session && account && !loading) {
    const onCommitted=()=>requestRefresh('manual');
    const shared={userId:session.user.id,onCommitted};
    let page:React.ReactNode;
    switch(location.pathname){
      case '/transfer': page=<OriginalTransfer {...shared} user={account}/>;break;
      case '/receive': page=<OriginalReceive user={account}/>;break;
      case '/stocks': page=<OriginalStockMarket {...shared}/>;break;
      case '/virtual-cards': page=<OriginalCards {...shared} balance={account.balance} isBusiness={account.account_type==='business'}/>;break;
      case '/loans': page=<OriginalLoans {...shared}/>;break;
      case '/bills': page=<OriginalBills {...shared} balance={account.balance}/>;break;
      case '/admin': page=account.role==='admin'?<OriginalAdmin {...shared}/>:<div className="p-8 text-center">Admin access is required.</div>;break;
      case '/settings': page=<OriginalSettings {...shared} account={account} onLogout={logout}/>;break;
      case '/transactions': page=<OriginalTransactions activity={activity} userId={session.user.id}/>;break;
      case '/transaction-lookup': page=<OriginalTransactionLookup/>;break;
      case '/business': page=account.account_type==='business'?<OriginalBusiness {...shared} balance={account.balance}/>:<OriginalHome account={account} activity={activity} onRefresh={onCommitted}/>;break;
      case '/sales-history': page=account.account_type==='business'?<OriginalSalesHistory userId={session.user.id}/>:<OriginalHome account={account} activity={activity} onRefresh={onCommitted}/>;break;
      case '/community': page=communityAccess?.enabled===true?<Community userId={session.user.id}/>:<div className="p-8 text-center text-muted-foreground">Community is available to participating city accounts.</div>;break;
      case '/api-docs': page=account.account_type==='business'?<OriginalApiDocs userId={session.user.id}/>:<OriginalHome account={account} activity={activity} onRefresh={onCommitted}/>;break;
      case '/crs-management': page=account.role==='admin'||account.is_crs_manager?<OriginalCRSManagement {...shared}/>:<OriginalHome account={account} activity={activity} onRefresh={onCommitted}/>;break;
      case '/': case '/home': case '/login': case '/register': page=<OriginalHome account={account} activity={activity} onRefresh={onCommitted}/>;break;
      default: page=<div className="p-8 text-center space-y-4"><h1 className="text-xl font-bold">Page not found</h1><HapticButton onClick={()=>navigate('/home')}>Back to Home</HapticButton></div>;
    }
    return <FreshAppLayout isAdmin={account.role==='admin'} isBusiness={account.account_type==='business'} isCrsManager={!!account.is_crs_manager} hasCommunity={communityAccess?.enabled===true} onLogout={logout}>
      <PendingOperationRecovery key={session.user.id + "-pending"} userId={session.user.id}/><FeatureBoundary key={location.pathname}><Suspense fallback={screenLoading}><div key={session.user.id}>{page}</div></Suspense></FeatureBoundary>
      {syncError&&<p role="status" className="px-4 py-2 text-sm text-center text-amber-600">{navigator.onLine ? 'Could not refresh. Displayed balances may be out of date.' : 'Offline. Displayed balances may be out of date. Reconnect before paying.'}</p>}
      {notice&&<p role="status" className="text-sm text-center">{notice}</p>}
    </FreshAppLayout>;
  }
  if(!session && location.pathname==="/")return <div className="min-h-screen bg-background flex items-center justify-center p-4 gradient-mesh"><div className="w-full max-w-sm space-y-12 text-center"><div className="space-y-6 animate-fade-in"><div className="relative inline-block bounce-in"><PhonixLogo size="xl" className="mx-auto"/><div className="absolute inset-0 rounded-3xl glow-ring pointer-events-none"/></div><div className="space-y-3 animate-fade-in-up"><h1 className="text-4xl font-bold text-foreground tracking-tight">PhonixPay</h1><p className="text-muted-foreground text-base">Secure · Seamless · Instant</p></div></div><div className="space-y-4"><HapticButton className="w-full h-14 text-base font-semibold rounded-2xl gradient-primary hover:opacity-90 shadow-lg" onClick={()=>navigate("/register")}>Create Account</HapticButton><HapticButton variant="outline" className="w-full h-14 text-base font-semibold rounded-2xl glass-card border-0" onClick={()=>navigate("/login")}>Log In</HapticButton></div></div></div>;
  return <div className={"min-h-screen bg-background flex items-center justify-center p-4 "+(mode==="login"?"gradient-mesh":"")}><div className="w-full max-w-sm space-y-8">
    <div className="text-center space-y-4 animate-fade-in">{mode==="register"&&<PhonixLogo size="lg" className="mx-auto"/>}<div><h1 className="text-2xl font-bold text-foreground">{session?"Create your profile":mode==="register"?"Create Account":"Welcome Back"}</h1><p className="text-sm text-muted-foreground mt-1">{mode==="register"?"Join PhonixPay today":"Log in to PhonixPay"}</p></div></div>
    {session?loading?<p>Loading account…</p>:<form onSubmit={finishProfile} className="space-y-4">{usernameField}{regionField}<HapticButton type="submit" className="w-full h-12 rounded-xl gradient-primary font-semibold" disabled={busy||!region}>Create profile</HapticButton><HapticButton type="button" variant="outline" onClick={logout}>Log Out</HapticButton></form>:
    <form onSubmit={submit} className={mode==="login"?"glass-card-strong rounded-3xl p-6 space-y-5 animate-fade-in-up":"space-y-4"}>
      {mode==="register"?<>{usernameField}{regionField}<div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" type="email" placeholder="Enter your email" className="h-12 rounded-xl" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required/></div></>:<div className="space-y-2"><Label htmlFor="identifier">Username</Label><Input id="identifier" placeholder="Enter your username or email" className="h-12 rounded-xl bg-background/50 border-border/50 transition-all duration-200 focus:scale-[1.01]" value={identifier} onChange={e=>setIdentifier(e.target.value)} autoComplete="username" required/></div>}
      <div className="space-y-2"><Label htmlFor="password">Password</Label><Input id="password" type="password" placeholder={mode==="register"?"Create a password":"Enter your password"} className="h-12 rounded-xl bg-background/50 border-border/50" value={password} onChange={e=>setPassword(e.target.value)} minLength={mode==="register"?8:1} maxLength={72} autoComplete={mode==="register"?"new-password":"current-password"} required/></div>
      {notice&&<p role="status" className="text-sm text-destructive text-center font-medium">{notice}</p>}
      <HapticButton type="submit" className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold shadow-lg" disabled={busy||(mode==="register"&&!region)}>{busy?(mode==="login"?"Logging in...":"Creating account..."):"Continue"}</HapticButton>
      {mode==="login"&&<div className="text-center pt-1"><button type="button" onClick={requestPasswordReset} disabled={busy} className="text-sm text-primary hover:underline font-medium">Forgot Password?</button></div>}
    </form>}
    {!session&&<p className="text-center text-sm text-muted-foreground animate-fade-in">{mode==="login"?"Don't have an account? ":"Already have an account? "}<Link to={(mode==="login"?"/register":"/login")+location.search} className="text-primary hover:underline font-medium">{mode==="login"?"Register":"Log in"}</Link></p>}
    {session&&syncError&&<p role="status" className="text-sm text-center">Could not load your account. <button type="button" className="underline" onClick={()=>requestRefresh('manual')}>Retry</button></p>}
    {session&&notice&&<p role="status" className="text-sm text-center">{notice}</p>}
    {!session&&<Link to="/" className="block text-center text-sm text-muted-foreground">Back</Link>}
  </div></div>;
}
