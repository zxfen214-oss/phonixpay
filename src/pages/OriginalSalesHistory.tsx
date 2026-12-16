import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DollarSign, ShoppingBag, Globe, Zap, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HapticButton } from '@/components/HapticButton';
import { merchantRead, formatCrsAmount, amountInCents, centsToAmount, type MerchantSale } from '@/lib/merchant';

interface ApiPaymentRecord {
  id: string;
  payment_reference: string;
  amount: string;
  currency: string;
  status: string;
  payer_name: string | null;
  created_at: string;
  completed_at: string | null;
  expires_at: string;
  metadata: Record<string, unknown>;
  checkouts: { product_name: string; store_name: string; checkout_code: string };
}
const formatNumberWithCommas = formatCrsAmount;

export default function OriginalSalesHistory({ userId }: { userId: string }) {
  const [sales, setSales] = useState<MerchantSale[]>([]);
  const [apiPayments, setApiPayments] = useState<ApiPaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [expandedPayment, setExpandedPayment] = useState<string | null>(null);
  const readSequence = useRef(0);
  const loadDashboard = useCallback(async () => {
    const sequence = ++readSequence.current;
    setLoading(true); setError('');
    try {
      const data = await merchantRead<{ sales: MerchantSale[]; api_payments?: ApiPaymentRecord[] }>('phonix_my_sales');
      if (sequence !== readSequence.current) return;
      setSales(data.sales || []); setApiPayments(data.api_payments || []);
    } catch (e) { if (sequence === readSequence.current) setError(e instanceof Error ? e.message : 'Could not load sales.'); }
    finally { if (sequence === readSequence.current) setLoading(false); }
  }, [userId]);
  useEffect(() => {
    setSales([]); setApiPayments([]); void loadDashboard();
    const refresh = () => { if (document.visibilityState === 'visible') void loadDashboard(); };
    window.addEventListener('focus', refresh);
    return () => { readSequence.current++; window.removeEventListener('focus', refresh); };
  }, [loadDashboard]);

  const getEffectiveApiPaymentStatus = (payment: ApiPaymentRecord) => payment.status === 'completed' ? 'completed' : new Date(payment.expires_at).getTime() <= Date.now() ? 'expired' : payment.status;
  const totalThisMonth = useMemo(() => {
    const now = new Date();
    return centsToAmount(sales.filter(s => { const d = new Date(s.created_at); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).reduce((sum, s) => sum + amountInCents(s.amount), 0n));
  }, [sales]);
  const apiRevenueThisMonth = useMemo(() => {
    const now = new Date();
    return centsToAmount(sales.filter(s => { const d = new Date(s.created_at); return s.source === 'api' && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }).reduce((sum, s) => sum + amountInCents(s.amount), 0n));
  }, [sales]);
  const chartData = useMemo(() => {
    const now = new Date();
    if (period === 'week') {
      const weekStart = new Date(now); weekStart.setDate(now.getDate() - now.getDay()); weekStart.setHours(0, 0, 0, 0);
      const totals = Array<bigint>(7).fill(0n);
      sales.forEach(s => { const d = new Date(s.created_at); if (d >= weekStart && d <= now) totals[d.getDay()] += amountInCents(s.amount); });
      return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((name, i) => ({ name, sales: Number(totals[i]) / 100, exactSales: centsToAmount(totals[i]) }));
    }
    return [3, 2, 1, 0].map(monthsAgo => {
      const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
      const total = sales.filter(s => { const date = new Date(s.created_at); return date.getFullYear() === d.getFullYear() && date.getMonth() === d.getMonth(); }).reduce((sum, sale) => sum + amountInCents(sale.amount), 0n);
      return { name: d.toLocaleDateString('en-US', { month: 'short' }), sales: Number(total) / 100, exactSales: centsToAmount(total) };
    });
  }, [sales, period]);
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed': return <span className="text-xs px-1.5 py-0.5 rounded bg-success/10 text-success font-medium">Completed</span>;
      case 'pending': return <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 font-medium">Pending</span>;
      case 'expired': return <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium">Expired</span>;
      default: return <span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">{status}</span>;
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4"><h1 className="text-2xl font-bold text-foreground">Sales</h1><HapticButton variant="outline" size="sm" disabled={loading} onClick={loadDashboard}><RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />Refresh</HapticButton></div>
      {error && <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{error}</p>}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="glass-card rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-success/10 flex items-center justify-center">
              <DollarSign className="w-4 h-4 text-success" />
            </div>
            <p className="text-xs text-muted-foreground">This Month</p>
          </div>
          <p className="text-xl font-bold text-foreground">{formatNumberWithCommas(totalThisMonth)} CRS</p>
        </div>
        <div className="glass-card rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <ShoppingBag className="w-4 h-4 text-primary" />
            </div>
            <p className="text-xs text-muted-foreground">Total Sales</p>
          </div>
          <p className="text-xl font-bold text-foreground">{sales.length}</p>
        </div>
        <div className="glass-card rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
              <Globe className="w-4 h-4 text-blue-500" />
            </div>
            <p className="text-xs text-muted-foreground">API Revenue</p>
          </div>
          <p className="text-xl font-bold text-foreground">{formatNumberWithCommas(apiRevenueThisMonth)} CRS</p>
        </div>
        <div className="glass-card rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center">
              <Zap className="w-4 h-4 text-purple-500" />
            </div>
            <p className="text-xs text-muted-foreground">API Payments</p>
          </div>
          <p className="text-xl font-bold text-foreground">{apiPayments.length}</p>
        </div>
      </div>

      {/* Chart */}
      <div className="glass-card rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-foreground text-sm">Revenue</h3>
          <div className="flex gap-1">
            {(['week', 'month'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all ${
                  period === p ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                }`}
              >
                {p === 'week' ? 'Weekly' : 'Monthly'}
              </button>
            ))}
          </div>
        </div>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
              <Tooltip
                formatter={(_value, _name, item) => [`${formatCrsAmount(item.payload.exactSales)} CRS`, "Revenue"]}
                contentStyle={{
                  background: 'hsl(var(--card))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Bar dataKey="sales" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Tabs: Checkout Sales vs API Payments */}
      <Tabs defaultValue="sales" className="w-full">
        <TabsList className="w-full grid grid-cols-2 mb-4">
          <TabsTrigger value="sales">Checkout Sales ({sales.length})</TabsTrigger>
          <TabsTrigger value="api">API Payments ({apiPayments.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="sales" className="space-y-2">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="glass-card rounded-xl p-4 animate-pulse">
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
          ) : sales.length === 0 ? (
            <div className="text-center py-12 glass-card rounded-xl">
              <ShoppingBag className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
              <p className="font-medium text-foreground">No Sales Yet</p>
              <p className="text-sm text-muted-foreground mt-1">Sales from your checkout pages will appear here</p>
            </div>
          ) : (
            sales.map((sale) => (
              <div key={sale.id} className="glass-card rounded-xl p-3 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-success/10 flex items-center justify-center">
                  <DollarSign className="w-4 h-4 text-success" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{sale.product_name}</p>
                  <div className="flex items-center gap-2">
                    <p className="text-xs text-muted-foreground">
                      {new Date(sale.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                    <span className="text-xs px-1.5 py-0.5 rounded bg-success/10 text-success font-medium">{sale.legacy ? "Imported receipt" : "Paid"}</span>
                  </div>
                </div>
                <p className="font-semibold text-sm text-success">+{formatNumberWithCommas(sale.amount)} CRS</p>
              </div>
            ))
          )}
        </TabsContent>

        <TabsContent value="api" className="space-y-2">
          {apiPayments.length === 0 ? (
            <div className="text-center py-12 glass-card rounded-xl">
              <Globe className="w-10 h-10 mx-auto text-muted-foreground mb-3" />
              <p className="font-medium text-foreground">No API Payments Yet</p>
              <p className="text-sm text-muted-foreground mt-1">Payments from your API integrations will appear here</p>
            </div>
          ) : (
            apiPayments.map((p) => {
              const effectiveStatus = getEffectiveApiPaymentStatus(p);
              const isExpanded = expandedPayment === p.id;


              return <div key={p.id} className="glass-card rounded-xl overflow-hidden">
                <div className="p-3 flex items-center gap-3 cursor-pointer" onClick={() => setExpandedPayment(expandedPayment === p.id ? null : p.id)}>
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                    effectiveStatus === 'completed' ? 'bg-success/10' : effectiveStatus === 'pending' ? 'bg-amber-500/10' : 'bg-destructive/10'
                  }`}>
                    <Globe className={`w-4 h-4 ${
                      effectiveStatus === 'completed' ? 'text-success' : effectiveStatus === 'pending' ? 'text-amber-600' : 'text-destructive'
                    }`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{p.checkouts.product_name}</p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-xs text-muted-foreground">
                        {new Date(p.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </p>
                      {getStatusBadge(effectiveStatus)}
                      {p.payer_name && (
                        <span className="text-xs text-muted-foreground">by {p.payer_name}</span>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground font-mono mt-0.5">{p.payment_reference}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className={`font-semibold text-sm ${effectiveStatus === 'completed' ? 'text-success' : 'text-muted-foreground'}`}>
                      {effectiveStatus === 'completed' ? '+' : ''}{formatNumberWithCommas(p.amount)} CRS
                    </p>
                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-border/50 p-3 space-y-3">
                    <p className="text-xs text-muted-foreground">Payment reference: <span className="font-mono text-foreground">{p.payment_reference}</span></p>
                    <p className="text-xs text-muted-foreground">Expires: {new Date(p.expires_at).toLocaleString()}</p>
                    {p.completed_at && <p className="text-xs text-muted-foreground">Paid: {new Date(p.completed_at).toLocaleString()}</p>}
                    {p.metadata && Object.keys(p.metadata).length > 0 && <pre className="text-xs text-muted-foreground bg-muted/50 p-3 rounded-lg whitespace-pre-wrap break-all">{JSON.stringify(p.metadata, null, 2)}</pre>}
                  </div>
                )}
              </div>;
            })
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
};
