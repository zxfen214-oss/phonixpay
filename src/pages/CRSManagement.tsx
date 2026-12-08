import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Coins, Landmark, LockKeyhole, RefreshCw, ShieldCheck, TrendingUp } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { CRS_CURRENCY } from '@/lib/currency';
import {
  canFundWithinThreeHourLimit,
  CRS_FUNDING_LIMIT_CRS,
  CRSManagerDashboard,
  remainingCrsFundingLimit,
} from '@/lib/crsManagement';
import { toast } from 'sonner';

interface LocalSessionProfile {
  profileId: string;
  username?: string;
}

const asDashboard = (value: unknown) => value as CRSManagerDashboard;

const formatNumber = (value: number, digits = 2) =>
  Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: digits });

const formatUsd = (value: number) =>
  Number(value || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

const CRSManagement = () => {
  const [profile, setProfile] = useState<LocalSessionProfile | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [hasManagerAccess, setHasManagerAccess] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [managerPassword, setManagerPassword] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [dashboard, setDashboard] = useState<CRSManagerDashboard | null>(null);
  const [busy, setBusy] = useState(false);
  const [printAmount, setPrintAmount] = useState('');
  const [printReason, setPrintReason] = useState('');
  const [recipientUsername, setRecipientUsername] = useState('');
  const [fundAmount, setFundAmount] = useState('');
  const [fundReason, setFundReason] = useState('');
  const [analysisRate, setAnalysisRate] = useState('0.0002778');
  const [analysisSupplyChange, setAnalysisSupplyChange] = useState('0');

  useEffect(() => {
    let active = true;
    const sessionRaw = localStorage.getItem('phoenixpay_user');
    if (!sessionRaw) {
      setCheckingAccess(false);
      return;
    }
    try {
      const session = JSON.parse(sessionRaw) as { profileId?: unknown; username?: unknown };
      if (typeof session.profileId !== 'string') {
        setCheckingAccess(false);
        return;
      }
      const currentProfile: LocalSessionProfile = {
        profileId: session.profileId,
        username: typeof session.username === 'string' ? session.username : undefined,
      };
      setProfile(currentProfile);
      supabase.rpc('crs_currency_manager_access', { p_profile_id: currentProfile.profileId }).then(({ data, error }) => {
        if (!active) return;
        setHasManagerAccess(!error && Boolean(data));
        setCheckingAccess(false);
      });
    } catch {
      setCheckingAccess(false);
    }
    return () => { active = false; };
  }, []);

  const refreshDashboard = useCallback(async (showError = true) => {
    if (!profile?.profileId || !managerPassword) return false;
    const { data, error } = await supabase.rpc('crs_manager_dashboard', {
      p_profile_id: profile.profileId,
      p_password: managerPassword,
    });
    if (error) {
      if (showError) toast.error(error.message || 'CRS desk could not be refreshed');
      return false;
    }
    setDashboard(asDashboard(data));
    return true;
  }, [managerPassword, profile?.profileId]);

  useEffect(() => {
    if (!unlocked || !managerPassword) return;
    const timer = window.setInterval(() => { void refreshDashboard(false); }, 30_000);
    return () => window.clearInterval(timer);
  }, [managerPassword, refreshDashboard, unlocked]);

  useEffect(() => {
    if (dashboard) setAnalysisRate(String(dashboard.current_usd_rate));
  }, [dashboard?.current_usd_rate]);

  const unlockDesk = async () => {
    if (!profile?.profileId || !passwordInput) {
      toast.error('Enter your account password to open the CRS desk');
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.rpc('crs_manager_dashboard', {
      p_profile_id: profile.profileId,
      p_password: passwordInput,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message || 'Manager verification failed');
      return;
    }
    setManagerPassword(passwordInput);
    setDashboard(asDashboard(data));
    setUnlocked(true);
    setPasswordInput('');
    toast.success('CRS desk unlocked');
  };

  const printMoney = async () => {
    if (!profile?.profileId || !managerPassword || !dashboard) return;
    const amount = Number(printAmount);
    if (!Number.isFinite(amount) || amount <= 0 || !printReason.trim()) {
      toast.error('Enter a positive CRS amount and a reason');
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('crs_print_money', {
      p_profile_id: profile.profileId,
      p_password: managerPassword,
      p_amount_crs: amount,
      p_reason: printReason.trim(),
    });
    setBusy(false);
    if (error) {
      toast.error(error.message || 'CRS issuance could not be recorded');
      return;
    }
    setPrintAmount('');
    setPrintReason('');
    toast.success('CRS issued to the treasury');
    await refreshDashboard(false);
  };

  const fundAccount = async () => {
    if (!profile?.profileId || !managerPassword || !dashboard) return;
    const amount = Number(fundAmount);
    if (!Number.isFinite(amount) || !canFundWithinThreeHourLimit(Number(dashboard.funded_last_3h_crs), amount)) {
      toast.error(`This exceeds the ${formatNumber(CRS_FUNDING_LIMIT_CRS)} CRS three-hour funding limit`);
      return;
    }
    if (!recipientUsername.trim() || !fundReason.trim()) {
      toast.error('Enter a recipient username and a reason');
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc('crs_fund_account', {
      p_profile_id: profile.profileId,
      p_password: managerPassword,
      p_recipient_username: recipientUsername.trim(),
      p_amount_crs: amount,
      p_reason: fundReason.trim(),
    });
    setBusy(false);
    if (error) {
      toast.error(error.message || 'Account funding could not be completed');
      await refreshDashboard(false);
      return;
    }
    setRecipientUsername('');
    setFundAmount('');
    setFundReason('');
    toast.success('Account funded successfully');
    await refreshDashboard(false);
  };

  const analysis = useMemo(() => {
    const rate = Number(analysisRate);
    const supplyChange = Number(analysisSupplyChange);
    const currentSupply = dashboard?.total_printed_crs || 0;
    const projectedSupply = Math.max(0, currentSupply + (Number.isFinite(supplyChange) ? supplyChange : 0));
    const currentRate = dashboard?.current_usd_rate || 0.0002778;
    const validRate = Number.isFinite(rate) && rate > 0 ? rate : currentRate;
    return {
      projectedSupply,
      projectedValue: projectedSupply * validRate,
      currentValue: currentSupply * currentRate,
      rateChangePercent: currentRate > 0 ? ((validRate / currentRate) - 1) * 100 : 0,
    };
  }, [analysisRate, analysisSupplyChange, dashboard]);

  if (checkingAccess) {
    return <div className="p-6 md:p-8 text-center text-muted-foreground">Checking CRS desk access…</div>;
  }

  if (!profile || !hasManagerAccess) {
    return (
      <div className="p-6 md:p-8 max-w-2xl mx-auto">
        <section className="glass-card rounded-2xl p-6 text-center space-y-3">
          <LockKeyhole className="w-8 h-8 text-muted-foreground mx-auto" />
          <h1 className="text-xl font-semibold text-foreground">CRS Treasury</h1>
          <p className="text-sm text-muted-foreground">This desk is available to assigned CRS currency managers.</p>
        </section>
      </div>
    );
  }

  if (!unlocked || !dashboard) {
    return (
      <div className="p-6 md:p-8 max-w-xl mx-auto">
        <section className="glass-card rounded-2xl p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Landmark className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-foreground">CRS Currency Desk</h1>
              <p className="text-sm text-muted-foreground">Manager access · {profile.username ? `@${profile.username}` : 'assigned account'}</p>
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="crs-manager-password" className="text-sm font-medium text-foreground">Account password</label>
            <Input
              id="crs-manager-password"
              type="password"
              autoComplete="current-password"
              value={passwordInput}
              onChange={(event) => setPasswordInput(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') void unlockDesk(); }}
              className="h-12"
            />
          </div>
          <HapticButton className="w-full h-11" onClick={unlockDesk} disabled={busy || !passwordInput}>
            <ShieldCheck className="w-4 h-4" />
            {busy ? 'Verifying…' : 'Unlock CRS desk'}
          </HapticButton>
        </section>
      </div>
    );
  }

  const currentRate = dashboard.current_usd_rate;
  const remainingLimit = remainingCrsFundingLimit(Number(dashboard.funded_last_3h_crs));

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">Currency operations</p>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">CRS Currency Desk</h1>
            <p className="text-sm text-muted-foreground mt-1">Manage issuance, account funding, and currency analysis.</p>
          </div>
          <HapticButton variant="outline" onClick={() => void refreshDashboard()} disabled={busy} aria-label="Refresh CRS data">
            <RefreshCw className="w-4 h-4" />
            Refresh
          </HapticButton>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="glass-card rounded-xl p-4">
            <p className="text-xs text-muted-foreground">Current CRS / USD</p>
            <p className="mt-2 text-xl font-bold text-foreground">${currentRate.toFixed(7)}</p>
            <p className="text-xs text-muted-foreground">1 CRS · reference value</p>
          </div>
          <div className="glass-card rounded-xl p-4">
            <p className="text-xs text-muted-foreground">Treasury available</p>
            <p className="mt-2 text-xl font-bold text-foreground">{formatNumber(dashboard.treasury_available_crs)} CRS</p>
            <p className="text-xs text-muted-foreground">{formatUsd(dashboard.treasury_available_crs * currentRate)}</p>
          </div>
          <div className="glass-card rounded-xl p-4">
            <p className="text-xs text-muted-foreground">Total CRS issued</p>
            <p className="mt-2 text-xl font-bold text-foreground">{formatNumber(dashboard.total_printed_crs)} CRS</p>
            <p className="text-xs text-muted-foreground">{formatUsd(dashboard.total_printed_crs * currentRate)}</p>
          </div>
          <div className="glass-card rounded-xl p-4">
            <p className="text-xs text-muted-foreground">Total account funding</p>
            <p className="mt-2 text-xl font-bold text-foreground">{formatNumber(dashboard.total_funded_crs)} CRS</p>
            <p className="text-xs text-muted-foreground">{formatUsd(dashboard.total_funded_crs * currentRate)}</p>
          </div>
        </div>

        <section className="glass-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Activity className="w-5 h-5 text-primary" />
            <div>
              <p className="font-semibold text-foreground">Three-hour funding capacity</p>
              <p className="text-sm text-muted-foreground">{formatNumber(dashboard.funded_last_3h_crs)} of {formatNumber(CRS_FUNDING_LIMIT_CRS)} CRS used</p>
            </div>
          </div>
          <p className="text-sm font-semibold text-foreground">{formatNumber(remainingLimit)} CRS remaining</p>
        </section>

        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList className="w-full h-auto flex-wrap justify-start gap-1">
            <TabsTrigger value="overview" className="flex-1">Overview</TabsTrigger>
            <TabsTrigger value="funds" className="flex-1">Account funding</TabsTrigger>
            <TabsTrigger value="issuance" className="flex-1">Print CRS</TabsTrigger>
            <TabsTrigger value="analysis" className="flex-1">Analysis</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4">
            <section className="glass-card rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Coins className="w-5 h-5 text-primary" />
                <h2 className="font-semibold text-foreground">Recent CRS operations</h2>
              </div>
              {dashboard.operations.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No CRS operations have been recorded.</p>
              ) : (
                <div className="divide-y divide-border/60">
                  {dashboard.operations.map((operation) => (
                    <div key={operation.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">
                          {operation.operation_type === 'money_printed' ? 'CRS issued' :
                            operation.operation_type === 'account_funded' ? `Account funded${operation.target_username ? ` · @${operation.target_username}` : ''}` :
                              operation.operation_type === 'manager_assigned' ? `Manager assigned${operation.target_username ? ` · @${operation.target_username}` : ''}` :
                                operation.operation_type === 'manager_revoked' ? `Manager access revoked${operation.target_username ? ` · @${operation.target_username}` : ''}` : 'CRS operation'}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">{operation.reason} · {new Date(operation.created_at).toLocaleString()}</p>
                        {operation.transaction_id && <p className="text-[11px] text-muted-foreground font-mono mt-1">{operation.transaction_id}</p>}
                      </div>
                      {operation.amount_crs > 0 && (
                        <p className="text-sm font-semibold text-foreground whitespace-nowrap">{formatNumber(operation.amount_crs)} CRS</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </TabsContent>

          <TabsContent value="funds">
            <section className="glass-card rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Add funds to an account</h2>
                <p className="text-sm text-muted-foreground mt-1">Allocations are converted to the recipient’s account currency and recorded in CRS.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="crs-recipient" className="text-sm font-medium text-foreground">Recipient username</label>
                  <Input id="crs-recipient" value={recipientUsername} onChange={(event) => setRecipientUsername(event.target.value)} placeholder="Username" />
                </div>
                <div className="space-y-2">
                  <label htmlFor="crs-fund-amount" className="text-sm font-medium text-foreground">Amount in CRS</label>
                  <Input id="crs-fund-amount" type="number" min="0" step="any" value={fundAmount} onChange={(event) => setFundAmount(event.target.value)} placeholder="0.00" />
                </div>
              </div>
              <div className="space-y-2">
                <label htmlFor="crs-fund-reason" className="text-sm font-medium text-foreground">Reason</label>
                <Textarea id="crs-fund-reason" value={fundReason} onChange={(event) => setFundReason(event.target.value)} maxLength={240} placeholder="Reason for this account funding" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">Available treasury: {formatNumber(dashboard.treasury_available_crs)} CRS · Three-hour remaining: {formatNumber(remainingLimit)} CRS</p>
                <HapticButton onClick={fundAccount} disabled={busy || !fundAmount || !recipientUsername.trim() || !fundReason.trim()}>
                  <Coins className="w-4 h-4" />
                  {busy ? 'Processing…' : 'Add CRS funds'}
                </HapticButton>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="issuance">
            <section className="glass-card rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Print CRS</h2>
                <p className="text-sm text-muted-foreground mt-1">Newly issued CRS enters the treasury and is available for account allocations.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="crs-print-amount" className="text-sm font-medium text-foreground">Amount in CRS</label>
                  <Input id="crs-print-amount" type="number" min="0" step="any" value={printAmount} onChange={(event) => setPrintAmount(event.target.value)} placeholder="0.00" />
                </div>
                <div className="space-y-2">
                  <label htmlFor="crs-print-reason" className="text-sm font-medium text-foreground">Issuance reason</label>
                  <Input id="crs-print-reason" value={printReason} onChange={(event) => setPrintReason(event.target.value)} maxLength={240} placeholder="Reason for issuance" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">Every issuance is retained in the CRS operations ledger.</p>
                <HapticButton onClick={printMoney} disabled={busy || !printAmount || !printReason.trim()}>
                  <Coins className="w-4 h-4" />
                  {busy ? 'Processing…' : 'Print CRS'}
                </HapticButton>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="analysis" className="space-y-4">
            <section className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-foreground">CRS policy analysis</h2>
                  <p className="text-sm text-muted-foreground mt-1">Review projected supply and USD value before making treasury decisions.</p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label htmlFor="crs-analysis-rate" className="text-sm font-medium text-foreground">Projected value per CRS (USD)</label>
                  <Input id="crs-analysis-rate" type="number" min="0" step="any" value={analysisRate} onChange={(event) => setAnalysisRate(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <label htmlFor="crs-analysis-supply" className="text-sm font-medium text-foreground">Projected supply adjustment (CRS)</label>
                  <Input id="crs-analysis-supply" type="number" step="any" value={analysisSupplyChange} onChange={(event) => setAnalysisSupplyChange(event.target.value)} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3 border-t border-border/60 pt-4">
                <div>
                  <p className="text-xs text-muted-foreground">Projected supply</p>
                  <p className="mt-1 font-semibold text-foreground">{formatNumber(analysis.projectedSupply)} CRS</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Projected USD equivalent</p>
                  <p className="mt-1 font-semibold text-foreground">{formatUsd(analysis.projectedValue)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Rate change from current</p>
                  <p className="mt-1 font-semibold text-foreground">{analysis.rateChangePercent.toFixed(2)}%</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Analysis only; projected values do not change the active CRS reference rate or account balances.</p>
            </section>
            <section className="glass-card rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Current issued supply at the active reference rate</p>
              <p className="font-semibold text-foreground">{formatUsd(analysis.currentValue)}</p>
            </section>
          </TabsContent>
        </Tabs>
        <p className="text-xs text-muted-foreground text-center">All account allocations are checked against treasury availability and the three-hour limit on the server.</p>
      </div>
    </div>
  );
};

export default CRSManagement;