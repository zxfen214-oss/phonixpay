import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, DollarSign, TrendingUp, Activity, Sparkles, ChevronRight, WalletCards, Landmark, ReceiptText } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import NotificationPrompt, { NotificationToggle } from '@/components/NotificationPrompt';
import { formatBalance } from '@/lib/balanceUtils';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { sendNotification } from '@/lib/notifications';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { Card, CardContent } from '@/components/ui/card';

interface Transaction {
  id: string;
  transaction_id: string;
  type: string;
  recipient_username: string | null;
  sender_username: string | null;
  amount: number;
  created_at: string;
}

interface SaleNotification {
  id: string;
  product_name: string;
  amount: number;
  created_at: string;
}

type UnifiedItem = {
  id: string;
  type: 'sent' | 'received' | 'sale';
  title: string;
  amount: number;
  created_at: string;
  status: string;
};

const Home = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [items, setItems] = useState<UnifiedItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'sent' | 'received' | 'sale'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !storedUser) {
      navigate('/');
      return;
    }
    const userData = JSON.parse(storedUser);
    
    // Always load balance from DB
    const loadBalance = async () => {
      if (userData.profileId) {
        const { data } = await supabase
          .from('profiles')
          .select('balance')
          .eq('id', userData.profileId)
          .maybeSingle();
        
        if (data) {
          userData.balance = data.balance;
        }
        setUser({ ...userData });
        // Update localStorage with current balance
        localStorage.setItem('phoenixpay_user', JSON.stringify({ ...userData, balance: userData.balance }));
        loadUnifiedHistory(userData.profileId);
      } else {
        setUser(userData);
      }
    };
    loadBalance();
  }, [navigate]);

  // Subscribe to sale notifications via realtime
  useEffect(() => {
    if (!user?.profileId) return;
    const channel = supabase
      .channel('sale-notifications')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sale_notifications', filter: `profile_id=eq.${user.profileId}` },
        (payload) => {
          const { product_name } = payload.new as { product_name: string };
          try { new Audio('/sounds/cha-ching.mp3').play().catch(() => {}); } catch {}
          toast.success(`You just made a sale of ${product_name}!`, { duration: 5000 });
          sendNotification('Sale Made! 💰', { body: `You just made a sale of ${product_name}!`, tag: 'sale-notification' });
        }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user?.profileId]);

  const loadUnifiedHistory = async (profileId: string) => {
    setLoading(true);
    const [txRes, saleRes] = await Promise.all([
      supabase.from('transactions').select('*').eq('profile_id', profileId).order('created_at', { ascending: false }).limit(20),
      supabase.from('sale_notifications').select('*').eq('profile_id', profileId).order('created_at', { ascending: false }).limit(20),
    ]);

    const txItems: UnifiedItem[] = (txRes.data || []).map((tx: Transaction) => ({
      id: tx.id,
      type: tx.type === 'sent' ? 'sent' : 'received',
      title: tx.type === 'sent' ? `Sent to ${tx.recipient_username}` : `Received from ${tx.sender_username}`,
      amount: tx.amount,
      created_at: tx.created_at,
      status: 'Completed',
    }));

    const saleItems: UnifiedItem[] = (saleRes.data || []).map((s: SaleNotification) => ({
      id: s.id,
      type: 'sale',
      title: `Sale: ${s.product_name}`,
      amount: s.amount,
      created_at: s.created_at,
      status: 'Completed',
    }));

    const all = [...txItems, ...saleItems].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    setItems(all);
    setLoading(false);
  };

  const filtered = filter === 'all' ? items : items.filter((i) => i.type === filter);
  const totalInflow = useMemo(
    () => items.filter((item) => item.type !== 'sent').reduce((sum, item) => sum + item.amount, 0),
    [items]
  );
  const totalOutflow = useMemo(
    () => items.filter((item) => item.type === 'sent').reduce((sum, item) => sum + item.amount, 0),
    [items]
  );
  const salesCount = useMemo(() => items.filter((item) => item.type === 'sale').length, [items]);
  const recentWindow = filtered.slice(0, 8);

  const getIcon = (type: string) => {
    if (type === 'sent') return <ArrowUpRight className="w-4 h-4 text-destructive" />;
    if (type === 'received') return <ArrowDownLeft className="w-4 h-4 text-success" />;
    return <DollarSign className="w-4 h-4 text-success" />;
  };

  const getIconBg = (type: string) => {
    if (type === 'sent') return 'bg-destructive/10';
    return 'bg-success/10';
  };

  if (!user) return null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-4 md:px-8 md:py-8">
      <section className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="relative overflow-hidden rounded-3xl gradient-primary px-5 py-6 text-primary-foreground shadow-xl glow-ring md:px-7 md:py-8 animate-fade-in-up">
          <div className="absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-white/5" />
          <div className="absolute -right-10 top-0 h-40 w-40 rounded-full bg-white/10 blur-3xl" />
          <div className="relative z-10 flex h-full flex-col justify-between gap-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.24em] opacity-75">PhonixPay Account Center</p>
                <h1 className="mt-3 text-4xl font-black leading-none md:text-5xl">Welcome back, @{user.username}</h1>
                <p className="mt-3 max-w-xl text-sm opacity-85 md:text-base">Your wallet, activity, and checkout performance in one live overview.</p>
              </div>
              <div className="flex items-center gap-2 rounded-full bg-white/15 px-3 py-2 text-xs font-semibold backdrop-blur-md animate-float">
                <Sparkles className="h-3.5 w-3.5" />
                {user.clubName}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-white/12 p-4 backdrop-blur-md">
                <p className="text-xs uppercase tracking-[0.18em] opacity-70">Balance</p>
                <p className="mt-2 text-3xl font-black md:text-4xl">{formatBalance(user.balance)}</p>
              </div>
              <div className="rounded-2xl bg-white/12 p-4 backdrop-blur-md">
                <p className="text-xs uppercase tracking-[0.18em] opacity-70">Money In</p>
                <p className="mt-2 text-2xl font-black">+${formatNumberWithCommas(totalInflow.toString())}</p>
              </div>
              <div className="rounded-2xl bg-white/12 p-4 backdrop-blur-md">
                <p className="text-xs uppercase tracking-[0.18em] opacity-70">Money Out</p>
                <p className="mt-2 text-2xl font-black">-${formatNumberWithCommas(totalOutflow.toString())}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:max-w-md">
              <HapticButton className="h-14 rounded-2xl bg-card text-card-foreground hover:bg-card/90 font-semibold" onClick={() => navigate('/transfer')}>
                <ArrowUpRight className="h-5 w-5" />
                Send Money
              </HapticButton>
              <HapticButton variant="outline" className="h-14 rounded-2xl border-white/20 bg-white/10 text-primary-foreground hover:bg-white/20 font-semibold" onClick={() => navigate('/receive')}>
                <ArrowDownLeft className="h-5 w-5" />
                Receive
              </HapticButton>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <Card className="rounded-3xl border-border/40 animate-fade-in-up">
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Live Snapshot</p>
                  <p className="mt-1 text-2xl font-black text-foreground">{items.length}</p>
                </div>
                <div className="rounded-2xl bg-primary/10 p-3 text-primary">
                  <Activity className="h-5 w-5" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-secondary p-3">
                  <ReceiptText className="mx-auto h-4 w-4 text-primary" />
                  <p className="mt-2 text-lg font-bold">{salesCount}</p>
                  <p className="text-[11px] text-muted-foreground">Sales</p>
                </div>
                <div className="rounded-2xl bg-secondary p-3">
                  <WalletCards className="mx-auto h-4 w-4 text-primary" />
                  <p className="mt-2 text-lg font-bold">{items.filter((i) => i.type === 'received').length}</p>
                  <p className="text-[11px] text-muted-foreground">Received</p>
                </div>
                <div className="rounded-2xl bg-secondary p-3">
                  <Landmark className="mx-auto h-4 w-4 text-primary" />
                  <p className="mt-2 text-lg font-bold">{items.filter((i) => i.type === 'sent').length}</p>
                  <p className="text-[11px] text-muted-foreground">Sent</p>
                </div>
              </div>
              <div className="rounded-2xl bg-secondary p-4">
                <p className="text-xs text-muted-foreground">Status</p>
                <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-foreground">
                  <TrendingUp className="h-4 w-4 text-success" />
                  Account is active and syncing
                </div>
              </div>
            </CardContent>
          </Card>

          <NotificationToggle />
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3 animate-fade-in-up">
        <Card className="rounded-3xl border-border/40 md:col-span-2">
          <CardContent className="p-5 md:p-6">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Recent Activity</p>
                <h2 className="mt-1 text-2xl font-black text-foreground">Everything happening in your account</h2>
              </div>
              <HapticButton variant="ghost" className="rounded-2xl" onClick={() => navigate('/transactions')}>
                View all
                <ChevronRight className="h-4 w-4" />
              </HapticButton>
            </div>

            <div className="mb-4 flex flex-wrap gap-2">
              {(['all', 'sent', 'received', 'sale'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-2xl px-4 py-2 text-sm font-semibold transition-all ${
                    filter === f
                      ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20'
                      : 'bg-secondary text-secondary-foreground hover:bg-secondary/80'
                  }`}
                >
                  {f === 'all' ? 'All activity' : f === 'sale' ? 'Sales' : f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div key={i} className="rounded-2xl bg-secondary p-4 animate-pulse">
                    <div className="flex items-center gap-3">
                      <div className="h-11 w-11 rounded-2xl bg-muted" />
                      <div className="flex-1 space-y-2">
                        <div className="h-4 w-2/3 rounded bg-muted" />
                        <div className="h-3 w-1/3 rounded bg-muted" />
                      </div>
                      <div className="h-4 w-16 rounded bg-muted" />
                    </div>
                  </div>
                ))}
              </div>
            ) : recentWindow.length === 0 ? (
              <div className="rounded-3xl bg-secondary px-4 py-12 text-center">
                <p className="text-base font-semibold text-foreground">No activity yet</p>
                <p className="mt-1 text-sm text-muted-foreground">Payments, transfers, and sales will show up here.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {recentWindow.map((item, index) => (
                  <div
                    key={item.id}
                    className="flex cursor-pointer items-center gap-3 rounded-2xl border border-border/40 bg-card/70 p-4 transition-all hover:-translate-y-0.5 hover:border-primary/30"
                    style={{ animationDelay: `${index * 0.05}s` }}
                    onClick={() => navigate('/transactions')}
                  >
                    <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${getIconBg(item.type)}`}>
                      {getIcon(item.type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground md:text-base">{item.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </span>
                        <span className="rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">{item.status}</span>
                      </div>
                    </div>
                    <p className={`text-sm font-black md:text-base ${item.type === 'sent' ? 'text-destructive' : 'text-success'}`}>
                      {item.type === 'sent' ? '-' : '+'}${formatNumberWithCommas(item.amount.toString())}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-3xl border-border/40">
          <CardContent className="p-5 md:p-6 space-y-4">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Performance</p>
              <h2 className="mt-1 text-2xl font-black text-foreground">At a glance</h2>
            </div>

            <div className="space-y-3">
              {[
                { label: 'Received volume', value: `+$${formatNumberWithCommas(totalInflow.toString())}` },
                { label: 'Sent volume', value: `-$${formatNumberWithCommas(totalOutflow.toString())}` },
                { label: 'Activity records', value: formatNumberWithCommas(items.length.toString()) },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-secondary p-4">
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p className="mt-1 text-xl font-black text-foreground">{stat.value}</p>
                </div>
              ))}
            </div>

            <HapticButton variant="outline" className="h-12 w-full rounded-2xl font-semibold" onClick={() => navigate('/receive')}>
              Open payment tools
            </HapticButton>
          </CardContent>
        </Card>
      </section>

      <NotificationPrompt />
    </div>
  );
};

export default Home;
