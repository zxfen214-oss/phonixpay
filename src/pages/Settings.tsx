import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Fingerprint, KeyRound, Bell, BellOff, ChevronRight, Shield, LogOut, MapPin, Check } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import PasscodeInput from '@/components/PasscodeInput';
import FaceIDAnimation from '@/components/FaceIDAnimation';
import ProfilePictureUpload from '@/components/ProfilePictureUpload';
import AppIconUpload from '@/components/AppIconUpload';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { 
  isNotificationSupported, 
  getNotificationPermission, 
  requestNotificationPermission 
} from '@/lib/notifications';
import { supabase } from '@/integrations/supabase/client';
import { triggerHaptic } from '@/lib/haptics';

const CLUBS = [
  { id: 'CC Club', name: 'CC Club', description: 'Cards, AMEX, Stripe, Bank Deposit' },
  { id: 'CV Club', name: 'CV Club', description: 'Cards, AMEX, Stripe, Bank Deposit' },
  { id: 'BCC Club', name: 'BCC Club', description: 'Cards, AMEX, Stripe, Bank Deposit' },
  { id: 'QI Club', name: 'QI Club', description: 'Cards, Stripe, Bank Deposit' },
  { id: 'IQ Club', name: 'IQ Club', description: 'Stripe, Bank Deposit' },
  { id: 'ADB Club', name: 'ADB Club', description: 'Stripe only' },
];

const Settings = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [customAppIcon, setCustomAppIcon] = useState<string | null>(null);
  const [step, setStep] = useState<'main' | 'changeMethod' | 'newPasscode' | 'confirmPasscode' | 'currentPasscode' | 'faceid' | 'selectRegion'>('main');
  const [newPasscode, setNewPasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState<string>();
  const [isUpdatingRegion, setIsUpdatingRegion] = useState(false);

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !storedUser) {
      navigate('/');
      return;
    }
    setUser(JSON.parse(storedUser));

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

  const handleSelectRegion = async (clubName: string) => {
    if (!user.profileId || clubName === user.clubName) return;
    
    setIsUpdatingRegion(true);
    triggerHaptic('medium');
    
    // Update in database
    const { error } = await supabase
      .from('profiles')
      .update({ club_name: clubName })
      .eq('id', user.profileId);
    
    if (!error) {
      updateUser({ clubName });
      triggerHaptic('success');
    }
    
    setIsUpdatingRegion(false);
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
      <div className="min-h-screen bg-background p-4 md:p-6">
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
              className={`w-full h-20 rounded-2xl glass-card flex items-center justify-start gap-4 px-6 animate-fade-in-up ${
                user.verificationMethod === 'faceid' ? 'border-primary' : ''
              }`}
              style={{ animationDelay: '0.1s' }}
              onClick={handleSelectFaceID}
            >
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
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
              className={`w-full h-20 rounded-2xl glass-card flex items-center justify-start gap-4 px-6 animate-fade-in-up ${
                user.verificationMethod === 'passcode' ? 'border-primary' : ''
              }`}
              style={{ animationDelay: '0.15s' }}
              onClick={handleSelectPasscode}
            >
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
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

  if (step === 'selectRegion') {
    return (
      <div className="min-h-screen bg-background p-4 md:p-6">
        <div className="max-w-md mx-auto space-y-8">
          <div className="flex items-center justify-between animate-fade-in">
            <div className="flex items-center gap-4">
              <HapticButton variant="ghost" size="icon" onClick={() => setStep('main')} className="rounded-full">
                <ArrowLeft className="w-5 h-5" />
              </HapticButton>
              <h1 className="text-xl font-bold text-foreground">Select Region</h1>
            </div>
          </div>

          <p className="text-sm text-muted-foreground animate-fade-in" style={{ animationDelay: '0.05s' }}>
            Your region determines which payment methods are available for your checkout pages.
          </p>

          <div className="space-y-3">
            {CLUBS.map((club, index) => (
              <HapticButton
                key={club.id}
                variant="outline"
                className={`w-full h-auto py-4 rounded-2xl glass-card flex items-center justify-start gap-4 px-6 animate-fade-in-up ${
                  user.clubName === club.id ? 'border-primary bg-primary/5' : ''
                }`}
                style={{ animationDelay: `${0.1 + index * 0.05}s` }}
                onClick={() => handleSelectRegion(club.id)}
                disabled={isUpdatingRegion}
              >
                <div className={`w-12 h-12 rounded-full flex items-center justify-center ${
                  user.clubName === club.id ? 'bg-primary/10' : 'bg-muted'
                }`}>
                  <MapPin className={`w-6 h-6 ${user.clubName === club.id ? 'text-primary' : 'text-muted-foreground'}`} />
                </div>
                <div className="text-left flex-1">
                  <p className="font-semibold text-foreground">{club.name}</p>
                  <p className="text-xs text-muted-foreground">{club.description}</p>
                </div>
                {user.clubName === club.id && (
                  <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center">
                    <Check className="w-4 h-4 text-primary-foreground" />
                  </div>
                )}
              </HapticButton>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center animate-fade-in">
          <div className="flex items-center gap-4">
            <HapticButton variant="ghost" size="icon" onClick={() => navigate('/home')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </HapticButton>
            <h1 className="text-xl font-bold text-foreground">Settings</h1>
          </div>
        </div>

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
            onClick={() => setStep('selectRegion')}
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
            <ChevronRight className="w-5 h-5 text-muted-foreground" />
          </HapticButton>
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

        {/* Logout Section */}
        <div className="pt-4">
          <HapticButton
            variant="destructive"
            className="w-full h-12 rounded-xl font-semibold animate-fade-in-up"
            style={{ animationDelay: '0.3s' }}
            onClick={handleLogout}
          >
            <LogOut className="w-5 h-5 mr-2" />
            Log Out
          </HapticButton>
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
