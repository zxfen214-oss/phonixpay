import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Banknote, Gauge, HandCoins, Info, TrendingUp, Wallet } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { getStoredUser } from '@/lib/accounts';
import {
  CRS_CURRENCY,
  currencyForProfile,
  formatWithCurrency,
  formatWithSymbol,
} from '@/lib/currency';
import { triggerHaptic } from '@/lib/haptics';

interface CreditSnapshot {
  credit_score: number;
  volume_30d_crs: number;
  daily_volume_crs: number;
  transactions_30d: number;
  transactions_24h: number;
  outstanding_crs: number;
  max_loan_crs: number;
  eligible_loan_crs: number;
}

interface Loan {
  id: string;
  amount_crs: number;
  amount_local: number;
  repaid_crs: number;
  status: string;
  credit_score_at_issue: number;
  created_at: string;
  repaid_at: string | null;
}

const fmtCRS = (n: number) => formatWithSymbol(Number(n || 0), CRS_CURRENCY);

const Loans = () => {
  const user = getStoredUser();
  const profileId = user?.profileId as string | undefined;
  const currency = currencyForProfile(user?.clubName, user?.preferredCurrency);

  const [loading, setLoading] = useState(true);
  const [snapshot, setSnapshot] = useState<CreditSnapshot | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [amount, setAmount] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [repayId, setRepayId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repaying, setRepaying] = useState(false);

  const load = useCallback(async () => {
    if (!profileId) return;
    setLoading(true);
    try {
      const [snapRes, loansRes] = await Promise.all([
        supabase.rpc('credit_snapshot', { p_profile_id: profileId }),
        supabase
          .from('loans')
          .select('*')
          .eq('profile_id', profileId)
          .order('created_at', { ascending: false }),
      ]);
      if (snapRes.error) throw snapRes.error;
      if (loansRes.error) throw loansRes.error;
      setSnapshot(snapRes.data as unknown as CreditSnapshot);
      setLoans((loansRes.data || []) as Loan[]);
    } catch (err: any) {
      console.error(err);
      toast.error('Could not load your credit details.');
    } finally {
      setLoading(false);
    }
  }, [profileId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!profileId) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <p className="text-sm text-muted-foreground">Please log in to view your loans.</p>
      </div>
    );
  }

  const score = snapshot?.credit_score ?? 0;
  const eligible = Number(snapshot?.eligible_loan_crs ?? 0);
  const outstanding = Number(snapshot?.outstanding_crs ?? 0);
  const requested = Number(amount || 0);

  const handleRequest = async () => {
    if (!(requested > 0)) {
      toast.error('Enter a loan amount greater than 0.');
      return;
    }
    setRequesting(true);
    try {
      const { data, error } = await supabase.rpc('request_loan', {
        p_profile_id: profileId,
        p_amount_crs: requested,
      });
      if (error) throw error;
      const res = data as any;
      triggerHaptic('success');
      toast.success(
        `Loan approved — ${formatWithCurrency(Number(res.amount_local), currency)} added to your balance.`
      );
      setAmount('');
      await load();
    } catch (err: any) {
      triggerHaptic('error');
      toast.error(err?.message || 'Loan request failed.');
    } finally {
      setRequesting(false);
    }
  };

  const handleRepay = async (loan: Loan, full: boolean) => {
    const remainingCrs = Number(loan.amount_crs) - Number(loan.repaid_crs);
    const value = full ? remainingCrs : Number(repayAmount || 0);
    if (!(value > 0)) {
      toast.error('Enter a repayment amount greater than 0.');
      return;
    }
    setRepaying(true);
    try {
      const { error } = await supabase.rpc('repay_loan', {
        p_profile_id: profileId,
        p_loan_id: loan.id,
        p_amount_crs: value,
      });
      if (error) throw error;
      triggerHaptic('success');
      toast.success(full ? 'Loan fully repaid.' : 'Repayment recorded.');
      setRepayId(null);
      setRepayAmount('');
      await load();
    } catch (err: any) {
      triggerHaptic('error');
      toast.error(err?.message || 'Repayment failed.');
    } finally {
      setRepaying(false);
    }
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
                {loading ? '—' : score}
                <span className="text-lg font-medium text-muted-foreground">/100</span>
              </p>
            </div>
          </div>
          <div className="flex-1">
            <div className="h-3 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-primary transition-all duration-700"
                style={{ width: `${Math.min(100, score)}%` }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Sending and receiving money builds your score. Larger, more frequent activity raises it faster.
              A score of 100 is impossible — 99 is the ceiling.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Eligible now</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">{fmtCRS(eligible)}</p>
          </div>
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Max at your score</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">
              {fmtCRS(Number(snapshot?.max_loan_crs ?? 0))}
            </p>
          </div>
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Outstanding</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">{fmtCRS(outstanding)}</p>
          </div>
          <div className="rounded-2xl border border-border/50 bg-background/40 p-4">
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">30-day volume</p>
            <p className="text-lg font-bold text-foreground tabular-nums mt-1">
              {fmtCRS(Number(snapshot?.volume_30d_crs ?? 0))}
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
            type="number"
            min="0"
            inputMode="decimal"
            className="h-12 rounded-xl text-base flex-1"
            placeholder={`Amount in CRS (max ${Math.floor(eliableSafe(eligible)).toLocaleString()})`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <HapticButton
            className="h-12 rounded-xl px-6"
            onClick={handleRequest}
            disabled={requesting || loading || eligible <= 0}
          >
            {requesting ? 'Requesting…' : 'Request loan'}
          </HapticButton>
        </div>
        {eligible > 0 && (
          <div className="flex flex-wrap gap-2">
            {[0.25, 0.5, 1].map((f) => (
              <button
                key={f}
                onClick={() => setAmount(String(Math.floor(eligible * f * 100) / 100))}
                className="px-3 py-1.5 rounded-lg border border-border bg-muted/40 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                {f === 1 ? 'Max' : `${f * 100}%`} · {fmtCRS(eligible * f)}
              </button>
            ))}
          </div>
        )}
        {requested > 0 && (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" />
            You'll receive about{' '}
            <span className="font-semibold text-foreground">
              {formatWithCurrency(Math.floor(requested * (Number(snapshot ? 1 : 1)) * 0 + requested * (currency.code === 'CRS' ? 1 : 1) * 0 + requested * (1)) * 100) / 100 === 0 ? '' : ''}
            </span>{' '}
            {formatWithCurrency(loanLocalEstimate(requested, currency.code), currency)} in your currency.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Loan size depends on your credit score and how much CRS you moved in the last 24 hours.
          There is no interest and no fixed schedule — repay whenever you like.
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
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : loans.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            No loans yet. Request one above when you need funds.
          </p>
        ) : (
          loans.map((loan, i) => {
            const remaining = Math.max(0, Number(loan.amount_crs) - Number(loan.repaid_crs));
            const repaid = remaining <= 0;
            return (
              <div
                key={loan.id}
                className="rounded-2xl border border-border/50 bg-background/40 p-4 space-y-3 animate-fade-in-up"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="font-semibold text-foreground tabular-nums">
                      {fmtCRS(Number(loan.amount_crs))}
                      <span className="text-xs font-normal text-muted-foreground ml-2">
                        ({formatWithCurrency(Number(loan.amount_local), currency)})
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                      {repaid ? 'Fully repaid' : `${fmtCRS(remaining)} remaining`} · score at issue{' '}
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
                    {repaid ? 'Repaid' : 'Active'}
                  </span>
                </div>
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
                      disabled={repaying}
                    >
                      Repay in full ({fmtCRS(remaining)})
                    </HapticButton>
                  </div>
                )}
                {repayId === loan.id && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      type="number"
                      min="0"
                      inputMode="decimal"
                      className="h-11 rounded-xl flex-1"
                      placeholder={`Repayment in CRS (max ${Math.floor(remaining).toLocaleString()})`}
                      value={repayAmount}
                      onChange={(e) => setRepayAmount(e.target.value)}
                    />
                    <HapticButton
                      className="h-11 rounded-xl px-5"
                      onClick={() => handleRepay(loan, false)}
                      disabled={repaying}
                    >
                      {repaying ? 'Paying…' : 'Confirm'}
                    </HapticButton>
                    <HapticButton
                      variant="outline"
                      className="h-11 rounded-xl px-5"
                      onClick={() => setRepayId(null)}
                      disabled={repaying}
                    >
                      Cancel
                    </HapticButton>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

/** Rough preview of the local amount a CRS loan would disburse at. */
const loanLocalEstimate = (crs: number, code: string) => {
  // The server converts with the club rate; CRS loans stay in CRS.
  return code === 'CRS' ? crs : crs * localRateHint(code);
};

// Local-rate hint is approximate in the UI; the server applies the exact rate.
const localRateHint = (_code: string) => 1;

const eliableSafe = (n: number) => (isFinite(n) ? Math.max(0, n) : 0);

export default Loans;
