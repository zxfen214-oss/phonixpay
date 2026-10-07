import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';

export interface Profile {
  id: string;
  user_id?: string;
  username: string;
  club_name: string;
  balance: number;
  password?: string;
  passcode?: string;
  verification_method: 'faceid' | 'passcode';
  account_type?: 'checking' | 'business';
  created_at: string;
  updated_at: string;
  salary_amount?: number;
  salary_frequency?: string;
}

export interface Transaction {
  id: string;
  profile_id: string;
  type: 'sent' | 'received';
  recipient_username?: string;
  sender_username?: string;
  amount: number;
  transaction_id: string;
  created_at: string;
}

export interface Bank {
  id: string;
  profile_id: string;
  bank_name: string;
  api_key: string;
  secret_key: string | null;
  expiry_date: string | null;
  cvv: string | null;
  created_at: string;
  is_active: boolean;
  is_imported: boolean;
  imported_balance: number;
  daily_income: number;
}

// Supported imported-bank API key prefixes (must match exactly, case-sensitive)
export const IMPORTED_BANK_PREFIXES = [
  'cc_live', 'adb_live', 'cv_live', 'bcc_live',
  'qi_live', 'huz_live', 'mlc_live', 'iq_live', 'nmc_live', 'cr_live', 'sus_live', 'rlc_live',
] as const;

const PREFIX_TO_BANK_NAME: Record<string, string> = {
  cc_live: 'CC Bank',
  adb_live: 'ADB Bank',
  cv_live: 'CV Bank',
  bcc_live: 'BCC Bank',
  qi_live: 'QI Bank',
  huz_live: 'Huz Bank',
  mlc_live: 'MLC Bank',
  iq_live: 'IQ Bank',
  nmc_live: 'NMC Bank',
  cr_live: 'CR Bank',
  sus_live: 'SUS Bank',
  rlc_live: 'RLC Bank',
};

// Human-readable club/region for each supported prefix (shown in the UI)
export const SUPPORTED_BANK_CLUBS: { prefix: string; club: string }[] = [
  { prefix: 'cc_live',  club: 'CC City' },
  { prefix: 'adb_live', club: 'ADB City' },
  { prefix: 'iq_live',  club: 'IQ City' },
  { prefix: 'qi_live',  club: 'QI City' },
  { prefix: 'bcc_live', club: 'BCC City' },
  { prefix: 'huz_live', club: 'Huz City' },
  { prefix: 'cv_live',  club: 'CV City' },
  { prefix: 'mlc_live', club: 'MLC City' },
  { prefix: 'nmc_live', club: 'NMC City' },
  { prefix: 'cr_live',  club: 'CR City' },
  { prefix: 'sus_live', club: 'SUS City' },
  { prefix: 'rlc_live', club: 'RLC City' },
];

export interface ParsedBankKey {
  prefix: string;
  bankName: string;
  permissionFlag: string;
  durationFlag: string;
  amount: number;
  balanceType: string;
}

/**
 * Parses a bank import API key in the format:
 *   <prefix>_<P><D><amount><B>
 * Example: cc_live_PD100000B
 *   - cc_live    → bank provider
 *   - P          → per-transaction / permission flag
 *   - D          → daily flag
 *   - 100000     → amount/balance
 *   - B          → balance type
 */
