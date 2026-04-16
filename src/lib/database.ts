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
  secret_key: string;
  expiry_date: string;
  cvv: string;
  created_at: string;
  is_active: boolean;
}

export interface Card {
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
  verificationMethod?: 'faceid' | 'passcode'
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
    })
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
