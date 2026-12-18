// Isolated PostgreSQL 17.12 only. No hosted URL or credentials are accepted.
// Covers durable resolution/cancellation, real row-lock races, full reversals,
// lending guardrails, authorization and repeatable migration installation.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const runtime = process.env.PHONIX_EMBEDDED_PG_ROOT;
if (!runtime) throw new Error('Set PHONIX_EMBEDDED_PG_ROOT to the isolated embedded-postgres@17.12.0-beta.19 runtime.');
const { default: EmbeddedPostgres } = await import(pathToFileURL(require.resolve('embedded-postgres', { paths: [runtime] })).href);
const migration = 'supabase/migrations/20261218181312_financial_recovery_reversals.sql';
const files = [
  'migration/tests/fixture-v2.sql',
  'supabase/migrations/20261216162033_feature_restoration.sql',
  'supabase/migrations/20261216162141_merchant_restoration.sql',
  'supabase/migrations/20261216162443_integrations_restoration.sql',
  'migration/16-community-economy-update.sql',
  'migration/tests/checkout-taxes-stock.sql',
  'migration/17-tax-destination-setup.sql',
  'migration/18-tax-routing-candidate.sql',
  'migration/19-guest-checkout-candidate.sql',
  'migration/20-stock-notifications-candidate.sql',
  'migration/tests/admin-release-fixture.sql',
  'supabase/migrations/20261217101443_admin_native_checkout_completion.sql',
  'migration/tests/msb-release-fixture.sql',
  'supabase/migrations/20261218173407_msb_regional_cards.sql',
  migration,
];
const server = createServer();
await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
const port = server.address().port;
await new Promise(done => server.close(done));
const directory = await mkdtemp(join(tmpdir(), 'phonix-financial-recovery-'));
const logs = [], clients = new Set();
const cluster = new EmbeddedPostgres({ databaseDir: join(directory, 'data'), user: 'postgres', password: randomBytes(24).toString('hex'),
  port, persistent: false, autoRehydrateSymlinks: true, postgresFlags: ['-h', '127.0.0.1', '-k', ''],
  onLog: value => { logs.push(String(value)); if (logs.length > 12) logs.shift(); }, onError: () => {} });