export function parseBankApiKey(rawKey: string): ParsedBankKey | null {
  if (!rawKey) return null;
  const key = rawKey.trim();

  const prefix = IMPORTED_BANK_PREFIXES.find((p) => key.startsWith(`${p}_`));
  if (!prefix) return null;

  const suffix = key.slice(prefix.length + 1); // strip "<prefix>_"
  // Format: 1 letter (permission) + 1 letter (duration) + digits (amount) + 1 letter (balance type)
  const match = suffix.match(/^([A-Z])([A-Z])(\d+)([A-Z])$/);
  if (!match) return null;

  const [, permissionFlag, durationFlag, amountStr, balanceType] = match;
  const amount = parseInt(amountStr, 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  return {
    prefix,
    bankName: PREFIX_TO_BANK_NAME[prefix] ?? prefix.toUpperCase(),
    permissionFlag,
    durationFlag,
    amount,
    balanceType,
  };
}

export interface Card {
  product_id?: string | null;
  spent_crs?: number;
  cashback_crs?: number;
  discounted_crs?: number;
  payments_count?: number;
  last_spent_at?: string | null;
  id: string;
  profile_id: string;
  type: string;
  card_number: string;
  expiry_month: string;
  expiry_year: string;
  cvv: string;
  cardholder_name: string;
  is_active: boolean;
  color: string;
  nickname?: string;
  is_imported: boolean;
  balance: number;
  created_at: string;
}

export interface PaymentMethodConfig {
  cards?: { enabled: boolean; card_ids: string[] };
  amex?: { enabled: boolean; card_ids: string[] };
  bank_deposit?: { enabled: boolean; bank_id: string };
  stripe?: { enabled: boolean; api_key: string };
}

export interface Checkout {
  id: string;
  profile_id: string;
  product_name: string;
  product_image_url?: string;
  price: number;
  currency: string;
  checkout_code: string;
  is_active: boolean;
  payment_methods: PaymentMethodConfig;
  created_at: string;
  store_name: string;
  store_logo_url?: string;
  bg_color: string;
  button_color: string;
  button_text_color: string;
  redirect_url?: string;
  category: string;
  button_text?: string;
  custom_css?: string;
  custom_html?: string;
  billing_frequency?: string;
}

export const CHECKOUT_CATEGORIES = [
  'Digital Products',
  'Physical Products',
  'Event Tickets',
  'Subscriptions',
  'Services',
  'Donations',
  'Memberships',
  'Courses & Education',
  'Software & Apps',
  'Other',
];

export const VALID_PROMO_CODES = [
  'A7XQ-9L2M', 'B4TZ-6KRP', 'C9WD-3VXN', 'D2LM-8QJT', 'E8RP-4ZKY',
  'F5VN-7XDL', 'G3QT-1MKZ', 'H6KY-9WRP', 'J9LM-2VXD', 'K1ZR-8QTN',
  'L7PX-5KMD', 'M4KV-3XQT', 'N8DL-7WRZ', 'P2WR-9VKM', 'Q5XT-4LZN',
  'R9VN-6KQP', 'S3KY-2XRD', 'T6QP-8LMZ', 'U8LM-5KXT', 'V4ZT-1QRP',
  'W7RP-9XKD', 'X2KD-6LMV', 'Y9WN-3QXT', 'Z5TJ-8KLP', 'A3QX-4VZR',
  'B6LM-7XKT', 'C8ZR-2QWD', 'D1PX-9LMK', 'E7KV-5XTR', 'F4DL-8QZM',
  'G9WR-3KXT', 'H2XT-6VLP', 'J6VN-1QKM', 'K8KY-7XZP', 'L5QP-4WRD',
  'M3LM-9XKT', 'N7ZT-2QVP', 'P4RP-8LXD', 'Q1KD-5VZM', 'R8WN-3XQT',
  'S6TJ-9KLP', 'T2QX-4VKR', 'U9LM-7XZD', 'V5ZR-1QKP', 'W3PX-8LMT',
  'X7KV-6QRD', 'Y4DL-2VXP', 'Z8WR-9KQT', 'A2XT-5LMZ', 'B9VN-3QKP',
];

// Create or get profile by username
export async function getOrCreateProfile(
  username: string,
  clubName: string,
  password?: string,
  passcode?: string,
  verificationMethod?: 'faceid' | 'passcode',
  accountType: 'checking' | 'business' = 'checking'
): Promise<Profile | null> {
  const { data: existing } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .maybeSingle();

  if (existing) {
    return existing as Profile;
  }

  // New users start with $0 balance - admin sets salary
  const { data: newProfile, error } = await supabase
    .from('profiles')
    .insert({
      username,
      club_name: clubName,
      balance: 0,
      password: password || null,
      passcode: passcode || null,
      verification_method: verificationMethod || 'faceid',
      account_type: accountType,
    } as any)
    .select()
    .single();


  if (error) {
    console.error('Error creating profile:', error);
    return null;
  }

  return newProfile as Profile;
}

export async function authenticateUser(
  username: string,
  password: string
): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .eq('password', password)
    .maybeSingle();

  if (error) {
    console.error('Error authenticating user:', error);
    return null;
  }

  return data as Profile | null;
}

