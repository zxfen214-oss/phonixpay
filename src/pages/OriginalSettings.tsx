import { getPreference, setPreference } from '@/lib/preferences';
import { usePendingOperation } from '@/lib/usePendingOperation';
import {useEffect,useState} from "react";
import {MapPin,IdCard,ChevronRight,Wallet,Building2,Shield,Palette,Sun,Moon,Check,Bell,BellOff,Gamepad2,Link2} from "lucide-react";
import {HapticButton} from "@/components/HapticButton";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {ACCENT_OPTIONS,applyAccent,applyTheme,getStoredAccent,getStoredTheme,type AccentColor,type ThemeMode} from "@/lib/theme";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useRegions, normalizeRegion, regionLabel } from "@/lib/regions";
import { type FreshAccount } from "@/lib/freshData";
import { runOperation, pendingOperation } from "@/lib/freshOperations";
import { getNotificationPermission, requestNotificationPermission } from "@/lib/notifications";
import { getCustomIcon } from "@/lib/pwaIcon";
import AppIconUpload from "@/components/AppIconUpload";
import ProfilePictureUpload from "@/components/ProfilePictureUpload";
import OriginalIntegrations from "@/components/OriginalIntegrations";
const Settings=({account,userId,onLogout,onCommitted}:{account:FreshAccount;userId:string;onLogout:()=>void;onCommitted:()=>void})=>{
  const user={username:account.username,clubName:regionLabel(account.region)};
  const accountType=account.account_type||"checking";
  const [notificationsEnabled,setNotificationsEnabled]=useState(()=>getNotificationPermission()==='granted'&&getPreference('phonix_notifications_enabled')==='true');
  const [theme,setTheme]=useState(getStoredTheme),[accent,setAccent]=useState(getStoredAccent);
  const handleSetTheme=(value:ThemeMode)=>{setTheme(value);applyTheme(value);};
  const handleSetAccent=(value:AccentColor)=>{setAccent(value);applyAccent(value);};
  const [icon,setIcon]=useState(getCustomIcon);
  const [regionOpen,setRegionOpen]=useState(false),[region,setRegion]=useState(normalizeRegion(account.region));
  const [securityOpen,setSecurityOpen]=useState(false),[currentPassword,setCurrentPassword]=useState(''),[newPassword,setNewPassword]=useState('');
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[promo,setPromo]=useState('');
  const [pending,setPending]=usePendingOperation(userId);
  const regions=useRegions();
  useEffect(()=>{applyTheme(theme);applyAccent(accent);},[]);
  useEffect(()=>{setRegion(normalizeRegion(account.region));},[account.region]);
  async function saveSettings(nextRegion=account.region,nextType=accountType,avatar=account.avatar_url||null){
    if(busy)return;setBusy(true);setNotice('');
    try{await runOperation(userId,'phonix_update_settings',{p_region:nextRegion,p_account_type:nextType,p_avatar_url:avatar},'Account settings');setRegionOpen(false);toast.success('Settings saved');}
    catch(e:any){setNotice(e.message);}finally{setBusy(false);setPending(pendingOperation(userId));}
  }
  async function retry(){if(!pending)return;setBusy(true);try{await runOperation(userId,pending.fn,{},pending.label,true);toast.success('Pending request completed');}catch(e:any){setNotice(e.message);}finally{setBusy(false);setPending(pendingOperation(userId));}}
  async function toggleNotifications(value:boolean){
    if(value){const permission=await requestNotificationPermission();if(permission!=='granted'){toast.error(permission==='unsupported'?'This browser does not support notifications.':'Allow notifications in your browser settings first.');return;}}
    setNotificationsEnabled(value);setPreference('phonix_notifications_enabled',String(value));
  }
  async function changePassword(){
    if(busy||newPassword.length<8||!currentPassword)return;setBusy(true);setNotice('');
    try{const check=await supabase.auth.signInWithPassword({email:account.email,password:currentPassword});if(check.error)throw new Error('Current password is incorrect.');const {error}=await supabase.auth.updateUser({password:newPassword});if(error)throw error;setSecurityOpen(false);toast.success('Password updated');}
    catch(e:any){setNotice(e.message||'Could not change password.');}finally{setCurrentPassword('');setNewPassword('');setBusy(false);}
  }
  async function redeem(){if(!promo.trim()||busy)return;setBusy(true);try{await runOperation(userId,'phonix_promo_redeem',{p_code:promo.trim()},'Redeem promotion');setPromo('');toast.success('Promotion redeemed');}catch(e:any){setNotice(e.message);}finally{setBusy(false);setPending(pendingOperation(userId));}}
  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-8">
        <h1 className="text-2xl font-bold text-foreground animate-fade-in">Settings</h1>

        {/* Profile Section */}
        <div className="glass-card rounded-2xl p-6 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="flex items-center gap-4">
            <ProfilePictureUpload userId={userId} username={account.username} currentAvatarUrl={account.avatar_url||undefined} onUploadComplete={url=>void saveSettings(account.region,accountType,url)}/>
            <div>
              <p className="font-semibold text-lg text-foreground">@{user.username}</p>
              <p className="text-sm text-muted-foreground">{user.clubName}</p>
            </div>
          </div>
        </div>

        {/* Region Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Region</h2>
          
          <HapticButton
            variant="ghost"
            className="w-full h-16 rounded-xl glass-card flex items-center justify-between px-4 animate-fade-in-up"
            style={{ animationDelay: '0.12s' }}
            onClick={()=>setRegionOpen(true)} disabled={busy||!!pending}
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <MapPin className="w-5 h-5 text-primary" />
              </div>
              <div className="text-left">
                <p className="font-medium text-foreground">Club Region</p>
                <p className="text-sm text-muted-foreground">{user.clubName}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <IdCard className="w-4 h-4 text-muted-foreground" />
              <ChevronRight className="w-5 h-5 text-muted-foreground" />
            </div>
          </HapticButton>

          <div className="glass-card rounded-2xl p-4 flex items-center justify-between gap-4 animate-fade-in-up" style={{ animationDelay: '0.14s' }}>
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5 text-primary" />
              </div>
              <div className="min-w-0">
                <p className="font-medium text-foreground">Preferred Currency</p>
                <p className="text-sm text-muted-foreground truncate">
                  CRS (Global)</p>
              </div>
            </div>
            <span className="text-sm font-semibold">CRS</span>
          </div>
        </div>

        {/* Account Type Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Account Type</h2>

          <div className="glass-card rounded-2xl p-4 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.13s' }}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <Building2 className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-foreground">
                  {accountType === 'business' ? 'Business Account' : 'Checking Account'}
                </p>
                <p className="text-sm text-muted-foreground">
                  {accountType === 'business'
                    ? 'Checkouts, employees & payroll enabled'
                    : 'Personal banking — send, receive & cards'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                disabled={busy||!!pending}
                onClick={()=>void saveSettings(account.region,'checking')}
                className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border transition-all ${
                  accountType === 'checking'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <Wallet className="w-4 h-4" />
                <span className="text-sm font-medium">Checking</span>
              </button>
              <button
                disabled={busy||!!pending}
                onClick={()=>void saveSettings(account.region,'business')}
                className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border transition-all ${
                  accountType === 'business'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span className="text-sm font-medium">Business</span>
              </button>
            </div>

            <p className="text-xs text-muted-foreground">
              Choose Business to manage checkouts, employees and payroll.
            </p>
          </div>
        </div>


        {/* Security Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Security</h2>
          
          <HapticButton
            variant="ghost"
            className="w-full h-16 rounded-xl glass-card flex items-center justify-between px-4 animate-fade-in-up"
            style={{ animationDelay: '0.15s' }}
            onClick={()=>setSecurityOpen(true)} disabled={busy}
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <Shield className="w-5 h-5 text-primary" />
              </div>
              <div className="text-left">
                <p className="font-medium text-foreground">Verification Method</p>
                <p className="text-sm text-muted-foreground capitalize">
                  Password
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-muted-foreground" />
          </HapticButton>

          
        </div>

        {/* Appearance Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Appearance</h2>
          
          <div className="animate-fade-in-up" style={{ animationDelay: '0.22s' }}>
            <AppIconUpload currentIconUrl={icon||undefined} onIconChange={setIcon}/>
          </div>
        </div>

        {/* Appearance Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Appearance</h2>

          <div className="glass-card rounded-2xl p-4 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.22s' }}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <Palette className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="font-medium text-foreground">Theme</p>
                <p className="text-sm text-muted-foreground">Choose how PhonixPay looks</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleSetTheme('light')}
                className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border transition-all ${
                  theme === 'light'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <Sun className="w-4 h-4" />
                <span className="text-sm font-medium">Light</span>
              </button>
              <button
                onClick={() => handleSetTheme('dark')}
                className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border transition-all ${
                  theme === 'dark'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground hover:bg-muted'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span className="text-sm font-medium">Dark</span>
              </button>
            </div>

            <div className="pt-2 border-t border-border/50">
              <p className="text-sm font-medium text-foreground mb-3">Accent color</p>
              <div className="grid grid-cols-6 gap-2">
                {ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => handleSetAccent(opt.id)}
                    title={opt.label}
                    aria-label={opt.label}
                    className={`relative aspect-square rounded-full ring-offset-2 ring-offset-background transition-all hover:scale-110 ${
                      accent === opt.id ? 'ring-2 ring-foreground' : ''
                    }`}
                    style={{ backgroundColor: `hsl(${opt.hsl})` }}
                  >
                    {accent === opt.id && (
                      <Check className="absolute inset-0 m-auto w-4 h-4 text-white drop-shadow" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Notifications Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Notifications</h2>
          
          <div className="glass-card rounded-xl p-4 flex items-center justify-between animate-fade-in-up" style={{ animationDelay: '0.25s' }}>
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                {notificationsEnabled ? (
                  <Bell className="w-5 h-5 text-primary" />
                ) : (
                  <BellOff className="w-5 h-5 text-muted-foreground" />
                )}
              </div>
              <div>
                <Label htmlFor="notifications" className="font-medium text-foreground cursor-pointer">
                  Browser Notifications
                </Label>
                <p className="text-sm text-muted-foreground">
                  Transaction alerts while PhonixPay is open
                </p>
              </div>
            </div>
            <Switch
              id="notifications"
              checked={notificationsEnabled}
              onCheckedChange={toggleNotifications}
            />
          </div>
        </div>

        <OriginalIntegrations userId={userId} />
        <div className="space-y-4"><h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2">Promotions</h2><div className="glass-card rounded-2xl p-4 flex gap-2"><Input aria-label="Promotion code" placeholder="Promotion code" value={promo} onChange={e=>setPromo(e.target.value)} maxLength={40}/><HapticButton disabled={busy||!!pending||!promo.trim()} onClick={redeem}>Redeem</HapticButton></div></div>
        {notice&&<p role="alert" className="text-sm text-destructive">{notice}</p>}
        {pending&&<div className="glass-card rounded-xl p-3 space-y-2"><p className="text-sm">Pending: {pending.label}</p><HapticButton disabled={busy} onClick={retry}>Retry same request</HapticButton></div>}
        <Dialog open={regionOpen} onOpenChange={setRegionOpen}><DialogContent><DialogHeader><DialogTitle>Change Region</DialogTitle><DialogDescription>Select the region for your account and regional card offers.</DialogDescription></DialogHeader><Select value={region} onValueChange={setRegion}><SelectTrigger><SelectValue placeholder="Select region"/></SelectTrigger><SelectContent>{regions.map(r=><SelectItem key={r} value={r}>{regionLabel(r)}</SelectItem>)}</SelectContent></Select><HapticButton disabled={busy||!!pending||!region} onClick={()=>void saveSettings(region)}>Save Region</HapticButton></DialogContent></Dialog>
        <Dialog open={securityOpen} onOpenChange={open=>{setSecurityOpen(open);if(!open){setCurrentPassword('');setNewPassword('');}}}><DialogContent><DialogHeader><DialogTitle>Change Password</DialogTitle><DialogDescription>Verify your current password before setting a new one.</DialogDescription></DialogHeader><Label>Current Password<Input type="password" value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)} autoComplete="current-password"/></Label><Label>New Password<Input type="password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} minLength={8} maxLength={72} autoComplete="new-password"/></Label><HapticButton disabled={busy||newPassword.length<8||!currentPassword} onClick={changePassword}>Update Password</HapticButton></DialogContent></Dialog>
        <HapticButton variant="outline" className="w-full" onClick={onLogout}>Log Out</HapticButton>
        {/* App Info */}
        <div className="text-center pt-4 animate-fade-in">
          <p className="text-sm text-muted-foreground">PhonixPay v1.0.0</p>
        </div>
      </div>
    </div>
  );
};export default Settings;
