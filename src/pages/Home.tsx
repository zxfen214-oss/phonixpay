import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, History, Settings, CreditCard, Receipt, Bell, ShieldCheck } from 'lucide-react';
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
  const [isAdmin, setIsAdmin] = useState(false);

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

    // Check if admin
    if (userData.profileId) {
      supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userData.profileId)
        .eq('role', 'admin')
        .maybeSingle()
        .then(({ data }) => {
          if (data) setIsAdmin(true);
        });
    }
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
          try {
            const audio = new Audio('/sounds/cha-ching.mp3');
            audio.play().catch(() => {});
          } catch {}
          toast.success(`You just made a sale of ${product_name}!`, { duration: 5000 });
          sendNotification('Sale Made! 💰', {
            body: `You just made a sale of ${product_name}!`,
            tag: 'sale-notification',
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user?.profileId]);

  if (!user) return null;

  const actions = [
    { label: 'Send', icon: ArrowUpRight, route: '/transfer', color: 'text-primary', bg: 'bg-primary/10' },
    { label: 'Receive', icon: ArrowDownLeft, route: '/receive', color: 'text-success', bg: 'bg-success/10' },
    { label: 'Bills', icon: Receipt, route: '/bills', color: 'text-orange-500', bg: 'bg-orange-500/10' },
    { label: 'Cards', icon: CreditCard, route: '/virtual-cards', color: 'text-accent', bg: 'bg-accent/10' },
    { label: 'History', icon: History, route: '/transactions', color: 'text-muted-foreground', bg: 'bg-muted' },
    { label: 'Sales', icon: Bell, route: '/sales-history', color: 'text-success', bg: 'bg-success/10' },
  ];

  return (
    <div className="min-h-screen bg-background p-4 md:p-6 gradient-mesh">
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
            {isAdmin && (
              <HapticButton variant="ghost" size="icon" onClick={() => navigate('/admin')} className="rounded-full">
                <ShieldCheck className="w-5 h-5 text-primary" />
              </HapticButton>
            )}
            <NotificationToggle />
            <HapticButton variant="ghost" size="icon" onClick={() => navigate('/settings')} className="rounded-full">
              <Settings className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>

        {/* Balance Card */}
        <div className="relative overflow-hidden gradient-primary text-primary-foreground rounded-3xl p-8 space-y-3 animate-fade-in-up glow-ring" style={{ animationDelay: '0.1s' }}>
          <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent pointer-events-none" />
          <div className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-white/5 blur-2xl pointer-events-none" />
          <p className="text-sm opacity-90 font-medium relative z-10">Current Balance</p>
          <p className="text-4xl font-bold tracking-tight relative z-10">{formatBalance(user.balance)}</p>
          <p className="text-xs opacity-75 relative z-10">{user.clubName}</p>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-3 gap-3">
          {actions.map((action, i) => (
            <HapticButton
              key={action.label}
              variant="outline"
              className="h-24 flex-col gap-2 rounded-2xl glass-card border-0 hover:border-primary/30 transition-all animate-fade-in-up"
              style={{ animationDelay: `${0.2 + i * 0.05}s` }}
              onClick={() => navigate(action.route)}
            >
              <div className={`w-11 h-11 rounded-xl ${action.bg} flex items-center justify-center`}>
                <action.icon className={`w-5 h-5 ${action.color}`} />
              </div>
              <span className="font-semibold text-xs text-foreground">{action.label}</span>
            </HapticButton>
          ))}
        </div>
      </div>

      <NotificationPrompt />
    </div>
  );
};

export default Home;
