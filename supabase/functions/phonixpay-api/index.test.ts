import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paymentHandler } from './handler.ts';

const key = 'ppay_' + 'a'.repeat(64);
const id = '12345678-1234-1234-1234-123456789abc';
const origin = 'https://payments.example.test';
const request = (path: string, options: RequestInit = {}) => new Request('https://edge.example.test/phonixpay-api/' + path, { ...options, headers: { 'x-api-key': key, ...Object.fromEntries(new Headers(options.headers)) } });

test('anonymous and malformed keys cannot reach the financial dispatcher', async () => {
  let calls = 0;
  const handle = paymentHandler(async () => { calls++; return {}; }, origin);
  for (const supplied of ['', 'ppay_fake', 'ppay_' + 'g'.repeat(64)]) {
    const response = await handle(request('list-checkouts', { headers: { 'x-api-key': supplied } }));
    assert.equal(response.status, 401);
  }
  assert.equal(calls, 0);
});

test('HTTP routes and methods never fall through to an unsupported action', async () => {
  let calls = 0;
  const handle = paymentHandler(async () => { calls++; return {}; }, origin);
  assert.equal((await handle(request('create-payment'))).status, 405);
  assert.equal((await handle(request('credit-balance', { method: 'POST' }))).status, 404);
  assert.equal((await handle(request('constructor'))).status, 404);
  assert.equal((await handle(request('list-checkouts', { method: 'OPTIONS' }))).status, 204);
  assert.equal(calls, 0);
});

test('payment quote ignores client prices, payee IDs and completed status', async () => {
  let received: unknown;
  const handle = paymentHandler(async (supplied, action, payload) => {
    assert.equal(supplied, key); assert.equal(action, 'create-payment'); received = payload;
    return { payment_id: id, status: 'pending', amount: '10.00', payment_path: '/pay/shop1?payment_id=' + id, payment_url: 'https://untrusted.example' };
  }, origin);
  const response = await handle(request('create-payment', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-checkout-code': 'shop1' }, body: JSON.stringify({ checkout_code: 'ignored', reference: 'ORDER-1', metadata: { order: 1 }, price: 0, owner_id: 'attacker', status: 'completed' }) }));
  assert.equal(response.status, 200);
  assert.deepEqual(received, { checkout_code: 'shop1', reference: 'ORDER-1', metadata: { order: 1 } });
  const body = await response.json();
  assert.equal(body.status, 'pending');
  assert.equal(body.payment_url, origin + '/pay/shop1?payment_id=' + id);
});

test('invalid and oversized request bodies fail before dispatch', async () => {
  let calls = 0;
  const handle = paymentHandler(async () => { calls++; return {}; }, origin);
  for (const body of ['{', 'null', '[]', '"text"']) assert.equal((await handle(request('create-payment', { method: 'POST', body }))).status, 400);
  assert.equal((await handle(request('create-payment', { method: 'POST', body: ' '.repeat(20000) }))).status, 413);
  assert.equal(calls, 0);
});

test('verification requires a session UUID and preserves completed status from server only', async () => {
  let calls = 0;
  const handle = paymentHandler(async (_key, action, payload) => {
    calls++; assert.equal(action, 'verify-payment'); assert.deepEqual(payload, { payment_id: id });
    return { payment_id: id, status: 'completed', receipt_id: 'committed-receipt' };
  }, origin);
  assert.equal((await handle(request('verify-payment?reference=ORDER-1'))).status, 400);
  assert.equal((await handle(request('verify-payment?payment_id=bad'))).status, 400);
  const response = await handle(request('verify-payment?payment_id=' + id + '&status=completed'));
  assert.equal((await response.json()).receipt_id, 'committed-receipt');
  assert.equal(calls, 1);
});

test('authentication, rule failures and service errors are distinct and do not leak secrets', async () => {
  for (const [code, status] of [['42501', 401], ['P0001', 400], ['XX000', 503]] as const) {
    const handle = paymentHandler(async () => { throw { code, message: code === 'P0001' ? 'Checkout unavailable' : 'PRIVATE_SERVICE_DATA' }; }, origin);
    const response = await handle(request('list-checkouts'));
    assert.equal(response.status, status);
    const body = await response.text();
    assert.ok(!body.includes('PRIVATE_SERVICE_DATA'));
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});
