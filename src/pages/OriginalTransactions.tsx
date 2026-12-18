import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, DollarSign, Search, Download, Eye, EyeOff } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { PayoutReason } from '@/components/PayoutReason';
import { CompactAmount } from '@/components/CompactAmount';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { activityTitle, activityType, activityPayoutReason, type ActivityItem } from '@/lib/freshData';
import { formatExactCRS } from '@/lib/compactMoney';
import { collectHistoryPages, historyCategory, historyCsv, historyReference, historyRequest, historyStatus, type HistoryCursor, type HistoryFilters, type HistoryItem, type HistoryPage } from '@/lib/activityHistory';
import { toast } from 'sonner';

const emptyFilters: HistoryFilters = { query: '', kind: 'all', from: '', to: '' };

const Transactions = ({ activity, userId }: { activity: { items: ActivityItem[] } | null; userId?: string }) => {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [cursor, setCursor] = useState<HistoryCursor | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [asOf, setAsOf] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [refreshAvailable, setRefreshAvailable] = useState(false);
  const [hidePrivate, setHidePrivate] = useState(false);
  const sequence = useRef(0), exportSequence = useRef(0);
  const active = useRef(true);

  const read = useCallback(async (next: HistoryCursor | null, limit = 50) => {
    const { data, error } = await (supabase as any).rpc('phonix_activity_page', historyRequest(filters, next, limit));
    if (error) throw error;
    if (!data || !Array.isArray(data.items) || !data.as_of) throw new Error('Transaction history is unavailable.');
    return data as HistoryPage;
  }, [filters, userId]);

  const load = useCallback(async (next: HistoryCursor | null = null) => {
    const request = ++sequence.current;
    setLoading(true); setError('');
    try {
      const page = await read(next);
      if (request !== sequence.current || !active.current) return;
      setItems(previous => next ? [...previous, ...page.items.filter(item => !previous.some(existing => existing.id === item.id))] : page.items);
      setCursor(page.next_cursor); setTotal(Number(page.total_count)); setAsOf(page.as_of);
      if(!next)setRefreshAvailable(false);
    } catch (cause: any) {
      if (request === sequence.current && active.current) setError(cause.message || 'Could not load transaction history.');
    } finally { if (request === sequence.current && active.current) setLoading(false); }
  }, [read]);

  useEffect(() => {
    active.current = true;
    setItems([]); setCursor(null); setTotal(null); setAsOf('');
    exportSequence.current++; setExporting(false);
    void load();
    // A history cursor belongs to a fixed snapshot. A wallet poll must never reset
    // pages the person is reading, or mix newer entries into that snapshot.
    const refresh = (event: Event) => {
      const reason=(event as CustomEvent).detail?.reason;
      if(reason !== 'poll' && reason !== 'initial')setRefreshAvailable(true);
    };
    window.addEventListener('phonix:data-refresh', refresh);
    return () => { active.current = false; sequence.current++; exportSequence.current++; window.removeEventListener('phonix:data-refresh', refresh); };
  }, [load]);

  const exportCSV = async () => {
    if (exporting || hidePrivate) return;
    const request = ++exportSequence.current;
    setExporting(true);
    try {
      const all = await collectHistoryPages(next => read(next, 200), () => request === exportSequence.current && active.current);
      const url = URL.createObjectURL(new Blob([historyCsv(all)], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = `PhonixPay-Transactions-${filters.from || 'all'}-${filters.to || 'latest'}.csv`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Exported ${all.length} entries from the complete filtered history.`);
    } catch (cause: any) { if (active.current) toast.error(cause.message || 'Could not export the complete history.'); }
    finally { if (active.current && request === exportSequence.current) setExporting(false); }
  };

  const icon = (item: HistoryItem) => activityType(item) === 'sent' ? <ArrowUpRight className="w-4 h-4 text-destructive" /> : activityType(item) === 'received' ? <ArrowDownLeft className="w-4 h-4 text-success" /> : <DollarSign className="w-4 h-4 text-success" />;
  const details = (item: HistoryItem) => <details className="text-xs text-muted-foreground max-w-full"><summary className="cursor-pointer font-mono">{historyReference(item)}</summary><div className="mt-2 space-y-1 break-all"><p>Request ID: {item.request_id || '—'}</p><p>Entry ID: {item.id}</p><p>Exact amount: {formatExactCRS(item.delta_crs)} CRS</p><p>{new Date(item.created_at).toLocaleString()}</p>{item.reversal_reference && <p>Reversal: {item.reversal_reference}</p>}{item.reversed_request_id && <p>Original request: {item.reversed_request_id}</p>}{(item.reversed_request_id||item.reversal_reference)&&<button type="button" className="text-primary underline" onClick={()=>{const related={...emptyFilters,query:item.reversed_request_id||item.request_id||''};setDraft(related);setFilters(related);}}>View payment and reversal</button>}</div></details>;
  return <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
    <div className="flex items-center justify-between gap-3 flex-wrap">
      <div className="flex items-center gap-2"><h1 className="text-2xl font-bold text-foreground">Transaction History</h1><HapticButton variant="ghost" size="icon" onClick={() => setHidePrivate(value => !value)} className="rounded-full h-8 w-8" aria-label={hidePrivate ? 'Show details' : 'Hide details'}>{hidePrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</HapticButton></div>
      <div className="flex items-center gap-2 flex-wrap"><HapticButton variant="outline" className="rounded-xl" disabled={loading||exporting} onClick={()=>void load()}>Refresh history</HapticButton><HapticButton variant="ghost" size="icon" aria-label="Find transaction" onClick={() => navigate('/transaction-lookup')}><Search className="w-4 h-4" /></HapticButton><HapticButton variant="outline" className="rounded-xl gap-2 glass-card border-0" onClick={exportCSV} disabled={!asOf || exporting || hidePrivate}><Download className="w-4 h-4" />{exporting ? 'Exporting all pages…' : 'Export CSV'}</HapticButton></div>
    </div>

    <form className="space-y-3" onSubmit={event => { event.preventDefault(); setFilters({ ...draft }); }}>
      <div className="flex gap-3"><div className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" /><Input placeholder="Search transactions, references or reasons..." aria-label="Search transactions" maxLength={160} value={draft.query} onChange={event => setDraft(previous => ({ ...previous, query: event.target.value }))} className="pl-10 h-11 rounded-xl glass-card border-border/50" /></div><HapticButton type="submit" className="h-11 rounded-xl">Search</HapticButton></div>
      <div className="flex flex-wrap items-end gap-3"><label className="text-xs text-muted-foreground space-y-1">From<Input type="date" aria-label="From date" value={draft.from} onChange={event => setDraft(previous => ({ ...previous, from: event.target.value }))} /></label><label className="text-xs text-muted-foreground space-y-1">Through<Input type="date" aria-label="Through date" value={draft.to} onChange={event => setDraft(previous => ({ ...previous, to: event.target.value }))} /></label><HapticButton type="button" variant="ghost" onClick={() => { setDraft(emptyFilters); setFilters({ ...emptyFilters }); }}>Clear filters</HapticButton></div>
      <div className="flex gap-2 flex-wrap">{(['all', 'sent', 'received', 'sale', 'internal', 'reversal'] as const).map(kind => <button type="button" key={kind} onClick={() => { const next = { ...draft, kind }; setDraft(next); setFilters(next); }} className={`px-3 py-2 rounded-xl text-xs font-medium transition-colors ${filters.kind === kind ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80'}`}>{({ all: 'All', sent: 'Sent', received: 'Received', sale: 'Sales', internal: 'Internal moves', reversal: 'Reversals' })[kind]}</button>)}</div>
    </form>

    {refreshAvailable && <p role="status" className="text-xs text-muted-foreground">The account was refreshed. Choose Refresh history to check for newer activity without losing your current place.</p>}
    {error && <div role="alert" className="glass-card rounded-xl p-4 text-sm text-destructive space-y-2"><p>{error}</p><HapticButton variant="outline" size="sm" onClick={() => void load()} disabled={loading}>Retry history</HapticButton>{!asOf && !!activity?.items.length && <p className="text-xs text-muted-foreground">Your recent activity is still available on Home. Full history and export need a successful history refresh.</p>}</div>}
    {asOf && <p role="status" className="text-xs text-muted-foreground">Showing {items.length} of {Number.isFinite(total) ? total : 'matching'} entries{cursor ? ' · more entries available' : ' · complete filtered history'}. Export includes every matching page. Snapshot: {new Date(asOf).toLocaleString()}.</p>}

    {loading && !items.length ? <div className="space-y-3" aria-label="Loading transaction history">{[1, 2, 3, 4, 5].map(i => <div key={i} className="glass-card rounded-xl p-4 animate-pulse h-16" />)}</div> : !items.length ? <div className="text-center py-16 glass-card rounded-xl"><p className="text-muted-foreground font-medium">{error ? 'Activity unavailable' : 'No transactions found'}</p></div> : <>
      <div className="hidden md:block glass-card rounded-xl overflow-x-auto"><table className="w-full"><thead><tr className="border-b border-border/30">{['Date', 'Description', 'Type', 'Status', 'Amount', 'Reference'].map(label => <th key={label} className="text-left text-xs font-semibold text-muted-foreground p-4">{label}</th>)}</tr></thead><tbody>{items.map(item => <tr key={item.id} className="border-b border-border/10 hover:bg-muted/30 transition-colors">
        <td className="p-4 text-sm text-foreground">{hidePrivate ? '••••' : new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
        <td className="p-4"><div className="flex items-center gap-2"><span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${activityType(item) === 'sent' ? 'bg-destructive/10' : 'bg-success/10'}`}>{icon(item)}</span><div><p className="text-sm font-medium">{hidePrivate ? '••••••' : activityTitle(item)}</p>{!hidePrivate && <PayoutReason reason={activityPayoutReason(item)} />}</div></div></td>
        <td className="p-4 text-xs">{historyCategory(item)}</td><td className="p-4"><span className={'text-xs font-medium px-2 py-1 rounded-md ' + (historyStatus(item) === 'Reversed' ? 'bg-muted text-muted-foreground' : 'bg-success/10 text-success')}>{historyStatus(item)}</span></td>
        <td className={`p-4 text-right text-sm font-semibold ${item.delta_crs.startsWith('-') ? 'text-destructive' : 'text-success'}`}>{hidePrivate ? '••••' : <CompactAmount value={item.delta_crs} label="Transaction amount" />}</td><td className="p-4">{hidePrivate ? '••••' : details(item)}</td>
      </tr>)}</tbody></table></div>
      <div className="md:hidden space-y-2">{items.map(item => <div key={item.id} className="glass-card rounded-xl p-3 space-y-2"><div className="flex items-center gap-3"><div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${activityType(item) === 'sent' ? 'bg-destructive/10' : 'bg-success/10'}`}>{icon(item)}</div><div className="flex-1 min-w-0"><p className="text-sm font-medium text-foreground truncate">{hidePrivate ? '••••••' : activityTitle(item)}</p>{!hidePrivate && <PayoutReason reason={activityPayoutReason(item)} />}<p className="text-xs text-muted-foreground mt-1">{hidePrivate ? '••••' : new Date(item.created_at).toLocaleDateString()} · {historyCategory(item)} · {historyStatus(item)}</p></div><p className={`font-semibold text-sm ${item.delta_crs.startsWith('-') ? 'text-destructive' : 'text-success'}`}>{hidePrivate ? '••••' : <CompactAmount value={item.delta_crs} label="Transaction amount" />}</p></div>{!hidePrivate && details(item)}</div>)}</div>
    </>}
    {cursor && <HapticButton variant="outline" className="w-full rounded-xl" disabled={loading} onClick={() => void load(cursor)}>{loading ? 'Loading…' : 'Load older transactions'}</HapticButton>}
  </div>;
};

export default Transactions;
