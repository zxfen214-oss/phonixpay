import { nativeCheckoutClient as supabase } from '@/integrations/supabase/nativeCheckoutClient';

export type NativeCheckoutDetails = {
  contact: string; first_name: string; last_name: string; region: string;
  address: string; apartment: string; city: string; postal_code: string;
  billing_address: string; channel: 'api' | 'checkout'; api_payment_id: string | null;
};
export type NativeCheckoutPayload = {
  checkoutId: string; code: string; expectedPrice: string; details: NativeCheckoutDetails;
};
export type NativeCheckoutPending = NativeCheckoutPayload & { requestId: string };
export type NativeCardCredentials = { number: string; month: string; year: string; security: string; holder: string };
export type NativeCheckoutReceipt = {
  kind: 'checkout_payment'; request_id: string; payment_id: string; checkout_id: string;
  api_payment_id?: string | null; amount_crs: string; created_at: string;
};

const locks = new Set<string>();
const keyFor = (code: string, apiPaymentId: string | null) => 'phonix_native_checkout_v1_' + encodeURIComponent(code.toUpperCase()) + '_' + (apiPaymentId || 'direct');
const uncertain = 'Payment outcome is not confirmed. Re-enter your card details and retry the same request.';
const detailKeys = ['contact', 'first_name', 'last_name', 'region', 'address', 'apartment', 'city', 'postal_code', 'billing_address'] as const;
function read(key: string, session = false): string | null {
  try { return (session ? sessionStorage : localStorage).getItem(key); } catch { return null; }
}
function write(key: string, value: string, session = false): boolean {
  try {
    const storage = session ? sessionStorage : localStorage;
    storage.setItem(key, value);
    return storage.getItem(key) === value;
  } catch { return false; }
}
function decode(raw: string | null): NativeCheckoutPending | null {
  try {
    const value = JSON.parse(raw || 'null');
    if (!value || typeof value.requestId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.requestId) ||
      typeof value.checkoutId !== 'string' || typeof value.code !== 'string' || typeof value.expectedPrice !== 'string' ||
      !value.details || !detailKeys.every(key => typeof value.details[key] === 'string') ||
      !['api', 'checkout'].includes(value.details.channel) ||
      !(value.details.api_payment_id === null || typeof value.details.api_payment_id === 'string')) return null;
    return value;
  } catch { return null; }
}
export function pendingNativeCheckout(code: string, apiPaymentId: string | null): NativeCheckoutPending | null {
  const key = keyFor(code, apiPaymentId);
  const pending = decode(read(key)) ?? decode(read(key, true));
  return pending?.code.toUpperCase() === code.toUpperCase() && pending.details.api_payment_id === apiPaymentId ? pending : null;
}
function clear(key: string, requestId: string) {
  for (const session of [false, true]) {
    try {
      const storage = session ? sessionStorage : localStorage;
      if (decode(storage.getItem(key))?.requestId === requestId) storage.removeItem(key);
    } catch { /* A retained receipt can be safely confirmed again with the same request ID. */ }
  }
}
function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
}
export function nativeCardCredentialsValid(credentials: NativeCardCredentials): boolean {
  return /^\d{16}$/.test(credentials.number.replace(/[\s-]/g, '')) && /^(0[1-9]|1[0-2])$/.test(credentials.month) &&
    /^\d{2}$/.test(credentials.year) && /^\d{3}$/.test(credentials.security) && !!credentials.holder.trim();
}

