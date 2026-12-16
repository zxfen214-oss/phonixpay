import { supabase } from '@/integrations/supabase/client';

export const CHECKOUT_CATEGORIES = ['Digital Products', 'Physical Products', 'Event Tickets', 'Subscriptions', 'Services', 'Donations', 'Memberships', 'Courses & Education', 'Software & Apps', 'Other'];

export type MerchantPaymentMethods = { wallet?: { enabled: boolean }; cards?: { enabled: boolean } };

export interface MerchantCheckout {
  id: string;
  checkout_code: string;
  product_name: string;
  store_name: string;
  price: string;
  currency: 'CRS';
  category: string;
  product_image_url: string | null;
  store_logo_url: string | null;
  bg_color: string;
  button_color: string;
  button_text_color: string;
  button_text: string;
  custom_css: string | null;
  custom_html: string | null;
  redirect_url: string | null;
  stripe_checkout_url: string | null;
  gpay_checkout_url: string | null;
  billing_frequency: string | null;
  payment_methods: MerchantPaymentMethods;
  is_active: boolean;
  created_at: string;
}

export interface MerchantSale {
  id: string;
  checkout_id: string;
  product_name: string;
  store_name: string;
  checkout_code: string;
  amount: string;
  paid_crs: string;
  payer_name: string;
  created_at: string;
  source: 'checkout' | 'api';
  legacy?: boolean;
  payment_method: 'wallet' | 'card';
  details?: Record<string, unknown>;
}

export type PayFrequency = 'daily' | 'weekly' | 'monthly';
export interface MerchantEmployee {
  id: string;
  employee_username: string;
  role_title: string;
  amount: string;
  frequency: PayFrequency;
  is_active: boolean;
  last_paid_at: string | null;
  next_payout_at: string;
  created_at: string;
}

export async function merchantRead<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await (supabase as any).rpc(name, args);
  if (error) throw new Error(error.message || 'Could not load this information.');
  return data as T;
}

// Keep exact CRS amounts as decimal strings. Numbers are used only to draw charts.
export function amountInCents(value: string): bigint {
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) throw new Error('Invalid CRS amount');
  const negative = value.startsWith('-');
  const [whole, decimals = ''] = value.replace('-', '').split('.');
  const cents = BigInt(whole) * 100n + BigInt(decimals.padEnd(2, '0'));
  return negative ? -cents : cents;
}

export function centsToAmount(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const positive = value < 0n ? -value : value;
  return `${sign}${positive / 100n}.${(positive % 100n).toString().padStart(2, '0')}`;
}

export function formatCrsAmount(value: string): string {
  const [whole, decimals = '00'] = String(value || '0').split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimals.padEnd(2, '0')}`;
}

export function validPositiveAmount(value: string): boolean {
  return /^\d{1,22}(?:\.\d{1,2})?$/.test(value) && amountInCents(value) > 0n;
}

export function safeMerchantUrl(value?: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function validateMerchantUrls(urls: Array<string | null | undefined>) {
  if (urls.some((url) => Boolean(url?.trim()) && !safeMerchantUrl(url))) {
    throw new Error('Use a complete https:// URL without a username or password.');
  }
}

export const getSubscriptionIntervalLabel = (frequency?: string | null) =>
  ({ daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[frequency || 'monthly'] || 'month');

export const hasValidPaymentMethod = (config: MerchantPaymentMethods) =>
  Boolean(config.wallet?.enabled || config.cards?.enabled);
