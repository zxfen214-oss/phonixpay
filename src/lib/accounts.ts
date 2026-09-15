import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { CRS_CURRENCY, currencyForClub, exchangeRate, formatWithCurrency } from '@/lib/currency';

export type AccountType = 'checking' | 'business';
export type PayFrequency = 'daily' | 'weekly' | 'monthly';

/** Maximum CRS a Business Account may hold in its main balance. */
export const BUSINESS_MAX_BALANCE = 1_000_000;
/** Maximum CRS a single card may hold. */
export const CARD_MAX_BALANCE = 10_000_000;

/** Convert a CRS-denominated limit into the balance currency used by a club. */
export function crsLimitForClub(crsLimit: number, clubName?: string | null): number {
  return crsLimit * exchangeRate(CRS_CURRENCY, currencyForClub(clubName));
}

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  checking: 'Checking Account',
  business: 'Business Account',
};

export interface Employee {
  id: string;
  business_profile_id: string;
  employee_profile_id: string;
  employee_username: string;
  role_title: string | null;
  amount: number;
  frequency: PayFrequency;
  is_active: boolean;
  last_paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeAccountType(value?: string | null): AccountType {
  return value === 'business' ? 'business' : 'checking';
}

export function isBusinessAccount(type?: string | null): boolean {
  return normalizeAccountType(type) === 'business';
}

export function getStoredUser(): any | null {
  try {
    const raw = localStorage.getItem('phoenixpay_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function cacheAccountType(type: AccountType) {
  const user = getStoredUser();
  if (!user) return;
  localStorage.setItem('phoenixpay_user', JSON.stringify({ ...user, accountType: type }));
}

export async function fetchAccountType(profileId: string): Promise<AccountType> {
  const { data } = await supabase
    .from('profiles')
    .select('account_type')
    .eq('id', profileId)
    .maybeSingle();
  const type = normalizeAccountType((data as any)?.account_type);
  cacheAccountType(type);
  return type;
}

/** Reactive account type for the currently logged-in user. */
export function useAccountType() {
  const stored = getStoredUser();
  const [accountType, setAccountType] = useState<AccountType>(
    normalizeAccountType(stored?.accountType)
  );
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const user = getStoredUser();
    if (!user?.profileId) {
      setLoaded(true);
      return;
    }
    fetchAccountType(user.profileId).then((t) => {
      setAccountType(t);
      setLoaded(true);
    });
  }, []);

  return { accountType, isBusiness: accountType === 'business', loaded };
}

/** Max balance for a given account type (checking accounts are uncapped). */
export function maxBalanceFor(type?: string | null): number {
  return isBusinessAccount(type) ? BUSINESS_MAX_BALANCE : Number.POSITIVE_INFINITY;
}

/**
 * Check whether crediting `amount` to a profile would exceed its balance cap.
 */
export async function checkBalanceCap(
  profileId: string,
  amount: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data } = await supabase
    .from('profiles')
    .select('balance, account_type, club_name')
    .eq('id', profileId)
    .maybeSingle();
  if (!data) return { ok: true };
  const currency = currencyForClub((data as any).club_name);
  const cap = isBusinessAccount((data as any).account_type)
    ? crsLimitForClub(BUSINESS_MAX_BALANCE, (data as any).club_name)
    : Number.POSITIVE_INFINITY;
  if (Number(data.balance) + amount > cap) {
    return {
      ok: false,
      error: `Business Accounts can hold a maximum of ${formatWithCurrency(cap, currency)}. Store extra funds on a card instead.`,
    };
  }
  return { ok: true };
}

/* ---------------------------------- Cards --------------------------------- */

