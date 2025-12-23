import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft } from 'lucide-react';
import FaceIDAnimation from '@/components/FaceIDAnimation';
import phonixpayLogo from '@/assets/phonixpay-logo.png';

const getBalanceByClub = (clubName: string): number => {
  const club = clubName.toLowerCase().trim();
  
  if (club === 'adb' || club === 'adb club') {
    return 600_000_000_000;
  }
  if (club === 'cc' || club === 'cc club') {
    return 400_000_000_000;
  }
  if (club === 'cv' || club === 'cv club') {
    return 150_000_000_000;
  }
  if (club === 'bcc' || club === 'bcc club') {
    return 80_000_000_000;
  }
  if (club === 'qi' || club === 'qi club') {
    return 120_000_000_000;
  }
  
  return 1000;
};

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
    userData.balance = getBalanceByClub(userData.clubName);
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
    // Play sound 0.2 seconds before animation completes
    audioRef.current = new Audio('https://www.myinstants.com/media/sounds/apple-pay.mp3');
    audioRef.current.play().catch(() => {});
  };

  const handleVerificationComplete = () => {
    // Update balance and transactions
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
          <div className="w-20 h-20 mx-auto rounded-full bg-green-500 flex items-center justify-center">
            <svg className="w-10 h-10 text-background" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17l-5-5" />
            </svg>
          </div>
          
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-foreground">Transfer Successful</h1>
            <p className="text-muted-foreground">Your money has been sent</p>
          </div>

          <div className="bg-muted/50 rounded-xl p-6 space-y-4 text-left">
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

          <div className="flex items-center justify-center gap-2 pt-2">
            <img src={phonixpayLogo} alt="PhonixPay" className="w-6 h-6 rounded object-cover" />
            <span className="text-sm font-medium text-muted-foreground">PhonixPay</span>
          </div>

          <p className="text-xs text-muted-foreground">
            Screenshot this page as proof of payment
          </p>

          <Button className="w-full" onClick={() => navigate('/home')}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-sm mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/home')}>
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <h1 className="text-xl font-semibold text-foreground">Transfer</h1>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="recipient">Recipient Username</Label>
            <Input
              id="recipient"
              name="recipient"
              placeholder="Enter username"
              value={formData.recipient}
              onChange={handleInputChange}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="amount">Amount</Label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
              <Input
                id="amount"
                name="amount"
                type="number"
                placeholder="0.00"
                className="pl-7"
                value={formData.amount}
                onChange={handleInputChange}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Available: ${user.balance.toLocaleString()}
            </p>
          </div>

          <Button
            className="w-full"
            disabled={!isFormValid}
            onClick={handleSubmit}
          >
            Done
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Transfer;
