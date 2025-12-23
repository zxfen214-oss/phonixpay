import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Fingerprint, KeyRound } from 'lucide-react';
import FaceIDScanner from '@/components/FaceIDScanner';
import PasscodeInput from '@/components/PasscodeInput';
import ThemeToggle from '@/components/ThemeToggle';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { getOrCreateProfile } from '@/lib/database';

const Register = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    username: '',
    clubName: '',
    email: '',
    password: '',
  });
  const [step, setStep] = useState<'form' | 'selectMethod' | 'faceid' | 'passcode' | 'confirmPasscode'>('form');
  const [verificationMethod, setVerificationMethod] = useState<'faceid' | 'passcode'>('faceid');
  const [passcode, setPasscode] = useState<string>('');
  const [passcodeError, setPasscodeError] = useState<string>();
  const [isLoading, setIsLoading] = useState(false);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const isFormValid = formData.username && formData.clubName && formData.email && formData.password;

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
      // Save to database
      const profile = await getOrCreateProfile(formData.username, formData.clubName);
      
      // Save to localStorage for demo purposes
      localStorage.setItem('phoenixpay_user', JSON.stringify({
        ...formData,
        profileId: profile?.id,
        balance: profile?.balance || 1000,
        transactions: [],
        verificationMethod: userPasscode ? 'passcode' : 'faceid',
        passcode: userPasscode || null,
      }));
      
      navigate('/home');
    } catch (error) {
      console.error('Failed to create account:', error);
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
      <div className="min-h-screen bg-background flex items-center justify-center p-4 relative">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        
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
    <div className="min-h-screen bg-background flex items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      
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
            <Label htmlFor="clubName" className="text-sm font-medium">Club Name</Label>
            <Input
              id="clubName"
              name="clubName"
              placeholder="Enter your club name"
              value={formData.clubName}
              onChange={handleInputChange}
              className="h-12 rounded-xl"
            />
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

          <HapticButton
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
            disabled={!isFormValid || isLoading}
            onClick={() => setStep('selectMethod')}
          >
            Continue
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