export async function getProfileByUsername(username: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('username', username)
    .maybeSingle();

  if (error) {
    console.error('Error fetching profile:', error);
    return null;
  }

  return data as Profile | null;
}

export async function updateProfile(
  profileId: string,
  updates: Partial<Pick<Profile, 'balance' | 'passcode' | 'verification_method' | 'password'>>
): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', profileId)
    .select()
    .single();

  if (error) {
    console.error('Error updating profile:', error);
    return null;
  }

  return data as Profile;
}

export async function getTransactions(profileId: string): Promise<Transaction[]> {
  const { data, error } = await supabase
    .from('transactions')
    .select('*')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching transactions:', error);
    return [];
  }

  return data as Transaction[];
}

export async function createTransaction(
  profileId: string,
  type: 'sent' | 'received',
  amount: number,
  recipientUsername?: string,
  senderUsername?: string
): Promise<Transaction | null> {
  const transactionId = `PX${Date.now().toString().slice(-8)}`;

  const { data, error } = await supabase
    .from('transactions')
    .insert({
      profile_id: profileId,
      type,
      amount,
      recipient_username: recipientUsername,
      sender_username: senderUsername,
      transaction_id: transactionId,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating transaction:', error);
    return null;
  }

  return data as Transaction;
}

export async function getBanks(profileId: string): Promise<Bank[]> {
  const { data, error } = await supabase
    .from('banks')
    .select('*')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching banks:', error);
    return [];
  }

  return data as Bank[];
}

export async function createBank(
  profileId: string,
  bankName: string
): Promise<Bank | null> {
  const apiKey = `pk_live_${generateRandomString(32)}`;
  const secretKey = `sk_live_${generateRandomString(32)}`;
  const expiryDate = generateExpiryDate();
  const cvv = Math.floor(100 + Math.random() * 900).toString();

  const { data, error } = await supabase
    .from('banks')
    .insert({
      profile_id: profileId,
      bank_name: bankName,
      api_key: apiKey,
      secret_key: secretKey,
      expiry_date: expiryDate,
      cvv,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating bank:', error);
    return null;
  }

  return data as Bank;
}

export async function deleteBank(bankId: string): Promise<boolean> {
  const { error } = await supabase
    .from('banks')
    .delete()
    .eq('id', bankId);

  if (error) {
    console.error('Error deleting bank:', error);
    return false;
  }

  return true;
}

/**
 * Update mutable fields on a bank (name, daily income, balance).
 * Used by both the bank owner (name, daily income) and admins (everything).
 */
export async function updateBank(
  bankId: string,
  updates: Partial<Pick<Bank, 'bank_name' | 'daily_income' | 'imported_balance'>>
): Promise<Bank | null> {
  const { data, error } = await supabase
    .from('banks')
    .update(updates as any)
    .eq('id', bankId)
    .select()
    .single();

  if (error) {
    console.error('Error updating bank:', error);
    return null;
  }

  return data as Bank;
}

/**
 * Admin-only: fetch every imported bank across all users with the owner's
 * username attached for display.
 */
export async function getAllImportedBanks(): Promise<(Bank & { owner_username: string | null })[]> {
  const { data, error } = await supabase
    .from('banks')
    .select('*, profiles:profile_id ( username )')
    .eq('is_imported', true)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching all imported banks:', error);
    return [];
  }

  return (data || []).map((row: any) => ({
    ...row,
    owner_username: row.profiles?.username ?? null,
  })) as (Bank & { owner_username: string | null })[];
}

/**
 * Import a bank using a valid API key (e.g. cc_live_PD100000B).
 * Returns { ok: false, error } on invalid keys or duplicates.
 */
