import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Fingerprint, KeyRound, Bell, BellOff, ChevronRight, Shield, LogOut, MapPin, IdCard, Gamepad2, Copy, Unlink, Sun, Moon, Palette, Check, Link2, Trash2, Building2, Wallet } from 'lucide-react';
import { normalizeAccountType, type AccountType } from '@/lib/accounts';

import {
  ACCENT_OPTIONS,
  applyAccent,
  applyTheme,
  getStoredAccent,
  getStoredTheme,
  type AccentColor,
  type ThemeMode,
} from '@/lib/theme';
import { toast } from 'sonner';
import { HapticButton } from '@/components/HapticButton';
import PasscodeInput from '@/components/PasscodeInput';
import FaceIDAnimation from '@/components/FaceIDAnimation';
import ProfilePictureUpload from '@/components/ProfilePictureUpload';
import AppIconUpload from '@/components/AppIconUpload';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ALL_CURRENCIES, AUTO_CURRENCY, currencyForProfile, formatWithCurrency } from '@/lib/currency';
import { 
  isNotificationSupported, 
  getNotificationPermission, 
  requestNotificationPermission 
} from '@/lib/notifications';
import { supabase } from '@/integrations/supabase/client';
import { triggerHaptic } from '@/lib/haptics';

const CITIZEN_ID_RANGES: { city: string; min: number; max: number }[] = [
  { city: 'CC City', min: 5030, max: 5070 },
  { city: 'ADB City', min: 2030, max: 2090 },
  { city: 'IQ City', min: 5600, max: 5900 },
  { city: 'QI City', min: 7030, max: 7090 },
  { city: 'BCC City', min: 1230, max: 1240 },
  { city: 'Huz City', min: 8950, max: 9050 },
  { city: 'CV City', min: 4590, max: 5230 },
  { city: 'MLC City', min: 9760, max: 9807 },
  { city: 'CR City', min: 2000, max: 2099 },
  { city: 'SUS City', min: 3000, max: 3099 },
  { city: 'RLC City', min: 4000, max: 4099 },
];

function getCityFromCitizenId(citizenId: string): string | null {
  const match = citizenId.match(/^(\d{4})-(\d{4})$/);
  if (!match) return null;
  const firstPart = parseInt(match[1], 10);
  for (const range of CITIZEN_ID_RANGES) {
    if (firstPart >= range.min && firstPart <= range.max) {
      return range.city;
    }
  }
  return null;
}

