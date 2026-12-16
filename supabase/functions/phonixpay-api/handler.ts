import { IntegrationError, readObject } from '../_shared/integrationRpc.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-api-key, x-checkout-code',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json' },
});
type Dispatch = (key: string, action: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** The database owns prices, ownership, idempotency and settlement. The edge only adapts HTTP. */
export function paymentHandler(dispatch: Dispatch, publicOrigin: string) {
  const origin = new URL(publicOrigin);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new Error('Invalid public payment origin.');
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const apiKey = request.headers.get('x-api-key') || '';
      if (!/^ppay_[0-9a-f]{64}$/.test(apiKey)) return reply(401, { success: false, error: 'A valid merchant API key is required.' });
      const url = new URL(request.url);
      const action = url.pathname.split('/').filter(Boolean).pop();
      const methods: Record<string, string> = { 'create-payment': 'POST', 'verify-payment': 'GET', 'list-checkouts': 'GET' };
      if (!action || !Object.hasOwn(methods, action)) return reply(404, { success: false, error: 'Endpoint not found.' });
      if (request.method !== methods[action]) return reply(405, { success: false, error: 'Method not allowed.' });
      let payload: Record<string, unknown> = {};
      if (action === 'create-payment') {
        const data = await readObject(request);
        payload = {
          checkout_code: request.headers.get('x-checkout-code') || data.checkout_code,
          reference: data.reference,
          metadata: data.metadata ?? {},
        };
      } else if (action === 'verify-payment') {
        const id = url.searchParams.get('payment_id');
        if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return reply(400, { success: false, error: 'A valid payment_id is required.' });
        payload = { payment_id: id };
      }
      const data = await dispatch(apiKey, action, payload);
      const path = data.payment_path;
      const paymentUrl = typeof path === 'string' && /^\/pay\/[A-Za-z0-9_-]+\?payment_id=[a-f0-9-]+$/.test(path) ? origin.origin + path : undefined;
      // Never copy a supplied absolute redirect from the database or request into the response.
      const { payment_url: _discardedUrl, ...result } = data;
      return reply(200, { ...result, success: true, ...(paymentUrl ? { payment_url: paymentUrl } : {}) });
    } catch (cause) {
      if (cause instanceof IntegrationError) return reply(cause.status, { success: false, error: cause.message });
      const error = cause as { code?: string; message?: string };
      const status = error?.code === '42501' ? 401 : ['P0001', '22023', '22P02', '23505', '23514'].includes(error?.code || '') ? 400 : 503;
      return reply(status, { success: false, error: status === 503 ? 'Payment service is temporarily unavailable.' : status === 401 ? 'Merchant authorization failed.' : error.message || 'Payment request rejected.' });
    }
  };
}