/** Persist only the order and its request ID. Card credentials exist only in the RPC call. */
async function payNativeCheckoutLocked(payload: NativeCheckoutPayload, credentials: NativeCardCredentials, retry: boolean): Promise<NativeCheckoutReceipt> {
  const key = keyFor(payload.code, payload.details.api_payment_id);
  if (!nativeCardCredentialsValid(credentials)) throw new Error('Enter your 16-digit PhonixPay card number, expiry, CVV and name on the card.');
  const existing = pendingNativeCheckout(payload.code, payload.details.api_payment_id);
  if (retry && !existing) throw new Error('There is no pending payment to confirm.');
  if (existing && !retry) throw new Error('Confirm the pending payment before starting another payment.');
  if (!existing && (read(key) || read(key, true))) throw new Error('The saved payment request could not be read. Contact support before attempting another payment.');
  // Whitelisting prevents credentials or extra form fields from entering browser storage.
  const details = Object.fromEntries(detailKeys.map(field => [field, payload.details[field]])) as NativeCheckoutDetails;
  details.channel = payload.details.channel; details.api_payment_id = payload.details.api_payment_id;
  const pending: NativeCheckoutPending = existing ?? { checkoutId: payload.checkoutId, code: payload.code, expectedPrice: payload.expectedPrice, details, requestId: uuid() };
  const serialized = JSON.stringify(pending);
  // New requests require a shared record so another tab can recover an ambiguous result.
  // Session-only records from an earlier release may still retry their existing UUID.
  if (!write(key, serialized) && (!existing || !write(key, serialized, true))) throw new Error('Shared browser storage is unavailable. No payment was sent. Allow site storage in your browser and try again.');
  let response;
  try {
    response = await (supabase as any).rpc('phonix_native_checkout_pay', {
      p_request: pending.requestId, p_number: credentials.number.replace(/[\s-]/g, ''),
      p_month: credentials.month, p_year: credentials.year, p_security: credentials.security,
      p_holder: credentials.holder.trim(), p_code: pending.code, p_expected_price: pending.expectedPrice,
      p_details: pending.details,
    });
  } catch { throw new Error(uncertain); }
  const { data, error } = response;
  // A transport or SQL failure cannot prove that an earlier attempt did not commit.
  if (error || !data || data.request_id !== pending.requestId) throw new Error(uncertain);
  if (data.kind === 'payment_rejected' && data.retry_safe_to_reset === true) {
    clear(key, pending.requestId);
    throw new Error(data.message || 'Payment was rejected. No CRS was charged. Review the checkout and try again.');
  }
  if (data.kind === 'authorization_failed') throw new Error(data.message || 'Payment could not be authorized. Check your PhonixPay card details and retry the same request.');
  if (data.kind === 'request_conflict') throw new Error(data.message || 'This request belongs to a different payment. Re-enter the original card details to confirm it.');
  if (data.kind !== 'checkout_payment' || data.checkout_id !== pending.checkoutId ||
    (data.api_payment_id || null) !== pending.details.api_payment_id || typeof data.payment_id !== 'string' || !data.payment_id ||
    typeof data.amount_crs !== 'string' || !/^\d+(\.\d{1,2})?$/.test(data.amount_crs) ||
    typeof data.created_at !== 'string' || !Number.isFinite(Date.parse(data.created_at))) throw new Error(uncertain);
  clear(key, pending.requestId);
  window.dispatchEvent(new CustomEvent('phonix-native-checkout-completed'));
  return data;
}

/** Web Locks serialize payment identity creation across tabs, including private/PWA tabs. */
export async function payNativeCheckout(payload: NativeCheckoutPayload, credentials: NativeCardCredentials, retry = false): Promise<NativeCheckoutReceipt> {
  const key = keyFor(payload.code, payload.details.api_payment_id);
  if (locks.has(key)) throw new Error('A payment is already processing.');
  locks.add(key);
  try {
    const browserLocks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (browserLocks?.request) {
      return await browserLocks.request(key, { mode: 'exclusive', ifAvailable: true }, async lock => {
        if (!lock) throw new Error('A payment is already processing in another tab. Wait for that payment to finish before retrying.');
        // Read pending state only after obtaining the shared lock. Never queue a second charge.
        return payNativeCheckoutLocked(payload, credentials, retry);
      });
    }
    // Replaying an existing UUID is safe even without cross-tab coordination.
    if (!retry || !pendingNativeCheckout(payload.code, payload.details.api_payment_id)) {
      throw new Error('This browser cannot safely start a new payment. Update your browser and reopen the checkout. No payment was sent.');
    }
    return await payNativeCheckoutLocked(payload, credentials, true);
  } finally { locks.delete(key); }
}
