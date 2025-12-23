import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, History, LogOut } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import NotificationPrompt, { NotificationToggle } from '@/components/NotificationPrompt';
import { getRandomizedBalance, formatBalance } from '@/lib/balanceUtils';

const Home = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<{ username: string; clubName: string; balance: number } | null>(null);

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

  const handleLogout = () => {
    navigate('/');
  };

  if (!user) return null;

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <PhonixLogo size="lg" />
            <div>
              <p className="text-sm text-muted-foreground">Welcome back</p>
              <p className="font-semibold text-lg text-foreground">{user.username}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <NotificationToggle />
            <ThemeToggle />
            <HapticButton variant="ghost" size="icon" onClick={handleLogout} className="rounded-full">
              <LogOut className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>

        {/* Balance Card */}
        <div className="gradient-primary text-primary-foreground rounded-2xl p-8 space-y-3 shadow-xl">
          <p className="text-sm opacity-90 font-medium">Current Balance</p>
          <p className="text-4xl font-bold tracking-tight">{formatBalance(user.balance)}</p>
          <p className="text-xs opacity-75">{user.clubName}</p>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-4">
          <HapticButton
            variant="outline"
            className="h-36 flex-col gap-4 rounded-2xl glass-card hover:border-primary/50 transition-all"
            onClick={() => navigate('/transfer')}
          >
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
              <ArrowUpRight className="w-7 h-7 text-primary" />
            </div>
            <span className="font-semibold">Transfer</span>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="h-36 flex-col gap-4 rounded-2xl glass-card hover:border-primary/50 transition-all"
            onClick={() => navigate('/transactions')}
          >
            <div className="w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center">
              <History className="w-7 h-7 text-primary" />
            </div>
            <span className="font-semibold">Transactions</span>
          </HapticButton>
        </div>
      </div>

      {/* Notification Permission Prompt */}
      <NotificationPrompt />
    </div>
  );
};

export default Home;
