import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import FaceIDScanner from '@/components/FaceIDScanner';
import ThemeToggle from '@/components/ThemeToggle';
import phonixpayLogo from '@/assets/phonixpay-logo.png';

const Register = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    username: '',
    clubName: '',
    email: '',
    password: '',
  });
  const [showFaceID, setShowFaceID] = useState(false);
  const [faceIDComplete, setFaceIDComplete] = useState(false);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const isFormValid = formData.username && formData.clubName && formData.email && formData.password;

  const handleFaceIDComplete = () => {
    setShowFaceID(false);
    setFaceIDComplete(true);
  };

  const handleCreateAccount = () => {
    if (faceIDComplete && isFormValid) {
      localStorage.setItem('phoenixpay_user', JSON.stringify({
        ...formData,
        balance: 1000,
        transactions: []
      }));
      navigate('/home');
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center space-y-4">
          <img 
            src={phonixpayLogo} 
            alt="PhonixPay" 
            className="w-20 h-20 mx-auto rounded-2xl object-cover shadow-xl" 
          />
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

          {!faceIDComplete ? (
            <Button
              className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
              disabled={!isFormValid}
              onClick={() => setShowFaceID(true)}
            >
              Set up Face ID
            </Button>
          ) : (
            <Button
              className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
              onClick={handleCreateAccount}
            >
              Create Account
            </Button>
          )}

          {faceIDComplete && (
            <div className="flex items-center justify-center gap-2 text-success">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              <span className="text-sm font-medium">Face ID configured successfully</span>
            </div>
          )}

          <p className="text-center text-sm text-muted-foreground pt-2">
            Already have an account?{' '}
            <Link to="/login" className="text-primary hover:underline font-medium">
              Log in
            </Link>
          </p>
        </div>
      </div>

      {showFaceID && (
        <FaceIDScanner 
          onComplete={handleFaceIDComplete}
          onCancel={() => setShowFaceID(false)}
        />
      )}
    </div>
  );
};

export default Register;
