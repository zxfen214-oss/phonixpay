import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import VerificationSelector from '@/components/VerificationSelector';
import ThemeToggle from '@/components/ThemeToggle';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';

const Login = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    username: '',
    password: '',
  });
  const [showVerification, setShowVerification] = useState(false);
  const [error, setError] = useState('');

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
    setError('');
  };

  const isFormValid = formData.username && formData.password;

  const handleVerificationComplete = () => {
    setShowVerification(false);
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (storedUser) {
      const user = JSON.parse(storedUser);
      if (user.username === formData.username && user.password === formData.password) {
        // Save login session
        localStorage.setItem('phoenixpay_logged_in', 'true');
        navigate('/home');
      } else {
        setError('Invalid credentials');
      }
    } else {
      setError('User not found');
    }
  };

  const handleContinue = () => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (storedUser) {
      const user = JSON.parse(storedUser);
      if (user.username === formData.username && user.password === formData.password) {
        setShowVerification(true);
      } else {
        setError('Invalid credentials');
      }
    } else {
      setError('User not found');
    }
  };

  const storedUser = localStorage.getItem('phoenixpay_user');
  const userData = storedUser ? JSON.parse(storedUser) : null;

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center space-y-4">
          <PhonixLogo size="lg" className="mx-auto" />
          <div>
            <h1 className="text-2xl font-bold text-foreground">Welcome Back</h1>
            <p className="text-sm text-muted-foreground mt-1">Log in to PhonixPay</p>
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
            <Label htmlFor="password" className="text-sm font-medium">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              placeholder="Enter your password"
              value={formData.password}
              onChange={handleInputChange}
              className="h-12 rounded-xl"
            />
          </div>

          {error && (
            <p className="text-sm text-destructive text-center font-medium">{error}</p>
          )}

          <HapticButton
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
            disabled={!isFormValid}
            onClick={handleContinue}
          >
            Continue
          </HapticButton>

          <div className="text-center pt-2">
            <Link to="/forgot-password" className="text-sm text-primary hover:underline font-medium">
              Forgot Password?
            </Link>
          </div>

          <p className="text-center text-sm text-muted-foreground">
            Don't have an account?{' '}
            <Link to="/register" className="text-primary hover:underline font-medium">
              Register
            </Link>
          </p>
        </div>
      </div>

      {showVerification && (
        <VerificationSelector
          onComplete={handleVerificationComplete}
          onCancel={() => setShowVerification(false)}
          userPasscode={userData?.passcode}
          verificationMethod={userData?.verificationMethod || 'faceid'}
        />
      )}
    </div>
  );
};

export default Login;
