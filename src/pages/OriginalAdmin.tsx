import { useEffect, useRef, useState } from 'react';
import { Users, MapPin, DollarSign, Shield, Save, Search, Gift, BarChart3, Plus, Edit, Wallet, CreditCard, RefreshCw, Landmark, Receipt } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { formatCRS, csvCell } from '@/lib/freshData';
import { prepareCardArtwork } from '@/lib/cardArtwork';
import { amountExceeds } from '@/lib/cardMoney';
import { cardMinimumLabel } from '@/lib/regionalCardEligibility';
import { REGIONS, normalizeRegion, regionLabel, isRetiredRegion } from '@/lib/regions';
import { pendingOperation, runOperation, type OperationArgs } from '@/lib/freshOperations';
import AdminRestorePanel from '@/AdminRestorePanel';
import OriginalCRSManagement from './OriginalCRSManagement';

type Row = Record<string, any>;
type Snapshot = { stats: Row; users: Row[]; regions: Row[]; card_products: Row[]; stocks: Row[]; promotions: Row[]; treasury: Row; managers: Row[]; audit: Row[]; loans: Row[]; banks: Row[]; checkouts: Row[]; transactions: Row[]; tariffs: Row[] };
type Editor = { kind: 'product' | 'stock' | 'region' | 'promotion' | 'tariff' | 'bank'; id: string | null; data: Row };
const blank: Snapshot = { stats: {}, users: [], regions: [], card_products: [], stocks: [], promotions: [], treasury: {}, managers: [], audit: [], loans: [], banks: [], checkouts: [], transactions: [], tariffs: [] };
const date = (value?: string) => value ? new Date(value).toLocaleString() : '—';
const money = (value: unknown) => formatCRS(value as string) + ' CRS';
const productPolicy = (product: Row) => {
  const minimum = String(product.minimum_balance_crs ?? '0');
  const restricted = Array.isArray(product.allowed_regions);
  if (!restricted && !amountExceeds(minimum, '0')) return null;
  return <div className="text-xs text-muted-foreground space-y-1"><p className="font-medium">Purchase eligibility</p>{restricted && <p>Available to {product.allowed_regions.join(', ')} accounts only.</p>}{amountExceeds(minimum, '0') && <details><summary className="cursor-pointer">Minimum account balance: {cardMinimumLabel(minimum)} CRS</summary><p className="mt-1">At least {formatCRS(minimum)} CRS in the main account before purchase. This is separate from the purchase price.</p></details>}</div>;
};
const amount = (value: string) => {
  const match = value.trim().replaceAll(',', '').match(/^(\d+)(?:\.(\d+))?\s*([KMBT])?$/i);
  if (!match) throw new Error('Enter a non-negative CRS amount, for example 1250.50 or 1M.');
  const scale = ({ K: 3, M: 6, B: 9, T: 12 } as Record<string, number>)[(match[3] || '').toUpperCase()] || 0;
  const decimals = match[2] || '';
  if (decimals.length > scale + 2) throw new Error('Amounts may have no more than two decimal places.');
  const digits = (match[1] + decimals).padEnd(match[1].length + scale + 2, '0');
  const cents = BigInt(digits);
  return (cents / 100n).toString() + '.' + (cents % 100n).toString().padStart(2, '0');
};

