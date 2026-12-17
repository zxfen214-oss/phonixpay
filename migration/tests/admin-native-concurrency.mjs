// Called only by the runner's fresh, local PostgreSQL cluster. Synthetic data.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

const admin = 'ca110000-0000-4000-8000-000000000001';
const recipient = 'ca110000-0000-4000-8000-000000000002';
const manager = 'ca110000-0000-4000-8000-000000000004';
const payer = 'f9200000-0000-4000-8000-000000000001';
const merchant = 'f9200000-0000-4000-8000-000000000002';
const card = 'f9200000-0000-4000-8000-000000000101';
const otherCard = 'f9200000-0000-4000-8000-000000000103';
const nativeSql = 'SELECT public.phonix_native_checkout_pay($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) AS result';
const details = { contact: 'concurrency@example.invalid' };
const nativeArgs = (id, other = false, security) => [id, other ? '4000000000001032' : '4000000000001016', '12', '99', security ?? (other ? '733' : '731'), other ? 'NATIVE FIXTURE OTHER' : 'NATIVE FIXTURE PAYER', 'NATIVE-CHECKOUT', '100.00', JSON.stringify(details)];
const cents = value => {
  const [whole, decimal = ''] = String(value).split('.');
  return BigInt(whole) * 100n + BigInt(decimal.padEnd(2, '0'));
};

