// Called only with the runner's disposable PostgreSQL 17.12 cluster.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

const buyer = 'ca660000-0000-4000-8000-000000000014';
const trader = 'ca660000-0000-4000-8000-000000000015';
const stock = 'ca660000-0000-4000-8000-000000000201';
const purchaseSql = 'SELECT public.phonix_card_purchase($1,$2,NULL,$3,$4) AS result';
const purchaseArgs = (id, product = 'msb-business', price = '5000') => [id, product, 'MSB-fixture-password', price];

export async function runMsbConcurrency({ control, connect }) {
  async function authenticated(actor) {
    const client = await connect();
    await client.query('BEGIN; SET LOCAL ROLE authenticated');
    await client.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [actor]);
    return client;
  }
  async function purchase(actor, id, product, price) {
    const client = await authenticated(actor);
    try {
      const result = (await client.query(purchaseSql, purchaseArgs(id, product, price))).rows[0].result;
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { await client.end(); }
  }
  async function waitForRowLock(pid) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const row = (await control.query('SELECT wait_event FROM pg_stat_activity WHERE pid=$1', [pid])).rows[0];
      if (row?.wait_event === 'transactionid') return;
      await pause(20);
    }
    throw new Error('MSB purchase did not wait for the expected row lock');
  }
  const balance = async actor => (await control.query('SELECT balance::text FROM phonix_private.v2_accounts WHERE auth_user_id=$1', [actor])).rows[0].balance;
  const taxBalance = async () => (await control.query('SELECT a.balance::text FROM phonix_private.v2_accounts a JOIN phonix_private.v2_tax_destination t ON t.owner_id=a.auth_user_id WHERE t.id=1')).rows[0].balance;
  async function assertNoPurchase(id) {
    for (const table of ['v2_operations', 'v2_treasury_operations', 'v2_account_journal']) {
      assert.equal((await control.query(`SELECT count(*)::int AS n FROM phonix_private.${table} WHERE request_id=$1`, [id])).rows[0].n, 0, table);
    }
  }
  await control.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false); SELECT set_config('phonix.operation_id','',false)");

  {
    await control.query('UPDATE phonix_private.v2_accounts SET balance=5000000 WHERE auth_user_id=$1', [buyer]);
    const id = randomUUID();
    const results = await Promise.all(Array.from({ length: 4 }, () => purchase(buyer, id)));
    results.forEach(result => assert.deepEqual(result, results[0]));
    assert.equal(await balance(buyer), '4995000.00');
    assert.equal((await control.query('SELECT count(*)::int AS n FROM phonix_private.v2_cards WHERE owner_id=$1', [buyer])).rows[0].n, 1);
    for (const table of ['v2_operations', 'v2_treasury_operations']) {
      assert.equal((await control.query(`SELECT count(*)::int AS n FROM phonix_private.${table} WHERE request_id=$1`, [id])).rows[0].n, 1);
    }
    console.log('PASS MSB concurrency: four retries issue one card and deduct 5000 CRS once');
  }
  {
    await control.query('UPDATE phonix_private.v2_accounts SET balance=5000000 WHERE auth_user_id=$1', [buyer]);
    const ids = [randomUUID(), randomUUID()];
    const results = await Promise.allSettled(ids.map(id => purchase(buyer, id)));
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
    const failure = results.findIndex(result => result.status === 'rejected');
    assert.match(results[failure].reason.message, /at least 5000000.00/);
    assert.equal(await balance(buyer), '4995000.00');
    await assertNoPurchase(ids[failure]);
    console.log('PASS MSB concurrency: two purchases at the minimum allow only the first');
  }

  {
    // Complete an actual stock trade while another connection waits to buy a card.
    await control.query('UPDATE phonix_private.v2_accounts SET balance=5000000 WHERE auth_user_id=$1', [trader]);
    await control.query("INSERT INTO phonix_private.v2_stock_catalog(stock_id,ticker,company_name,price_crs,active) VALUES($1,'MSBT','MSB concurrency fixture',10,true)", [stock]);
    const spending = await authenticated(trader), buying = await authenticated(trader), id = randomUUID();
    try {
      await spending.query('SELECT public.phonix_stock_trade($1,$2,$3,$4,$5)', [randomUUID(), stock, 'buy', 1, '10']);
      const pid = (await buying.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pending = buying.query(purchaseSql, purchaseArgs(id)).then(value => ({ value }), error => ({ error }));
      await waitForRowLock(pid);
      await spending.query('COMMIT');
      const result = await pending;
      assert.match(result.error?.message ?? '', /at least 5000000.00/);
      await buying.query('ROLLBACK');
      assert.equal(await balance(trader), '4999990.00');
      assert.equal((await control.query('SELECT shares FROM phonix_private.v2_stock_holdings WHERE owner_id=$1 AND stock_id=$2', [trader, stock])).rows[0].shares, 1);
      assert.equal((await control.query('SELECT count(*)::int AS n FROM phonix_private.v2_cards WHERE owner_id=$1', [trader])).rows[0].n, 0);
      await assertNoPurchase(id);
      console.log('PASS MSB concurrency: stock spending while waiting invalidates the purchase threshold');
    } finally {
      await Promise.allSettled([spending.query('ROLLBACK'), buying.query('ROLLBACK')]);
      await Promise.allSettled([spending.end(), buying.end()]);
    }
  }

  async function changedWhileWaiting({ label, mutate, expected, product = 'msb-business', price = '5000' }) {
    await control.query("UPDATE phonix_private.v2_accounts SET balance=5000000,region='MLC',status='active' WHERE auth_user_id=$1", [trader]);
    const changing = await connect(), buying = await authenticated(trader), id = randomUUID();
    const taxBefore = await taxBalance();
    try {
      await changing.query('BEGIN');
      await mutate(changing);
      const pid = (await buying.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pending = buying.query(purchaseSql, purchaseArgs(id, product, price)).then(value => ({ value }), error => ({ error }));
      await waitForRowLock(pid);
      await changing.query('COMMIT');
      const result = await pending;
      assert.match(result.error?.message ?? '', expected);
      await buying.query('ROLLBACK');
      assert.equal(await balance(trader), '5000000.00');
      assert.equal(await taxBalance(), taxBefore);
      assert.equal((await control.query('SELECT count(*)::int AS n FROM phonix_private.v2_cards WHERE owner_id=$1', [trader])).rows[0].n, 0);
      await assertNoPurchase(id);
      console.log('PASS MSB concurrency:', label);
    } finally {
      await Promise.allSettled([changing.query('ROLLBACK'), buying.query('ROLLBACK')]);
      await Promise.allSettled([changing.end(), buying.end()]);
    }
  }
  await changedWhileWaiting({
    label: 'account region changed while waiting is rechecked with zero purchase side effects',
    mutate: client => client.query("UPDATE phonix_private.v2_accounts SET region='ADB' WHERE auth_user_id=$1", [trader]),
    expected: /accounts in MLC, IQ, CC only/,
  });
  await changedWhileWaiting({
    label: 'account suspension while waiting is rechecked with zero purchase side effects',
    mutate: client => client.query("UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id=$1", [trader]),
    expected: /suspended/,
  });
  await changedWhileWaiting({
    label: 'product price changed while waiting requires a fresh reviewed price',
    mutate: client => client.query("UPDATE phonix_private.v2_card_products SET price_crs=5001 WHERE id='msb-business'"),
    expected: /price changed/,
  });
  await control.query("UPDATE phonix_private.v2_card_products SET price_crs=5000 WHERE id='msb-business'");
  await changedWhileWaiting({
    label: 'product buyer restrictions changed while waiting are enforced',
    mutate: client => client.query("UPDATE phonix_private.v2_card_products SET allowed_regions=ARRAY['IQ'] WHERE id='msb-business'"),
    expected: /accounts in IQ only/,
  });
  await control.query("UPDATE phonix_private.v2_card_products SET allowed_regions=ARRAY['MLC','IQ','CC'] WHERE id='msb-business'");
}
