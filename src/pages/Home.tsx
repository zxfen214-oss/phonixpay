import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, History, Settings, CreditCard, Receipt, Bell } from 'lucide-react';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import NotificationPrompt, { NotificationToggle } from '@/components/NotificationPrompt';
import { getRandomizedBalance, formatBalance } from '@/lib/balanceUtils';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { sendNotification } from '@/lib/notifications';

const Home = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<{ username: string; clubName: string; balance: number; profileId?: string } | null>(null);
  const chachingAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !storedUser) {
      navigate('/');
      return;
    }
    const userData = JSON.parse(storedUser);
    userData.balance = getRandomizedBalance(userData.clubName);
    setUser(userData);
  }, [navigate]);

  // Subscribe to sale notifications via realtime
  useEffect(() => {
    if (!user?.profileId) return;

    const channel = supabase
      .channel('sale-notifications')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'sale_notifications',
          filter: `profile_id=eq.${user.profileId}`,
        },
        (payload) => {
          const { product_name } = payload.new as { product_name: string };
          
          // Play cha-ching sound
          try {
            const audio = new Audio('/sounds/cha-ching.mp3');
            audio.play().catch(() => {});
          } catch {}

          // Show toast
          toast.success(`You just made a sale of ${product_name}!`, {
            duration: 5000,
          });

          // Also send browser notification
          sendNotification('Sale Made! 💰', {
            body: `You just made a sale of ${product_name}!`,
            tag: 'sale-notification',
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.profileId]);

  if (!user) return null;

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between animate-fade-in">
          <div className="flex items-center gap-4">
            <PhonixLogo size="lg" />
            <div>
              <p className="text-sm text-muted-foreground">Welcome back</p>
              <p className="font-semibold text-lg text-foreground">{user.username}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <NotificationToggle />
            <HapticButton variant="ghost" size="icon" onClick={() => navigate('/settings')} className="rounded-full">
              <Settings className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>

        {/* Balance Card */}
        <div className="gradient-primary text-primary-foreground rounded-2xl p-8 space-y-3 shadow-xl animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
          <p className="text-sm opacity-90 font-medium">Current Balance</p>
          <p className="text-4xl font-bold tracking-tight">{formatBalance(user.balance)}</p>
          <p className="text-xs opacity-75">{user.clubName}</p>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-6 gap-2">
          <HapticButton
            variant="outline"
            className="h-24 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all animate-fade-in-up"
            style={{ animationDelay: '0.2s' }}
            onClick={() => navigate('/transfer')}
          >
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5 text-primary" />
            </div>
            <span className="font-semibold text-xs">Send</span>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="h-24 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all animate-fade-in-up"
            style={{ animationDelay: '0.25s' }}
            onClick={() => navigate('/receive')}
          >
            <div className="w-10 h-10 rounded-full bg-success/10 flex items-center justify-center">
              <ArrowDownLeft className="w-5 h-5 text-success" />
            </div>
            <span className="font-semibold text-xs">Receive</span>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="h-24 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all animate-fade-in-up"
            style={{ animationDelay: '0.3s' }}
            onClick={() => navigate('/bills')}
          >
            <div className="w-10 h-10 rounded-full bg-orange-500/10 flex items-center justify-center">
              <Receipt className="w-5 h-5 text-orange-500" />
            </div>
            <span className="font-semibold text-xs">Bills</span>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="h-24 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all animate-fade-in-up"
            style={{ animationDelay: '0.35s' }}
            onClick={() => navigate('/virtual-cards')}
          >
            <div className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center">
              <CreditCard className="w-5 h-5 text-accent" />
            </div>
            <span className="font-semibold text-xs">Cards</span>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="h-24 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all animate-fade-in-up"
            style={{ animationDelay: '0.4s' }}
            onClick={() => navigate('/transactions')}
          >
            <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
              <History className="w-5 h-5 text-muted-foreground" />
            </div>
            <span className="font-semibold text-xs">History</span>
          </HapticButton>

          <HapticButton
            variant="outline"
            className="h-24 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all animate-fade-in-up"
            style={{ animationDelay: '0.45s' }}
            onClick={() => navigate('/sales-history')}
          >
            <div className="w-10 h-10 rounded-full bg-green-500/10 flex items-center justify-center">
              <Bell className="w-5 h-5 text-green-500" />
            </div>
            <span className="font-semibold text-xs">Sales</span>
          </HapticButton>
        </div>
      </div>

      {/* Notification Permission Prompt */}
      <NotificationPrompt />
    </div>
  );
};

export default Home;
