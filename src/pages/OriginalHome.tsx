import { PayoutReason } from '@/components/PayoutReason';
import { useEffect, useRef, useState } from 'react';
import { CompactAmount } from '@/components/CompactAmount';
import { getPreference, setPreference } from '@/lib/preferences';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, DollarSign, TrendingUp, Eye, EyeOff } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { toast } from 'sonner';
import { activityTitle, activityType, activityPayoutReason, formatCRS, type FreshAccount, type FreshActivity } from '@/lib/freshData';

const amountClass = (value: string) => value.length > 16 ? 'text-[11px]' : value.length > 12 ? 'text-xs' : 'text-sm';
const Home = ({ account, activity, onRefresh }: { account: FreshAccount; activity: FreshActivity | null; onRefresh: () => void }) => {
  const navigate = useNavigate();
  const user = { ...account, clubName: account.region + ' City' };
  const items = (activity?.items || []).map(item => ({ ...item, type: activityType(item), title: activityTitle(item), amount: item.delta_crs.replace(/^-/, ''), status: 'Completed' }));
  const [filter, setFilter] = useState<'all' | 'sent' | 'received' | 'sale'>('all');
  const [hidePrivate, setHidePrivate] = useState(false);
  const [hideBalance, setHideBalance] = useState(() => getPreference('phoenixpay_hide_balance') !== 'false');
  const toggleBalance = () => setHideBalance(value => { setPreference('phoenixpay_hide_balance', String(!value)); return !value; });
  const [holdings, setHoldings] = useState<{wallet_balance:string;card_balance:string;bank_balance:string;total_holdings:string;outstanding_loans:string;as_of:string} | null>(null);
  const [holdingsError, setHoldingsError] = useState(false);
  const holdingsSequence = useRef(0);
  useEffect(() => {
    setHoldings(null);
    const load = async () => {
      const sequence = ++holdingsSequence.current;
      try {
        const {data,error} = await (supabase as any).rpc('phonix_holdings');
        if (error || !data || !data.as_of) throw error || new Error('Holdings unavailable');
        if (sequence === holdingsSequence.current) { setHoldings(data); setHoldingsError(false); }
      } catch { if (sequence === holdingsSequence.current) setHoldingsError(true); }
    };
    void load();
    window.addEventListener('phonix:data-refresh', load);
    return () => { holdingsSequence.current++; window.removeEventListener('phonix:data-refresh', load); };
  }, [account.id, account.username]);
  const filtered = filter === 'all' ? items : items.filter(item => item.type === filter);
  const loading = false;
  const getIcon = (type: string) => type === 'sent' ? <ArrowUpRight className="w-4 h-4 text-destructive" /> : type === 'received' ? <ArrowDownLeft className="w-4 h-4 text-success" /> : <DollarSign className="w-4 h-4 text-success" />;
  const getIconBg = (type: string) => type === 'sent' ? 'bg-destructive/10' : 'bg-success/10';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const copyUsername = async () => { try { await navigator.clipboard.writeText('@' + user.username); toast.success('Username copied'); } catch { toast.error('Could not copy'); } };
  const quickLinks = [{ label: 'Cards', to: '/virtual-cards' }, { label: 'Stocks', to: '/stocks' }, { label: 'Bills', to: '/bills' }];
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
            <p className="text-xs uppercase tracking-wider opacity-90 font-semibold">Available wallet balance</p>
            <span className="inline-flex items-center gap-1 bg-white/20 backdrop-blur-sm rounded-full px-2 py-0.5 text-[10px] font-semibold">
              <TrendingUp className="w-2.5 h-2.5" />
              Active
            </span>
            <span className="ml-auto inline-flex items-center justify-center h-7 px-2.5 rounded-full bg-white/15 text-[10px] font-bold tracking-wide">CRS</span>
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
            {hideBalance ? '••••••' : <CompactAmount value={user.balance} label="Available wallet balance" />}
          </p>

          <p className="text-xs opacity-80 text-left">{user.clubName} · CRS</p>
          {holdings && <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-white/20 pt-3 text-xs">
            {([['Card funds',holdings.card_balance],['Bank funds',holdings.bank_balance],['Total holdings',holdings.total_holdings],['Loans outstanding',holdings.outstanding_loans]] as const).map(([label,value]) => <div key={label}><p className="opacity-75">{label}</p><p className="mt-0.5 font-semibold">{hideBalance ? '••••' : <CompactAmount value={value} label={label} />}</p></div>)}
            <p className="col-span-2 opacity-75">Total holdings includes wallet, cards and banks. Loans are shown separately.</p>
          </div>}
          {holdingsError && <p role="status" className="text-xs opacity-80">{holdings ? 'Holdings refresh unavailable. Showing the last snapshot.' : 'Card and bank totals are temporarily unavailable.'}</p>}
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

      <div className="grid grid-cols-3 gap-2">
        {quickLinks.map((q) => (
          <button key={q.to} onClick={() => navigate(q.to)} className="rounded-2xl border border-border bg-card py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors">
            {q.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Gross money in this month</p>
          <p className="text-lg font-bold text-success tabular-nums break-all">{hideBalance ? '••••' : <CompactAmount value={activity?.credits_crs} label="Gross money in" />}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Gross money out this month</p>
          <p className="text-lg font-bold text-destructive tabular-nums break-all">{hideBalance ? '••••' : <CompactAmount value={activity?.debits_crs} label="Gross money out" />}</p>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">Gross flows include reversals and exclude transfers between your own wallet, cards and banks. Activity shows each entry and its exact amount.</p>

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
            <p className="text-muted-foreground font-medium">{activity ? 'No transactions yet' : 'Activity unavailable'}</p>
            <p className="text-sm text-muted-foreground mt-1">{activity ? 'Your activity will appear here' : 'Refresh to load your recent activity.'}</p>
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
                  {!hidePrivate && <PayoutReason reason={activityPayoutReason(item)} />}
                  <div className="flex items-center gap-2">
                    <p className={`text-xs text-muted-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-success/10 text-success font-medium">{item.status}</span>
                  </div>
                </div>
                <p
                  className={`font-semibold tabular-nums shrink-0 transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''} ${amountClass(item.amount)} ${item.type === 'sent' ? 'text-destructive' : 'text-success'}`}
                  title={`${item.type === 'sent' ? '-' : '+'}${formatCRS(item.amount)} CRS`}
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {item.type === 'sent' ? '-' : '+'}<CompactAmount value={item.amount} label="Transaction amount" />
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <HapticButton variant="outline" className="w-full rounded-xl" onClick={onRefresh}>Refresh balance</HapticButton>
    </div>
  );
};

export default Home;
