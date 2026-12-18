import { usePendingOperation } from '@/lib/usePendingOperation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CompactAmount } from '@/components/CompactAmount';
import { tryParseCRSInput, moneyCents } from '@/lib/compactMoney';
import { Banknote, Gauge, HandCoins, Info, TrendingUp, Wallet } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { triggerHaptic } from '@/lib/haptics';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { formatCRS as formatDecimal } from '@/lib/freshData';
import { amountCents, amountExceeds, amountFraction, amountRemaining, centsAmount, positiveAmount } from '@/lib/cardMoney';

const formatCRS = (value: string) => `₡${formatDecimal(value)} CRS`;

interface CreditSnapshot {
  credit_score: number;
  volume_30d_crs: string;
  daily_volume_crs: string;
  transactions_30d: number;
  transactions_24h: number;
  outstanding_crs: string;
  max_loan_crs: string;
  eligible_loan_crs: string;
  contributing_peers?: number;
  largest_peer_share_percent?: string;
}

interface Loan {
  id: string;
  amount_crs: string;
  repaid_crs: string;
  status: string;
  credit_score_at_issue: number;
  created_at: string;
  repaid_at: string | null;
  term_months?: number | null;
  due_at?: string | null;
  monthly_crs?: string | null;
  next_due_at?: string | null;
  overdue_crs?: string | null;
}