export async function runConcurrency({ control, connect }) {
  async function waitForEvent(pid, expected) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const row = (await control.query('SELECT wait_event FROM pg_stat_activity WHERE pid=$1', [pid])).rows[0];
      if (row?.wait_event === expected) return;
      await pause(20);
    }
    throw new Error(`Operation did not wait for the expected ${expected} lock`);
  }
  async function transaction(role, actor, work) {
    const client = await connect();
    try {
      await client.query('BEGIN');
      await client.query(role === 'anon' ? 'SET LOCAL ROLE anon' : 'SET LOCAL ROLE authenticated');
      await client.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor || '']);
      const value = await work(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { await client.end(); }
  }
  const native = (id, other = false, security) => transaction('anon', '', async client => (await client.query(nativeSql, nativeArgs(id, other, security))).rows[0].result);
  const accountBalance = async id => cents((await control.query('SELECT balance::text FROM phonix_private.v2_accounts WHERE auth_user_id=$1', [id])).rows[0].balance);
  const treasuryBalance = async () => cents((await control.query('SELECT available_crs::text AS value FROM phonix_private.v2_treasury WHERE id=1')).rows[0].value);
  const paymentCount = async ids => (await control.query('SELECT count(*)::int AS count FROM phonix_private.v2_checkout_payments WHERE request_id=ANY($1::uuid[])', [ids])).rows[0].count;
  const payout = (id, amount) => transaction('authenticated', admin, async client => (await client.query('SELECT public.phonix_admin_payout($1,$2,$3,$4) AS result', [id, 'ReleaseRecipient', amount, 'Concurrent fixture payout'])).rows[0].result);
  const operate = (actor, id, action, amount) => transaction('authenticated', actor, async client => (await client.query('SELECT public.phonix_crs_operate($1,$2,$3,$4,$5) AS result', [id, action, amount, action === 'distribute' ? 'ReleaseRecipient' : '', 'Concurrent fixture treasury operation'])).rows[0].result);

  await control.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false); SELECT set_config('phonix.operation_id','',false);");
  await control.query("UPDATE phonix_private.v2_cards SET active=true,deleted_at=NULL,expiry_month='12',expiry_year='99',balance_crs=10000 WHERE card_id=ANY($1::uuid[])", [[card, otherCard]]);
  await control.query('DELETE FROM phonix_private.v2_native_checkout_auth WHERE card_id=ANY($1::uuid[])', [[card, otherCard]]);
  await control.query("UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id=ANY($1::uuid[])", [[admin, manager, recipient, payer, merchant]]);
  await control.query("UPDATE phonix_private.v2_checkouts SET price=100,is_active=true,deleted_at=NULL WHERE checkout_code='NATIVE-CHECKOUT'");

  {
    // A first-use throttle INSERT must not obtain a card FK lock before the
    // account lock held by a normal account -> card operation.
    const owner = await connect(), guest = await connect(), id = randomUUID();
    try {
      await owner.query("BEGIN; SET LOCAL lock_timeout='2s';");
      await owner.query('SELECT 1 FROM phonix_private.v2_accounts WHERE auth_user_id=$1 FOR UPDATE', [payer]);
      await guest.query("BEGIN; SET LOCAL ROLE anon; SELECT set_config('request.jwt.claim.sub','',true);");
      const pid = (await guest.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pending = guest.query(nativeSql, nativeArgs(id)).then(value => ({ value }), error => ({ error }));
      await waitForEvent(pid, 'transactionid');
      await owner.query('SELECT 1 FROM phonix_private.v2_cards WHERE card_id=$1 FOR UPDATE', [card]);
      await owner.query('COMMIT');
      const result = await pending;
      if (result.error) throw result.error;
      assert.equal(result.value.rows[0].result.kind, 'checkout_payment');
      await guest.query('COMMIT');
      assert.equal(await paymentCount([id]), 1);
      console.log('PASS concurrency: first native use preserves account-before-card lock order');
    } finally {
      await Promise.allSettled([owner.query('ROLLBACK'), guest.query('ROLLBACK')]);
      await Promise.allSettled([owner.end(), guest.end()]);
    }
  }

  {
    const id = randomUUID(), before = await accountBalance(merchant);
    const results = await Promise.all(Array.from({ length: 4 }, () => native(id)));
    results.forEach(result => { assert.equal(result.kind, 'checkout_payment'); assert.deepEqual(result, results[0]); });
    assert.equal(await paymentCount([id]), 1);
    assert.equal(await accountBalance(merchant) - before, 8820n);
    console.log('PASS concurrency: four simultaneous native retries settle exactly once');
  }
  {
    const id = randomUUID(), before = await accountBalance(merchant);
    const results = await Promise.all([native(id), native(id, true)]);
    assert.deepEqual(results.map(result => result.kind).sort(), ['checkout_payment', 'request_conflict']);
    assert.equal(await paymentCount([id]), 1);
    assert.equal(await accountBalance(merchant) - before, 8820n);
    console.log('PASS concurrency: one anonymous request cannot charge two different cardholders');
  }
  {
    await control.query('UPDATE phonix_private.v2_cards SET balance_crs=100 WHERE card_id=$1', [card]);
    const ids = [randomUUID(), randomUUID()], before = await accountBalance(merchant);
    const results = await Promise.allSettled([
      native(ids[0]),
      transaction('authenticated', payer, async client => (await client.query('SELECT public.phonix_checkout_pay($1,$2,$3,$4,$5::jsonb) AS result', [ids[1], 'NATIVE-CHECKOUT', card, '100.00', JSON.stringify(details)])).rows[0].result),
    ]);
    const successes = results.filter(result => result.status === 'fulfilled' && result.value.kind === 'checkout_payment');
    assert.equal(successes.length, 1);
    for (const result of results) {
      if (result.status === 'rejected') assert.match(result.reason.message, /Insufficient card funds/);
      else if (result.value.kind !== 'checkout_payment') assert.equal(result.value.kind, 'payment_rejected');
    }
    assert.equal(await paymentCount(ids), 1);
    assert.equal(await accountBalance(merchant) - before, 8820n);
    assert.equal((await control.query('SELECT balance_crs::text FROM phonix_private.v2_cards WHERE card_id=$1', [card])).rows[0].balance_crs, '11.80');
    console.log('PASS concurrency: saved-card and native checkout cannot overspend the same card');
  }
  {
    await control.query('DELETE FROM phonix_private.v2_native_checkout_auth WHERE card_id=$1', [otherCard]);
    const ids = Array.from({ length: 6 }, () => randomUUID());
    const results = await Promise.all(ids.map(id => native(id, true, '000')));
    assert.ok(results.every(result => result.kind === 'authorization_failed'));
    assert.equal(await paymentCount(ids), 0);
    const state = (await control.query('SELECT failed_attempts,blocked_until>now() AS blocked FROM phonix_private.v2_native_checkout_auth WHERE card_id=$1', [otherCard])).rows[0];
    assert.equal(state.failed_attempts, 5); assert.equal(state.blocked, true);
    console.log('PASS concurrency: invalid credential attempts persist and cannot bypass cooldown');
  }
  {
    const id = randomUUID(), before = await accountBalance(recipient);
    const results = await Promise.all(Array.from({ length: 4 }, () => payout(id, '17.03')));
    results.forEach(result => assert.deepEqual(result, results[0]));
    assert.equal(await accountBalance(recipient) - before, 1703n);
    for (const table of ['v2_operations', 'v2_treasury_operations', 'v2_admin_audit', 'v2_account_journal']) {
      assert.equal((await control.query(`SELECT count(*)::int AS count FROM phonix_private.${table} WHERE request_id=$1`, [id])).rows[0].count, 1, table);
    }
    console.log('PASS concurrency: duplicate admin payouts credit and audit once');
  }
  {
    const ids = [randomUUID(), randomUUID()], before = await accountBalance(recipient);
    await Promise.all(ids.map(id => payout(id, '21.23')));
    assert.equal(await accountBalance(recipient) - before, 4246n);
    console.log('PASS concurrency: independent payouts to one account retain both credits');
  }
  {
    const ids = [randomUUID(), randomUUID()], before = await treasuryBalance();
    await Promise.all([operate(manager, ids[0], 'fund', '600000.01'), operate(manager, ids[1], 'fund', '600000.02')]);
    assert.equal(await treasuryBalance() - before, 120000003n);
    console.log('PASS concurrency: printing above the former daily cap retains both issuances');
  }
  {
    await control.query("UPDATE phonix_private.v2_treasury_operations SET created_at=now()-interval '4 hours' WHERE actor_id=$1 AND kind='distribute'", [manager]);
    await control.query("INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES($1,$2,$3,'distribute',9999999.99,'Synthetic rolling-window baseline')", [manager, recipient, randomUUID()]);
    const ids = [randomUUID(), randomUUID()], before = await accountBalance(recipient);
    const results = await Promise.allSettled(ids.map(id => operate(manager, id, 'distribute', '0.01')));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    assert.match(results.find(result => result.status === 'rejected').reason.message, /Three-hour funding limit/);
    assert.equal(await accountBalance(recipient) - before, 1n);
    console.log('PASS concurrency: treasury distribution cannot exceed its rolling allowance');
  }

  async function waitForAdvisory(pid) {
    return waitForEvent(pid, 'advisory');
  }
  async function beginAdmin() {
    const client = await connect();
    await client.query('BEGIN; SET LOCAL ROLE authenticated;');
    await client.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [admin]);
    return client;
  }
  const artBase = 'https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/';
  const artProduct = (url) => JSON.stringify({ region: 'RCC', name: 'Concurrent artwork fixture', network: 'visa', price_crs: '5.00', cashback_percent: '2', discount_percent: '0', is_active: true, artwork_url: url });
  const saveArtSql = 'SELECT public.phonix_admin_product_save($1,$2,$3::jsonb,$4) AS result';
  {
    const name = `${randomUUID()}.png`, product = `race-${randomUUID().slice(0, 8)}`;
    await control.query("INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art',$1)", [name]);
    const attaching = await beginAdmin(), deleting = await beginAdmin();
    try {
      await attaching.query(saveArtSql, [randomUUID(), product, artProduct(artBase + name), 'Release-fixture-password']);
      const pid = (await deleting.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pending = deleting.query("DELETE FROM storage.objects WHERE bucket_id='phonix-card-art' AND name=$1 RETURNING name", [name]);
      await waitForAdvisory(pid);
      await attaching.query('COMMIT');
      const result = await pending;
      await deleting.query('COMMIT');
      assert.equal(result.rowCount, 0);
      assert.equal((await control.query("SELECT count(*)::int AS count FROM storage.objects WHERE bucket_id='phonix-card-art' AND name=$1", [name])).rows[0].count, 1);
      console.log('PASS concurrency: attaching artwork prevents its simultaneous deletion');
    } finally {
      await Promise.allSettled([attaching.query('ROLLBACK'), deleting.query('ROLLBACK')]);
      await Promise.allSettled([attaching.end(), deleting.end()]);
    }
  }
  {
    const name = `${randomUUID()}.png`, product = `race-${randomUUID().slice(0, 8)}`;
    await control.query("INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art',$1)", [name]);
    const deleting = await beginAdmin(), attaching = await beginAdmin();
    try {
      await deleting.query("DELETE FROM storage.objects WHERE bucket_id='phonix-card-art' AND name=$1", [name]);
      const pid = (await attaching.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pending = attaching.query(saveArtSql, [randomUUID(), product, artProduct(artBase + name), 'Release-fixture-password']).then(value => ({ value }), error => ({ error }));
      await waitForAdvisory(pid);
      await deleting.query('COMMIT');
      const result = await pending;
      assert.match(result.error?.message || '', /Upload card artwork/);
      await attaching.query('ROLLBACK');
      assert.equal((await control.query('SELECT count(*)::int AS count FROM phonix_private.v2_card_products WHERE id=$1', [product])).rows[0].count, 0);
      console.log('PASS concurrency: deleted artwork cannot be attached by a waiting product save');
    } finally {
      await Promise.allSettled([attaching.query('ROLLBACK'), deleting.query('ROLLBACK')]);
      await Promise.allSettled([attaching.end(), deleting.end()]);
    }
  }
}