export async function depositToCard(
  profileId: string,
  cardId: string,
  amount: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(amount > 0)) return { ok: false, error: 'Enter an amount greater than 0.' };

  const [{ data: profile }, { data: card }] = await Promise.all([
    supabase.from('profiles').select('balance, username, club_name').eq('id', profileId).maybeSingle(),
    supabase.from('cards').select('id, balance, nickname, type, is_active').eq('id', cardId).maybeSingle(),
  ]);

  if (!profile) return { ok: false, error: 'Profile not found.' };
  if (!card) return { ok: false, error: 'Card not found.' };
  if (!(card as any).is_active) return { ok: false, error: 'This card is frozen. Unfreeze it first.' };
  if (Number(profile.balance) < amount) return { ok: false, error: 'Insufficient account balance.' };
  const currency = currencyForClub((profile as any).club_name);
  const cardCap = crsLimitForClub(CARD_MAX_BALANCE, (profile as any).club_name);
  if (Number((card as any).balance) + amount > cardCap) {
    return {
      ok: false,
      error: `Cards can hold a maximum of ${formatWithCurrency(cardCap, currency)}.`,
    };
  }

  await supabase.from('cards').update({ balance: Number((card as any).balance) + amount } as any).eq('id', cardId);
  await supabase.from('profiles').update({ balance: Number(profile.balance) - amount }).eq('id', profileId);

  await supabase.from('transactions').insert({
    profile_id: profileId,
    type: 'sent',
    amount,
    recipient_username: `Card ${(card as any).nickname || (card as any).type} (Deposit)`,
    sender_username: profile.username,
    transaction_id: `PX${Date.now().toString().slice(-8)}`,
  });

  return { ok: true };
}

export async function withdrawFromCard(
  profileId: string,
  cardId: string,
  amount: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(amount > 0)) return { ok: false, error: 'Enter an amount greater than 0.' };

  const [{ data: profile }, { data: card }] = await Promise.all([
    supabase.from('profiles').select('balance, username, account_type, club_name').eq('id', profileId).maybeSingle(),
    supabase.from('cards').select('id, balance, nickname, type').eq('id', cardId).maybeSingle(),
  ]);

  if (!profile) return { ok: false, error: 'Profile not found.' };
  if (!card) return { ok: false, error: 'Card not found.' };
  if (Number((card as any).balance) < amount) return { ok: false, error: 'Insufficient card balance.' };

  const currency = currencyForClub((profile as any).club_name);
  const cap = isBusinessAccount((profile as any).account_type)
    ? crsLimitForClub(BUSINESS_MAX_BALANCE, (profile as any).club_name)
    : Number.POSITIVE_INFINITY;
  if (Number(profile.balance) + amount > cap) {
    return {
      ok: false,
      error: `That would push your account over the ${formatWithCurrency(cap, currency)} Business Account limit.`,
    };
  }

  await supabase.from('cards').update({ balance: Number((card as any).balance) - amount } as any).eq('id', cardId);
  await supabase.from('profiles').update({ balance: Number(profile.balance) + amount }).eq('id', profileId);

  await supabase.from('transactions').insert({
    profile_id: profileId,
    type: 'received',
    amount,
    recipient_username: profile.username,
    sender_username: `Card ${(card as any).nickname || (card as any).type} (Withdrawal)`,
    transaction_id: `PX${Date.now().toString().slice(-8)}`,
  });

  return { ok: true };
}

/** Move funds directly from one of your cards to another. */
export async function moveBetweenCards(
  profileId: string,
  fromCardId: string,
  toCardId: string,
  amount: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(amount > 0)) return { ok: false, error: 'Enter an amount greater than 0.' };
  if (fromCardId === toCardId) return { ok: false, error: 'Pick two different cards.' };

  const [{ data: profile }, { data: from }, { data: to }] = await Promise.all([
    supabase.from('profiles').select('username, club_name').eq('id', profileId).maybeSingle(),
    supabase.from('cards').select('id, balance, nickname, type, profile_id').eq('id', fromCardId).maybeSingle(),
    supabase.from('cards').select('id, balance, nickname, type, profile_id, is_active').eq('id', toCardId).maybeSingle(),
  ]);

  if (!profile) return { ok: false, error: 'Profile not found.' };
  if (!from || !to) return { ok: false, error: 'Card not found.' };
  if ((from as any).profile_id !== profileId || (to as any).profile_id !== profileId) {
    return { ok: false, error: 'You can only move funds between your own cards.' };
  }
  if (!(to as any).is_active) return { ok: false, error: 'The destination card is frozen. Unfreeze it first.' };
  if (Number((from as any).balance) < amount) return { ok: false, error: 'Insufficient balance on that card.' };

  const currency = currencyForClub((profile as any).club_name);
  const cardCap = crsLimitForClub(CARD_MAX_BALANCE, (profile as any).club_name);
  if (Number((to as any).balance) + amount > cardCap) {
    return { ok: false, error: `Cards can hold a maximum of ${formatWithCurrency(cardCap, currency)}.` };
  }

  await supabase.from('cards').update({ balance: Number((from as any).balance) - amount } as any).eq('id', fromCardId);
  await supabase.from('cards').update({ balance: Number((to as any).balance) + amount } as any).eq('id', toCardId);

  return { ok: true };
}