export default function OriginalAdmin({ userId, onCommitted }: { userId: string; onCommitted: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot>(blank);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(() => pendingOperation(userId));
  const [editing, setEditing] = useState<Row | null>(null);
  const [changes, setChanges] = useState<Row>({});
  const [reason, setReason] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [password, setPassword] = useState('');
  const [manager, setManager] = useState('');
  const [payoutUser,setPayoutUser]=useState(''),[payoutAmount,setPayoutAmount]=useState(''),[payoutReason,setPayoutReason]=useState('');
  const [uploading,setUploading]=useState(false);
  const operationLock = useRef(false), uploadLock = useRef(false);
  const regionOptions = [...new Set([...REGIONS, ...snapshot.regions.map(row => normalizeRegion(row.code))])].filter(r=>!isRetiredRegion(r));
  async function load() {
    setLoading(true); setError('');
    try {
      const { data, error } = await (supabase as any).rpc('phonix_admin_snapshot', { p_query: query.trim(), p_limit: 100, p_offset: page * 100 });
      if (error) throw error;
      setSnapshot({ ...blank, ...data });
    } catch (e: any) { setError(e.message || 'Could not load the admin panel.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [page]);
  useEffect(() => { const refresh=()=>setPending(pendingOperation(userId)); window.addEventListener('phonix-operation-completed',refresh); window.addEventListener('storage',refresh); window.addEventListener('focus',refresh); return ()=>{window.removeEventListener('phonix-operation-completed',refresh);window.removeEventListener('storage',refresh);window.removeEventListener('focus',refresh);}; },[userId]);
  async function perform(fn: string, args: OperationArgs, label: string, retry = false) {
    if (operationLock.current) return false;
    operationLock.current = true; setBusy(true); setError('');
    try {
      const result = await runOperation(userId, fn, args, label, retry);
      toast.success(fn==='phonix_admin_salary_run'?`${result.paid_count} salaries paid (${formatCRS(result.paid_crs)} CRS), ${result.skipped_count} skipped (funds or balance limit)`:label + ' saved'); await load(); onCommitted(); return true;
    } catch (e: any) { setError(e.message || 'Could not save changes.'); return false; }
    finally { operationLock.current = false; setPending(pendingOperation(userId)); setBusy(false); setPassword(''); }
  }
  async function saveAccount() {
    if (!editing || busy) return;
    if (pendingOperation(userId)) { setError('A previous request is unresolved. Retry it in the admin panel before saving.'); return; }
    if (reason.trim() && reason.trim().length<3) {setError('Enter at least three characters for the audit reason.');return;}
    try {
      const next = { ...changes, balance: amount(String(changes.balance)), salary_crs: amount(String(changes.salary_crs || '0')), credit_score_override: changes.credit_score_override === '' || changes.credit_score_override == null ? null : Number(changes.credit_score_override) };
      if(next.credit_score_override!==null&&(!Number.isInteger(next.credit_score_override)||next.credit_score_override<1||next.credit_score_override>99))throw new Error('Credit score must be 1–99, or blank for automatic.');
      const changed = Object.fromEntries(Object.entries(next).filter(([key, value]) => key==='balance'||key==='salary_crs' ? String(value)!==amount(String(editing[key]??'0')) : String(value??'') !== String(editing[key] ?? '')));
      if (!Object.keys(changed).length) { setEditing(null); return; }
      if (await perform('phonix_admin_account_update', { p_target: editing.id, p_changes: changed, p_reason: reason.trim() || 'Administrator account update', p_expected_balance: editing.balance }, 'Account changes')) setEditing(null);
    } catch (e: any) { setError(e.message); }
  }
  async function payout() { try {const value=amount(payoutAmount);if(BigInt(value.replace('.',''))<=0n||!payoutUser.trim()||payoutReason.trim().length<3)throw new Error('Enter a recipient, positive amount and reason.');if(await perform('phonix_admin_payout',{p_username:payoutUser.trim(),p_amount:value,p_reason:payoutReason.trim()},'Payout')){setPayoutUser('');setPayoutAmount('');setPayoutReason('');}}catch(e:any){setError(e.message);} }
  async function uploadArtwork(file?: File) {
    if (!file || uploadLock.current || !editor || editor.kind !== 'product') return;
    uploadLock.current = true; setUploading(true); setError('');
    const productId = editor.id;
    try {
      const { blob, extension } = await prepareCardArtwork(file);
      const name = crypto.randomUUID() + '.' + extension;
      const bucket = supabase.storage.from('phonix-card-art');
      const { error } = await bucket.upload(name, blob, { contentType: blob.type, upsert: false });
      if (error) throw error;
      const artworkUrl = bucket.getPublicUrl(name).data.publicUrl;
      setEditor(current => current?.kind === 'product' && current.id === productId ? { ...current, data: { ...current.data, artwork_url: artworkUrl } } : current);
      toast.success('Card artwork uploaded');
    } catch (e: any) { setError(e.message || 'Artwork upload failed'); }
    finally { uploadLock.current = false; setUploading(false); }
  }
  async function saveEditor() {
    if (!editor || uploadLock.current) return;
    const data = { ...editor.data };
    let fn = '', args: OperationArgs = {};
    try {
      if (editor.kind === 'product') {
        data.price_crs = amount(String(data.price_crs));
        fn = 'phonix_admin_product_save'; args = { p_product: editor.id || String(data.id), p_data: data, p_password: password };
      } else if (editor.kind === 'stock') {
        data.price_crs = amount(String(data.price_crs));
        data.scheduled_price_crs = data.scheduled_price_crs ? amount(String(data.scheduled_price_crs)) : null;
        data.scheduled_at = data.scheduled_at ? new Date(data.scheduled_at).toISOString() : null;
        fn = 'phonix_admin_stock_save'; args = { p_stock: editor.id, p_data: data };
      } else if (editor.kind === 'region') {
        if (isRetiredRegion(editor.id || data.code || '')) throw new Error('This region has been retired. Choose an active region.');
        fn = 'phonix_admin_region_save'; args = { p_region: normalizeRegion(editor.id || data.code || ''), p_data: data };
      } else if (editor.kind === 'promotion') {
        data.bonus_crs = amount(String(data.bonus_crs));
        data.expires_at = data.expires_at ? new Date(data.expires_at).toISOString() : null;
        fn = 'phonix_admin_promotion_save'; args = { p_promotion: editor.id, p_data: data };
      } else if(editor.kind==='bank'){
        fn='phonix_admin_bank_update'; args={p_bank:editor.id,p_changes:{bank_name:data.bank_name,active:data.active,balance_crs:amount(String(data.balance_crs))},p_expected_balance:data.expected_balance,p_reason:data.reason};
      } else {
        const percent=Number(data.rate); if(!Number.isFinite(percent)||percent<0||percent>1000||String(data.rate).trim()==='')throw new Error('Enter a tariff from 0 to 1000 percent.'); fn = 'phonix_admin_tariff_save'; args = { p_from: data.from_club, p_to: data.to_club, p_rate: (percent/100).toFixed(8) };
      }
      if (await perform(fn, args, 'Configuration')) setEditor(null);
    } catch (e: any) { setError(e.message); }
  }
  const update = (key: string, value: unknown) => setEditor(current => current && ({ ...current, data: { ...current.data, [key]: value } }));
  const inputValue=(key:string,type:string)=>{const value=editor?.data[key]??'';if(type==='datetime-local'&&value&&/[Z+]/.test(value)){const d=new Date(value);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}return value;};
  const field = (key: string, label: string, type = 'text') => <div className="space-y-1" key={key}><Label htmlFor={'admin-' + key}>{label}</Label><Input id={'admin-' + key} type={type} value={inputValue(key,type)} onChange={e => update(key, e.target.value)} className="h-10 rounded-xl" /></div>;
  const toggle = (key: string, label: string) => <div className="flex items-center justify-between" key={key}><Label htmlFor={'admin-' + key}>{label}</Label><Switch id={'admin-' + key} checked={!!editor?.data[key]} onCheckedChange={value => update(key, value)} /></div>;
  const regionSelect = (key: string, label: string) => <div className="space-y-1" key={key}><Label>{label}</Label><Select value={normalizeRegion(editor?.data[key] || '')} onValueChange={value => update(key, value)}><SelectTrigger aria-label={label} className="h-10 rounded-xl"><SelectValue placeholder="Select region" /></SelectTrigger><SelectContent>{regionOptions.map(r => <SelectItem key={r} value={r}>{regionLabel(r)}</SelectItem>)}</SelectContent></Select></div>;
  const exportAudit = () => {
    const rows = [['Date', 'Actor', 'Target', 'Action', 'Reason'], ...snapshot.audit.map(r => [r.created_at, r.actor_username, r.target_username, r.action, r.reason])];
    const url = URL.createObjectURL(new Blob([rows.map(row => row.map(csvCell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'PhonixPay-Admin-Audit.csv'; a.click(); URL.revokeObjectURL(url);
  };
  const dataList = (rows: Row[], render: (r: Row) => React.ReactNode) => rows.length ? <div className="space-y-3">{rows.map((r, i) => <div key={r.id || i} className="glass-card rounded-2xl p-4 space-y-2">{render(r)}</div>)}</div> : <div className="glass-card rounded-2xl text-center py-10 text-sm text-muted-foreground">No records yet.</div>;
  return <div className="p-4 md:p-8"><div className="max-w-5xl mx-auto space-y-6">
    <div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Shield className="w-6 h-6 text-primary" />Admin Panel</h1><HapticButton variant="ghost" size="icon" aria-label="Refresh admin panel" onClick={load} disabled={loading || busy}><RefreshCw className={'h-5 w-5 ' + (loading ? 'animate-spin' : '')} /></HapticButton></div>
    {error && <p role="alert" className="text-sm text-destructive glass-card rounded-xl p-3">{error}</p>}
    {pending && <div className="glass-card rounded-xl p-4 space-y-2"><p className="text-sm">Pending: {pending.label}</p>{/product|card_(purchase|issue)|claim/.test(pending.fn) && <Input type="password" placeholder="Current password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" />}<HapticButton disabled={busy} onClick={() => perform(pending.fn, { p_password: password }, 'Pending request', true)}>Retry same request</HapticButton></div>}
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {[[Users, snapshot.stats.user_count || 0, 'Users'], [Wallet, money(snapshot.stats.total_balance_crs || '0'), 'Main balances'], [CreditCard, snapshot.stats.card_count || 0, 'Cards'], [BarChart3, money(snapshot.stats.loan_outstanding_crs || '0'), 'Loans outstanding']].map(([Icon, value, label]) => { const Component = Icon as any; return <div key={String(label)} className="glass-card rounded-2xl p-4 text-center"><Component className="w-5 h-5 text-primary mx-auto mb-1" /><p className={(String(value).length>20?"text-xs":String(value).length>16?"text-sm":"text-xl")+" font-bold text-foreground break-all"} title={String(value)}>{String(value)}</p><p className="text-xs text-muted-foreground">{String(label)}</p></div>; })}
    </div>
    <Tabs defaultValue="users" className="space-y-4"><TabsList className="w-full flex-wrap h-auto">{[['users','Users'],['banks','Banks'],['card-products','Cards'],['loans','Loans'],['stocks','Stocks'],['regions','Regions'],['tariffs','Tariffs'],['promotions','Promos'],['transactions','Transactions'],['checkouts','Checkouts'],['crs-management','CRS Treasury'],['payout','Payout'],['audit','Audit'],['restore','Restore']].map(([value, label]) => <TabsTrigger key={value} value={value} className="flex-1">{label}</TabsTrigger>)}</TabsList>
      <TabsContent value="users" className="space-y-4"><div className="flex items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Run due salaries from the funded treasury. Each due period is paid once.</p><HapticButton variant="outline" disabled={busy||!!pending} onClick={()=>perform('phonix_admin_salary_run',{},'Due salaries')}>Pay Due Salaries</HapticButton></div>
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (page) setPage(0); else void load(); }}><div className="relative flex-1"><Search className="absolute left-3 top-3.5 w-4 h-4 text-muted-foreground" /><Input placeholder="Search username, email or region..." value={query} onChange={e => setQuery(e.target.value)} className="pl-10 h-12 rounded-xl glass-card border-border/50" /></div><HapticButton type="submit" disabled={loading} className="h-12 rounded-xl">Search</HapticButton></form>
        {loading ? <p className="text-center py-8 text-muted-foreground">Loading users...</p> : dataList(snapshot.users, profile => <>
          <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-3 min-w-0"><div className="w-10 h-10 shrink-0 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-sm">{profile.username?.charAt(0).toUpperCase()}</div><div className="min-w-0"><p className="font-semibold text-foreground truncate">@{profile.username}</p><div className="flex items-center gap-1.5 flex-wrap"><p className="text-xs text-muted-foreground">{regionLabel(profile.region)}</p><span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">{money(profile.balance)}</span><span className="text-[10px] uppercase">{profile.role} · {profile.status || 'active'}</span></div></div></div><HapticButton variant="ghost" size="icon" aria-label={'Edit ' + profile.username} className="rounded-full h-8 w-8" onClick={() => { setEditing(profile); setChanges({ username: profile.username, region: normalizeRegion(profile.region), balance: profile.balance, account_type: profile.account_type || 'checking', status: profile.status || 'active', salary_crs: profile.salary_crs || '0', salary_frequency: profile.salary_frequency || 'monthly', credit_score_override: profile.credit_score_override ?? '' }); setReason(''); }}><Edit className="w-4 h-4" /></HapticButton></div>
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground"><p className="break-all">Email: {profile.email || '—'}</p><p>Joined: {date(profile.created_at)}</p><p>Account: {profile.account_type || 'checking'} · {profile.card_count || 0} cards</p><p>Loan balance: {money(profile.loan_outstanding || '0')}</p><p>Salary: {money(profile.salary_crs || '0')} / {profile.salary_frequency || 'monthly'}</p><p>Next salary: {date(profile.salary_next_at)}</p><p className="sm:col-span-2 break-all">Account ID: {profile.id}</p></div>
        </>)}
        <div className="flex items-center justify-between"><HapticButton variant="outline" disabled={!page || loading} onClick={() => setPage(p => p - 1)}>Previous</HapticButton><span className="text-sm">Page {page + 1}</span><HapticButton variant="outline" disabled={snapshot.users.length < 100 || loading} onClick={() => setPage(p => p + 1)}>Next</HapticButton></div>
      </TabsContent>
      <TabsContent value="card-products" className="space-y-4"><div className="flex justify-between items-center"><h2 className="font-semibold">Regional Card Products</h2><HapticButton size="sm" onClick={() => setEditor({ kind:'product',id:null,data:{id:'',name:'',region:'RCC',price_crs:'0',network:'Mastercard',cashback_percent:'0',discount_percent:'0',benefits:'',is_active:true} })}><Plus className="w-4 h-4 mr-1" />Add Card</HapticButton></div>{dataList(snapshot.card_products, product => <><div className="flex items-center justify-between"><div><p className="font-semibold">{product.name}</p><p className="text-xs text-muted-foreground">{regionLabel(product.region)} · {product.network} · {product.is_active ? 'Available' : 'Inactive'}</p></div><HapticButton variant="ghost" size="icon" aria-label={'Edit ' + product.name} onClick={() => setEditor({kind:'product',id:product.id,data:{...product}})}><Edit className="h-4 w-4" /></HapticButton></div><p className="font-semibold">{money(product.price_crs)}</p><p className="text-sm text-muted-foreground">{product.cashback_percent}% cashback · {product.discount_percent}% discount</p><p className="text-xs">{product.benefits}</p>{productPolicy(product)}</>)}</TabsContent>
      <TabsContent value="stocks" className="space-y-4"><HapticButton onClick={() => setEditor({kind:'stock',id:null,data:{ticker:'',name:'',price_crs:'0',description:'',logo_url:'',active:true}})}><Plus className="w-4 h-4 mr-1" />Add Stock</HapticButton>{dataList(snapshot.stocks, stock => <><div className="flex items-center justify-between"><div><p className="font-semibold">{stock.ticker} · {stock.name}</p><p className="text-sm text-muted-foreground">{money(stock.price_crs)} · {stock.active ? 'Trading' : 'Paused'}</p></div><HapticButton variant="ghost" size="icon" aria-label={'Edit ' + stock.ticker} onClick={() => setEditor({kind:'stock',id:stock.id,data:{...stock}})}><Edit className="h-4 w-4" /></HapticButton></div>{stock.scheduled_at && <p className="text-xs text-muted-foreground">Scheduled: {money(stock.scheduled_price_crs)} at {date(stock.scheduled_at)}</p>}</>)}</TabsContent>
      <TabsContent value="regions" className="space-y-4"><HapticButton onClick={() => setEditor({kind:'region',id:null,data:{code:'',name:'',enabled:true,credit_debit_enabled:true,bank_transfer_enabled:true,citizen_id_min:0,citizen_id_max:9999}})}><Plus className="w-4 h-4 mr-1" />Add Region</HapticButton>{dataList(snapshot.regions.filter(r=>!isRetiredRegion(r.code)), region => <div className="flex items-center justify-between"><div><p className="font-semibold flex gap-2 items-center"><MapPin className="w-4 h-4 text-primary" />{region.name || regionLabel(region.code)}</p><p className="text-xs text-muted-foreground">{region.enabled ? 'Signup enabled' : 'Signup paused'} · Citizen ID: {region.citizen_id_min}–{region.citizen_id_max}</p></div><HapticButton variant="ghost" size="icon" aria-label={'Edit ' + region.code} onClick={() => setEditor({kind:'region',id:region.code,data:{...region}})}><Edit className="w-4 h-4" /></HapticButton></div>)}</TabsContent>
      <TabsContent value="tariffs" className="space-y-4"><HapticButton onClick={() => setEditor({kind:'tariff',id:null,data:{from_club:'CC',to_club:'RCC',rate:'0'}})}><Plus className="w-4 h-4 mr-1" />Set Tariff</HapticButton><p className="text-xs text-muted-foreground">Transfer quotes show the current tax and tariff before the sender confirms.</p>{dataList(snapshot.tariffs.filter(t=>!isRetiredRegion(t.from_club)&&!isRetiredRegion(t.to_club)), tariff => <div className="flex items-center justify-between"><div><p className="font-semibold">{regionLabel(tariff.from_club)} → {regionLabel(tariff.to_club)}</p><p className="text-sm text-muted-foreground">Rate: {Number((Number(tariff.rate)*100).toFixed(6))}%</p></div><HapticButton variant="ghost" size="icon" aria-label="Edit tariff" onClick={() => setEditor({kind:'tariff',id:null,data:{...tariff,rate:String(Number((Number(tariff.rate)*100).toFixed(6)))}})}><Edit className="w-4 h-4" /></HapticButton></div>)}</TabsContent>
      <TabsContent value="promotions" className="space-y-4"><HapticButton onClick={() => setEditor({kind:'promotion',id:null,data:{code:'',bonus_crs:'0',active:true,max_redemptions:100,expires_at:''}})}><Gift className="w-4 h-4 mr-1" />Create Promotion</HapticButton>{dataList(snapshot.promotions, promo => <div className="flex items-center justify-between"><div><p className="font-semibold font-mono">{promo.code}</p><p className="text-sm text-muted-foreground">{money(promo.bonus_crs)} · {promo.redemptions || 0}/{promo.max_redemptions} redeemed · {promo.active ? 'Active' : 'Paused'}</p><p className="text-xs text-muted-foreground">Expires: {date(promo.expires_at)}</p></div><HapticButton variant="ghost" size="icon" aria-label={'Edit ' + promo.code} onClick={() => setEditor({kind:'promotion',id:promo.id,data:{...promo}})}><Edit className="w-4 h-4" /></HapticButton></div>)}</TabsContent>
      <TabsContent value="banks">{dataList(snapshot.banks, bank => <><div className="flex justify-between gap-2"><p className="font-semibold">{bank.name || bank.nickname || 'Bank account'} · @{bank.username}</p><HapticButton variant="ghost" size="icon" aria-label="Edit bank account" onClick={()=>setEditor({kind:'bank',id:bank.id,data:{...bank,bank_name:bank.bank_name||bank.name,expected_balance:bank.balance_crs,reason:''}})}><Edit className="w-4 h-4"/></HapticButton></div><p className="text-sm">{money(bank.balance_crs ?? bank.balance)} · {bank.active ? 'Active' : 'Inactive'}</p><p className="text-xs text-muted-foreground break-all">{bank.id} · {date(bank.created_at)}</p></>)}</TabsContent>
      <TabsContent value="loans">{dataList(snapshot.loans, loan => <><p className="font-semibold">@{loan.username} · {loan.status}</p><div className="grid grid-cols-2 gap-2 text-sm"><p>Principal: {money(loan.principal_crs ?? loan.principal)}</p><p>Outstanding: {money(loan.outstanding_crs ?? loan.remaining_amount)}</p><p>Repaid: {date(loan.repaid_at)}</p><p>Opened: {date(loan.created_at)}</p></div></>)}</TabsContent>
      <TabsContent value="checkouts">{dataList(snapshot.checkouts, checkout => <><p className="font-semibold">{checkout.product_name || checkout.name} · @{checkout.username}</p><p className="text-sm">{money(checkout.price_crs ?? checkout.price)} · {checkout.active ? 'Active' : 'Inactive'} · {checkout.payment_count || 0} sales</p><p className="text-xs font-mono">{checkout.code}</p></>)}</TabsContent>
      <TabsContent value="transactions">{dataList(snapshot.transactions, tx => <><div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{tx.username ? '@' + tx.username + ' · ' : ''}{tx.description || tx.kind?.replaceAll('_',' ')}</p><p className="font-semibold tabular-nums">{money(tx.delta_crs ?? tx.amount_crs)}</p></div><p className="text-xs text-muted-foreground break-all">{date(tx.created_at)} · {tx.request_id || tx.id}</p></>)}</TabsContent>
      <TabsContent value="crs-management" className="space-y-5"><div className="glass-card rounded-2xl p-4 space-y-3"><h2 className="font-semibold">CRS Managers</h2><div className="flex gap-2"><Select value={manager} onValueChange={setManager}><SelectTrigger><SelectValue placeholder="Choose account" /></SelectTrigger><SelectContent>{snapshot.users.map(user => <SelectItem key={user.id} value={user.id}>@{user.username}</SelectItem>)}</SelectContent></Select><HapticButton disabled={!manager || busy || !!pending} onClick={() => perform('phonix_admin_manager_set',{p_target:manager,p_active:true},'Manager assignment')}>Assign</HapticButton></div>{snapshot.managers.map(row => <div key={row.id || row.user_id} className="flex justify-between items-center"><p className="text-sm">@{row.username}</p><HapticButton variant="outline" size="sm" disabled={busy || !!pending} onClick={() => perform('phonix_admin_manager_set',{p_target:row.user_id || row.id,p_active:false},'Manager removal')}>Revoke</HapticButton></div>)}</div><OriginalCRSManagement userId={userId} onCommitted={onCommitted} embedded /></TabsContent>
      <TabsContent value="audit" className="space-y-4"><div className="flex justify-between"><h2 className="font-semibold">Admin Audit Log</h2><HapticButton variant="outline" size="sm" onClick={exportAudit}>Export CSV</HapticButton></div>{dataList(snapshot.audit, event => <><p className="font-semibold">{event.action?.replaceAll('_',' ')}</p><p className="text-xs text-muted-foreground">@{event.actor_username} → {event.target_username ? '@'+event.target_username : 'configuration'} · {date(event.created_at)}</p><p className="text-sm">{event.reason}</p><details className="text-xs"><summary className="cursor-pointer">Before and after</summary><pre className="whitespace-pre-wrap break-all mt-2">{JSON.stringify({before:event.before,after:event.after},null,2)}</pre></details></>)}</TabsContent>
      <TabsContent value="payout"><section className="glass-card rounded-2xl p-4 space-y-4"><h2 className="font-semibold">PhonixPay Payout</h2><p className="text-sm text-muted-foreground">Issue new CRS directly to a registered account. No daily or rolling payout cap.</p><Label>Recipient username<Input value={payoutUser} onChange={e=>setPayoutUser(e.target.value)} placeholder="@username" /></Label><Label>Amount (CRS)<Input inputMode="decimal" value={payoutAmount} onChange={e=>setPayoutAmount(e.target.value)} placeholder="0.00" /></Label><Label>Reason<Textarea value={payoutReason} onChange={e=>setPayoutReason(e.target.value)} maxLength={500} /></Label><HapticButton className="w-full" disabled={busy||!!pending} onClick={payout}>Send Payout</HapticButton></section></TabsContent>
      <TabsContent value="restore"><AdminRestorePanel onRestored={() => { void load(); onCommitted(); }} /></TabsContent>
    </Tabs>
    <Dialog open={!!editing} onOpenChange={open => { if (!open && !busy) setEditing(null); }}><DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Edit @{editing?.username}</DialogTitle><DialogDescription>Changes are checked on the server and recorded in the admin audit log.</DialogDescription></DialogHeader><div className="space-y-3"><Label>Username<Input value={changes.username || ''} onChange={e => setChanges(v=>({...v,username:e.target.value}))} /></Label><Label>Region<Select value={changes.region || ''} onValueChange={value => setChanges(v=>({...v,region:value}))}><SelectTrigger aria-label="Region"><SelectValue /></SelectTrigger><SelectContent>{regionOptions.map(r=><SelectItem key={r} value={r}>{regionLabel(r)}</SelectItem>)}</SelectContent></Select></Label><Label>Balance (CRS)<Input value={changes.balance || ''} onChange={e=>setChanges(v=>({...v,balance:e.target.value}))} placeholder="1T, 500B, 10M, 1.5K or 1250.50" /></Label><div className="grid grid-cols-2 gap-3"><Label>Account Type<Select value={changes.account_type || 'checking'} onValueChange={value=>setChanges(v=>({...v,account_type:value}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="checking">Checking</SelectItem><SelectItem value="business">Business</SelectItem></SelectContent></Select></Label><Label>Status<Select value={changes.status || 'active'} onValueChange={value=>setChanges(v=>({...v,status:value}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="suspended">Suspended</SelectItem></SelectContent></Select></Label></div><div className="grid grid-cols-2 gap-3"><Label>Salary (CRS)<Input value={changes.salary_crs||'0'} onChange={e=>setChanges(v=>({...v,salary_crs:e.target.value}))}/></Label><Label>Frequency<Select value={changes.salary_frequency||'monthly'} onValueChange={value=>setChanges(v=>({...v,salary_frequency:value}))}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['daily','weekly','bi-weekly','monthly','yearly'].map(f=><SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent></Select></Label></div><p className="text-xs text-muted-foreground">A new salary becomes due after one pay period. Pay Due Salaries processes one due period per account.</p><Label>Credit score (1–99; blank = automatic)<Input inputMode="numeric" value={changes.credit_score_override??''} onChange={e=>setChanges(v=>({...v,credit_score_override:e.target.value}))} placeholder={String(editing?.credit_score??'Automatic')} /></Label><p className="text-xs text-muted-foreground">Current score: {editing?.credit_score??'—'}</p><Label>Reason (optional)<Textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why is this account being changed?" maxLength={500} /></Label><p role="alert" className="text-sm text-destructive">{error}</p><HapticButton className="w-full gradient-primary rounded-xl" disabled={busy} onClick={saveAccount}><Save className="w-4 h-4 mr-2" />{busy?'Saving...':'Save Changes'}</HapticButton></div></DialogContent></Dialog>
    <Dialog open={!!editor} onOpenChange={open=>{if(!open&&!busy&&!uploading){setEditor(null);setPassword('');}}}><DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{editor?.id?'Edit':'Add'} {editor?.kind}</DialogTitle><DialogDescription>Save the configuration for future operations.</DialogDescription></DialogHeader><div className="space-y-3">
      {editor?.kind==='product'&&<>{!editor.id&&field('id','Stable Product ID')}{field('name','Card Name')}{regionSelect('region','Region')}{field('price_crs','Purchase Price (CRS)')}{field('network','Network')}{field('cashback_percent','Cashback (%)')}{field('discount_percent','Discount (%)')}{field('benefits','Benefits')}{productPolicy(editor.data)}<Label>Card artwork (gallery)<Input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading||busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void uploadArtwork(file);}}/></Label>{uploading&&<p className="text-sm">Uploading…</p>}{editor.data.artwork_url&&<img src={editor.data.artwork_url} alt="Card artwork preview" className="w-full rounded-xl object-contain max-h-52"/>}{toggle('is_active','Available for purchase')}<Label>Current Password<Input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" /></Label></>}
      {editor?.kind==='stock'&&<>{field('ticker','Ticker')}{field('name','Name')}{field('price_crs','Current Price (CRS)')}{field('description','Description')}{field('logo_url','Logo URL')}{field('scheduled_price_crs','Scheduled Price (CRS, optional)')}{field('scheduled_at','Scheduled Time (optional)','datetime-local')}{toggle('active','Trading enabled')}</>}
      {editor?.kind==='region'&&<>{!editor.id&&field('code','Region Code')}{field('name','Name')}{field('citizen_id_min','Citizen ID Minimum','number')}{field('citizen_id_max','Citizen ID Maximum','number')}{toggle('enabled','Signup enabled')}{toggle('credit_debit_enabled','Cards enabled')}{toggle('bank_transfer_enabled','Bank transfers enabled')}</>}
      {editor?.kind==='promotion'&&<>{field('code','Promotion Code')}{field('bonus_crs','Reward (CRS)')}{field('max_redemptions','Maximum Redemptions','number')}{field('expires_at','Expiry (optional)','datetime-local')}{toggle('active','Active')}</>}
      {editor?.kind==='tariff'&&<>{regionSelect('from_club','From Region')}{regionSelect('to_club','To Region')}{field('rate','Tariff (%) — 0 to 1000','number')}<p className="text-xs text-muted-foreground">Set the rate to zero to remove a tariff.</p></>}
      {editor?.kind==='bank'&&<>{field('bank_name','Bank Name')}{field('balance_crs','Balance (CRS)')}{toggle('active','Active')}{field('reason','Audit Reason')}</>}
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <HapticButton className="w-full gradient-primary rounded-xl" disabled={busy || !!pending || uploading || (editor?.kind==='product'&&!password)} onClick={saveEditor}>{busy?'Saving...':'Save'}</HapticButton>
    </div></DialogContent></Dialog>
  </div></div>;
}
