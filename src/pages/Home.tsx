import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ArrowUpRight, History, LogOut } from 'lucide-react';

const Home = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<{ username: string; balance: number } | null>(null);

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) {
      navigate('/');
      return;
    }
    setUser(JSON.parse(storedUser));
  }, [navigate]);

  const handleLogout = () => {
    navigate('/');
  };

  if (!user) return null;

  return (
    <div className="min-h-screen bg-background p-4">
      <div className="max-w-sm mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-primary rounded-lg flex items-center justify-center">
              <span className="text-lg font-bold text-primary-foreground">P</span>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Welcome back</p>
              <p className="font-medium text-foreground">{user.username}</p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={handleLogout}>
            <LogOut className="w-5 h-5" />
          </Button>
        </div>

        {/* Balance Card */}
        <div className="bg-primary text-primary-foreground rounded-2xl p-6 space-y-2">
          <p className="text-sm opacity-80">Current Balance</p>
          <p className="text-3xl font-bold">${user.balance.toLocaleString()}</p>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-4">
          <Button
            variant="outline"
            className="h-32 flex-col gap-3 rounded-xl"
            onClick={() => navigate('/transfer')}
          >
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <ArrowUpRight className="w-6 h-6 text-primary" />
            </div>
            <span className="font-medium">Transfer</span>
          </Button>

          <Button
            variant="outline"
            className="h-32 flex-col gap-3 rounded-xl"
            onClick={() => navigate('/transactions')}
          >
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <History className="w-6 h-6 text-primary" />
            </div>
            <span className="font-medium">Transactions</span>
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Home;
