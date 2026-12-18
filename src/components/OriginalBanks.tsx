import { CompactAmount } from '@/components/CompactAmount';
import { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Building2, Check, Copy, Download, Eye, EyeOff, Key, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BanksLoadingSkeleton } from '@/components/Skeleton';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { RestoredBank } from '@/lib/restoredCardTypes';
import { formatCRS } from '@/lib/freshData';
import { amountCents, amountExceeds, positiveAmount } from '@/lib/cardMoney';
import { toast } from 'sonner';

type Perform = (fn: string, args: Record<string, string>, label: string) => Promise<boolean>;

// The original bank-card layout, backed by owned CRS accounts. The legacy app's
// browser-generated API keys were not bank credentials; never recreate them.
export function OriginalBanks({ banks, loading, busy, blocked, balance, openCreateToken, openImportToken, perform }: {
  banks: RestoredBank[]; loading: boolean; busy: boolean; blocked: boolean; balance: string;
  openCreateToken: number; openImportToken: number; perform: Perform;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<'checking' | 'savings'>('checking');
  const [renameId, setRenameId] = useState<string | null>(null);
  const [rename, setRename] = useState('');
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [funds, setFunds] = useState<{ bank: RestoredBank; mode: 'deposit' | 'withdraw' } | null>(null);
  const [amount, setAmount] = useState('');
  const disabled = busy || blocked;
  const selectedDelete = banks.find(bank => bank.id === deleteId);
  const fundValue = positiveAmount(amount);
  const fundLimit = funds?.mode === 'withdraw' ? funds.bank.balance_crs : balance;

  useEffect(() => { if (openCreateToken > 0) setCreateOpen(true); }, [openCreateToken]);
  useEffect(() => { if (openImportToken > 0) setImportOpen(true); }, [openImportToken]);

  async function create() {
    if (!name.trim() || disabled) return;
    if (await perform('phonix_bank_create', { p_name: name.trim(), p_account_type: accountType }, 'Create bank account')) {
      setCreateOpen(false); setName('');
    }
  }
  async function saveName(bankId: string) {
    if (!rename.trim() || disabled) return;
    if (await perform('phonix_bank_manage', { p_bank: bankId, p_action: 'rename', p_value: rename.trim() }, 'Rename bank account')) setRenameId(null);
  }
  async function moveFunds() {
    if (!funds || !fundValue || disabled) return;
    if (amountExceeds(fundValue, fundLimit)) { toast.error('This amount exceeds the available balance.'); return; }
    if (await perform('phonix_bank_funds', { p_bank: funds.bank.id, p_mode: funds.mode, p_amount: fundValue }, `${funds.mode === 'deposit' ? 'Deposit' : 'Withdraw'} ₡${formatCRS(fundValue)} CRS`)) {
      setFunds(null); setAmount('');
    }
  }
  async function copy(value: string, field: string) {
    try { await navigator.clipboard.writeText(value); setCopied(field); }
    catch { toast.error('Could not copy. Select and copy the account ID.'); }
  }

  return <>
    {loading ? <BanksLoadingSkeleton /> : banks.length === 0 ? (
      <div className="text-center py-16 animate-fade-in-up">
        <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4"><Building2 className="w-10 h-10 text-muted-foreground" /></div>
        <p className="font-semibold text-foreground">No Banks</p>
        <p className="text-sm text-muted-foreground mt-1 mb-6">Create a bank account to organize your CRS balance</p>
        <div className="flex gap-2 justify-center">
          <HapticButton className="gradient-primary rounded-xl px-6 h-12" onClick={() => setImportOpen(true)}><Download className="w-5 h-5 mr-2" />Import Bank</HapticButton>
          <HapticButton variant="outline" className="rounded-xl px-6 h-12" onClick={() => setCreateOpen(true)} disabled={disabled}><Plus className="w-5 h-5 mr-2" />Create</HapticButton>
        </div>
      </div>
    ) : <div className="space-y-4">
      {banks.map((bank, index) => {
        const isRevealed = revealed.has(bank.id);
        return <div key={bank.id} className="animate-fade-in-up" style={{ animationDelay: `${index * 0.1}s` }}>
          <div className="rounded-2xl p-5 bg-gradient-to-br from-emerald-600 to-teal-800 text-white shadow-xl">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0"><Building2 className="w-5 h-5" /></div>
                <div className="flex-1 min-w-0">
                  {renameId === bank.id ? <div className="flex items-center gap-1">
                    <Input autoFocus value={rename} onChange={e => setRename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void saveName(bank.id); if (e.key === 'Escape') setRenameId(null); }} className="h-8 rounded-md bg-white/20 border-white/30 text-white placeholder:text-white/60 text-base font-bold" maxLength={50} disabled={disabled} />
                    <HapticButton variant="ghost" size="icon" className="text-white hover:bg-white/20 rounded-full h-7 w-7 flex-shrink-0" title="Save bank name" disabled={disabled || !rename.trim()} onClick={() => void saveName(bank.id)}><Check className="w-4 h-4" /></HapticButton>
                  </div> : <div className="flex items-center gap-1.5">
                    <p className="font-bold text-lg truncate">{bank.bank_name}</p>
                    <HapticButton variant="ghost" size="icon" className="text-white/80 hover:text-white hover:bg-white/20 rounded-full h-6 w-6 flex-shrink-0" title="Rename bank" disabled={disabled} onClick={() => { setRenameId(bank.id); setRename(bank.bank_name); }}><Pencil className="w-3 h-3" /></HapticButton>
                  </div>}
                  <p className="text-xs opacity-75 capitalize">{bank.account_type} · CRS</p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <HapticButton variant="ghost" size="icon" className="text-white hover:bg-white/20 rounded-full h-8 w-8" title={isRevealed ? 'Hide account ID' : 'Show account ID'} onClick={() => setRevealed(current => { const next = new Set(current); next.has(bank.id) ? next.delete(bank.id) : next.add(bank.id); return next; })}>{isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</HapticButton>
                <HapticButton variant="ghost" size="icon" className="text-white hover:bg-white/20 rounded-full h-8 w-8" title="Delete bank" onClick={() => setDeleteId(bank.id)} disabled={disabled}><Trash2 className="w-4 h-4" /></HapticButton>
              </div>
            </div>
            <div className="space-y-3">
              <div className="bg-white/10 rounded-xl p-3"><p className="text-[10px] opacity-75 uppercase mb-1 flex items-center gap-1"><Wallet className="w-3 h-3" />Balance</p><p className="text-xl font-bold tabular-nums break-words"><CompactAmount value={bank.balance_crs} label="Bank balance"/></p></div>
              <div><p className="text-xs opacity-75 uppercase mb-1">Account ID</p><button type="button" className="flex w-full items-center gap-2 group bg-white/10 rounded-lg px-3 py-2 text-left" onClick={() => isRevealed && void copy(bank.id, bank.id)}><Key className="w-4 h-4 opacity-75 shrink-0" /><span className="font-mono text-sm flex-1 truncate">{isRevealed ? bank.id : '••••••••••••••••••••••••'}</span>{isRevealed && (copied === bank.id ? <Check className="w-4 h-4 text-green-300" /> : <Copy className="w-4 h-4 opacity-50 group-hover:opacity-100" />)}</button></div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <HapticButton className="bg-white text-emerald-700 hover:bg-white/90 rounded-xl h-11 font-semibold" disabled={disabled || amountCents(bank.balance_crs) === 0n} onClick={() => { setFunds({ bank, mode: 'withdraw' }); setAmount(''); }}><ArrowDownToLine className="w-4 h-4 mr-1.5" />Withdraw</HapticButton>
                <HapticButton className="bg-white/20 text-white hover:bg-white/30 rounded-xl h-11 font-semibold border border-white/30" disabled={disabled || !bank.active} onClick={() => { setFunds({ bank, mode: 'deposit' }); setAmount(''); }}><ArrowUpFromLine className="w-4 h-4 mr-1.5" />Deposit</HapticButton>
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground mt-2 px-2">Created {new Date(bank.created_at).toLocaleDateString()}</p>
        </div>;
      })}
      <div className="grid grid-cols-2 gap-2"><HapticButton variant="outline" className="h-14 rounded-2xl glass-card border-dashed" onClick={() => setImportOpen(true)}><Download className="w-5 h-5 mr-2" />Import Bank</HapticButton><HapticButton variant="outline" className="h-14 rounded-2xl glass-card border-dashed" onClick={() => setCreateOpen(true)} disabled={disabled}><Plus className="w-5 h-5 mr-2" />Create Bank</HapticButton></div>
    </div>}

    {createOpen && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => { if (!busy) setCreateOpen(false); }}><div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-6 animate-scale-in" onClick={e => e.stopPropagation()}>
      <div className="text-center"><div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/10 flex items-center justify-center mb-4"><Building2 className="w-8 h-8 text-emerald-500" /></div><h2 className="text-xl font-bold text-foreground">Create Bank</h2><p className="text-sm text-muted-foreground mt-1">Your custom CRS bank account</p></div>
      <div className="space-y-2"><Label htmlFor="bankName">Bank Name</Label><Input id="bankName" placeholder="e.g., My Private Bank" value={name} onChange={e => setName(e.target.value)} className="h-12 rounded-xl" maxLength={50} disabled={disabled} /></div>
      <div className="space-y-2"><Label>Account type</Label><Select value={accountType} onValueChange={value => setAccountType(value as 'checking' | 'savings')} disabled={disabled}><SelectTrigger className="h-12 rounded-xl"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="checking">Checking</SelectItem><SelectItem value="savings">Savings</SelectItem></SelectContent></Select></div>
      <div className="p-4 rounded-xl bg-muted/50 space-y-2"><p className="text-sm font-medium text-foreground">You'll receive:</p><ul className="text-sm text-muted-foreground space-y-1"><li className="flex items-center gap-2"><Key className="w-4 h-4 text-primary" />A private account ID</li><li className="flex items-center gap-2"><Wallet className="w-4 h-4 text-primary" />A separate CRS balance</li></ul><p className="text-xs text-muted-foreground">Move funds between this bank and your PhonixPay balance at any time.</p></div>
      <div className="flex gap-3"><HapticButton variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setCreateOpen(false)} disabled={busy}>Cancel</HapticButton><HapticButton className="flex-1 h-12 rounded-xl gradient-primary" onClick={() => void create()} disabled={disabled || !name.trim()}>{busy ? 'Creating...' : 'Create Bank'}</HapticButton></div>
    </div></div>}

    {importOpen && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => setImportOpen(false)}><div className="bg-background rounded-2xl p-6 w-full max-w-md space-y-5 animate-scale-in" onClick={e => e.stopPropagation()}><div className="text-center"><div className="w-16 h-16 mx-auto rounded-full bg-indigo-500/10 flex items-center justify-center mb-4"><Download className="w-8 h-8 text-indigo-500" /></div><h2 className="text-xl font-bold text-foreground">Import Bank</h2><p className="text-sm text-muted-foreground mt-1">Recover an existing bank balance</p></div><p className="text-sm text-muted-foreground">No verified bank balances are available to import into this account. An administrator must verify the original bank and its CRS balance before recovery. External bank providers have not been connected.</p><HapticButton variant="outline" className="w-full h-12 rounded-xl" onClick={() => setImportOpen(false)}>Close</HapticButton></div></div>}

    {funds && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => { if (!busy) setFunds(null); }}><div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in" onClick={e => e.stopPropagation()}>
      <div className="text-center"><div className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center mb-4 ${funds.mode === 'withdraw' ? 'bg-emerald-500/10' : 'bg-indigo-500/10'}`}>{funds.mode === 'withdraw' ? <ArrowDownToLine className="w-8 h-8 text-emerald-600" /> : <ArrowUpFromLine className="w-8 h-8 text-indigo-600" />}</div><h2 className="text-xl font-bold text-foreground">{funds.mode === 'withdraw' ? 'Withdraw from' : 'Deposit to'} {funds.bank.bank_name}</h2><p className="text-sm text-muted-foreground mt-1">Available: ₡{formatCRS(fundLimit)} CRS</p></div>
      <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor="bankFundsAmount">Amount (CRS)</Label><button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setAmount(fundLimit)} disabled={disabled}>Max</button></div><div className="relative"><span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-lg font-semibold">₡</span><Input id="bankFundsAmount" inputMode="decimal" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} className="h-14 rounded-xl pl-9 text-xl font-semibold tabular-nums" disabled={disabled} /></div></div>
      <div className="flex gap-3"><HapticButton variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setFunds(null)} disabled={busy}>Cancel</HapticButton><HapticButton className="flex-1 h-12 rounded-xl gradient-primary" onClick={() => void moveFunds()} disabled={disabled || !fundValue || amountExceeds(fundValue, fundLimit)}>{busy ? 'Processing...' : funds.mode === 'withdraw' ? 'Withdraw' : 'Deposit'}</HapticButton></div>
    </div></div>}

    <AlertDialog open={!!deleteId} onOpenChange={open => { if (!open && !busy) setDeleteId(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete Bank?</AlertDialogTitle><AlertDialogDescription>{selectedDelete && amountCents(selectedDelete.balance_crs) !== 0n ? 'Withdraw the remaining balance before deleting this bank.' : 'This action cannot be undone. The bank account will be closed.'}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={disabled || !selectedDelete || amountCents(selectedDelete.balance_crs) !== 0n} onClick={async e => { e.preventDefault(); if (deleteId && await perform('phonix_bank_manage', { p_bank: deleteId, p_action: 'delete', p_value: '' }, 'Delete bank account')) setDeleteId(null); }}>Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>;
}
