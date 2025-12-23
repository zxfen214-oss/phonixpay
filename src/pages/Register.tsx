import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import FaceIDScanner from '@/components/FaceIDScanner';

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
      // Store user data in localStorage for demo
      localStorage.setItem('phoenixpay_user', JSON.stringify({
        ...formData,
        balance: 1000,
        transactions: []
      }));
      navigate('/home');
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="text-center space-y-2">
          <div className="w-16 h-16 mx-auto bg-primary rounded-xl flex items-center justify-center">
            <span className="text-2xl font-bold text-primary-foreground">P</span>
          </div>
          <h1 className="text-2xl font-semibold text-foreground">Create Account</h1>
          <p className="text-sm text-muted-foreground">Join PhonixPay today</p>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              name="username"
              placeholder="Enter your username"
              value={formData.username}
              onChange={handleInputChange}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="clubName">Club Name</Label>
            <Input
              id="clubName"
              name="clubName"
              placeholder="Enter your club name"
              value={formData.clubName}
              onChange={handleInputChange}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="Enter your email"
              value={formData.email}
              onChange={handleInputChange}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              placeholder="Create a password"
              value={formData.password}
              onChange={handleInputChange}
            />
          </div>

          {!faceIDComplete ? (
            <Button
              className="w-full"
              disabled={!isFormValid}
              onClick={() => setShowFaceID(true)}
            >
              Set up Face ID
            </Button>
          ) : (
            <Button
              className="w-full"
              onClick={handleCreateAccount}
            >
              Create Account
            </Button>
          )}

          {faceIDComplete && (
            <p className="text-center text-sm text-green-600">
              ✓ Face ID configured successfully
            </p>
          )}

          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link to="/login" className="text-primary hover:underline">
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
