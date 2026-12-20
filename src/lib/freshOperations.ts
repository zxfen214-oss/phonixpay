import { supabase } from '@/integrations/supabase/client';
export type OperationValue = string | number | boolean | null | OperationValue[] | { [key: string]: OperationValue };
export type OperationArgs = Record<string, OperationValue>;
export type Pending = { fn: string; args: OperationArgs; label: string };
export type OperationResolution = { request_id: string; status: 'committed' | 'cancelled' | 'unknown' | 'processing'; receipt?: Record<string, any>; cancelled_at?: string };
const allowed = new Set([
  'phonix_roblox_code', 'phonix_roblox_unlink', 'phonix_connection_revoke',
  'phonix_connected_app_save', 'phonix_connected_app_status', 'phonix_connection_approve',
  'phonix_admin_salary_run', 'phonix_admin_payout', 'phonix_admin_transfer_reverse',
  'phonix_legacy_card_claim', 'phonix_transfer_confirm',
  'phonix_admin_account_update', 'phonix_admin_promotion_save', 'phonix_admin_manager_set',
  'phonix_update_settings', 'phonix_crs_operate', 'phonix_card_issue', 'phonix_card_manage',
  'phonix_bank_create', 'phonix_bank_manage', 'phonix_bank_funds', 'phonix_loan_request', 'phonix_loan_request_term',
  'phonix_transfer_crs', 'phonix_stock_trade', 'phonix_card_create', 'phonix_card_funds',
  'phonix_card_purchase', 'phonix_card_move', 'phonix_loan_repay', 'phonix_bill_pay',
  'phonix_checkout_save', 'phonix_checkout_status', 'phonix_checkout_pay',
  'phonix_employee_save', 'phonix_employee_remove', 'phonix_payroll_run',
  'phonix_admin_product_save', 'phonix_admin_stock_save', 'phonix_admin_region_save',
  'phonix_admin_tariff_save', 'phonix_admin_bank_update', 'phonix_promo_redeem',
]);
const locks = new Set<string>();
const sensitive = (key: string) => /password|passcode|secret|token|api_key|cvv|security|card_number|^p_number$/i.test(key);
const passwordRequired = new Set(['phonix_card_issue', 'phonix_legacy_card_claim', 'phonix_admin_product_save']);
const keyFor = (uid: string) => 'phonix_pending_v3_' + uid;
const oldKey = (uid: string) => 'phonix_pending_v2_' + uid;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uncertain = 'Outcome not confirmed. Check the pending request status or retry the same request.';

