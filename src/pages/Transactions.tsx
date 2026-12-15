import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, DollarSign, Search, Download, Eye, EyeOff } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { formatNumberWithCommas } from '@/lib/formatNumber';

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
  txId: string;
  type: 'sent' | 'received' | 'sale';
  description: string;
  amount: number;
  created_at: string;
  status: string;
};

const Transactions = () => {
  const navigate = useNavigate();
  const [items, setItems] = useState<UnifiedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'sent' | 'received' | 'sale'>('all');
  const [hidePrivate, setHidePrivate] = useState(false);

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) { navigate('/'); return; }
    const user = JSON.parse(storedUser);
    if (user.profileId) loadAll(user.profileId);
  }, [navigate]);

  const loadAll = async (profileId: string) => {
    setLoading(true);
    const [txRes, saleRes] = await Promise.all([
      supabase.from('transactions').select('*').eq('profile_id', profileId).order('created_at', { ascending: false }),
      supabase.from('sale_notifications').select('*').eq('profile_id', profileId).order('created_at', { ascending: false }),
    ]);

    const txItems: UnifiedItem[] = (txRes.data || []).map((tx: Transaction) => ({
      id: tx.id,
      txId: tx.transaction_id,
      type: tx.type === 'sent' ? 'sent' : 'received',
      description: tx.type === 'sent'
        ? `Payment to ${tx.recipient_username}`
        : tx.sender_username?.trim().toLowerCase() === 'con treasury'
          ? 'PhonixPay Payouts'
          : `Received from ${tx.sender_username}`,
      amount: tx.amount,
      created_at: tx.created_at,
      status: 'Completed',
    }));

    const saleItems: UnifiedItem[] = (saleRes.data || []).map((s: SaleNotification) => ({
      id: s.id,
      txId: `SL${s.id.slice(0, 8).toUpperCase()}`,
      type: 'sale',
      description: `Online Sale: ${s.product_name}`,
      amount: s.amount,
      created_at: s.created_at,
      status: 'Completed',
    }));

    setItems([...txItems, ...saleItems].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
    setLoading(false);
  };

  const filtered = items
    .filter((i) => filter === 'all' || i.type === filter)
    .filter((i) =>
      search === '' ||
      i.description.toLowerCase().includes(search.toLowerCase()) ||
      i.txId.toLowerCase().includes(search.toLowerCase())
    );

  const exportCSV = () => {
    const headers = ['Date', 'Description', 'Type', 'Status', 'Amount', 'Transaction ID'];
    const rows = filtered.map((i) => [
      new Date(i.created_at).toLocaleString(),
      i.description,
      i.type,
      i.status,
      `${i.type === 'sent' ? '-' : '+'}$${i.amount}`,
      i.txId,
    ]);
    const csv = [headers, ...rows].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PhonixPay-Transactions-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getIcon = (type: string) => {
    if (type === 'sent') return <ArrowUpRight className="w-4 h-4 text-destructive" />;
    if (type === 'received') return <ArrowDownLeft className="w-4 h-4 text-success" />;
    return <DollarSign className="w-4 h-4 text-success" />;
  };

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold text-foreground">Transaction History</h1>
          <HapticButton
            variant="ghost"
            size="icon"
            onClick={() => setHidePrivate((v) => !v)}
            className="rounded-full h-8 w-8"
            title={hidePrivate ? 'Show details' : 'Hide details'}
          >
            {hidePrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </HapticButton>
        </div>
        <HapticButton variant="outline" className="rounded-xl gap-2 glass-card border-0" onClick={exportCSV}>
          <Download className="w-4 h-4" />
          Export CSV
        </HapticButton>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute z-10 left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search transactions..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10 h-11 rounded-xl glass-card border-border/50"
          />
        </div>
        <div className="flex gap-2">
          {(['all', 'sent', 'received', 'sale'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                filter === f ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'
              }`}
            >
              {f === 'all' ? 'All' : f === 'sale' ? 'Sales' : f.charAt(0).toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="glass-card rounded-xl p-4 animate-pulse">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-muted" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 bg-muted rounded w-1/2" />
                  <div className="h-3 bg-muted rounded w-1/4" />
                </div>
                <div className="h-4 bg-muted rounded w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 glass-card rounded-xl">
          <p className="text-muted-foreground font-medium">No transactions found</p>
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block glass-card rounded-xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border/30">
                  <th className="text-left text-xs font-semibold text-muted-foreground p-4">Date</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground p-4">Description</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground p-4">Type</th>
                  <th className="text-left text-xs font-semibold text-muted-foreground p-4">Status</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground p-4">Amount</th>
                  <th className="text-right text-xs font-semibold text-muted-foreground p-4">ID</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-border/10 hover:bg-muted/30 transition-colors cursor-pointer"
                    onClick={() => item.type !== 'sale' && navigate(`/transaction-lookup?id=${item.txId}`)}
                  >
                    <td className={`p-4 text-sm text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-full flex items-center justify-center ${item.type === 'sent' ? 'bg-destructive/10' : 'bg-success/10'}`}>
                          {getIcon(item.type)}
                        </div>
                        <span className={`text-sm font-medium text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                          {item.description}
                        </span>
                      </div>
                    </td>
                    <td className="p-4">
                      <span className={`text-xs font-medium px-2 py-1 rounded-md ${
                        item.type === 'sent' ? 'bg-destructive/10 text-destructive' :
                        item.type === 'received' ? 'bg-success/10 text-success' :
                        'bg-primary/10 text-primary'
                      }`}>
                        {item.type === 'sale' ? 'Sale' : item.type.charAt(0).toUpperCase() + item.type.slice(1)}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className="text-xs font-medium px-2 py-1 rounded-md bg-success/10 text-success">{item.status}</span>
                    </td>
                    <td className={`p-4 text-right text-sm font-semibold transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''} ${item.type === 'sent' ? 'text-destructive' : 'text-success'}`}>
                      {item.type === 'sent' ? '-' : '+'}${formatNumberWithCommas(item.amount.toString())}
                    </td>
                    <td className="p-4 text-right text-xs font-mono text-muted-foreground">{item.txId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile List */}
          <div className="md:hidden space-y-2">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="glass-card rounded-xl p-3 cursor-pointer hover:border-primary/30 transition-all"
                onClick={() => item.type !== 'sale' && navigate(`/transaction-lookup?id=${item.txId}`)}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-full flex items-center justify-center ${item.type === 'sent' ? 'bg-destructive/10' : 'bg-success/10'}`}>
                    {getIcon(item.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium text-foreground truncate transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      {item.description}
                    </p>
                    <div className="flex items-center gap-2">
                      <p className={`text-xs text-muted-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                        {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </p>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-success/10 text-success font-medium">{item.status}</span>
                    </div>
                  </div>
                  <p className={`font-semibold text-sm transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''} ${item.type === 'sent' ? 'text-destructive' : 'text-success'}`}>
                    {item.type === 'sent' ? '-' : '+'}${formatNumberWithCommas(item.amount.toString())}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default Transactions;
