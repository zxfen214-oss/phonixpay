import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DollarSign, TrendingUp, ShoppingBag, Calendar, Globe, Zap, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { HapticButton } from '@/components/HapticButton';

interface SaleNotification {
  id: string;
  product_name: string;
  amount: number;
  created_at: string;
}

interface ApiPaymentRecord {
  id: string;
  payment_reference: string;
  amount: number;
  currency: string;
  status: string;
  payer_name: string | null;
  created_at: string;
  completed_at: string | null;
  expires_at: string | null;
  webhook_sent: boolean;
  metadata: any;
  checkouts: {
    product_name: string;
    store_name: string;
    checkout_code: string;
  };
}

const SalesHistory = () => {
  const navigate = useNavigate();
  const [sales, setSales] = useState<SaleNotification[]>([]);
  const [apiPayments, setApiPayments] = useState<ApiPaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [expandedPayment, setExpandedPayment] = useState<string | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<Record<string, any[]>>({});
  const [resending, setResending] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) { navigate('/'); return; }
    const u = JSON.parse(storedUser);
    setUser(u);
    if (u.profileId) {
      loadDashboard(u.profileId);
    }
  }, [navigate]);

  const loadDashboard = async (profileId: string) => {
    setLoading(true);

    const [salesRes, apiRes] = await Promise.all([
      supabase
        .from('sale_notifications')
        .select('*')
        .eq('profile_id', profileId)
        .order('created_at', { ascending: false }),
      supabase
        .from('api_payments')
        .select('*, checkouts!inner(product_name, store_name, checkout_code, profile_id)')
        .eq('checkouts.profile_id', profileId)
        .order('created_at', { ascending: false }),
    ]);

    if (salesRes.data) setSales(salesRes.data as SaleNotification[]);
    if (apiRes.data) setApiPayments(apiRes.data as unknown as ApiPaymentRecord[]);

    setLoading(false);
  };

  const getEffectiveApiPaymentStatus = (payment: ApiPaymentRecord) => {
    if (payment.status === 'completed' || payment.status === 'expired') return payment.status;
    if (payment.expires_at && new Date(payment.expires_at).getTime() <= Date.now()) return 'expired';
    return payment.status;
  };

  const totalThisMonth = useMemo(() => {
    const now = new Date();
    return sales
      .filter((s) => {
        const d = new Date(s.created_at);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      })
      .reduce((sum, s) => sum + s.amount, 0);
  }, [sales]);

  const apiRevenueThisMonth = useMemo(() => {
    const now = new Date();
    return apiPayments
      .filter((p) => {
        if (getEffectiveApiPaymentStatus(p) !== 'completed') return false;
        const d = new Date(p.completed_at || p.created_at);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      })
      .reduce((sum, p) => sum + p.amount, 0);
  }, [apiPayments]);

  const chartData = useMemo(() => {
    if (period === 'week') {
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const data = days.map((day) => ({ name: day, sales: 0 }));
      const now = new Date();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() - now.getDay());
      weekStart.setHours(0, 0, 0, 0);
      sales.forEach((s) => {
        const d = new Date(s.created_at);
        if (d >= weekStart) data[d.getDay()].sales += s.amount;
      });
      return data;
    } else {
      const data: { name: string; sales: number }[] = [];
      for (let i = 3; i >= 0; i--) {
        const d = new Date();
        d.setMonth(d.getMonth() - i);
        const label = d.toLocaleDateString('en-US', { month: 'short' });
        const total = sales
          .filter((s) => {
            const sd = new Date(s.created_at);
            return sd.getMonth() === d.getMonth() && sd.getFullYear() === d.getFullYear();
          })
          .reduce((sum, s) => sum + s.amount, 0);
        data.push({ name: label, sales: total });
      }
      return data;
    }
  }, [sales, period]);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <span className="text-xs px-1.5 py-0.5 rounded bg-success/10 text-success font-medium">Completed</span>;
      case 'pending':
        return <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 font-medium">Pending</span>;
      case 'expired':
        return <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium">Expired</span>;
      default:
        return <span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">{status}</span>;
    }
  };

  const loadWebhookLogs = async (paymentId: string) => {
    const { data } = await supabase
      .from('webhook_logs')
      .select('*')
      .eq('api_payment_id', paymentId)
      .order('created_at', { ascending: false });
    if (data) {
      setWebhookLogs(prev => ({ ...prev, [paymentId]: data }));
    }
  };

  const handleResendWebhook = async (paymentId: string) => {
    if (!user?.api_key) {
      toast.error('No API key found. Generate one in API Docs.');
      return;
    }
    setResending(paymentId);
    try {
      const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonixpay-api`;
      const res = await fetch(`${baseUrl}/resend-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': user.api_key,
        },
        body: JSON.stringify({ payment_id: paymentId }),
      });
      const result = await res.json();
      if (result.success) {
        toast.success(result.delivered ? 'Webhook delivered!' : 'Webhook sent but failed delivery');
        loadWebhookLogs(paymentId);
        // Refresh payments
        if (user.profileId) loadDashboard(user.profileId);
      } else {
        toast.error(result.error || 'Failed to resend');
      }
    } catch {
      toast.error('Failed to resend webhook');
    }
    setResending(null);
  };

  const togglePaymentExpand = (paymentId: string) => {
    if (expandedPayment === paymentId) {
      setExpandedPayment(null);
    } else {
      setExpandedPayment(paymentId);
      if (!webhookLogs[paymentId]) {
        loadWebhookLogs(paymentId);
      }
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Sales</h1>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="glass-card rounded-xl p-4 space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-success/10 flex items-center justify-center">
              <DollarSign className="w-4 h-4 text-success" />
            </div>
            <p className="text-xs text-muted-foreground">This Month</p>
          </div>
          <p className="text-xl font-bold text-foreground">${formatNumberWithCommas(totalThisMonth.toString())}</p>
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
          <p className="text-xl font-bold text-foreground">${formatNumberWithCommas(apiRevenueThisMonth.toString())}</p>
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
                    <span className="text-xs px-1.5 py-0.5 rounded bg-success/10 text-success font-medium">Paid</span>
                  </div>
                </div>
                <p className="font-semibold text-sm text-success">+${formatNumberWithCommas(sale.amount.toString())}</p>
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
              const logs = webhookLogs[p.id] || [];

              return <div key={p.id} className="glass-card rounded-xl overflow-hidden">
                <div className="p-3 flex items-center gap-3 cursor-pointer" onClick={() => togglePaymentExpand(p.id)}>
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
                      {p.webhook_sent ? (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">Webhook ✓</span>
                      ) : effectiveStatus === 'completed' && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive font-medium">Webhook ✗</span>
                      )}
                    </div>
                    <p className="text-[10px] text-muted-foreground font-mono mt-0.5">{p.payment_reference}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <p className={`font-semibold text-sm ${effectiveStatus === 'completed' ? 'text-success' : 'text-muted-foreground'}`}>
                      {effectiveStatus === 'completed' ? '+' : ''}${formatNumberWithCommas(p.amount.toString())}
                    </p>
                    {isExpanded ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-border/50 p-3 space-y-3">
                    {/* Resend button */}
                    {effectiveStatus === 'completed' && (
                      <HapticButton
                        variant="outline"
                        size="sm"
                        className="text-xs"
                        disabled={resending === p.id}
                        onClick={(e) => { e.stopPropagation(); handleResendWebhook(p.id); }}
                      >
                        <RefreshCw className={`w-3 h-3 mr-1.5 ${resending === p.id ? 'animate-spin' : ''}`} />
                        {resending === p.id ? 'Sending...' : 'Resend Webhook'}
                      </HapticButton>
                    )}

                    {/* Webhook delivery log */}
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Webhook Delivery Log</p>
                      {logs.length === 0 ? (
                        <p className="text-xs text-muted-foreground">No webhook attempts yet</p>
                      ) : (
                        <div className="space-y-1.5">
                          {logs.map((log: any) => (
                            <div key={log.id} className="flex items-center gap-2 text-xs">
                              <span className={`w-2 h-2 rounded-full ${log.success ? 'bg-success' : 'bg-destructive'}`} />
                              <span className="text-muted-foreground">
                                Attempt {log.attempt_number} — {log.status_code ? `HTTP ${log.status_code}` : 'Network Error'}
                              </span>
                              <span className="text-muted-foreground/60">
                                {new Date(log.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                              {log.error_message && (
                                <span className="text-destructive truncate max-w-[150px]">{log.error_message}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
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

export default SalesHistory;