export async function importBankByApiKey(
  profileId: string,
  rawKey: string
): Promise<{ ok: true; bank: Bank } | { ok: false; error: string }> {
  const parsed = parseBankApiKey(rawKey);
  if (!parsed) {
    return {
      ok: false,
      error: 'Invalid API key. Must start with a supported prefix (e.g. cc_live_, adb_live_) and follow the format <prefix>_PDxxxxxB.',
    };
  }

  // Check if this profile already imported a bank with this exact key
  const { data: existing } = await supabase
    .from('banks')
    .select('id')
    .eq('profile_id', profileId)
    .eq('api_key', rawKey.trim())
    .maybeSingle();

  if (existing) {
    return { ok: false, error: 'This API key has already been imported.' };
  }

  const { data, error } = await supabase
    .from('banks')
    .insert({
      profile_id: profileId,
      bank_name: parsed.bankName,
      api_key: rawKey.trim(),
      secret_key: null,
      expiry_date: null,
      cvv: null,
      is_imported: true,
      imported_balance: parsed.amount,
    } as any)
    .select()
    .single();

  if (error) {
    console.error('Error importing bank:', error);
    return { ok: false, error: 'Failed to import bank. Please try again.' };
  }

  return { ok: true, bank: data as Bank };
}

/**
 * Move funds from an imported bank into the user's PhonixPay balance.
 */
export async function withdrawFromImportedBank(
  profileId: string,
  bankId: string,
  amount: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(amount > 0)) return { ok: false, error: 'Enter an amount greater than 0.' };

  const { data: bank } = await supabase
    .from('banks')
    .select('*')
    .eq('id', bankId)
    .maybeSingle();
  if (!bank || !(bank as any).is_imported) return { ok: false, error: 'Bank not found.' };
  if (Number((bank as any).imported_balance) < amount) {
    return { ok: false, error: 'Insufficient bank balance.' };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('balance, username')
    .eq('id', profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: 'Profile not found.' };

  const newBankBal = Number((bank as any).imported_balance) - amount;
  const newProfileBal = Number(profile.balance) + amount;

  await supabase.from('banks').update({ imported_balance: newBankBal } as any).eq('id', bankId);
  await supabase.from('profiles').update({ balance: newProfileBal }).eq('id', profileId);

  await createTransaction(
    profileId,
    'received',
    amount,
    profile.username,
    `${(bank as any).bank_name} (Withdrawal)`
  );

  return { ok: true };
}

/**
 * Move funds from the user's PhonixPay balance into an imported bank.
 */
export async function depositToImportedBank(
  profileId: string,
  bankId: string,
  amount: number
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(amount > 0)) return { ok: false, error: 'Enter an amount greater than 0.' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('balance, username')
    .eq('id', profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: 'Profile not found.' };
  if (Number(profile.balance) < amount) {
    return { ok: false, error: 'Insufficient PhonixPay balance.' };
  }

  const { data: bank } = await supabase
    .from('banks')
    .select('*')
    .eq('id', bankId)
    .maybeSingle();
  if (!bank || !(bank as any).is_imported) return { ok: false, error: 'Bank not found.' };

  const newBankBal = Number((bank as any).imported_balance) + amount;
  const newProfileBal = Number(profile.balance) - amount;

  await supabase.from('banks').update({ imported_balance: newBankBal } as any).eq('id', bankId);
  await supabase.from('profiles').update({ balance: newProfileBal }).eq('id', profileId);

  await createTransaction(
    profileId,
    'sent',
    amount,
    `${(bank as any).bank_name} (Deposit)`,
    profile.username
  );

  return { ok: true };
}

export async function getCards(profileId: string): Promise<Card[]> {
  const { data, error } = await supabase
    .from('cards')
    .select('*')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching cards:', error);
    return [];
  }

  return data as Card[];
}