/* -------------------------------- Employees ------------------------------- */

export async function getEmployees(businessProfileId: string): Promise<Employee[]> {
  const { data, error } = await supabase
    .from('business_employees')
    .select('*')
    .eq('business_profile_id', businessProfileId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error loading employees:', error);
    return [];
  }
  return (data || []) as Employee[];
}

export async function addEmployee(
  businessProfileId: string,
  username: string,
  amount: number,
  frequency: PayFrequency,
  roleTitle?: string
): Promise<{ ok: true; employee: Employee } | { ok: false; error: string }> {
  const clean = username.trim();
  if (!clean) return { ok: false, error: 'Enter a username.' };
  if (!(amount > 0)) return { ok: false, error: 'Enter a pay amount greater than 0.' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, username')
    .ilike('username', clean)
    .maybeSingle();

  if (!profile) return { ok: false, error: 'No PhonixPay user found with that username.' };
  if (profile.id === businessProfileId) return { ok: false, error: 'You cannot add yourself as an employee.' };

  const { data, error } = await supabase
    .from('business_employees')
    .insert({
      business_profile_id: businessProfileId,
      employee_profile_id: profile.id,
      employee_username: profile.username,
      role_title: roleTitle?.trim() || null,
      amount,
      frequency,
    } as any)
    .select()
    .single();

  if (error) {
    if (error.code === '23505') return { ok: false, error: 'This user is already on your payroll.' };
    console.error('Error adding employee:', error);
    return { ok: false, error: 'Failed to add employee.' };
  }

  return { ok: true, employee: data as Employee };
}

export async function updateEmployee(
  employeeId: string,
  updates: Partial<Pick<Employee, 'amount' | 'frequency' | 'is_active' | 'role_title'>>
): Promise<Employee | null> {
  const { data, error } = await supabase
    .from('business_employees')
    .update(updates as any)
    .eq('id', employeeId)
    .select()
    .single();
  if (error) {
    console.error('Error updating employee:', error);
    return null;
  }
  return data as Employee;
}

export async function removeEmployee(employeeId: string): Promise<boolean> {
  const { error } = await supabase.from('business_employees').delete().eq('id', employeeId);
  if (error) {
    console.error('Error removing employee:', error);
    return false;
  }
  return true;
}

export const FREQUENCY_MS: Record<PayFrequency, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

export function nextPayoutAt(employee: Employee): Date {
  const base = employee.last_paid_at ? new Date(employee.last_paid_at) : new Date(employee.created_at);
  return new Date(base.getTime() + FREQUENCY_MS[employee.frequency]);
}

/** Trigger the payroll processor for this business (also runs automatically on a schedule). */
export async function runPayroll(businessProfileId: string): Promise<{
  ok: boolean;
  paid: number;
  skipped: number;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke('process-payroll', {
    body: { business_profile_id: businessProfileId },
  });
  if (error) {
    console.error('Payroll error:', error);
    return { ok: false, paid: 0, skipped: 0, error: error.message };
  }
  return { ok: true, paid: data?.paid ?? 0, skipped: data?.skipped ?? 0 };
}
