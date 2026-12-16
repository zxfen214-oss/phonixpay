import {useEffect,useState} from "react";
import {MapPin,IdCard,ChevronRight,Wallet,Building2,Shield,Palette,Sun,Moon,Check,Bell,BellOff,Gamepad2,Link2} from "lucide-react";
import {HapticButton} from "@/components/HapticButton";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {ACCENT_OPTIONS,applyAccent,applyTheme,getStoredAccent,getStoredTheme,type AccentColor,type ThemeMode} from "@/lib/theme";
const Settings=({account,onLogout}:{account:{username:string;region:string};onLogout:()=>void})=>{const user={username:account.username,clubName:account.region+" City"};const accountType:string="checking";const notificationsEnabled=false;const [theme,setTheme]=useState(getStoredTheme);const [accent,setAccent]=useState(getStoredAccent);const handleSetTheme=(v:ThemeMode)=>{setTheme(v);applyTheme(v);};const handleSetAccent=(v:AccentColor)=>{setAccent(v);applyAccent(v);};useEffect(()=>{applyTheme(theme);applyAccent(accent);},[]);
  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-8">
        <h1 className="text-2xl font-bold text-foreground animate-fade-in">Settings</h1>

        {/* Profile Section */}
        <div className="glass-card rounded-2xl p-6 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-xl font-bold text-primary">{user.username.slice(0,2).toUpperCase()}</div>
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
            disabled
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
                disabled
                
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
                disabled
                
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
              There is no cap on your main balance — keep as much CRS as you like.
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
            disabled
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
            <p className="text-sm text-muted-foreground">Custom app icon upload unavailable.</p>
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
                  Push Notifications
                </Label>
                <p className="text-sm text-muted-foreground">
                  Transaction notifications temporarily unavailable
                </p>
              </div>
            </div>
            <Switch
              id="notifications"
              checked={notificationsEnabled}
              
              disabled
            />
          </div>
        </div>

        {/* Roblox Account Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Roblox Account</h2>

          <div className="glass-card rounded-2xl p-4 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.27s' }}>
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <Gamepad2 className="w-5 h-5 text-primary" />
              </div>
              <div className="flex-1">
                <p className="font-medium text-foreground">Not Linked</p>
                <p className="text-xs text-muted-foreground">Roblox integration temporarily unavailable</p>
              </div>
            </div>
            <HapticButton className="w-full" disabled><Gamepad2 className="w-4 h-4 mr-2"/>Generate Link Code</HapticButton>
          </div>
        </div>
        {/* Connected Apps */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Connected Apps</h2>
          <div className="glass-card rounded-2xl p-4 space-y-3 animate-fade-in-up"><div className="text-center py-4 text-sm text-muted-foreground"><Link2 className="w-6 h-6 mx-auto mb-2 opacity-50"/>External app connections temporarily unavailable.</div></div>
        </div>
        <HapticButton variant="outline" className="w-full" onClick={onLogout}>Log Out</HapticButton>
        {/* App Info */}
        <div className="text-center pt-4 animate-fade-in">
          <p className="text-sm text-muted-foreground">PhonixPay v1.0.0</p>
        </div>
      </div>
    </div>
  );
};export default Settings;