function read(key: string, session = false): string | null {
  return (session ? sessionStorage : localStorage).getItem(key);
}
function optionalRead(key: string, session = false): string | null {
  try { return read(key, session); } catch { return null; }
}
function validPending(value: any): value is Pending {
  return !!value && allowed.has(value.fn) && typeof value.label === 'string' &&
    !!value.args && typeof value.args === 'object' && !Array.isArray(value.args) && uuidPattern.test(value.args.p_request);
}
function decodeLegacy(raw: string | null): Pending | null {
  if (!raw) return null;
  const value = JSON.parse(raw);
  if (!validPending(value)) throw new Error('The saved request cannot be read. Contact support before starting another payment.');
  return value;
}
function readAll(uid: string, strict = true): Pending[] {
  try {
    const raw = read(keyFor(uid));
    const value = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value) || value.some(item => !validPending(item))) throw new Error('The saved request cannot be read. Contact support before starting another payment.');
    // Keep every distinct legacy request. Two old tabs may have different request IDs.
    const legacy = [decodeLegacy(optionalRead(oldKey(uid), true)), decodeLegacy(optionalRead(oldKey(uid) + '_fallback'))];
    const requests = [...value];
    for (const item of legacy) if (item && !requests.some(p => p.args.p_request === item.args.p_request)) requests.push(item);
    return requests;
  } catch (error) {
    if (!strict) return [];
    if (error instanceof Error && error.message.includes('saved request')) throw error;
    throw new Error('Shared browser storage is unavailable. No new request was sent. Allow site storage and reopen PhonixPay.');
  }
}
export function pendingOperation(uid: string): Pending | null { return readAll(uid, false)[0] ?? null; }
export function pendingOperationProblem(uid: string): string | null {
  try { readAll(uid); return null; } catch (error) { return error instanceof Error ? error.message : 'Pending requests are unavailable.'; }
}
function withoutSecrets(value: OperationValue): OperationValue {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key]) => !sensitive(key)).map(([key, child]) => [key, withoutSecrets(child)]));
  return value;
}
function changed(uid: string) { window.dispatchEvent(new CustomEvent('phonix-pending-changed', { detail: { userId: uid } })); }
function persist(uid: string, requests: Pending[]) {
  const raw = JSON.stringify(requests.map(p => ({ ...p, args: withoutSecrets(p.args) })));
  try {
    localStorage.setItem(keyFor(uid), raw);
    if (localStorage.getItem(keyFor(uid)) !== raw) throw new Error();
  } catch { throw new Error('Shared browser storage is unavailable. No new request was sent. Allow site storage and try again.'); }
  changed(uid);
}
function clearTerminal(uid: string, request: string) {
  // Called only with a matching server receipt or a durable server cancellation.
  // If storage becomes read-only, retain the identity; confirming it again is safe.
  try {
    persist(uid, readAll(uid).filter(p => p.args.p_request !== request));
    for (const [key, session] of [[oldKey(uid), true], [oldKey(uid) + '_fallback', false]] as const) {
      const saved = decodeLegacy(optionalRead(key, session));
      if (saved?.args.p_request === request) (session ? sessionStorage : localStorage).removeItem(key);
    }
    changed(uid);
  } catch { /* Do not invent a fresh identity when terminal cleanup is unavailable. */ }
}
function committed(uid: string, receipt: Record<string, any>) {
  clearTerminal(uid, receipt.request_id);
  window.dispatchEvent(new CustomEvent('phonix-operation-completed', { detail: { userId: uid, requestId: receipt.request_id, kind: receipt.kind } }));
}
async function resolveServer(request: string, cancel: boolean): Promise<OperationResolution> {
  const { data, error } = await (supabase as any).rpc('phonix_operation_resolve', { p_request: request, p_cancel: cancel });
  if (error || !data || data.request_id !== request || !['committed', 'cancelled', 'unknown', 'processing'].includes(data.status) ||
    (data.status === 'committed' && data.receipt?.request_id !== request)) throw new Error(uncertain);
  return data;
}
async function exclusive<T>(uid: string, task: () => Promise<T>, retryExisting = false): Promise<T> {
  if (!uid || locks.has(uid)) throw new Error('An operation is already processing.');
  locks.add(uid);
  try {
    if (navigator.locks?.request) return await navigator.locks.request(keyFor(uid), { mode: 'exclusive', ifAvailable: true }, async lock => {
      if (!lock) throw new Error('An operation is processing in another tab. Wait for it to finish, then check its status.');
      return task();
    });
    // Replaying/reconciling a fixed existing UUID is safe without a browser lock.
    if (!retryExisting || !pendingOperation(uid)) throw new Error('Update your browser to start a payment safely across tabs. No request was sent.');
    return await task();
  } finally { locks.delete(uid); }
}
function requestUUID(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
function definitiveRejection(code: unknown): boolean {
  return typeof code === 'string' && (/^(22|23|28|42|0A)[0-9A-Z]{3}$/.test(code) ||
    ['P0001', 'P0002', 'P0003', 'PGRST100', 'PGRST102', 'PGRST106', 'PGRST202', 'PGRST203', 'PGRST204', 'PGRST301', 'PGRST302', 'PGRST303'].includes(code));
}

/** Recover a server receipt, or cancel an uncommitted request under its original server lock. */
export async function resolvePendingOperation(uid: string, cancel = false): Promise<OperationResolution> {
  return exclusive(uid, async () => {
    const requests = readAll(uid), pending = requests[0];
    if (!pending) throw new Error('There is no pending request to resolve.');
    persist(uid, requests); // Migrate any still-open legacy tab before going to the network.
    const result = await resolveServer(String(pending.args.p_request), cancel);
    if (result.status === 'committed') committed(uid, result.receipt!);
    if (result.status === 'cancelled') clearTerminal(uid, result.request_id);
    return result;
  }, true);
}

/** Save any request from an open pre-update tab before that tab is closed. */
export async function migratePendingOperations(uid: string): Promise<void> {
  if (!pendingOperation(uid)) return;
  await exclusive(uid, async () => { const requests = readAll(uid); if (requests.length) persist(uid, requests); }, true);
}

/** Persist the original identity before sending; keep passwords and card credentials in memory only. */
export async function runOperation(uid: string, fn: string, args: OperationArgs, label: string, retry = false): Promise<any> {
  if (!allowed.has(fn)) throw new Error('Unsupported operation. Refresh the app and try again.');
  return exclusive(uid, async () => {
    const requests = readAll(uid), existing = requests[0];
    if (retry && !existing) throw new Error('No pending request to retry.');
    if (existing && !retry) throw new Error('Resolve the pending request first.');
    const pending: Pending = existing ?? { fn, args: { ...args, p_request: requestUUID() }, label };
    const request = String(pending.args.p_request);
    if (existing) {
      persist(uid, requests);
      const resolved = await resolveServer(request, false);
      if (resolved.status === 'committed') { committed(uid, resolved.receipt!); return resolved.receipt; }
      if (resolved.status === 'cancelled') { clearTerminal(uid, request); throw new Error('This request was cancelled before completion. Review the details to start a new request.'); }
      if (resolved.status === 'processing') throw new Error('The original request is still processing. Check its status shortly.');
    }
    const requestArgs = { ...pending.args };
    if (retry) for (const [key, value] of Object.entries(args)) if (sensitive(key)) requestArgs[key] = value;
    // Preserve the original RPC signature when recovery has stripped sensitive fields.
    if (pending.fn === 'phonix_card_purchase' && requestArgs.p_password == null) requestArgs.p_password = null;
    if (passwordRequired.has(pending.fn) && (typeof requestArgs.p_password !== 'string' || !requestArgs.p_password)) {
      throw new Error('Confirm your current password in ' + (pending.fn === 'phonix_admin_product_save' ? 'Admin' : 'Cards') + ' to complete this pending request.');
    }
    persist(uid, existing ? requests : [pending]);
    let response: any;
    try { response = await (supabase as any).rpc(pending.fn, requestArgs); }
    catch { throw new Error(uncertain); }
    const { data, error } = response;
    if (error) {
      // A rejection on a retry might precede receipt lookup. Ask the server to
      // decide under the original request lock; never just discard the local ID.
      const resolved = await resolveServer(request, definitiveRejection(error.code));
      if (resolved.status === 'committed') { committed(uid, resolved.receipt!); return resolved.receipt; }
      if (resolved.status === 'cancelled') { clearTerminal(uid, request); throw new Error(error.message || 'Request rejected. No payment was made.'); }
      throw new Error(uncertain);
    }
    if (!data?.request_id || data.request_id !== request) throw new Error(uncertain);
    committed(uid, data);
    return data;
  }, retry);
}