const Settings = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [customAppIcon, setCustomAppIcon] = useState<string | null>(null);
  const [step, setStep] = useState<'main' | 'changeMethod' | 'newPasscode' | 'confirmPasscode' | 'currentPasscode' | 'faceid' | 'changeRegion'>('main');
  const [theme, setTheme] = useState<ThemeMode>(getStoredTheme());
  const [accent, setAccent] = useState<AccentColor>(getStoredAccent());

  const handleSetTheme = (mode: ThemeMode) => {
    setTheme(mode);
    applyTheme(mode);
    triggerHaptic('light');
  };

  const handleSetAccent = (color: AccentColor) => {
    setAccent(color);
    applyAccent(color);
    triggerHaptic('light');
  };
  const [newPasscode, setNewPasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState<string>();
  const [isUpdatingRegion, setIsUpdatingRegion] = useState(false);
  const [citizenId, setCitizenId] = useState('');
  const [citizenIdError, setCitizenIdError] = useState<string>();
  const [robloxLink, setRobloxLink] = useState<{ user_id: number | null; username: string | null }>({ user_id: null, username: null });
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [generatingCode, setGeneratingCode] = useState(false);
  const [connections, setConnections] = useState<any[]>([]);
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [switchingType, setSwitchingType] = useState(false);
  const [preferredCurrency, setPreferredCurrency] = useState<string>(AUTO_CURRENCY);
  const [savingCurrency, setSavingCurrency] = useState(false);

  const handleCurrencyChange = async (code: string) => {
    const stored = JSON.parse(localStorage.getItem('phoenixpay_user') || '{}');
    if (!stored?.profileId) return;
    setSavingCurrency(true);
    const { error } = await supabase
      .from('profiles')
      .update({ preferred_currency: code } as any)
      .eq('id', stored.profileId);
    setSavingCurrency(false);
    if (error) return toast.error('Could not update currency');
    setPreferredCurrency(code);
    localStorage.setItem('phoenixpay_user', JSON.stringify({ ...stored, preferredCurrency: code }));
    triggerHaptic('success');
    toast.success('Preferred currency updated');
  };

  const switchAccountType = async (type: AccountType) => {
    if (type === accountType || switchingType) return;
    const stored = JSON.parse(localStorage.getItem('phoenixpay_user') || '{}');
    if (!stored?.profileId) return;
    setSwitchingType(true);
    const { error } = await supabase
      .from('profiles')
      .update({ account_type: type } as any)
      .eq('id', stored.profileId);
    setSwitchingType(false);
    if (error) {
      toast.error('Could not switch account type');
      return;
    }
    setAccountType(type);
    localStorage.setItem('phoenixpay_user', JSON.stringify({ ...stored, accountType: type }));
    triggerHaptic('success');
    toast.success(type === 'business' ? 'Switched to Business Account' : 'Switched to Checking Account');
  };


  const loadConnections = async (profileId: string) => {
    const { data } = await supabase
      .from('connections')
      .select('id, app_name, app_url, scopes, created_at, last_used_at, revoked_at')
      .eq('profile_id', profileId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false });
    setConnections(data || []);
  };

  const revokeConnection = async (id: string) => {
    const { error } = await supabase
      .from('connections')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return toast.error('Failed to revoke');
    setConnections((c) => c.filter((x) => x.id !== id));
    toast.success('Connection revoked');
  };

  const loadRobloxLink = async (profileId: string) => {
    const { data } = await supabase
      .from('profiles')
      .select('roblox_user_id, roblox_username')
      .eq('id', profileId)
      .single();
    if (data) setRobloxLink({ user_id: (data as any).roblox_user_id ?? null, username: (data as any).roblox_username ?? null });
  };

  const generateLinkCode = async () => {
    if (!user) return;
    setGeneratingCode(true);
    try {
      const code = Array.from({ length: 6 }, () =>
        'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]
      ).join('');
      const { error } = await supabase.from('roblox_link_requests').insert({
        profile_id: user.profileId,
        code,
      });
      if (error) {
        toast.error('Failed to generate code');
      } else {
        setLinkCode(code);
        toast.success('Code generated! Use it in Roblox within 15 minutes.');
      }
    } finally {
      setGeneratingCode(false);
    }
  };

  const unlinkRoblox = async () => {
    if (!user) return;
    const { error } = await supabase
      .from('profiles')
      .update({ roblox_user_id: null, roblox_username: null })
      .eq('id', user.profileId);
    if (error) {
      toast.error('Failed to unlink');
    } else {
      setRobloxLink({ user_id: null, username: null });
      setLinkCode(null);
      toast.success('Roblox account unlinked');
    }
  };

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !storedUser) {
      navigate('/');
      return;
    }
    setUser(JSON.parse(storedUser));
    const parsed = JSON.parse(storedUser);
    setAccountType(normalizeAccountType(parsed.accountType));
    if (parsed.profileId) {
      loadRobloxLink(parsed.profileId);
      loadConnections(parsed.profileId);
      supabase
        .from('profiles')
        .select('account_type, preferred_currency')
        .eq('id', parsed.profileId)
        .maybeSingle()
        .then(({ data }) => {
          setAccountType(normalizeAccountType((data as any)?.account_type));
          setPreferredCurrency((data as any)?.preferred_currency ?? AUTO_CURRENCY);
        });
    }


    // Load custom app icon
    const savedIcon = localStorage.getItem('phoenixpay_custom_icon');
    if (savedIcon) {
      setCustomAppIcon(savedIcon);
    }

    if (isNotificationSupported()) {
      setNotificationsEnabled(getNotificationPermission() === 'granted');
    }
  }, [navigate]);

  const handleLogout = () => {
    localStorage.removeItem('phoenixpay_logged_in');
    navigate('/');
  };

  const updateUser = (updates: any) => {
    const updatedUser = { ...user, ...updates };
    localStorage.setItem('phoenixpay_user', JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const handleToggleNotifications = async () => {
    if (!isNotificationSupported()) return;

    if (!notificationsEnabled) {
      const permission = await requestNotificationPermission();
      setNotificationsEnabled(permission === 'granted');
    } else {
      setNotificationsEnabled(false);
    }
  };

  const handleVerifyCurrentPasscode = (code: string) => {
    if (code === user.passcode) {
      setStep('changeMethod');
      setPasscodeError(undefined);
    } else {
      setPasscodeError('Incorrect passcode');
    }
  };

  const handleSelectFaceID = () => {
    setStep('faceid');
  };

  const handleFaceIDComplete = () => {
    updateUser({ verificationMethod: 'faceid', passcode: null });
    setStep('main');
  };

  const handleSelectPasscode = () => {
    setStep('newPasscode');
  };

  const handleNewPasscode = (code: string) => {
    setNewPasscode(code);
    setStep('confirmPasscode');
  };

  const handleConfirmPasscode = (code: string) => {
    if (code === newPasscode) {
      updateUser({ verificationMethod: 'passcode', passcode: code });
      setNewPasscode('');
      setStep('main');
      setPasscodeError(undefined);
    } else {
      setPasscodeError('Passcodes do not match');
    }
  };

  const handleChangeVerificationMethod = () => {
    if (user.passcode && user.verificationMethod === 'passcode') {
      setStep('currentPasscode');
    } else {
      setStep('changeMethod');
    }
  };

  const handleCitizenIdSubmit = async () => {
    const city = getCityFromCitizenId(citizenId.trim());
    if (!city) {
      setCitizenIdError('Invalid Citizen ID. Please enter a valid ID in format 0000-0000.');
      return;
    }
    if (!user.profileId) return;

    setIsUpdatingRegion(true);
    setCitizenIdError(undefined);
    triggerHaptic('medium');

    const { error } = await supabase
      .from('profiles')
      .update({ club_name: city })
      .eq('id', user.profileId);

    if (!error) {
      updateUser({ clubName: city });
      triggerHaptic('success');
    }

    setIsUpdatingRegion(false);
    setCitizenId('');
    setStep('main');
  };

  if (!user) return null;

  if (step === 'currentPasscode') {
    return (
      <PasscodeInput
        onComplete={handleVerifyCurrentPasscode}
        onCancel={() => setStep('main')}
        title="Verify Identity"
        subtitle="Enter your current passcode"
        error={passcodeError}
      />
    );
  }

  if (step === 'faceid') {
    return (
      <FaceIDAnimation
        onComplete={handleFaceIDComplete}
      />
    );
  }

  if (step === 'newPasscode') {
    return (
      <PasscodeInput
        onComplete={handleNewPasscode}
        onCancel={() => setStep('changeMethod')}
        title="New Passcode"
        subtitle="Enter a 4-digit passcode"
      />
    );
  }

  if (step === 'confirmPasscode') {
    return (
      <PasscodeInput
        onComplete={handleConfirmPasscode}
        onCancel={() => {
          setNewPasscode('');
          setStep('newPasscode');
        }}
        title="Confirm Passcode"
        subtitle="Re-enter your 4-digit passcode"
        error={passcodeError}
      />
    );
  }

  if (step === 'changeMethod') {
    return (
      <div className="min-h-screen bg-background p-4 md:p-6 gradient-mesh">
        <div className="max-w-md mx-auto space-y-8">
          <div className="flex items-center justify-between animate-fade-in">
            <div className="flex items-center gap-4">
              <HapticButton variant="ghost" size="icon" onClick={() => setStep('main')} className="rounded-full">
                <ArrowLeft className="w-5 h-5" />
              </HapticButton>
              <h1 className="text-xl font-bold text-foreground">Verification Method</h1>
            </div>
          </div>

          <div className="space-y-4">
            <HapticButton
              variant="outline"
              className={`w-full h-20 rounded-2xl glass-card border-0 flex items-center justify-start gap-4 px-6 animate-fade-in-up ${
                user.verificationMethod === 'faceid' ? 'border border-primary/50' : ''
              }`}
              style={{ animationDelay: '0.1s' }}
              onClick={handleSelectFaceID}
            >
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <Fingerprint className="w-6 h-6 text-primary" />
              </div>
              <div className="text-left flex-1">
                <p className="font-semibold text-foreground">Face ID</p>
                <p className="text-sm text-muted-foreground">Quick and secure facial recognition</p>
              </div>
              {user.verificationMethod === 'faceid' && (
                <div className="w-3 h-3 rounded-full bg-primary" />
              )}
            </HapticButton>

            <HapticButton
              variant="outline"
              className={`w-full h-20 rounded-2xl glass-card border-0 flex items-center justify-start gap-4 px-6 animate-fade-in-up ${
                user.verificationMethod === 'passcode' ? 'border border-primary/50' : ''
              }`}
              style={{ animationDelay: '0.15s' }}
              onClick={handleSelectPasscode}
            >
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                <KeyRound className="w-6 h-6 text-primary" />
              </div>
              <div className="text-left flex-1">
                <p className="font-semibold text-foreground">Passcode</p>
                <p className="text-sm text-muted-foreground">4-digit security code</p>
              </div>
              {user.verificationMethod === 'passcode' && (
                <div className="w-3 h-3 rounded-full bg-primary" />
              )}
            </HapticButton>
          </div>
        </div>
      </div>
    );
  }


  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-8">
        <h1 className="text-2xl font-bold text-foreground animate-fade-in">Settings</h1>

        {/* Profile Section */}
        <div className="glass-card rounded-2xl p-6 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <div className="flex items-center gap-4">
            <ProfilePictureUpload
              currentAvatarUrl={user.avatarUrl}
              username={user.username}
              onUploadComplete={(url) => updateUser({ avatarUrl: url })}
            />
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
            onClick={() => setStep('changeRegion')}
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
                  {preferredCurrency === AUTO_CURRENCY
                    ? `Auto — ${currencyForProfile(user.clubName).name}`
                    : `${currencyForProfile(user.clubName, preferredCurrency).name} · ${formatWithCurrency(1000, currencyForProfile(user.clubName, preferredCurrency))} per 1,000 CRS`}
                </p>
              </div>
            </div>
            <Select
              value={preferredCurrency}
              onValueChange={handleCurrencyChange}
              disabled={savingCurrency}
            >
              <SelectTrigger className="h-10 w-[130px] rounded-xl shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO_CURRENCY}>Auto</SelectItem>
                {ALL_CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.symbol} {c.code} — {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
                onClick={() => switchAccountType('checking')}
                disabled={switchingType}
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
                onClick={() => switchAccountType('business')}
                disabled={switchingType}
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
            onClick={handleChangeVerificationMethod}
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <Shield className="w-5 h-5 text-primary" />
              </div>
              <div className="text-left">
                <p className="font-medium text-foreground">Verification Method</p>
                <p className="text-sm text-muted-foreground capitalize">
                  {user.verificationMethod === 'faceid' ? 'Face ID' : 'Passcode'}
                </p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-muted-foreground" />
          </HapticButton>

          {user.verificationMethod === 'passcode' && (
            <HapticButton
              variant="ghost"
              className="w-full h-16 rounded-xl glass-card flex items-center justify-between px-4 animate-fade-in-up"
              style={{ animationDelay: '0.2s' }}
              onClick={() => setStep('currentPasscode')}
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <KeyRound className="w-5 h-5 text-primary" />
                </div>
                <div className="text-left">
                  <p className="font-medium text-foreground">Change Passcode</p>
                  <p className="text-sm text-muted-foreground">Update your 4-digit code</p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-muted-foreground" />
            </HapticButton>
          )}
        </div>

        {/* Appearance Section */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Appearance</h2>
          
          <div className="animate-fade-in-up" style={{ animationDelay: '0.22s' }}>
            <AppIconUpload
              currentIconUrl={customAppIcon || undefined}
              onIconChange={(url) => setCustomAppIcon(url)}
            />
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
                  {isNotificationSupported() ? 'Receive transaction alerts' : 'Not supported on this device'}
                </p>
              </div>
            </div>
            <Switch
              id="notifications"
              checked={notificationsEnabled}
              onCheckedChange={handleToggleNotifications}
              disabled={!isNotificationSupported()}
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
                <p className="font-medium text-foreground">
                  {robloxLink.user_id ? `Linked: ${robloxLink.username || robloxLink.user_id}` : 'Not Linked'}
                </p>
                <p className="text-xs text-muted-foreground">
                  Sync transactions with your Roblox PhonixPay game
                </p>
              </div>
            </div>

            {robloxLink.user_id ? (
              <HapticButton variant="outline" className="w-full" onClick={unlinkRoblox}>
                <Unlink className="w-4 h-4 mr-2" />
                Unlink Roblox Account
              </HapticButton>
            ) : linkCode ? (
              <div className="space-y-3">
                <div className="bg-card/80 border border-border rounded-xl p-4 text-center">
                  <p className="text-xs text-muted-foreground mb-2">Your link code (valid 15 min)</p>
                  <p className="text-3xl font-mono font-bold text-primary tracking-widest">{linkCode}</p>
                </div>
                <HapticButton
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    navigator.clipboard.writeText(linkCode);
                    toast.success('Code copied');
                  }}
                >
                  <Copy className="w-4 h-4 mr-2" />
                  Copy Code
                </HapticButton>
                <p className="text-xs text-muted-foreground text-center">
                  In Roblox, type <code className="text-foreground">/link {linkCode}</code> in the chat
                </p>
              </div>
            ) : (
              <HapticButton className="w-full" onClick={generateLinkCode} disabled={generatingCode}>
                <Gamepad2 className="w-4 h-4 mr-2" />
                {generatingCode ? 'Generating...' : 'Generate Link Code'}
              </HapticButton>
            )}
          </div>
        </div>

        {/* Connected Apps */}
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Connected Apps</h2>
          <div className="glass-card rounded-2xl p-4 space-y-3 animate-fade-in-up" style={{ animationDelay: '0.29s' }}>
            {connections.length === 0 ? (
              <div className="text-center py-4 text-sm text-muted-foreground">
                <Link2 className="w-6 h-6 mx-auto mb-2 opacity-50" />
                No external apps connected yet.
                <p className="text-xs mt-1">See the API tab for how to connect sites.</p>
              </div>
            ) : connections.map((c) => (
              <div key={c.id} className="flex items-start gap-3 p-3 rounded-xl bg-muted/30">
                <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                  <Link2 className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm truncate">{c.app_name}</p>
                  {c.app_url && <p className="text-[11px] text-muted-foreground truncate">{c.app_url}</p>}
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Permissions: {(c.scopes || []).join(', ')}
                  </p>
                </div>
                <HapticButton variant="ghost" size="icon" className="text-destructive" onClick={() => revokeConnection(c.id)}>
                  <Trash2 className="w-4 h-4" />
                </HapticButton>
              </div>
            ))}
          </div>
        </div>

        {/* App Info */}
        <div className="text-center pt-4 animate-fade-in">
          <p className="text-sm text-muted-foreground">PhonixPay v1.0.0</p>
        </div>
      </div>
    </div>
  );
};

export default Settings;
