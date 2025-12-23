import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft } from 'lucide-react';
import FaceIDAnimation from '@/components/FaceIDAnimation';
import ThemeToggle from '@/components/ThemeToggle';
import { getRandomizedBalance, formatBalance } from '@/lib/balanceUtils';
import phonixpayLogo from '@/assets/phonixpay-logo.png';

const Transfer = () => {
  const navigate = useNavigate();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [formData, setFormData] = useState({
    recipient: '',
    amount: '',
  });
  const [phase, setPhase] = useState<'form' | 'verifying' | 'success'>('form');
  const [user, setUser] = useState<any>(null);

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) {
      navigate('/');
      return;
    }
    const userData = JSON.parse(storedUser);
    userData.balance = getRandomizedBalance(userData.clubName);
    setUser(userData);
  }, [navigate]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const isFormValid = formData.recipient && formData.amount && parseFloat(formData.amount) > 0;

  const handleSubmit = () => {
    if (isFormValid) {
      setPhase('verifying');
    }
  };

  const handleSoundTrigger = () => {
    audioRef.current = new Audio('https://www.myinstants.com/media/sounds/apple-pay.mp3');
    audioRef.current.play().catch(() => {});
  };

  const handleVerificationComplete = () => {
    const amount = parseFloat(formData.amount);
    const updatedUser = {
      ...user,
      balance: user.balance - amount,
      transactions: [
        {
          id: Date.now(),
          type: 'sent',
          recipient: formData.recipient,
          amount: amount,
          date: new Date().toISOString(),
        },
        ...(user.transactions || [])
      ]
    };
    localStorage.setItem('phoenixpay_user', JSON.stringify(updatedUser));
    setUser(updatedUser);
    setPhase('success');
  };

  if (!user) return null;

  if (phase === 'verifying') {
    return <FaceIDAnimation onComplete={handleVerificationComplete} onSoundTrigger={handleSoundTrigger} />;
  }

  if (phase === 'success') {
    const amount = parseFloat(formData.amount);
    const now = new Date();
    const transactionId = `PX${Date.now().toString().slice(-8)}`;
    
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div className="w-24 h-24 mx-auto rounded-full bg-success flex items-center justify-center shadow-lg">
            <svg className="w-12 h-12 text-success-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </div>
          
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-foreground">Transfer Successful</h1>
            <p className="text-muted-foreground">Your money has been sent</p>
          </div>

          <div className="glass-card rounded-2xl p-6 space-y-4 text-left">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Amount</span>
              <span className="font-semibold text-foreground">${amount.toLocaleString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">To</span>
              <span className="font-semibold text-foreground">{formData.recipient}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Date</span>
              <span className="font-semibold text-foreground">{now.toLocaleDateString()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Time</span>
              <span className="font-semibold text-foreground">{now.toLocaleTimeString()}</span>
            </div>
            <div className="border-t border-border pt-4 flex justify-between">
              <span className="text-muted-foreground">Transaction ID</span>
              <span className="font-mono text-sm text-foreground">{transactionId}</span>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2">
            <img src={phonixpayLogo} alt="PhonixPay" className="w-8 h-8 rounded-lg object-cover" />
            <span className="text-sm font-semibold text-muted-foreground">PhonixPay</span>
          </div>

          <p className="text-xs text-muted-foreground">
            Screenshot this page as proof of payment
          </p>

          <Button 
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold" 
            onClick={() => navigate('/home')}
          >
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => navigate('/home')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <h1 className="text-xl font-bold text-foreground">Transfer</h1>
          </div>
          <ThemeToggle />
        </div>

        <div className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="recipient" className="text-sm font-medium">Recipient Username</Label>
            <Input
              id="recipient"
              name="recipient"
              placeholder="Enter username"
              value={formData.recipient}
              onChange={handleInputChange}
              className="h-12 rounded-xl"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="amount" className="text-sm font-medium">Amount</Label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">$</span>
              <Input
                id="amount"
                name="amount"
                type="number"
                placeholder="0.00"
                className="pl-8 h-12 rounded-xl"
                value={formData.amount}
                onChange={handleInputChange}
              />
            </div>
            <p className="text-sm text-muted-foreground">
              Available: {formatBalance(user.balance)}
            </p>
          </div>

          <Button
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
            disabled={!isFormValid}
            onClick={handleSubmit}
          >
            Continue
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Transfer;