const Loans = ({ userId, onCommitted }: { userId: string; onCommitted: () => void }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [snapshot, setSnapshot] = useState<CreditSnapshot | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [amount, setAmount] = useState('');
  const [term,setTerm] = useState('24');
  const [repayId, setRepayId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [busyKind, setBusyKind] = useState<'request' | 'repay' | 'retry' | null>(null);
  const [pending, setPending] = usePendingOperation(userId);
  const lock = useRef(false);
  const readSequence = useRef(0);
  const busy = busyKind !== null;

  const load = useCallback(async () => {
    const sequence = ++readSequence.current;
    setLoading(true);
    setLoadError('');
    try {
      const { data, error } = await supabase.rpc('phonix_my_loans' as never);
      if (error) throw error;
      const result = data as unknown as { snapshot: CreditSnapshot; loans: Loan[] };
      if (!result?.snapshot || !Array.isArray(result.loans)) throw new Error('Credit details are unavailable.');
      if (sequence !== readSequence.current) return;
      setSnapshot(result.snapshot);
      setLoans(result.loans);
    } catch (error) {
      if (sequence !== readSequence.current) return;
      setLoadError(error instanceof Error ? error.message : 'Could not load your credit details.');
    } finally {
      if (sequence === readSequence.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    setSnapshot(null);
    setLoans([]);
    setAmount('');
    setRepayId(null);
    setRepayAmount('');
    setPending(pendingOperation(userId));
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible' && !lock.current) {
        setPending(pendingOperation(userId));
        void load();
      }
    };
    window.addEventListener('focus', refresh);
    return () => { readSequence.current++; window.removeEventListener('focus', refresh); };
  }, [load, userId]);

  const score = Math.min(99, Math.max(1, snapshot?.credit_score ?? 1));
  const eligible = snapshot?.eligible_loan_crs ?? '0';
  const outstanding = snapshot?.outstanding_crs ?? '0';
  const expandedRequest = tryParseCRSInput(amount);
  const requested = expandedRequest && (moneyCents(expandedRequest) ?? 0n) > 0n ? expandedRequest : null;

  async function commit(fn: string, args: Record<string, string>, label: string, kind: 'request' | 'repay' | 'retry', retry = false) {
    if (lock.current) return;
    lock.current = true;
    setBusyKind(kind);
    try {
      const result = await runOperation(userId, fn, args, label, retry);
      triggerHaptic('success');
      if (kind === 'request') toast.success(`Loan approved — ${formatCRS(String(result.amount_crs ?? args.p_amount))} added to your balance.`);
      else if (kind === 'repay') toast.success('Repayment recorded.');
      else toast.success('Pending operation confirmed.');
      setAmount('');
      setRepayId(null);
      setRepayAmount('');
      await load();
    } catch (error) {
      triggerHaptic('error');
      toast.error(error instanceof Error ? error.message : 'Operation not confirmed. Retry the same request.');
    } finally {
      setPending(pendingOperation(userId));
      setBusyKind(null);
      lock.current = false;
    }
  }

  const handleRequest = () => {
    if (!requested) { toast.error('Enter a loan amount greater than 0 with at most two decimal places.'); return; }
    if (!snapshot || amountExceeds(requested, eligible)) { toast.error('This amount exceeds your current loan eligibility.'); return; }
    void commit('phonix_loan_request_term', { p_amount: requested, p_term_months: term }, `Request ${formatCRS(requested)} loan for ${term} months`, 'request');
  };

  const handleRepay = (loan: Loan, full: boolean) => {
    const remaining = amountRemaining(loan.amount_crs, loan.repaid_crs);
    const expandedRepayment=tryParseCRSInput(repayAmount);
    const value = full ? remaining : expandedRepayment && (moneyCents(expandedRepayment)??0n)>0n ? expandedRepayment : null;
    if (!value || amountCents(value) === 0n) { toast.error('Enter a repayment amount greater than 0 with at most two decimal places.'); return; }
    if (amountExceeds(value, remaining)) { toast.error('Repayment cannot exceed the outstanding loan amount.'); return; }
    void commit('phonix_loan_repay', { p_loan: loan.id, p_amount: value }, `Repay ${formatCRS(value)} loan`, 'repay');
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-5 pb-10">
      {/* Header */}
      <div className="animate-fade-in">
        <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-2">
          <HandCoins className="w-7 h-7 text-primary" /> Loans
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Borrow against your activity — no interest, ever. Repay any time.
        </p>
      </div>

      {loadError && <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 space-y-2" role="alert">
        <p className="text-sm text-destructive">{loadError}</p>
        <HapticButton variant="outline" size="sm" onClick={() => void load()} disabled={loading}>Reload credit details</HapticButton>
      </div>}
      {pending && <div className="glass-card rounded-xl p-4 space-y-2" role="status">
        <p className="text-sm">Pending: {pending.label}</p>
        <HapticButton variant="outline" size="sm" disabled={busy} onClick={() => void commit(pending.fn, {}, pending.label, 'retry', true)}>Retry same request</HapticButton>
      </div>}

      {/* Credit score card */}
      <div
        className="glass-card rounded-3xl p-6 animate-fade-in-up"
        style={{ animationDelay: '0.05s' }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
              <Gauge className="w-8 h-8 text-primary" />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Credit score
              </p>
              <p className="text-4xl font-bold text-foreground tabular-nums">
                {!snapshot ? '—' : score}
                <span className="text-lg font-medium text-muted-foreground">/99</span>
              </p>
            </div>
          </div>
          <div className="flex-1">
            <div className="h-3 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-700"
                style={{ width: `${Math.min(100, score/99*100)}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Transfer frequency, qualifying activity, active days, account age and repayment history contribute to your score. Qualifying activity is the incoming transfer principal minus outgoing transfer principal over 30 days, with a minimum of zero. Fully reversed transfers do not count. The maximum score is 99.
            </p>
          </div>
        </div>
        {snapshot?.contributing_peers !== undefined && <p className="text-xs text-muted-foreground mt-3">Contributing accounts: {snapshot.contributing_peers}{snapshot.largest_peer_share_percent !== undefined ? ` · Largest contributor: ${snapshot.largest_peer_share_percent}% of incoming principal` : ''}. These figures explain activity concentration; they do not add a separate loan deduction.</p>}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Eligible now</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">{snapshot ? <CompactAmount value={eligible} label="Loan eligibility" /> : '—'}</p>
          </div>
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Max at your score</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">
              {snapshot ? <CompactAmount value={snapshot.max_loan_crs} label="Maximum loan" /> : '—'}
            </p>
          </div>
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Outstanding</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">{snapshot ? <CompactAmount value={outstanding} label="Loans outstanding" /> : '—'}</p>
          </div>
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">30-day qualifying net inflow</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">
              {snapshot ? <CompactAmount value={snapshot.volume_30d_crs} label="Qualifying 30-day volume" /> : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Request loan */}
      <div
        className="glass-card rounded-3xl p-6 space-y-4 animate-fade-in-up"
        style={{ animationDelay: '0.1s' }}
      >
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Banknote className="w-5 h-5 text-primary" /> Request a loan
        </h2>
        <div className="flex flex-col sm:flex-row gap-3">
          <Input
            type="text"
            inputMode="decimal"
            className="h-12 rounded-xl text-base flex-1"
            placeholder={snapshot ? `Amount in CRS (max ${formatCRS(eligible)})` : 'Amount in CRS'}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <HapticButton
            className="h-12 rounded-xl px-6"
            onClick={handleRequest}
            disabled={busy || !!pending || loading || !snapshot || !requested || amountExceeds(requested, eligible)}
          >
            {busyKind === 'request' ? 'Requesting…' : 'Request loan'}
          </HapticButton>
        </div>
        <div className="space-y-2"><label className="text-sm font-medium" htmlFor="loan-term">Repayment period</label><select id="loan-term" className="h-12 w-full rounded-xl border border-border bg-background px-3" value={term} disabled={busy||!!pending} onChange={e=>setTerm(e.target.value)}>{[3,6,12,24,36].map(n=><option key={n} value={n}>{n} months</option>)}</select>{requested&&<p className="text-sm text-muted-foreground">Estimated monthly repayment: <span className="font-semibold text-foreground">{formatCRS(centsAmount(((amountCents(requested)??0n)+BigInt(term)-1n)/BigInt(term)))}</span>. Final instalment is adjusted to the exact balance.</p>}</div>
        {(amountCents(eligible) ?? 0n) > 0n && (
          <div className="flex flex-wrap gap-2">
            {[25, 50, 100].map((percent) => (
              <button
                key={percent}
                disabled={busy || !!pending}
                onClick={() => setAmount(amountFraction(eligible, percent))}
                className="px-3 py-1.5 rounded-lg border border-border bg-muted/40 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                {percent === 100 ? 'Max' : `${percent}%`} · {formatCRS(amountFraction(eligible, percent))}
              </button>
            ))}
          </div>
        )}
        {requested && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" />
            You'll receive{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {formatCRS(requested)}
            </span>{' '}
            in your account.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Loan size depends on your credit score, qualifying activity and outstanding balance, up to 500M CRS. Monthly repayments are manual: use Repay before each due date. Your wallet is not automatically debited. You may repay early.
        </p>
      </div>

      {/* My loans */}
      <div
        className="glass-card rounded-3xl p-6 space-y-4 animate-fade-in-up"
        style={{ animationDelay: '0.15s' }}
      >
        <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
          <Wallet className="w-5 h-5 text-primary" /> My loans
        </h2>
        {loading && !snapshot ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : loadError && !snapshot ? (
          <p className="text-sm text-destructive">Loan history could not be loaded. Please try again.</p>
        ) : loans.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No loans yet. Request one above when you need funds.
          </p>
        ) : (
          loans.map((loan, i) => {
            const remaining = amountRemaining(loan.amount_crs, loan.repaid_crs);
            const repaid = amountCents(remaining) === 0n;
            return (
              <div
                key={loan.id}
                className="rounded-2xl border border-border/50 bg-background/40 p-4 space-y-3 animate-fade-in-up"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="font-semibold text-foreground tabular-nums">
                      <CompactAmount value={loan.amount_crs} label="Loan principal" />
                      <span className="text-xs font-normal text-muted-foreground ml-2">
                        {loan.status === 'repaid' ? 'Repaid' : 'Interest-free'}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                      {repaid ? 'Fully repaid' : <><CompactAmount value={remaining} label="Remaining loan balance" /> remaining</>} · score at issue{' '}
                      {loan.credit_score_at_issue} ·{' '}
                      {new Date(loan.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                      repaid
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-primary/15 text-primary'
                    }`}
                  >
                    {repaid ? 'Repaid' : positiveAmount(loan.overdue_crs || '0') ? 'Overdue' : 'Active'}
                  </span>
                </div>
                {loan.term_months&&<div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground"><p>Term: {loan.term_months} months</p><p>Monthly: <CompactAmount value={loan.monthly_crs||'0'} label="Monthly repayment" /></p>{loan.due_at&&<p>Final due: {new Date(loan.due_at).toLocaleDateString()}</p>}{!repaid&&loan.next_due_at&&<p>Next due: {new Date(loan.next_due_at).toLocaleDateString()}</p>}{!repaid&&positiveAmount(loan.overdue_crs||'0')&&<p className="text-destructive col-span-2">Overdue: {formatCRS(loan.overdue_crs!)}</p>}</div>}
                {!repaid && repayId !== loan.id && (
                  <div className="flex gap-2">
                    <HapticButton
                      variant="outline"
                      size="sm"
                      className="rounded-xl"
                      onClick={() => {
                        setRepayId(loan.id);
                        setRepayAmount('');
                      }}
                    >
                      <TrendingUp className="w-4 h-4 mr-1" /> Repay
                    </HapticButton>
                    <HapticButton
                      size="sm"
                      className="rounded-xl"
                      onClick={() => handleRepay(loan, true)}
                      disabled={busy || !!pending}
                    >
                      Repay in full ({formatCRS(remaining)})
                    </HapticButton>
                  </div>
                )}
                {!repaid && <p className="text-xs text-muted-foreground">Action required: repay manually by the next due date. No automatic debit is scheduled.</p>}
                {repayId === loan.id && (
                  <div className="space-y-2"><p className="text-sm">Wallet debit: {formatCRS(tryParseCRSInput(repayAmount)||'0.00')}</p><div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      type="text"
                      inputMode="decimal"
                      className="h-11 rounded-xl flex-1"
                      placeholder={`Repayment in CRS (max ${formatCRS(remaining)})`}
                      value={repayAmount}
                      onChange={(e) => setRepayAmount(e.target.value)}
                    />
                    <HapticButton
                      className="h-11 rounded-xl px-5"
                      onClick={() => handleRepay(loan, false)}
                      disabled={busy || !!pending}
                    >
                      {busyKind === 'repay' ? 'Paying…' : 'Confirm'}
                    </HapticButton>
                    <HapticButton
                      variant="outline"
                      className="h-11 rounded-xl px-5"
                      onClick={() => setRepayId(null)}
                      disabled={busy || !!pending}
                    >
                      Cancel
                    </HapticButton>
                  </div></div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default Loans;