let control, phase = 'setup', passed = 0;
const admin = 'ca110000-0000-4000-8000-000000000001';
const tax = 'f9100000-0000-4000-8000-000000000003';
const check = name => { passed++; console.log('PASS financial:', name); };
async function connect() {
  const client = cluster.getPgClient('postgres', '127.0.0.1'); await client.connect(); clients.add(client);
  await client.query("SET statement_timeout='20s'; SET lock_timeout='10s'");
  return client;
}
async function signed(id) {
  const client = await connect();
  await client.query('BEGIN; SET LOCAL ROLE authenticated');
  await client.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]);
  return client;
}
async function rpc(id, sql, args = []) {
  const client = await signed(id);
  try { const value = (await client.query(sql, args)).rows[0]?.value; await client.query('COMMIT'); return value; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { await client.end(); clients.delete(client); }
}
const resolveRequest = (id, request, cancel = false) => rpc(id, 'SELECT public.phonix_operation_resolve($1,$2) AS value', [request, cancel]);
const balance = async id => (await control.query('SELECT balance::text FROM phonix_private.v2_accounts WHERE auth_user_id=$1', [id])).rows[0].balance;
const snapshot = async id => (await control.query('SELECT phonix_private.v2_credit_snapshot($1) AS value', [id])).rows[0].value;
async function user(name, funds = '10000') {
  const id = randomUUID();
  await control.query("INSERT INTO auth.users(id,email,aud,role,is_anonymous) VALUES($1,$2,'authenticated','authenticated',false)", [id, name + '@example.invalid']);
  await control.query("INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,created_at) VALUES($1,$2,'RCC',$3,now()-interval '100 days')", [id, name, funds]);
  return { id, name };
}
async function transfer(from, to, amount, request = randomUUID()) {
  const quote = await rpc(from.id, 'SELECT public.phonix_transfer_quote($1,$2) AS value', [to.name, amount]);
  const receipt = await rpc(from.id, 'SELECT public.phonix_transfer_confirm($1,$2) AS value', [request, quote.quote_id]);
  return { quote, receipt, request, actor: from.id };
}
async function waitForLock(pid) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    if ((await control.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [pid])).rows[0]?.wait_event_type === 'Lock') return;
    await pause(15);
  }
  throw new Error('Expected operation did not reach a PostgreSQL lock wait');
}
async function noMoney(request) {
  for (const table of ['v2_operations','v2_account_journal','v2_card_journal','v2_bank_journal','v2_treasury_operations']) {
    assert.equal((await control.query(`SELECT count(*)::int AS n FROM phonix_private.${table} WHERE request_id=$1`, [request])).rows[0].n, 0, table);
  }
}
async function install(file) {
  let sql = await readFile(resolve(project, file), 'utf8');
  sql = sql.replace(/^BEGIN;\s*$/m, '').replace(/^COMMIT;\s*$/m, '');
  await control.query(sql);
  if (file === 'migration/17-tax-destination-setup.sql') await control.query('INSERT INTO phonix_private.v2_tax_destination(id,owner_id) VALUES(1,$1)', [tax]);
}
try {
  await cluster.initialise(); await cluster.start(); control = await connect();
  assert.match((await control.query('SHOW server_version')).rows[0].server_version, /^17\.12(?:\D|$)/);
  await control.query("BEGIN; SET LOCAL statement_timeout='120s'");
  for (const file of files) { phase = file; await install(file); }
  await install(migration);
  await control.query('COMMIT');
  check('migration installs and repeats without resetting any stored operation');
  const a = await user('RecoveryAlpha'), b = await user('RecoveryBeta'), c = await user('RecoveryGamma');

  phase = 'request resolution';
  {
    const request = randomUUID();
    assert.equal((await resolveRequest(a.id, request)).status, 'unknown');
    const cancelled = await resolveRequest(a.id, request, true);
    assert.equal(cancelled.status, 'cancelled');
    assert.deepEqual(await resolveRequest(a.id, request, true), cancelled);
    await assert.rejects(rpc(a.id, 'SELECT public.phonix_bill_pay($1,\'phone\',\'Cancelled\',1,NULL) AS value', [request]), /safely cancelled/);
    await noMoney(request);
    assert.equal((await resolveRequest(b.id, request)).status, 'unknown');
    check('unreceived request cancellation is durable, account-scoped, and blocks late money effects');
  }
  {
    const request = randomUUID();
    const paid = await rpc(a.id, 'SELECT public.phonix_bill_pay($1,\'phone\',\'Lost response\',1,NULL) AS value', [request]);
    const recovered = await resolveRequest(a.id, request, true);
    assert.equal(recovered.status, 'committed'); assert.deepEqual(recovered.receipt, paid);
    assert.equal((await resolveRequest(b.id, request)).status, 'unknown');
    await control.query("UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id=$1", [a.id]);
    assert.deepEqual((await resolveRequest(a.id, request)).receipt, paid);
    await control.query("UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id=$1", [a.id]);
    check('lost committed response recovers exact original receipt, including after suspension');
  }
  {
    const q = await rpc(a.id, 'SELECT public.phonix_transfer_quote($1,1) AS value', [b.name]);
    await control.query("UPDATE phonix_private.v2_transfer_quotes SET expires_at=now()-interval '1 second' WHERE id=$1", [q.quote_id]);
    const request = randomUUID();
    await assert.rejects(rpc(a.id, 'SELECT public.phonix_transfer_confirm($1,$2) AS value', [request,q.quote_id]), /Quote expired/);
    assert.equal((await resolveRequest(a.id, request, true)).status, 'cancelled');
    await assert.rejects(rpc(a.id, 'SELECT public.phonix_transfer_confirm($1,$2) AS value', [request,q.quote_id]), /safely cancelled/);
    await noMoney(request);
    check('expired undelivered transfer resolves terminally without leaving an account blocked');
  }
  {
    const request = randomUUID(), waiting = await signed(a.id);
    await waiting.query("SELECT phonix_private.v2_operation_begin($1,'test','{}')", [request]).catch(async error => {
      // Private routines are deliberately unavailable even to authenticated users.
      assert.equal(error.code, '42501'); await waiting.query('ROLLBACK');
    });
    await waiting.end(); clients.delete(waiting);
    const holding = await signed(a.id);
    const receipt = (await holding.query('SELECT public.phonix_bill_pay($1,\'phone\',\'In flight\',1,NULL) AS value', [request])).rows[0].value;
    assert.equal((await resolveRequest(a.id, request, true)).status, 'processing');
    await holding.query('COMMIT'); await holding.end(); clients.delete(holding);
    assert.deepEqual((await resolveRequest(a.id, request, true)).receipt, receipt);
    check('in-flight request returns processing; cancellation cannot race a committed debit');
  }
  {
    const request = randomUUID(), before = await balance(a.id);
    const values = await Promise.all(Array.from({length:4}, () => rpc(a.id, 'SELECT public.phonix_bill_pay($1,\'phone\',\'Repeated\',1,NULL) AS value', [request])));
    values.forEach(value => assert.deepEqual(value, values[0]));
    assert.equal((await control.query('SELECT $1::numeric-balance AS delta FROM phonix_private.v2_accounts WHERE auth_user_id=$2', [before,a.id])).rows[0].delta, '1.00');
    check('four simultaneous retries make one debit and return one receipt');
  }
  {
    const request=randomUUID(), before=await balance(a.id);
    await resolveRequest(a.id,request,true);
    await control.query('BEGIN');
    await control.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[a.id]);
    await control.query("SELECT phonix_private.v2_record_event($1,'bill_payment','Synthetic legacy late writer')",[request]);
    await control.query('UPDATE phonix_private.v2_accounts SET balance=balance-1 WHERE auth_user_id=$1',[a.id]);
    await assert.rejects(control.query("INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result) VALUES($1,$2,'bill_payment','{}','{}')",[a.id,request]),/safely cancelled/);
    await control.query('ROLLBACK');
    assert.equal(await balance(a.id),before); await noMoney(request);
    check('the final receipt barrier rolls back a late legacy writer even if it bypassed operation_begin');
  }
  {
    const spender=await user('ParallelSpender','100'),receiver=await user('ParallelReceiver','0');
    const quote1=await rpc(spender.id,'SELECT public.phonix_transfer_quote($1,70) AS value',[receiver.name]);
    const quote2=await rpc(spender.id,'SELECT public.phonix_transfer_quote($1,70) AS value',[receiver.name]);
    const requests=[randomUUID(),randomUUID()];
    const outcomes=await Promise.allSettled([quote1,quote2].map((quote,index)=>rpc(spender.id,'SELECT public.phonix_transfer_confirm($1,$2) AS value',[requests[index],quote.quote_id])));
    assert.equal(outcomes.filter(value=>value.status==='fulfilled').length,1);
    assert.match(outcomes.find(value=>value.status==='rejected').reason.message,/Insufficient CRS/);
    assert.equal(await balance(spender.id),'30.00');
    const rejected=outcomes.findIndex(value=>value.status==='rejected'); await noMoney(requests[rejected]);
    const successful=requests[1-rejected];
    assert.equal((await control.query('SELECT sum(delta_crs)::text AS total FROM phonix_private.v2_account_journal WHERE request_id=$1',[successful])).rows[0].total,'0.00');
    check('distinct concurrent transfers cannot overdraw one wallet and the successful monetary legs conserve CRS');
  }
  phase = 'post-lock suspension';
  {
    const actor = await user('SuspensionRaces'), peer = await user('SuspensionPeer');
    const card = randomUUID(), card2 = randomUUID(), bank = randomUUID(), loan = randomUUID(), stock = randomUUID();
    await control.query("INSERT INTO phonix_private.v2_cards(card_id,owner_id,balance_crs,active,type,nickname,cardholder_name) VALUES($1,$2,1000,true,'debit_visa','First','RACE'),($3,$2,100,true,'debit_visa','Second','RACE')", [card,actor.id,card2]);
    await control.query("INSERT INTO phonix_private.v2_banks(id,owner_id,bank_name,account_type,balance_crs) VALUES($1,$2,'Race Bank','checking',1000)", [bank,actor.id]);
    await control.query("INSERT INTO phonix_private.v2_loans(id,owner_id,amount_crs,credit_score_at_issue,status,term_months) VALUES($1,$2,100,50,'active',12)", [loan,actor.id]);
    await control.query("INSERT INTO phonix_private.v2_stock_catalog(stock_id,ticker,company_name,price_crs,active) VALUES($1,'RAC','Race Shares',1,true)", [stock]);
    const q = await rpc(actor.id, 'SELECT public.phonix_transfer_quote($1,1) AS value', [peer.name]);
    const cases = [
      ['transfer', 'SELECT public.phonix_transfer_confirm($1,$2) AS value', [q.quote_id]],
      ['card funding', 'SELECT public.phonix_card_funds($1,$2,\'deposit\',1) AS value', [card]],
      ['card movement', 'SELECT public.phonix_card_move($1,$2,$3,1) AS value', [card,card2]],
      ['bank funding', 'SELECT public.phonix_bank_funds($1,$2,\'deposit\',1) AS value', [bank]],
      ['bill', 'SELECT public.phonix_bill_pay($1,\'phone\',\'Race\',1,NULL) AS value', []],
      ['loan repayment', 'SELECT public.phonix_loan_repay($1,$2,1) AS value', [loan]],
      ['stock trade', 'SELECT public.phonix_stock_trade($1,$2,\'buy\',1,1) AS value', [stock]],
    ];
    for (const [label,sql,args] of cases) {
      const request = randomUUID(), changing = await connect(), spending = await signed(actor.id), before = await balance(actor.id);
      await changing.query('BEGIN');
      await changing.query("UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id=$1", [actor.id]);
      const pid = (await spending.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const pending = spending.query(sql, [request,...args]).then(value => ({value}),error => ({error}));
      await waitForLock(pid);
      assert.equal((await resolveRequest(actor.id,request,true)).status, 'processing');
      await changing.query('COMMIT');
      const outcome = await pending; assert.match(outcome.error?.message ?? '', /suspended/, label);
      await spending.query('ROLLBACK'); await noMoney(request); assert.equal(await balance(actor.id), before);
      await control.query("UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id=$1", [actor.id]);
      await changing.end(); await spending.end(); clients.delete(changing); clients.delete(spending);
      check(label + ' queued behind suspension rejects without a partial ledger or debit');
    }
    const request = randomUUID();
    await resolveRequest(actor.id,request,true);
    await assert.rejects(rpc(actor.id,'SELECT public.phonix_stock_trade($1,$2,\'buy\',1,1) AS value',[request,stock]),/safely cancelled/);
    await noMoney(request);
    check('legacy stock settlement honors the same cancellation identity');
  }
  phase = 'reversals';
  const reversalSender = await user('ReversalSender'), reversalRecipient = await user('ReversalRecipient');
  {
    const before = await Promise.all([balance(reversalSender.id),balance(reversalRecipient.id),balance(tax)]);
    const sent = await transfer(reversalSender,reversalRecipient,'100');
    assert.equal((await snapshot(reversalRecipient.id)).volume_30d_crs,'100.00');
    const review = await rpc(admin,'SELECT public.phonix_admin_transfer_review($1) AS value',[sent.request]);
    assert.equal(review.can_reverse,true); assert.equal(review.total_crs,'100.00'); assert.equal(review.legs.length,3);
    assert.deepEqual(await rpc(admin,'SELECT public.phonix_admin_transfer_review($1) AS value',[review.public_reference]), review);
    await assert.rejects(rpc(reversalSender.id,'SELECT public.phonix_admin_transfer_review($1) AS value',[sent.request]),/Administrator/);
    const request = randomUUID();
    const sql = 'SELECT public.phonix_admin_transfer_reverse($1,$2,$3,$4,$5) AS value';
    await assert.rejects(rpc(admin,sql,[request,sent.actor,sent.request,'Wrong expected debit','99']),/exact original sender debit/);
    await noMoney(request);
    const reversed = await rpc(admin,sql,[request,sent.actor,sent.request,'Verified full refund','100']);
    assert.deepEqual(await Promise.all([balance(reversalSender.id),balance(reversalRecipient.id),balance(tax)]),before);
    assert.deepEqual(await rpc(admin,sql,[request,sent.actor,sent.request,'Verified full refund','100']),reversed);
    await assert.rejects(rpc(admin,sql,[randomUUID(),sent.actor,sent.request,'Duplicate refund','100']),/already fully reversed/);
    assert.equal((await snapshot(reversalRecipient.id)).volume_30d_crs,'0');
    assert.equal((await snapshot(reversalRecipient.id)).eligible_loan_crs,'0.00');
    const after = await rpc(admin,'SELECT public.phonix_admin_transfer_review($1) AS value',[sent.request]);
    assert.equal(after.reversed,true); assert.equal(after.can_reverse,false); assert.equal(after.reversal_request,request);
    assert.deepEqual((await resolveRequest(admin,request)).receipt,reversed);
    const journal = (await control.query('SELECT sum(delta_crs)::text AS delta,count(*)::int AS n FROM phonix_private.v2_account_journal WHERE request_id=$1',[request])).rows[0];
    assert.equal(journal.delta,'0.00'); assert.equal(journal.n,3);
    check('full reversal restores every original leg once and links receipts without erasing history');
    check('reversed principal cannot continue supporting loan eligibility');
  }
  {
    const sent = await transfer(reversalSender,reversalRecipient,'10'), ids=[randomUUID(),randomUUID()];
    const outcomes = await Promise.allSettled(ids.map(id=>rpc(admin,'SELECT public.phonix_admin_transfer_reverse($1,$2,$3,\'Concurrent refund\',10) AS value',[id,sent.actor,sent.request])));
    assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
    assert.match(outcomes.find(r=>r.status==='rejected').reason.message,/already fully reversed/);
    check('two distinct simultaneous reversal requests compensate only once');
  }
  {
    const sent = await transfer(reversalSender,reversalRecipient,'100');
    await control.query('UPDATE phonix_private.v2_accounts SET balance=0 WHERE auth_user_id=$1',[reversalRecipient.id]);
    const before = await Promise.all([balance(reversalSender.id),balance(reversalRecipient.id),balance(tax)]);
    const review = await rpc(admin,'SELECT public.phonix_admin_transfer_review($1) AS value',[sent.request]);
    assert.equal(review.can_reverse,false);
    const request=randomUUID();
    await assert.rejects(rpc(admin,'SELECT public.phonix_admin_transfer_reverse($1,$2,$3,\'Insufficient refund\',100) AS value',[request,sent.actor,sent.request]),/enough funds/);
    await noMoney(request); assert.deepEqual(await Promise.all([balance(reversalSender.id),balance(reversalRecipient.id),balance(tax)]),before);
    check('insufficient recipient balance blocks all reversal legs atomically');
  }
  {
    // Execute the archived pre-tax-account function only in this disposable
    // database to verify reversals of actual legacy treasury settlement.
    const beforeDefinition=(await control.query("SELECT pg_get_functiondef('public.phonix_transfer_confirm(uuid,uuid)'::regprocedure) AS definition")).rows[0].definition;
    const archived=await readFile(resolve(project,'supabase/migrations/20261216162033_feature_restoration.sql'),'utf8');
    const legacy=archived.match(/CREATE OR REPLACE FUNCTION public\.phonix_transfer_confirm\(p_request uuid,p_quote uuid\)[\s\S]*?END \$\$;/)?.[0];
    assert(legacy);
    const sender=await user('LegacyReversalSender'),recipient=await user('LegacyReversalRecipient');
    const before=[await balance(sender.id),await balance(recipient.id),(await control.query('SELECT available_crs::text AS value FROM phonix_private.v2_treasury WHERE id=1')).rows[0].value];
    let sent;
    try { await control.query(legacy); sent=await transfer(sender,recipient,'100'); }
    finally { await control.query(beforeDefinition); }
    const review=await rpc(admin,'SELECT public.phonix_admin_transfer_review($1) AS value',[sent.request]);
    assert(review.legs.some(leg=>leg.source==='treasury')); assert.equal(review.can_reverse,true);
    await rpc(admin,'SELECT public.phonix_admin_transfer_reverse($1,$2,$3,\'Legacy treasury refund\',100) AS value',[randomUUID(),sent.actor,sent.request]);
    assert.deepEqual([await balance(sender.id),await balance(recipient.id),(await control.query('SELECT available_crs::text AS value FROM phonix_private.v2_treasury WHERE id=1')).rows[0].value],before);
    check('legacy transfers reverse the original treasury leg without charging the current tax account');
  }
  phase = 'lending';
  {
    const ring = await Promise.all(['RingOne','RingTwo','RingThree','RingFour'].map(name=>user(name)));
    await transfer(ring[0],ring[1],'100'); await transfer(ring[1],ring[0],'100');
    assert.equal((await snapshot(ring[0].id)).volume_30d_crs,'0');
    assert.equal((await snapshot(ring[1].id)).volume_30d_crs,'0');
    for (let i=0;i<3;i++) await transfer(ring[i],ring[(i+1)%3],'100');
    for (let i=0;i<3;i++) assert.equal((await snapshot(ring[i].id)).volume_30d_crs,'0');
    for (let i=0;i<4;i++) await transfer(ring[i],ring[(i+1)%4],'100');
    for (const member of ring) assert.equal((await snapshot(member.id)).eligible_loan_crs,'0.00');
    check('two-, three- and four-account transfer cycles add zero qualifying loan volume');
  }
  {
    const receiver=await user('IndependentIncome'), source1=await user('IncomeSourceOne'), source2=await user('IncomeSourceTwo');
    await transfer(source1,receiver,'100'); await transfer(source2,receiver,'50');
    const result=await snapshot(receiver.id);
    assert.equal(result.volume_30d_crs,'150.00'); assert.equal(result.eligible_loan_crs,'450.00');
    assert.equal(result.contributing_peers,2); assert.equal(result.largest_peer_share_percent,'66.67');
    await control.query("INSERT INTO phonix_private.v2_loans(owner_id,amount_crs,repaid_crs,credit_score_at_issue,status,term_months) VALUES($1,50,0,50,'active',12)",[receiver.id]);
    await control.query('UPDATE phonix_private.v2_accounts SET credit_score_override=99 WHERE auth_user_id=$1',[receiver.id]);
    const overridden=await snapshot(receiver.id);
    assert.equal(overridden.credit_score,99); assert.equal(overridden.max_loan_crs,'500000000.00'); assert.equal(overridden.eligible_loan_crs,'400.00');
    await control.query('UPDATE phonix_private.v2_accounts SET credit_score_override=1 WHERE auth_user_id=$1',[receiver.id]);
    assert.equal((await snapshot(receiver.id)).eligible_loan_crs,'0.00');
    check('legitimate receipts, debt deduction, visible concentration and 1–99 overrides preserve the 500M cap');
  }
  {
    const one=await user('OneReceipt'), split=await user('SplitReceipts'), source=await user('RepeatSource');
    await transfer(source,one,'10');
    for(let i=0;i<10;i++) await transfer(source,split,'1');
    const first=await snapshot(one.id),second=await snapshot(split.id);
    assert.equal(first.credit_score,second.credit_score); assert.equal(first.volume_30d_crs,second.volume_30d_crs);
    check('splitting identical daily counterparty volume does not inflate the credit score');
  }
  phase = 'historical metadata backfill';
  {
    const sender=await user('HistoricalAdbFixture','2000000000'),recipient=await user('HistoricalSamadFixture','0');
    await control.query("UPDATE phonix_private.v2_accounts SET region='ADB' WHERE auth_user_id=$1",[sender.id]);
    await control.query("UPDATE phonix_private.v2_accounts SET region='MLC' WHERE auth_user_id=$1",[recipient.id]);
    await control.query("INSERT INTO phonix_private.v2_tariffs(from_region,to_region,rate) VALUES('MLC','ADB',10) ON CONFLICT(from_region,to_region) DO UPDATE SET rate=10");
    const original='55f4d07a-217d-4235-a0cf-07fc70fc71d8', reversal='a6b35d94-3980-529f-2438-ba517b2573fb';
    const sent=await transfer(sender,recipient,'100000000',original);
    assert.equal(sent.receipt.total_crs,'1100000000.00');
    const legs=(await control.query('SELECT owner_id,delta_crs::text FROM phonix_private.v2_account_journal WHERE request_id=$1',[original])).rows;
    await control.query('BEGIN');
    await control.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[admin]);
    for(const leg of legs){
      await control.query("SELECT phonix_private.v2_record_event($1,'transfer_reversal','Previously completed reversal fixture')",[reversal]);
      await control.query('UPDATE phonix_private.v2_accounts SET balance=balance-$1::numeric WHERE auth_user_id=$2',[leg.delta_crs,leg.owner_id]);
    }
    await control.query("INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES($1,$2,$3,'transfer_fees',-1003350000,'Previously reversed fees fixture')",[admin,sender.id,reversal]);
    await control.query('COMMIT');
    const balances=[await balance(sender.id),await balance(recipient.id),await balance(tax)];
    assert.equal((await snapshot(recipient.id)).volume_30d_crs,'100000000.00');
    await control.query('BEGIN'); await install(migration); await install(migration); await control.query('COMMIT');
    assert.deepEqual([await balance(sender.id),await balance(recipient.id),await balance(tax)],balances);
    assert.equal((await snapshot(recipient.id)).volume_30d_crs,'0');
    const link=(await control.query('SELECT legacy_link,reversal_request_id FROM phonix_private.v2_transfer_reversals WHERE original_request_id=$1',[original])).rows[0];
    assert.equal(link.legacy_link,true); assert.equal(link.reversal_request_id,reversal);
    assert.equal((await rpc(admin,'SELECT public.phonix_admin_transfer_review($1) AS value',[original])).reversed,true);
    check('known ADB reversal backfill verifies original legs, changes metadata only, and cannot repeat money');
  }
  phase = 'permissions and reporting';
  {
    const tables=(await control.query("SELECT c.relname,c.relrowsecurity,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS client_access FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='phonix_private' AND c.relname IN ('v2_operation_cancellations','v2_transfer_reversals')")).rows;
    assert.equal(tables.length,2); for(const table of tables){assert.equal(table.relrowsecurity,true);assert.equal(table.client_access,false);}
    const permissions=(await control.query("SELECT has_function_privilege('anon','public.phonix_operation_resolve(uuid,boolean)','EXECUTE') AS anon_recovery,has_function_privilege('authenticated','phonix_private.v2_transfer_reversal_review(uuid,uuid)','EXECUTE') AS private_review")).rows[0];
    assert.equal(permissions.anon_recovery,false); assert.equal(permissions.private_review,false);
    const economy=await rpc(admin,'SELECT public.phonix_crs_economy() AS value');
    for(const day of economy.history) assert.equal((await control.query('SELECT $1::numeric+$2::numeric=$3::numeric AS valid',[day.transferred_crs,day.reversed_transferred_crs,day.gross_transferred_crs])).rows[0].valid,true);
    check('private data stays inaccessible and economy net plus reversals equals gross flow');
    const readiness=(await control.query(await readFile(resolve(project,'migration/financial-recovery-check.sql'),'utf8'))).rows;
    assert.equal(readiness.length,10);
    for(const item of readiness) assert.equal(item.ready,true,item.check_name);
    check('all ten deployment readiness checks pass');
  }
  console.log(`PASS: ${passed} financial recovery groups on PostgreSQL 17.12; no hosted connection used.`);
} catch(error) {
  console.error('FAIL financial phase:',phase,JSON.stringify({message:error?.message,code:error?.code,where:error?.where,detail:error?.detail,stack:error?.stack}));
  if(control) await control.query('ROLLBACK').catch(()=>{});
  process.exitCode=1;
} finally {
  await Promise.allSettled([...clients].map(client=>client.end()));
  if(cluster.process?.exitCode!=null) cluster.process=undefined;
  await cluster.stop(); await rm(directory,{recursive:true,force:true});
}
