import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, DollarSign, TrendingUp, Eye, EyeOff } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import NotificationPrompt, { NotificationToggle } from '@/components/NotificationPrompt';
import { CRS_CURRENCY, convertCurrency, currencyForClub, formatCurrencyAmount } from '@/lib/currency';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { sendNotification } from '@/lib/notifications';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { formatSmartBalance } from '@/lib/smartBalance';

// Auto-scale font for ultra-large amounts so layouts never break
const amountClass = (n: number) => {
  const len = Math.abs(n).toString().length;
  if (len > 13) return 'text-[11px]';
  if (len > 10) return 'text-xs';
  return 'text-sm';
};
const formatAmount = (n: number) => {
  if (Math.abs(n) >= 1_000_000_000) return formatSmartBalance(Math.abs(n));
  return formatNumberWithCommas(Math.abs(n).toString());
};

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
  const [hidePrivate, setHidePrivate] = useState(false);
  const [hideBalance, setHideBalance] = useState(() => localStorage.getItem('phoenixpay_hide_balance') !== 'false');
  const [showCrs, setShowCrs] = useState(() => localStorage.getItem('phoenixpay_balance_currency') === 'CRS');

  const toggleCurrency = () => {
    setShowCrs((v) => {
      localStorage.setItem('phoenixpay_balance_currency', !v ? 'CRS' : 'LOCAL');
      return !v;
    });
  };

  const toggleBalance = () => {
    setHideBalance((v) => {
      localStorage.setItem('phoenixpay_hide_balance', String(!v));
      return !v;
    });
  };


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
      title: tx.type === 'sent'
        ? `Sent to ${tx.recipient_username}`
        : tx.sender_username?.trim().toLowerCase() === 'con treasury'
          ? 'PhonixPay Payouts'
          : `Received from ${tx.sender_username}`,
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

  if (!user) return null;

  const filtered = filter === 'all' ? items : items.filter((i) => i.type === filter);

  const getIcon = (type: string) => {
    if (type === 'sent') return <ArrowUpRight className="w-4 h-4 text-destructive" />;
    if (type === 'received') return <ArrowDownLeft className="w-4 h-4 text-success" />;
    return <DollarSign className="w-4 h-4 text-success" />;
  };

  const getIconBg = (type: string) => {
    if (type === 'sent') return 'bg-destructive/10';
    return 'bg-success/10';
  };

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const thisMonth = items.filter((i) => new Date(i.created_at) >= monthStart);
  const moneyIn = thisMonth.filter((i) => i.type !== 'sent').reduce((s, i) => s + Number(i.amount), 0);
  const moneyOut = thisMonth.filter((i) => i.type === 'sent').reduce((s, i) => s + Number(i.amount), 0);
  const cur = currencyForClub(user.clubName);
  const copyUsername = async () => {
    try { await navigator.clipboard.writeText(`@${user.username}`); toast.success('Username copied'); } catch { toast.error('Could not copy'); }
  };
  const quickLinks = [
    { label: 'Cards', to: '/virtual-cards' },
    { label: 'Exchange', to: '/exchange' },
    { label: 'Stocks', to: '/stocks' },
    { label: 'Bills', to: '/bills' },
  ];

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{greeting},</p>
          <h1 className="text-2xl font-bold text-foreground">{user.username}</h1>
        </div>
        <button onClick={copyUsername} className="text-xs font-semibold rounded-full border border-border bg-card px-3 py-1.5 text-foreground hover:bg-muted transition-colors">
          Copy @{user.username}
        </button>
      </div>
      {/* Balance Card */}
      <div className="relative overflow-hidden gradient-primary text-white rounded-2xl p-5 md:p-6 animate-balance-in shadow-[0_20px_60px_-20px_hsl(var(--primary)/0.55),0_0_0_1px_hsl(var(--primary)/0.25)]">
        <div className="absolute inset-0 bg-gradient-to-br from-white/15 to-transparent pointer-events-none" />
        <div className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-white/10 blur-2xl pointer-events-none" />
        <div className="relative z-10 space-y-3">
          <div className="flex items-center gap-2">
            <p className="text-xs uppercase tracking-wider opacity-90 font-semibold">Total Balance</p>
            <span className="inline-flex items-center gap-1 bg-white/20 backdrop-blur-sm rounded-full px-2 py-0.5 text-[10px] font-semibold">
              <TrendingUp className="w-2.5 h-2.5" />
              Active
            </span>
            <button
              onClick={toggleCurrency}
              aria-label="Switch currency"
              className="ml-auto inline-flex items-center justify-center h-7 px-2.5 rounded-full bg-white/15 hover:bg-white/25 transition-colors text-[10px] font-bold tracking-wide"
            >
              {showCrs ? CRS_CURRENCY.code : currencyForClub(user.clubName).code}
            </button>
            <button
              onClick={toggleBalance}
              aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
              className="inline-flex items-center justify-center h-7 w-7 rounded-full bg-white/15 hover:bg-white/25 transition-colors"
            >
              {hideBalance ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
          <p
            className="font-display font-bold tracking-tight tabular-nums leading-none text-3xl md:text-4xl break-all"
            style={{ fontVariantNumeric: 'tabular-nums', fontFeatureSettings: '"ss01","cv11","tnum"' }}
          >
            {hideBalance
              ? '••••••'
              : showCrs
                ? `${CRS_CURRENCY.symbol}${formatCurrencyAmount(convertCurrency(user.balance, currencyForClub(user.clubName), CRS_CURRENCY))} ${CRS_CURRENCY.code}`
                : `${currencyForClub(user.clubName).symbol}${formatCurrencyAmount(user.balance)} ${currencyForClub(user.clubName).code}`}
          </p>

          <button
            onClick={() => navigate('/exchange')}
            className="text-xs opacity-80 underline-offset-2 hover:underline text-left"
          >
            {user.clubName} · {currencyForClub(user.clubName).name} · View rates
          </button>
        </div>

        {/* Quick Actions tucked into balance card */}
        <div className="relative z-10 grid grid-cols-2 gap-2.5 mt-5">
          <HapticButton
            className="h-11 rounded-xl bg-white text-primary hover:bg-white/95 font-semibold gap-2 shadow-md"
            onClick={() => navigate('/transfer')}
          >
            <ArrowUpRight className="w-4 h-4" />
            Send Money
          </HapticButton>
          <HapticButton
            className="h-11 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md text-white border border-white/30 font-semibold gap-2"
            onClick={() => navigate('/receive')}
          >
            <ArrowDownLeft className="w-4 h-4" />
            Receive
          </HapticButton>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {quickLinks.map((q) => (
          <button key={q.to} onClick={() => navigate(q.to)} className="rounded-2xl border border-border bg-card py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors">
            {q.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Money in this month</p>
          <p className="text-lg font-bold text-success tabular-nums break-all">{hideBalance ? '••••' : `${cur.symbol}${formatCurrencyAmount(moneyIn)}`}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Money out this month</p>
          <p className="text-lg font-bold text-destructive tabular-nums break-all">{hideBalance ? '••••' : `${cur.symbol}${formatCurrencyAmount(moneyOut)}`}</p>
        </div>
      </div>

      {/* Recent Activity */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-foreground">Recent Activity</h2>
            <HapticButton
              variant="ghost"
              size="icon"
              onClick={() => setHidePrivate((v) => !v)}
              className="rounded-full h-7 w-7"
              title={hidePrivate ? 'Show details' : 'Hide details'}
            >
              {hidePrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </HapticButton>
          </div>
          <HapticButton variant="link" className="text-sm text-primary p-0 h-auto" onClick={() => navigate('/transactions')}>
            View All
          </HapticButton>
        </div>

        {/* Filters */}
        <div className="flex gap-2">
          {(['all', 'sent', 'received', 'sale'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
                filter === f
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              {f === 'all' ? 'All' : f === 'sale' ? 'Sales' : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>

        {/* Transaction List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="glass-card rounded-2xl p-4 animate-pulse">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-muted" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-muted rounded w-2/3" />
                    <div className="h-3 bg-muted rounded w-1/3" />
                  </div>
                  <div className="h-4 bg-muted rounded w-16" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 glass-card rounded-2xl">
            <p className="text-muted-foreground font-medium">No transactions yet</p>
            <p className="text-sm text-muted-foreground mt-1">Your activity will appear here</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.slice(0, 10).map((item, i) => (
              <div
                key={item.id}
                className="flex items-center gap-3 p-3 glass-card rounded-2xl cursor-pointer hover:border-primary/30 transition-all animate-fade-in-up"
                style={{ animationDelay: `${0.15 + i * 0.05}s` }}
                onClick={() => navigate('/transactions')}
              >
                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${getIconBg(item.type)}`}>
                  {getIcon(item.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`font-medium text-sm text-foreground truncate transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                    {item.title}
                  </p>
                  <div className="flex items-center gap-2">
                    <p className={`text-xs text-muted-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-success/10 text-success font-medium">{item.status}</span>
                  </div>
                </div>
                <p
                  className={`font-semibold tabular-nums shrink-0 transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''} ${amountClass(item.amount)} ${item.type === 'sent' ? 'text-destructive' : 'text-success'}`}
                  title={`${item.type === 'sent' ? '-' : '+'}$${formatNumberWithCommas(item.amount.toString())}`}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {item.type === 'sent' ? '-' : '+'}${formatAmount(item.amount)}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <NotificationPrompt />
    </div>
  );
};

export default Home;
