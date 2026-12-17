import { supabase } from '@/integrations/supabase/client';
export type OperationValue = string | number | boolean | null | OperationValue[] | { [key: string]: OperationValue };
export type OperationArgs = Record<string, OperationValue>;
export type Pending = { fn: string; args: OperationArgs; label: string };
const allowed = new Set([
  'phonix_roblox_code', 'phonix_roblox_unlink', 'phonix_connection_revoke',
  'phonix_connected_app_save', 'phonix_connected_app_status', 'phonix_connection_approve',
  'phonix_admin_salary_run', 'phonix_admin_payout',
  'phonix_legacy_card_claim', 'phonix_transfer_confirm',
  'phonix_admin_account_update', 'phonix_admin_promotion_save', 'phonix_admin_manager_set',
  'phonix_update_settings', 'phonix_crs_operate', 'phonix_card_issue', 'phonix_card_manage',
  'phonix_bank_create', 'phonix_bank_manage', 'phonix_bank_funds', 'phonix_loan_request', 'phonix_loan_request_term',
  'phonix_transfer_crs', 'phonix_stock_trade', 'phonix_card_create', 'phonix_card_funds',
  'phonix_card_purchase', 'phonix_card_move',
  'phonix_loan_repay', 'phonix_bill_pay',
  'phonix_checkout_save', 'phonix_checkout_status', 'phonix_checkout_pay',
  'phonix_employee_save', 'phonix_employee_remove', 'phonix_payroll_run',
  'phonix_admin_product_save', 'phonix_admin_stock_save', 'phonix_admin_region_save',
  'phonix_admin_tariff_save',
  'phonix_admin_bank_update',
  'phonix_promo_redeem',
]);
const locks = new Set<string>();
const sensitive = (key: string) => /password|passcode|secret|token|api_key/i.test(key);
const passwordRequired = new Set(['phonix_card_purchase','phonix_card_issue','phonix_legacy_card_claim','phonix_admin_product_save']);
const keyFor = (uid: string) => 'phonix_pending_v2_' + uid;
// iOS/PWA storage can throw (private mode, quota or browser policy). Prefer the
// existing per-tab record and fall back to a separate, per-account local key.
function storageRead(key: string, local = false): string | null {
  try { return (local ? localStorage : sessionStorage).getItem(key); } catch { return null; }
}
function storageWrite(key: string, value: string, local = false): boolean {
  try {
    const storage = local ? localStorage : sessionStorage;
    storage.setItem(key, value);
    return storage.getItem(key) === value;
  } catch { return false; }
}
function storageClear(key: string, local = false) {
  try { (local ? localStorage : sessionStorage).removeItem(key); } catch { /* retry remains idempotent */ }
}
function decodePending(raw: string | null): Pending | null {
  try {
    const pending = JSON.parse(raw || 'null');
    return pending && allowed.has(pending.fn) && typeof pending.args?.p_request === 'string' ? pending : null;
  } catch { return null; }
}
export function pendingOperation(uid: string): Pending | null {
  const key = keyFor(uid);
  return decodePending(storageRead(key)) ?? decodePending(storageRead(key + '_fallback', true));
}
function clearPending(uid: string) {
  const key = keyFor(uid);
  storageClear(key); storageClear(key + '_fallback', true);
}
function requestUUID(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
// PostgreSQL validation/constraint/permission errors and PostgREST request
// validation errors are definite rejections, not lost network responses.
function definitiveRejection(code: unknown): boolean {
  return typeof code === 'string' && (/^(22|23|28|42|0A)[0-9A-Z]{3}$/.test(code) ||
    ['P0001','P0002','P0003','PGRST100','PGRST102','PGRST106','PGRST202','PGRST203','PGRST204','PGRST301','PGRST302','PGRST303'].includes(code));
}
/** Keep the same request ID after a network failure; never save reauthentication secrets. */
export async function runOperation(uid: string, fn: string, args: OperationArgs, label: string, retry = false) {
  if (!allowed.has(fn)) throw new Error('Unsupported operation. Refresh the app and try again.');
  if (locks.has(uid)) throw new Error('An operation is already processing.');
  const existing = pendingOperation(uid);
  if (retry && !existing) throw new Error('No pending request to retry.');
  if (existing && !retry) throw new Error('Resolve the pending request first.');
  const pending: Pending = existing ?? { fn, args: { ...args, p_request: requestUUID() }, label };
  const requestArgs = { ...pending.args };
  if (retry) for (const [key, value] of Object.entries(args)) if (sensitive(key)) requestArgs[key] = value;
  if (passwordRequired.has(pending.fn) && (typeof requestArgs.p_password !== 'string' || !requestArgs.p_password)) {
    throw new Error('Confirm your current password in ' + (pending.fn === 'phonix_admin_product_save' ? 'Admin' : 'Cards') + ' to complete this pending request.');
  }
  const persistedArgs = Object.fromEntries(Object.entries(pending.args).filter(([key]) => !sensitive(key)));
  const key = keyFor(uid);
  locks.add(uid);
  try {
    const serialized = JSON.stringify({ ...pending, args: persistedArgs });
    if (!storageWrite(key, serialized) && !storageWrite(key + '_fallback', serialized, true)) {
      throw new Error('Browser storage is unavailable. No request was sent. Open PhonixPay in Safari and try again.');
    }
    const { data, error } = await (supabase as any).rpc(pending.fn, requestArgs);
    if (error) {
      if (definitiveRejection(error.code)) {
        // A failed retry that never reached the original database routine does
        // not prove the earlier request failed. Preserve its original ID.
        if (!existing || !String(error.code).startsWith('PGRST')) clearPending(uid);
        throw new Error(error.message || 'The request was rejected.');
      }
      throw new Error('Outcome not confirmed. Retry the same request.');
    }
    if (!data?.request_id || data.request_id !== pending.args.p_request) throw new Error('Outcome not confirmed. Retry the same request.');
    clearPending(uid);
    window.dispatchEvent(new CustomEvent('phonix-operation-completed'));
    return data;
  } finally { locks.delete(uid); }
}
