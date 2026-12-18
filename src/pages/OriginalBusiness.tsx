import { usePendingOperation } from '@/lib/usePendingOperation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CompactAmount } from '@/components/CompactAmount';
import { tryParseCRSInput } from '@/lib/compactMoney';
import { Users, Plus, Trash2, Play, Building2, Pause, Wallet, Pencil } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HapticButton } from '@/components/HapticButton';
import { merchantRead, formatCrsAmount, amountInCents, centsToAmount, validPositiveAmount, type MerchantEmployee, type PayFrequency } from '@/lib/merchant';
import { pendingOperation, runOperation } from '@/lib/freshOperations';

const FREQUENCIES: PayFrequency[] = ['daily', 'weekly', 'monthly'];
const formatNumber = formatCrsAmount;

export default function OriginalBusiness({ userId, balance: initialBalance = '0.00', onCommitted }: { userId: string; balance?: string; onCommitted?: () => void }) {
  const [employees, setEmployees] = useState<MerchantEmployee[]>([]);
  const [balance, setBalance] = useState(initialBalance);
  const [accountType, setAccountType] = useState('checking');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<MerchantEmployee | null>(null);
  const [form, setForm] = useState({ username: '', role: '', amount: '', frequency: 'monthly' as PayFrequency });
  const [pending, setPending] = usePendingOperation(userId);
  const lock = useRef(false);
  const loadSequence = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true); setError('');
    try {
      const data = await merchantRead<{ employees: MerchantEmployee[]; balance: string; account_type: string }>('phonix_my_business');
      if (sequence !== loadSequence.current) return null;
      setEmployees(data.employees || []); setBalance(data.balance); setAccountType(data.account_type);
      return data;
    } catch (e) { if (sequence === loadSequence.current) setError(e instanceof Error ? e.message : 'Could not load payroll.'); return null; }
    finally { if (sequence === loadSequence.current) setLoading(false); }
  }, [userId]);

  const execute = async (fn: string, args: Record<string, unknown>, label: string, retry = false) => {
    if (lock.current) return null;
    lock.current = true; setRunning(true);
    try {
      const result = await runOperation(userId, fn, args as any, label, retry);
      if (result.kind === 'payroll') {
        if (result.paid) toast.success(`${result.paid} payroll payment${result.paid === 1 ? '' : 's'} sent`);
        else toast.info('No payroll payments were made.');
        if (result.skipped) toast.info(`${result.skipped} due payment${result.skipped === 1 ? '' : 's'} could not be paid. Check available funds and employee accounts.`);
      } else toast.success(label);
      await load(); return result;
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Payroll request was not confirmed.'); return null; }
    finally { lock.current = false; setRunning(false); setPending(pendingOperation(userId)); }
  };

  useEffect(() => {
    let active = true;
    setEmployees([]); setPending(pendingOperation(userId));
    void load().then(data => {
      if (active && data?.account_type === 'business' && !pendingOperation(userId) && data.employees.some(e => e.is_active && new Date(e.next_payout_at).getTime() <= Date.now())) {
        void execute('phonix_payroll_run', {}, 'Run due payroll');
      }
    });
    return () => { active = false; loadSequence.current++; };
  // The initial visit processes due schedules once; the database serializes all runs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, userId]);

  const monthlyOutgoing = useMemo(() => centsToAmount(employees.filter(e => e.is_active).reduce((sum, e) => sum + amountInCents(e.amount) * (e.frequency === 'daily' ? 30n : e.frequency === 'weekly' ? 4n : 1n), 0n)), [employees]);
  const handleAdd = async () => {
    const expandedAmount=tryParseCRSInput(form.amount);
    if (!expandedAmount || !validPositiveAmount(expandedAmount)) { toast.error('Enter a positive pay amount with at most two decimals.'); return; }
    const result = await execute('phonix_employee_save', { p_employee: editing?.id || null, p_data: { username: form.username.trim(), role_title: form.role.trim(), amount: expandedAmount, frequency: form.frequency } }, editing ? 'Employee updated' : 'Employee added to payroll');
    if (result) { setForm({ username: '', role: '', amount: '', frequency: 'monthly' }); setDialogOpen(false); setEditing(null); }
  };
  const changeEmployee = async (employee: MerchantEmployee, changes: Record<string, unknown>) => execute('phonix_employee_save', { p_employee: employee.id, p_data: changes }, 'Payroll schedule updated');
  const handleRunPayroll = () => execute('phonix_payroll_run', {}, 'Run due payroll');

  return (
    <>
      <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground flex items-center gap-2">
              <Building2 className="w-6 h-6 text-primary" /> Business
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Manage employees and recurring payouts. Due payments run when you visit this page or choose Run payroll.
            </p>
          </div>
          <div className="flex gap-2">
            <HapticButton variant="outline" className="rounded-xl" onClick={handleRunPayroll} disabled={running || !!pending || accountType !== "business"}>
              <Play className="w-4 h-4 mr-2" /> {running ? 'Running…' : 'Run payroll'}
            </HapticButton>
            <HapticButton className="rounded-xl" disabled={running || !!pending || accountType !== 'business'} onClick={() => { setEditing(null); setForm({ username: '', role: '', amount: '', frequency: 'monthly' }); setDialogOpen(true); }}>
              <Plus className="w-4 h-4 mr-2" /> Add employee
            </HapticButton>
          </div>
        </div>

        {error && <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{error}<HapticButton variant="outline" size="sm" onClick={load} className="ml-3">Retry</HapticButton></div>}
        {accountType !== 'business' && !loading && <div className="glass-card rounded-2xl p-5 text-sm text-muted-foreground">Switch to a Business Account in <Link to="/settings" className="text-primary underline">Settings</Link> to manage payroll.</div>}
        {pending && <div className="rounded-xl border border-amber-500/30 p-4 text-sm"><p>A request needs confirmation: {pending.label}</p><HapticButton className="mt-2" variant="outline" disabled={running} onClick={() => execute(pending.fn, {}, 'Previous request confirmed', true)}>Retry same request</HapticButton></div>}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="glass-card rounded-2xl p-5">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Business balance</p>
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1"><CompactAmount value={balance} label="Business balance" /></p>
            <p className="text-[11px] text-muted-foreground mt-1">
              Available for payroll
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
            <p className="text-2xl font-bold text-foreground tabular-nums mt-1"><CompactAmount value={monthlyOutgoing} label="Estimated monthly payroll" /></p>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" /> Payroll
          </h2>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : error ? null : employees.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No employees yet. Add someone to schedule payroll. Due payments run when you open this page or choose Run payroll.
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
                    <CompactAmount value={emp.amount} label="Employee payment" /> · {emp.frequency} · next{' '}
                    {new Date(emp.next_payout_at).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <HapticButton disabled={running || !!pending} variant="outline" size="icon" className="rounded-xl h-9 w-9" aria-label={`Edit ${emp.employee_username}`} onClick={() => { setEditing(emp); setForm({ username: emp.employee_username, role: emp.role_title, amount: emp.amount, frequency: emp.frequency }); setDialogOpen(true); }}><Pencil className="w-4 h-4" /></HapticButton>
                  <Select disabled={running || !!pending}
                    value={emp.frequency}
                    onValueChange={async (v) => {
                      await changeEmployee(emp, { frequency: v as PayFrequency });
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
                  <HapticButton disabled={running || !!pending}
                    variant="outline"
                    size="icon"
                    className="rounded-xl h-9 w-9"
                    onClick={async () => {
                      await changeEmployee(emp, { is_active: !emp.is_active });
                    }}
                  >
                    {emp.is_active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  </HapticButton>
                  <HapticButton disabled={running || !!pending}
                    variant="outline"
                    size="icon"
                    className="rounded-xl h-9 w-9 text-destructive"
                    onClick={async () => {
                      await execute('phonix_employee_remove', { p_employee: emp.id }, 'Employee removed');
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
            Payroll uses your available wallet balance. Keep extra funds on a card from the Cards page and move them back before your next payout.
          </p>
        </div>
      </div>

      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!running) setDialogOpen(open); }}>
        <DialogContent className="rounded-2xl max-w-sm">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit employee" : "Add employee"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>PhonixPay username</Label>
              <Input
                className="h-11 rounded-xl"
                disabled={!!editing} value={form.username}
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
                type="text" inputMode="decimal"
                className="h-11 rounded-xl"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="1000 or 1M"
              />
              {tryParseCRSInput(form.amount)&&<p className="text-xs text-muted-foreground">Each payment: {formatNumber(tryParseCRSInput(form.amount)!)} CRS</p>}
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
            <HapticButton disabled={running || !!pending || !form.username.trim() || !form.amount.trim()} className="w-full h-11 rounded-xl" onClick={handleAdd}>
              {running ? "Saving…" : editing ? "Save employee" : "Add to payroll"}
            </HapticButton>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
