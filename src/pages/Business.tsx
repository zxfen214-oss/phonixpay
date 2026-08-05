import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Users, Plus, Trash2, Play, Building2, Pause, Wallet } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HapticButton } from '@/components/HapticButton';
import AppLayout from '@/components/AppLayout';
import { supabase } from '@/integrations/supabase/client';
import {
  BUSINESS_MAX_BALANCE,
  Employee,
  PayFrequency,
  addEmployee,
  getEmployees,
  getStoredUser,
  nextPayoutAt,
  removeEmployee,
  runPayroll,
  updateEmployee,
  useAccountType,
} from '@/lib/accounts';
const formatNumber = (n: number) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });

const FREQUENCIES: PayFrequency[] = ['daily', 'weekly', 'monthly'];

const Business = () => {
  const navigate = useNavigate();
  const { isBusiness, loaded } = useAccountType();
  const user = getStoredUser();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ username: '', role: '', amount: '', frequency: 'monthly' as PayFrequency });

  const load = async () => {
    if (!user?.profileId) return;
    const [emps, { data: profile }] = await Promise.all([
      getEmployees(user.profileId),
      supabase.from('profiles').select('balance').eq('id', user.profileId).maybeSingle(),
    ]);
    setEmployees(emps);
    setBalance(Number(profile?.balance ?? 0));
    setLoading(false);
  };

  useEffect(() => {
    load();
    // Auto-run payroll on visit so recurring payments stay up to date.
    if (user?.profileId) {
      runPayroll(user.profileId).then((res) => {
        if (res.ok && res.paid > 0) {
          toast.success(`Payroll processed — ${res.paid} payment${res.paid > 1 ? 's' : ''} sent`);
          load();
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loaded && !isBusiness) navigate('/home');
  }, [loaded, isBusiness, navigate]);

  const monthlyOutgoing = useMemo(
    () =>
      employees
        .filter((e) => e.is_active)
        .reduce((sum, e) => {
          const multiplier = e.frequency === 'daily' ? 30 : e.frequency === 'weekly' ? 4 : 1;
          return sum + Number(e.amount) * multiplier;
        }, 0),
    [employees]
  );

  const handleAdd = async () => {
    const res = await addEmployee(
      user.profileId,
      form.username,
      Number(form.amount),
      form.frequency,
      form.role
    );
    if (res.ok === false) {
      toast.error(res.error);
      return;
    }
    toast.success(`${res.employee.employee_username} added to payroll`);
    setForm({ username: '', role: '', amount: '', frequency: 'monthly' });
    setDialogOpen(false);
    load();
  };

  const handleRunPayroll = async () => {
    setRunning(true);
    const res = await runPayroll(user.profileId);
    setRunning(false);
    if (!res.ok) {
      toast.error('Payroll failed. Please try again.');
      return;
    }
    if (res.paid === 0) toast.info('No payments are due right now.');
    else toast.success(`${res.paid} payment${res.paid > 1 ? 's' : ''} sent`);
    load();
  };

  return (
    <AppLayout>
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-2">
              <Building2 className="w-6 h-6 text-primary" /> Business
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage employees and automatic recurring payouts.
            </p>
          </div>
          <div className="flex gap-2">
            <HapticButton variant="outline" className="rounded-xl" onClick={handleRunPayroll} disabled={running}>
              <Play className="w-4 h-4 mr-2" /> {running ? 'Running…' : 'Run payroll'}
            </HapticButton>
            <HapticButton className="rounded-xl" onClick={() => setDialogOpen(true)}>
              <Plus className="w-4 h-4 mr-2" /> Add employee
            </HapticButton>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="glass-card rounded-2xl p-5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Business balance</p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">{formatNumber(balance)} CRS</p>
            <p className="text-[11px] text-muted-foreground mt-1">
              Limit {formatNumber(BUSINESS_MAX_BALANCE)} CRS
            </p>
          </div>
          <div className="glass-card rounded-2xl p-5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Active employees</p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
              {employees.filter((e) => e.is_active).length}
            </p>
          </div>
          <div className="glass-card rounded-2xl p-5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Est. monthly payroll</p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1">{formatNumber(monthlyOutgoing)} CRS</p>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" /> Payroll
          </h2>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : employees.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No employees yet. Add someone to start paying them automatically.
            </p>
          ) : (
            employees.map((emp, i) => (
              <div
                key={emp.id}
                className="rounded-2xl border border-border/50 bg-background/40 p-4 flex items-center justify-between gap-3 flex-wrap animate-fade-in-up"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground truncate">
                    {emp.employee_username}
                    {emp.role_title && (
                      <span className="text-xs font-normal text-muted-foreground ml-2">{emp.role_title}</span>
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                    {formatNumber(Number(emp.amount))} CRS · {emp.frequency} · next{' '}
                    {nextPayoutAt(emp).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={emp.frequency}
                    onValueChange={async (v) => {
                      await updateEmployee(emp.id, { frequency: v as PayFrequency });
                      load();
                    }}
                  >
                    <SelectTrigger className="h-9 w-28 rounded-xl text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FREQUENCIES.map((f) => (
                        <SelectItem key={f} value={f}>{f}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <HapticButton
                    variant="outline"
                    size="icon"
                    className="rounded-xl h-9 w-9"
                    onClick={async () => {
                      await updateEmployee(emp.id, { is_active: !emp.is_active });
                      load();
                    }}
                  >
                    {emp.is_active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </HapticButton>
                  <HapticButton
                    variant="outline"
                    size="icon"
                    className="rounded-xl h-9 w-9 text-destructive"
                    onClick={async () => {
                      await removeEmployee(emp.id);
                      toast.success('Employee removed');
                      load();
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </HapticButton>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="glass-card rounded-2xl p-5 flex items-start gap-3">
          <Wallet className="w-5 h-5 text-primary shrink-0 mt-0.5" />
          <p className="text-sm text-muted-foreground">
            Business Accounts can hold up to {formatNumber(BUSINESS_MAX_BALANCE)} CRS. If you hit the limit, move
            extra funds onto a card from the Cards page — each card holds up to 10,000,000 CRS.
          </p>
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle>Add employee</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>PhonixPay username</Label>
              <Input
                className="h-11 rounded-xl"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="username"
              />
            </div>
            <div className="space-y-2">
              <Label>Role (optional)</Label>
              <Input
                className="h-11 rounded-xl"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                placeholder="Manager"
              />
            </div>
            <div className="space-y-2">
              <Label>Amount per payment (CRS)</Label>
              <Input
                type="number"
                className="h-11 rounded-xl"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="1000"
              />
            </div>
            <div className="space-y-2">
              <Label>Frequency</Label>
              <Select value={form.frequency} onValueChange={(v) => setForm({ ...form, frequency: v as PayFrequency })}>
                <SelectTrigger className="h-11 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FREQUENCIES.map((f) => (
                    <SelectItem key={f} value={f}>{f}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <HapticButton className="w-full h-11 rounded-xl" onClick={handleAdd}>
              Add to payroll
            </HapticButton>
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
};

export default Business;