export async function createCard(
  profileId: string,
  type: string,
  cardNumber: string,
  expiryMonth: string,
  expiryYear: string,
  cvv: string,
  cardholderName: string,
  color: string,
  nickname?: string,
  isImported: boolean = false
): Promise<Card | null> {
  const { data, error } = await supabase
    .from('cards')
    .insert({
      profile_id: profileId,
      type,
      card_number: cardNumber,
      expiry_month: expiryMonth,
      expiry_year: expiryYear,
      cvv,
      cardholder_name: cardholderName,
      color,
      nickname: nickname || null,
      is_imported: isImported,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating card:', error);
    return null;
  }

  return data as Card;
}

export async function updateCard(
  cardId: string,
  updates: Partial<Pick<Card, 'nickname' | 'color' | 'is_active'>>
): Promise<Card | null> {
  const { data, error } = await supabase
    .from('cards')
    .update(updates)
    .eq('id', cardId)
    .select()
    .single();

  if (error) {
    console.error('Error updating card:', error);
    return null;
  }

  return data as Card;
}

export async function deleteCard(cardId: string): Promise<boolean> {
  const { error } = await supabase
    .from('cards')
    .delete()
    .eq('id', cardId);

  if (error) {
    console.error('Error deleting card:', error);
    return false;
  }

  return true;
}

export async function getCheckouts(profileId: string): Promise<Checkout[]> {
  const { data, error } = await supabase
    .from('checkouts')
    .select('*')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching checkouts:', error);
    return [];
  }

  return (data || []).map(item => ({
    ...item,
    payment_methods: (item.payment_methods || {}) as PaymentMethodConfig
  })) as Checkout[];
}

export async function createCheckout(
  profileId: string,
  productName: string,
  price: number,
  currency: string = 'USD',
  productImageUrl?: string,
  paymentMethods: PaymentMethodConfig = {},
  storeName: string = 'My Store',
  category: string = 'Digital Products',
  billingFrequency?: string
): Promise<Checkout | null> {
  const checkoutCode = generateCheckoutCode();

  const { data, error } = await supabase
    .from('checkouts')
    .insert({
      profile_id: profileId,
      product_name: productName,
      product_image_url: productImageUrl || null,
      price,
      currency,
      checkout_code: checkoutCode,
      payment_methods: paymentMethods as Json,
      store_name: storeName,
      category,
      billing_frequency: billingFrequency || null,
    } as any)
    .select()
    .single();

  if (error) {
    console.error('Error creating checkout:', error);
    return null;
  }

  return {
    ...data,
    payment_methods: (data.payment_methods || {}) as PaymentMethodConfig
  } as Checkout;
}

export async function updateCheckout(
  checkoutId: string,
  updates: {
    product_name?: string;
    price?: number;
    product_image_url?: string | null;
    payment_methods?: PaymentMethodConfig;
    store_name?: string;
    store_logo_url?: string | null;
    bg_color?: string;
    button_color?: string;
    button_text_color?: string;
    redirect_url?: string | null;
    stripe_checkout_url?: string | null;
    gpay_checkout_url?: string | null;
    category?: string;
    button_text?: string;
    custom_css?: string;
    custom_html?: string;
    billing_frequency?: string | null;
  }
): Promise<Checkout | null> {
  const dbUpdates: any = { ...updates };
  if (updates.payment_methods) {
    dbUpdates.payment_methods = updates.payment_methods as Json;
  }

  const { data, error } = await supabase
    .from('checkouts')
    .update(dbUpdates)
    .eq('id', checkoutId)
    .select()
    .single();

  if (error) {
    console.error('Error updating checkout:', error);
    return null;
  }

  return {
    ...data,
    payment_methods: (data.payment_methods || {}) as PaymentMethodConfig
  } as Checkout;
}

export async function deleteCheckout(checkoutId: string): Promise<boolean> {
  const { error } = await supabase
    .from('checkouts')
    .delete()
    .eq('id', checkoutId);

  if (error) {
    console.error('Error deleting checkout:', error);
    return false;
  }

  return true;
}

export async function getCheckoutByCode(code: string): Promise<Checkout | null> {
  const { data, error } = await supabase
    .from('checkouts')
    .select('*')
    .eq('checkout_code', code)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    console.error('Error fetching checkout:', error);
    return null;
  }

  if (!data) return null;

  return {
    ...data,
    payment_methods: (data.payment_methods || {}) as PaymentMethodConfig
  } as Checkout;
}

function generateRandomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function generateExpiryDate(): string {
  const now = new Date();
  const futureYear = now.getFullYear() + Math.floor(Math.random() * 5) + 1;
  const month = Math.floor(Math.random() * 12) + 1;
  return `${month.toString().padStart(2, '0')}/${futureYear.toString().slice(-2)}`;
}

function generateCheckoutCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}
