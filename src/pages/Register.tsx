import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Fingerprint, KeyRound, Wallet, Building2 } from 'lucide-react';
import FaceIDScanner from '@/components/FaceIDScanner';
import PasscodeInput from '@/components/PasscodeInput';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { getOrCreateProfile, getProfileByUsername } from '@/lib/database';
import type { AccountType } from '@/lib/accounts';

const CLUBS = ['CC City', 'ADB City', 'IQ City', 'QI City', 'BCC City', 'Huz City', 'CV City', 'MLC City', 'CR City', 'SUS City', 'RLC City'];

const Register = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    username: '',
    clubName: '',
    email: '',
    password: '',
  });
  const [accountType, setAccountType] = useState<AccountType>('checking');
  const [step, setStep] = useState<'form' | 'selectMethod' | 'faceid' | 'passcode' | 'confirmPasscode'>('form');
  const [verificationMethod, setVerificationMethod] = useState<'faceid' | 'passcode'>('faceid');
  const [passcode, setPasscode] = useState<string>('');
  const [passcodeError, setPasscodeError] = useState<string>();
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState('');

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
    setFormError('');
  };

  const isFormValid = formData.username && formData.clubName && formData.email && formData.password;

  const handleContinue = async () => {
    setIsLoading(true);
    setFormError('');
    
    try {
      // Check if username already exists
      const existingProfile = await getProfileByUsername(formData.username);
      if (existingProfile) {
        setFormError('Username already taken. Please choose another.');
        setIsLoading(false);
        return;
      }
      setStep('selectMethod');
    } catch (err) {
      console.error('Error checking username:', err);
      setFormError('An error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFaceIDComplete = async () => {
    setVerificationMethod('faceid');
    await createAccount();
  };

  const handlePasscodeSet = (code: string) => {
    setPasscode(code);
    setStep('confirmPasscode');
  };

  const handlePasscodeConfirm = async (code: string) => {
    if (code === passcode) {
      setVerificationMethod('passcode');
      await createAccount(code);
    } else {
      setPasscodeError('Passcodes do not match');
    }
  };

  const createAccount = async (userPasscode?: string) => {
    setIsLoading(true);
    try {
      // Save to database with password
      const profile = await getOrCreateProfile(
        formData.username, 
        formData.clubName, 
        formData.password,
        userPasscode,
        userPasscode ? 'passcode' : 'faceid',
        accountType
      );
      
      if (!profile) {
        throw new Error('Failed to create profile');
      }

      // Save to localStorage for session
      localStorage.setItem('phoenixpay_logged_in', 'true');
      localStorage.setItem('phoenixpay_user', JSON.stringify({
        username: formData.username,
        clubName: formData.clubName,
        email: formData.email,
        profileId: profile.id,
        balance: profile.balance,
        accountType,
        verificationMethod: userPasscode ? 'passcode' : 'faceid',
        passcode: userPasscode || null,
      }));
      
      navigate('/home');
    } catch (error) {
      console.error('Failed to create account:', error);
      setFormError('Failed to create account. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  if (step === 'faceid') {
    return (
      <FaceIDScanner 
        onComplete={handleFaceIDComplete}
        onCancel={() => setStep('selectMethod')}
      />
    );
  }

  if (step === 'passcode') {
    return (
      <PasscodeInput
        onComplete={handlePasscodeSet}
        onCancel={() => setStep('selectMethod')}
        title="Create Passcode"
        subtitle="Enter a 4-digit passcode"
      />
    );
  }

  if (step === 'confirmPasscode') {
    return (
      <PasscodeInput
        onComplete={handlePasscodeConfirm}
        onCancel={() => {
          setPasscode('');
          setStep('passcode');
        }}
        title="Confirm Passcode"
        subtitle="Re-enter your 4-digit passcode"
        error={passcodeError}
      />
    );
  }

  if (step === 'selectMethod') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-8">
          <div className="text-center space-y-4">
            <PhonixLogo size="lg" className="mx-auto" />
            <div>
              <h1 className="text-2xl font-bold text-foreground">Set Up Security</h1>
              <p className="text-sm text-muted-foreground mt-1">Choose your verification method</p>
            </div>
          </div>

          <div className="space-y-4">
            <HapticButton
              variant="outline"
              className="w-full h-20 rounded-2xl glass-card flex items-center justify-start gap-4 px-6"
              onClick={() => setStep('faceid')}
              disabled={isLoading}
            >
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                <Fingerprint className="w-6 h-6 text-primary" />
              </div>
              <div className="text-left">
                <p className="font-semibold text-foreground">Face ID</p>
                <p className="text-sm text-muted-foreground">Quick and secure facial recognition</p>
              </div>
            </HapticButton>

            <HapticButton
              variant="outline"
              className="w-full h-20 rounded-2xl glass-card flex items-center justify-start gap-4 px-6"
              onClick={() => setStep('passcode')}
              disabled={isLoading}
            >
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                <KeyRound className="w-6 h-6 text-primary" />
              </div>
              <div className="text-left">
                <p className="font-semibold text-foreground">Passcode</p>
                <p className="text-sm text-muted-foreground">4-digit security code</p>
              </div>
            </HapticButton>

            <HapticButton
              variant="ghost"
              className="w-full"
              onClick={() => setStep('form')}
            >
              Back
            </HapticButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center space-y-4">
          <PhonixLogo size="lg" className="mx-auto" />
          <div>
            <h1 className="text-2xl font-bold text-foreground">Create Account</h1>
            <p className="text-sm text-muted-foreground mt-1">Join PhonixPay today</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="username" className="text-sm font-medium">Username</Label>
            <Input
              id="username"
              name="username"
              placeholder="Enter your username"
              value={formData.username}
              onChange={handleInputChange}
              className="h-12 rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-medium">Account Type <span className="text-destructive">*</span></Label>
            <div className="grid grid-cols-2 gap-3">
              {([
                { key: 'checking', title: 'Checking', desc: 'Send, receive & cards', Icon: Wallet },
                { key: 'business', title: 'Business', desc: 'Checkouts & payroll', Icon: Building2 },
              ] as const).map(({ key, title, desc, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAccountType(key)}
                  className={`rounded-2xl border p-4 text-left transition-all ${
                    accountType === key
                      ? 'border-primary bg-primary/10 shadow-[0_0_0_1px_hsl(var(--primary))]'
                      : 'border-border/60 glass-card hover:border-primary/40'
                  }`}
                >
                  <Icon className={`w-5 h-5 mb-2 ${accountType === key ? 'text-primary' : 'text-muted-foreground'}`} />
                  <p className="font-semibold text-sm text-foreground">{title}</p>
                  <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">{desc}</p>
                </button>
              ))}
            </div>
            {accountType === 'business' && (
              <p className="text-[11px] text-muted-foreground">
                Business Accounts can hold up to 1,000,000 CRS. Store extra funds on your cards.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-medium">Region <span className="text-destructive">*</span></Label>
            <Select value={formData.clubName} onValueChange={(val) => { setFormData(prev => ({ ...prev, clubName: val })); setFormError(''); }}>
              <SelectTrigger className="h-12 rounded-xl">
                <SelectValue placeholder="Select your region" />
              </SelectTrigger>
              <SelectContent>
                {CLUBS.map((club) => (
                  <SelectItem key={club} value={club}>{club}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="email" className="text-sm font-medium">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="Enter your email"
              value={formData.email}
              onChange={handleInputChange}
              className="h-12 rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" className="text-sm font-medium">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              placeholder="Create a password"
              value={formData.password}
              onChange={handleInputChange}
              className="h-12 rounded-xl"
            />
          </div>

          {formError && (
            <p className="text-sm text-destructive text-center font-medium animate-shake">{formError}</p>
          )}

          <HapticButton
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
            disabled={!isFormValid || isLoading}
            onClick={handleContinue}
          >
            {isLoading ? 'Checking...' : 'Continue'}
          </HapticButton>

          <p className="text-center text-sm text-muted-foreground pt-2">
            Already have an account?{' '}
            <Link to="/login" className="text-primary hover:underline font-medium">
              Log in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default Register;