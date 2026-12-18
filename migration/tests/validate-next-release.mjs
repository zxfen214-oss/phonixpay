// Complete next-release SQL gate. It accepts no hosted database connection.
// Legacy assertions run before policy changes; all databases are disposable.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';

if (!process.argv.includes('--skip-financial')) {
  await import('./validate-financial-recovery.mjs');
  if (process.exitCode) throw new Error('Financial recovery gate failed; next-release tests did not run.');
}
const project=resolve(dirname(fileURLToPath(import.meta.url)),'../..'), require=createRequire(import.meta.url);
const runtime=process.env.PHONIX_EMBEDDED_PG_ROOT;
if(!runtime) throw new Error('Set PHONIX_EMBEDDED_PG_ROOT to embedded-postgres@17.12.0-beta.19.');
const {default:EmbeddedPostgres}=await import(pathToFileURL(require.resolve('embedded-postgres',{paths:[runtime]})).href);
const financial='supabase/migrations/20261218181312_financial_recovery_reversals.sql';
const nextMigration='supabase/migrations/20261218181537_platinum_benefits_history.sql';
const files=[
 'migration/tests/fixture-v2.sql','supabase/migrations/20261216162033_feature_restoration.sql',
 'supabase/migrations/20261216162141_merchant_restoration.sql','supabase/migrations/20261216162443_integrations_restoration.sql',
 'migration/tests/merchant-restoration.sql','migration/tests/integrations-restoration.sql','migration/tests/merchant-legacy-restoration.sql',
 'migration/tests/core-wallet-restoration.sql','migration/tests/admin-restoration.sql','migration/tests/loans-bills-transfers.sql',
 'migration/16-community-economy-update.sql','migration/tests/checkout-taxes-stock.sql','migration/17-tax-destination-setup.sql',
 'migration/18-tax-routing-candidate.sql','migration/19-guest-checkout-candidate.sql','migration/20-stock-notifications-candidate.sql',
 'migration/tests/admin-release-fixture.sql','migration/tests/native-checkout-fixture.sql',
 'supabase/migrations/20261217101443_admin_native_checkout_completion.sql',
 'migration/tests/checkout-taxes-stock-assertions.sql','migration/tests/admin-release-tests.sql','migration/tests/native-checkout-tests.sql',
 'migration/tests/msb-release-fixture.sql','supabase/migrations/20261218173407_msb_regional_cards.sql','migration/tests/msb-release-tests.sql',
];
const socket=createServer(); await new Promise((done,fail)=>{socket.once('error',fail);socket.listen(0,'127.0.0.1',done);});
const port=socket.address().port;await new Promise(done=>socket.close(done));
const directory=await mkdtemp(join(tmpdir(),'phonix-next-release-'));
const cluster=new EmbeddedPostgres({databaseDir:join(directory,'data'),user:'postgres',password:randomBytes(24).toString('hex'),port,
 persistent:false,autoRehydrateSymlinks:true,postgresFlags:['-h','127.0.0.1','-k',''],onLog:()=>{},onError:()=>{}});
const clients=new Set();let control,phase='setup',passed=0;
const admin='ca110000-0000-4000-8000-000000000001';
const check=name=>{passed++;console.log('PASS next release:',name);};
const cents=value=>{const [whole,decimal='']=String(value).split('.');return BigInt(whole)*100n+BigInt(decimal.padEnd(2,'0'));};
async function connect(){const c=cluster.getPgClient('postgres','127.0.0.1');await c.connect();clients.add(c);await c.query("SET statement_timeout='30s'; SET lock_timeout='10s'");return c;}
async function rpc(actor,sql,args=[],role='authenticated'){
 const c=await connect();
 try{await c.query('BEGIN');await c.query(role==='anon'?'SET LOCAL ROLE anon':'SET LOCAL ROLE authenticated');
  await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[actor||'']);
  const result=(await c.query(sql,args)).rows[0]?.value;await c.query('COMMIT');return result;
 }catch(error){await c.query('ROLLBACK');throw error;}finally{await c.end();clients.delete(c);}
}
async function install(file){let sql=await readFile(resolve(project,file),'utf8');sql=sql.replace(/^BEGIN;\s*$/m,'').replace(/^COMMIT;\s*$/m,'');await control.query(sql);}
async function user(name,funds='10000',type='checking'){
 const id=randomUUID();await control.query("INSERT INTO auth.users(id,email,aud,role,is_anonymous) VALUES($1,$2,'authenticated','authenticated',false)",[id,name+'@example.invalid']);
 await control.query("INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,account_type,created_at) VALUES($1,$2,'MLC',$3,$4,now()-interval '100 days')",[id,name,funds,type]);return{id,name};
}
const balance=async id=>(await control.query('SELECT balance::text AS value FROM phonix_private.v2_accounts WHERE auth_user_id=$1',[id])).rows[0].value;
const cardRow=async id=>(await control.query('SELECT to_jsonb(c) AS value FROM phonix_private.v2_cards c WHERE card_id=$1',[id])).rows[0].value;
async function card(owner,product='msb-platinum',funds='1000',number='4000000000040000',cvv='517'){
 const id=randomUUID();await control.query("INSERT INTO phonix_private.v2_cards(card_id,owner_id,balance_crs,product_id,type,nickname,card_number,cvv,expiry_month,expiry_year,cardholder_name) VALUES($1,$2,$3,$4,'debit_visa','Next release fixture',$5,$6,'12','99','NEXT RELEASE HOLDER')",[id,owner.id,funds,product,number,cvv]);return{id,number,cvv,owner};
}
async function checkout(owner,price='100'){
 const id=randomUUID(),code='NX'+randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
 await control.query("INSERT INTO phonix_private.v2_checkouts(id,owner_id,checkout_code,product_name,store_name,price,category,payment_methods) VALUES($1,$2,$3,'Next product','Next fixture store',$4,'Digital Products','{\"wallet\":{\"enabled\":true},\"cards\":{\"enabled\":true}}')",[id,owner.id,code,price]);return{id,code,owner};
}
const savedSql='SELECT public.phonix_checkout_pay($1,$2,$3,$4,$5::jsonb) AS value';
const nativeSql='SELECT public.phonix_native_checkout_pay($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) AS value';
const details=JSON.stringify({contact:'next-release@example.invalid'});
const saved=(c,shop,id=randomUUID(),amount='100')=>rpc(c.owner.id,savedSql,[id,shop.code,c.id,amount,details]);
const native=(c,shop,id=randomUUID(),amount='100',security=c.cvv)=>rpc('',nativeSql,[id,c.number,'12','99',security,'NEXT RELEASE HOLDER',shop.code,amount,details],'anon');
async function noCharge(request){
 for(const table of ['v2_account_journal','v2_card_journal','v2_checkout_payments','v2_treasury_operations'])
  assert.equal((await control.query(`SELECT count(*)::int AS n FROM phonix_private.${table} WHERE request_id=$1`,[request])).rows[0].n,0,table);
}
async function issuance(request){return(await control.query("SELECT amount_crs::text FROM phonix_private.v2_treasury_operations WHERE request_id=$1 AND kind='card_benefit_issuance'",[request])).rows;}
const history=(owner,{query='',kind='all',from=null,to=null,cursor=null,limit=50}={})=>rpc(owner.id,'SELECT public.phonix_activity_page($1,$2,$3,$4,$5::jsonb,$6) AS value',[query,kind,from,to,cursor?JSON.stringify(cursor):null,limit]);

try{
 await cluster.initialise();await cluster.start();control=await connect();
 assert.match((await control.query('SHOW server_version')).rows[0].server_version,/^17\.12(?:\D|$)/);
 await control.query("BEGIN; SET LOCAL statement_timeout='120s'");
 for(const file of files){phase=file;
  if(file==='migration/tests/merchant-restoration.sql')await control.query('SAVEPOINT historical_regressions');
  await install(file);
  if(file==='migration/17-tax-destination-setup.sql')await control.query("INSERT INTO phonix_private.v2_tax_destination(id,owner_id) VALUES(1,'f9100000-0000-4000-8000-000000000003')");
  if(file.endsWith('loans-bills-transfers.sql'))await control.query('ROLLBACK TO SAVEPOINT historical_regressions; RELEASE SAVEPOINT historical_regressions');
  console.log('PASS baseline:',file);
 }
 console.log('PASS baseline:',(await control.query('SELECT count(*)::int AS n FROM release_checks')).rows[0].n,'administrator assertions;',
  (await control.query('SELECT count(*)::int AS n FROM msb_checks')).rows[0].n,'MSB assertions');
 await control.query('RESET ROLE; COMMIT');
 const adapter={query:(...args)=>control.query(...args),exec:sql=>control.query(sql)};
 const {runConcurrency}=await import('./admin-native-concurrency.mjs');await runConcurrency({control:adapter,connect});
 const {runMsbConcurrency}=await import('./msb-concurrency.mjs');await runMsbConcurrency({control:adapter,connect});
 check('legacy administrator, native, MSB and real concurrency suites pass before new policy changes');

 phase='fresh and already-live migrations';
 const oldAtomic=(await control.query("SELECT pg_get_functiondef('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure) AS value")).rows[0].value;
 const oldAdmin=(await control.query("SELECT pg_get_functiondef('public.phonix_admin_product_save(uuid,text,jsonb,text)'::regprocedure) AS value")).rows[0].value;
 const legacyReceipt=(await control.query("SELECT result FROM phonix_private.v2_operations WHERE request_id='f9200000-0000-4000-8000-000000000401'")).rows[0].result;
 const untouchedProducts=(await control.query("SELECT id,to_jsonb(p) AS value FROM phonix_private.v2_card_products p WHERE id NOT IN ('msb-platinum','msb-business') ORDER BY id")).rows;
 await control.query('BEGIN; SAVEPOINT msb_baseline');await install(financial);await install(nextMigration);
 const freshProduct=(await control.query("SELECT cashback_percent::text,discount_percent::text FROM phonix_private.v2_card_products WHERE id='msb-platinum'")).rows[0];
 assert.equal(Number(freshProduct.cashback_percent),35);assert.equal(Number(freshProduct.discount_percent),50);
 const freshOwner=await user('FreshPlatinumOwner'),freshMerchant=await user('FreshPlatinumMerchant','0','business'),freshCard=await card(freshOwner),freshShop=await checkout(freshMerchant);
 await control.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[freshOwner.id]);
 const freshRequest=randomUUID();
 const freshPaid=(await control.query(savedSql,[freshRequest,freshShop.code,freshCard.id,'100',details])).rows[0].value;
 assert.equal(freshPaid.merchant_crs,'100.00');assert.equal(freshPaid.net_debit_crs,'32.50');assert.equal((await issuance(freshRequest))[0].amount_crs,'67.50');
 await control.query('ROLLBACK TO SAVEPOINT msb_baseline');
 check('fresh MSB release upgrades to Platinum full-price merchant settlement');

 // Reproduce the exact previously applied live logic without requiring access
 // to a hosted database or external snapshot file. Then install over that state.
 await control.query("ALTER TABLE phonix_private.v2_card_products DROP CONSTRAINT v2_card_products_cashback_percent_check; ALTER TABLE phonix_private.v2_card_products ADD CONSTRAINT v2_card_products_cashback_percent_check CHECK(cashback_percent>=0 AND cashback_percent<=CASE WHEN id='msb-platinum' THEN 35 ELSE 25 END)");
 await control.query(oldAdmin.replace('cashback NOT BETWEEN 0 AND 25',"cashback NOT BETWEEN 0 AND (CASE WHEN p_product = 'msb-platinum' THEN 35 ELSE 25 END)"));
 const liveAtomic=oldAtomic.replace('credit := discounted - cashback;',"credit := discounted - cashback;\n  IF product.id = 'msb-platinum' THEN credit := p_amount; END IF;")
  .replace('UPDATE phonix_private.v2_accounts SET balance = balance + credit WHERE auth_user_id = p_merchant;',"UPDATE phonix_private.v2_accounts SET balance = balance + credit WHERE auth_user_id = p_merchant;\n  IF product.id = 'msb-platinum' AND credit > discounted - cashback THEN\n    INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES(p_owner,p_merchant,p_request,'card_benefit_issuance',credit-discounted+cashback,'MSB Platinum discount and cashback subsidy');\n  END IF;");
 assert.notEqual(liveAtomic,oldAtomic);await control.query(liveAtomic);
 await control.query("UPDATE phonix_private.v2_card_products SET cashback_percent=CASE id WHEN 'msb-platinum' THEN 35 ELSE 10 END,discount_percent=CASE id WHEN 'msb-platinum' THEN 50 ELSE 25 END WHERE id IN ('msb-platinum','msb-business')");
 await install(financial);await install(nextMigration);await install(nextMigration);await control.query('COMMIT');
 assert.deepEqual((await control.query("SELECT id,to_jsonb(p) AS value FROM phonix_private.v2_card_products p WHERE id NOT IN ('msb-platinum','msb-business') ORDER BY id")).rows,untouchedProducts);
 const helper=(await control.query("SELECT pg_get_functiondef('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure) AS value")).rows[0].value;
 assert.equal((helper.match(/THEN credit := p_amount/g)||[]).length,1);assert.equal((helper.match(/VALUES\(p_owner,p_merchant,p_request,'card_benefit_issuance'/g)||[]).length,1);
 check('already-live benefit state reapplies safely without duplicate issuance code or unrelated product changes');
 const recoveredLegacy=await rpc('f9200000-0000-4000-8000-000000000001','SELECT public.phonix_operation_resolve($1,false) AS value',['f9200000-0000-4000-8000-000000000401']);
 assert.deepEqual(recoveredLegacy.receipt,legacyReceipt);assert.equal('net_debit_crs' in recoveredLegacy.receipt,false);
 check('historical receipts remain byte-for-byte equivalent without inventing missing benefit fields');
 await control.query('BEGIN');await control.query("UPDATE phonix_private.v2_card_products SET cashback_percent=34 WHERE id='msb-platinum'; SAVEPOINT changed_policy");
 await assert.rejects(install(nextMigration),/benefits changed/);await control.query('ROLLBACK TO SAVEPOINT changed_policy');
 assert.equal(Number((await control.query("SELECT cashback_percent FROM phonix_private.v2_card_products WHERE id='msb-platinum'")).rows[0].cashback_percent),34);
 await control.query('ROLLBACK');check('unexpected administrator policy changes are rejected rather than silently overwritten');
 await rpc(admin,'SELECT public.phonix_admin_product_save($1,\'msb-platinum\',$2::jsonb,$3) AS value',[randomUUID(),JSON.stringify({cashback_percent:35,discount_percent:50}),'Release-fixture-password']);
 for(const [product,rate] of [['msb-platinum',36],['msb-credit',35]])
  await assert.rejects(rpc(admin,'SELECT public.phonix_admin_product_save($1,$2,$3::jsonb,$4) AS value',[randomUUID(),product,JSON.stringify({cashback_percent:rate}),'Release-fixture-password']),/Invalid card benefits/);
 check('administrator validation permits Platinum35 and rejects excessive rates or35 on another card');

 const owner=await user('NextPlatinumOwner'),merchant=await user('NextPlatinumMerchant','0','business'),other=await user('NextOtherOwner');
 const platinum=await card(owner,'msb-platinum','1000','4000000000040018'),platinum2=await card(owner,'msb-platinum','1000','4000000000040026','518'),shop=await checkout(merchant);
 phase='Platinum public checkout';
 for(const [label,pay,c] of [['signed',saved,platinum],['native',native,platinum2]]){
  const id=randomUUID(),beforeCard=cents((await cardRow(c.id)).balance_crs),beforeMerchant=cents(await balance(merchant.id));
  const paid=await pay(c,shop,id);
  assert.equal(paid.kind,'checkout_payment');assert.equal(cents(paid.listed_crs),10000n);
  assert.equal(paid.amount_crs,'50.00');assert.equal(paid.cashback_crs,'17.50');assert.equal(paid.discount_crs,'50.00');
  assert.equal(paid.net_debit_crs,'32.50');assert.equal(paid.merchant_crs,'100.00');assert.equal(paid.benefit_issuance_crs,'67.50');
  assert.equal(beforeCard-cents((await cardRow(c.id)).balance_crs),3250n);assert.equal(cents(await balance(merchant.id))-beforeMerchant,10000n);
  assert.deepEqual(await pay(c,shop,id),paid);assert.equal((await issuance(id)).length,1);assert.equal((await issuance(id))[0].amount_crs,'67.50');
  const payment=(await control.query('SELECT paid_crs::text,amount_crs::text FROM phonix_private.v2_checkout_payments WHERE request_id=$1',[id])).rows[0];
  assert.equal(cents(payment.paid_crs),5000n);assert.equal(cents(payment.amount_crs),10000n);
  check(label+' checkout: 50 gross,17.50 cashback,32.50 net,100 merchant,67.50 issuance exactly once');
 }
 {
  const id=randomUUID(),before=await cardRow(platinum2.id),merchantBefore=await balance(merchant.id);
  const denied=await native(platinum2,shop,id,'100','000');assert.equal(denied.kind,'authorization_failed');
  assert.deepEqual(await cardRow(platinum2.id),before);assert.equal(await balance(merchant.id),merchantBefore);await noCharge(id);
  check('wrong native credentials leave card, merchant, issuance and payment journals unchanged');
 }
 {
  await control.query('UPDATE phonix_private.v2_cards SET balance_crs=40 WHERE card_id=$1',[platinum.id]);
  const id=randomUUID();await assert.rejects(saved(platinum,shop,id),/Insufficient card funds/);await noCharge(id);
  assert.equal(cents((await cardRow(platinum.id)).balance_crs),4000n);
  check('50 CRS gross funding is required before cashback; insufficient funds never partially settle');
 }
 {
  const boundaries=[['0.01','0.01','0.00','0.01','0.00'],['0.02','0.01','0.00','0.01','0.01'],['0.03','0.02','0.01','0.01','0.02']];
  for(const [amount,gross,cashback,net,subsidy] of boundaries){
   await control.query('UPDATE phonix_private.v2_checkouts SET price=$1 WHERE id=$2',[amount,shop.id]);
   const id=randomUUID(),paid=await native(platinum2,shop,id,amount);
   assert.equal(paid.kind,'checkout_payment');assert.equal(paid.amount_crs,gross);assert.equal(paid.cashback_crs,cashback);
   assert.equal(paid.net_debit_crs,net);assert.equal(paid.merchant_crs,amount);assert.equal(paid.benefit_issuance_crs,subsidy);
   assert.equal((await issuance(id)).length,subsidy==='0.00'?0:1);
  }
  check('one-,two-,three-cent payments round once and reconcile without zero-value issuance');
 }
 {
  const amount='100000000000000.01';await control.query('UPDATE phonix_private.v2_checkouts SET price=$1 WHERE id=$2',[amount,shop.id]);
  await control.query('UPDATE phonix_private.v2_cards SET balance_crs=$1 WHERE card_id=$2',[amount,platinum.id]);
  const id=randomUUID(),paid=await saved(platinum,shop,id,amount);
  assert.equal(paid.amount_crs,'50000000000000.01');assert.equal(paid.cashback_crs,'17500000000000.00');
  assert.equal(paid.net_debit_crs,'32500000000000.01');assert.equal(paid.merchant_crs,amount);assert.equal(paid.benefit_issuance_crs,'67500000000000.00');
  assert.equal(cents((await cardRow(platinum.id)).balance_crs),6750000000000000n);
  check('very large payments preserve exact cents beyond JavaScript integer precision');
 }
 {
  await control.query('UPDATE phonix_private.v2_checkouts SET price=100 WHERE id=$1',[shop.id]);
  await control.query('UPDATE phonix_private.v2_cards SET balance_crs=1000 WHERE card_id=$1',[platinum.id]);
  const before=await cardRow(platinum.id),merchantBefore=await balance(merchant.id);
  await control.query('UPDATE phonix_private.v2_accounts SET balance=9999999999999999999999.99 WHERE auth_user_id=$1',[merchant.id]);
  const id=randomUUID(),paid=await native(platinum,shop,id);assert.equal(paid.kind,'payment_rejected');await noCharge(id);
  assert.deepEqual(await cardRow(platinum.id),before);await control.query('UPDATE phonix_private.v2_accounts SET balance=$1 WHERE auth_user_id=$2',[merchantBefore,merchant.id]);
  check('merchant overflow rolls back card charge, counters and issuance atomically');
 }
 {
  const products=[['msb-business','75.00','7.50','67.50'],['msb-credit','97.50','4.88','92.62'],['msb-debit','97.50','4.88','92.62'],['fixture-native-card','90.00','1.80','88.20'],['fixture-native-plain','100.00','0.00','100.00']];
  for(const [product,gross,cashback,merchantAmount] of products){
   await control.query('UPDATE phonix_private.v2_cards SET product_id=$1,balance_crs=1000 WHERE card_id=$2',[product,platinum.id]);
   const id=randomUUID(),paid=await saved(platinum,shop,id);
   assert.equal(paid.amount_crs,gross);assert.equal(paid.cashback_crs,cashback);assert.equal(paid.merchant_crs,merchantAmount);
   assert.equal(paid.net_debit_crs,merchantAmount);assert.equal(paid.benefit_issuance_crs,'0.00');assert.equal((await issuance(id)).length,0);
  }
  await control.query("UPDATE phonix_private.v2_cards SET product_id='msb-platinum',balance_crs=1000 WHERE card_id=$1",[platinum.id]);
  check('Business10/25, Credit/Debit5/2.5 and existing products retain their specified merchant-funded settlement');
 }
 {
  const id=randomUUID(),before=cents((await cardRow(platinum.id)).balance_crs);
  const receipts=await Promise.all(Array.from({length:4},()=>saved(platinum,shop,id)));
  receipts.forEach(receipt=>assert.deepEqual(receipt,receipts[0]));assert.equal((await issuance(id)).length,1);
  assert.equal(before-cents((await cardRow(platinum.id)).balance_crs),3250n);
  check('four concurrent Platinum retries issue one subsidy and one card charge');
 }
 {
  await control.query('UPDATE phonix_private.v2_cards SET balance_crs=50 WHERE card_id=$1',[platinum.id]);
  const ids=[randomUUID(),randomUUID()];
  const outcomes=await Promise.allSettled([saved(platinum,shop,ids[0]),native(platinum,shop,ids[1])]);
  const success=outcomes.filter(result=>result.status==='fulfilled'&&result.value.kind==='checkout_payment');
  assert.equal(success.length,1);assert.equal(cents((await cardRow(platinum.id)).balance_crs),1750n);
  assert.equal((await control.query("SELECT count(*)::int AS n FROM phonix_private.v2_treasury_operations WHERE request_id=ANY($1::uuid[]) AND kind='card_benefit_issuance'",[ids])).rows[0].n,1);
  check('competing saved/native payments cannot overdraw a card or duplicate subsidized settlement');
 }
 phase='holdings';
 {
  const rich=await user('ExactHoldings','100000000000000.01'),c1=await card(rich,'msb-debit','2000000.02','4000000000040034'),c2=await card(rich,'msb-credit','3000000.03','4000000000040042');
  await control.query('UPDATE phonix_private.v2_cards SET active=false WHERE card_id=$1',[c1.id]);
  await control.query("INSERT INTO phonix_private.v2_banks(owner_id,bank_name,account_type,balance_crs,active) VALUES($1,'Frozen Bank','checking',4000000.04,false),($1,'Active Bank','checking',5000000.05,true)",[rich.id]);
  await control.query("INSERT INTO phonix_private.v2_loans(owner_id,amount_crs,repaid_crs,credit_score_at_issue,status,term_months) VALUES($1,1000.11,300.03,50,'active',12)",[rich.id]);
  const values=await rpc(rich.id,'SELECT public.phonix_holdings() AS value');
  assert.equal(values.wallet_balance,'100000000000000.01');assert.equal(values.card_balance,'5000000.05');assert.equal(values.bank_balance,'9000000.09');
  assert.equal(values.total_holdings,'100000014000000.15');assert.equal(values.outstanding_loans,'700.08');
  assert.equal((await rpc(other.id,'SELECT public.phonix_holdings() AS value')).total_holdings,'10000.00');
  check('holdings include frozen owned cards/banks exactly and show debt separately without cross-account leakage');
 }
 phase='history snapshots';
 const historian=await user('CompleteHistory');
 await control.query("INSERT INTO phonix_private.v2_account_journal(owner_id,actor_id,request_id,kind,before_crs,after_crs,description,entry_type,created_at) SELECT $1,$1,gen_random_uuid(),'fixture_history',0,1,'History fixture '||n,'received',clock_timestamp()-interval '2 days'+n*interval '1 minute' FROM generate_series(1,451)n",[historian.id]);
 {
  const late=await connect();await late.query('BEGIN');
  const lateId=randomUUID();await late.query("INSERT INTO phonix_private.v2_account_journal(event_id,owner_id,actor_id,request_id,kind,before_crs,after_crs,description,entry_type,created_at) VALUES($1,$2,$2,gen_random_uuid(),'fixture_history',0,1,'History fixture late','received',now()-interval '3 days')",[lateId,historian.id]);
  const first=await history(historian);assert.equal(first.total_count,451);assert.equal(first.items.length,50);
  await late.query('COMMIT');await late.end();clients.delete(late);
  const rows=[...first.items];let cursor=first.next_cursor;
  while(cursor){const page=await history(historian,{cursor,limit:200});assert.equal(page.total_count,451);rows.push(...page.items);cursor=page.next_cursor;}
  assert.equal(rows.length,451);assert.equal(new Set(rows.map(item=>item.id)).size,451);assert(!rows.some(item=>item.id===lateId));
  assert.equal((await history(historian)).total_count,452);
  await assert.rejects(history(other,{cursor:first.next_cursor}),/snapshot expired/);
  for(const changed of [{...first.next_cursor,offset:first.next_cursor.offset+1},{...first.next_cursor,id:randomUUID()},{...first.next_cursor,as_of:null},{...first.next_cursor,created_at:null}])
   await assert.rejects(history(historian,{cursor:changed}),/cursor|filter changed/);
  await assert.rejects(history(historian,{cursor:first.next_cursor,query:'changed'}),/filter changed/);
  check('all451 rows paginate/export exactly once while an earlier transaction commits late; a new snapshot sees452');
  check('foreign cursors, altered boundaries, missing anchors and changed filters cannot expose another snapshot');
  const subset=await history(historian,{query:'History fixture 45'});assert.equal(subset.total_count,3);
  const dates=(await control.query("SELECT (clock_timestamp()-interval '4 days')::text AS start,(clock_timestamp()-interval '1 day')::text AS finish")).rows[0];
  assert.equal((await history(historian,{from:dates.start,to:dates.finish,kind:'received'})).total_count,452);
  assert.equal((await history(historian,{from:dates.finish,kind:'received'})).total_count,0);
  await assert.rejects(history(historian,{limit:201}),/valid history filter/);
  await assert.rejects(history(historian,{from:dates.finish,to:dates.start}),/valid history filter/);
  check('history search,direction,date intervals and page-size bounds operate across the complete period');
  await control.query("UPDATE phonix_private.v2_activity_snapshots SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[first.next_cursor.snapshot_id]);
  await assert.rejects(history(historian,{cursor:first.next_cursor}),/snapshot expired/);
  const oldest=(await history(historian)).next_cursor;
  for(let i=0;i<20;i++)await history(historian);
  assert.equal((await control.query('SELECT count(*)::int AS n FROM phonix_private.v2_activity_snapshots WHERE owner_id=$1',[historian.id])).rows[0].n,20);
  await assert.rejects(history(historian,{cursor:oldest}),/snapshot expired/);
  check('snapshots expire after30minutes and retain no more than20 active browsing/export sessions per account');
 }
 {
  const c1=await card(historian,'msb-debit','100','4000000000040059'),c2=await card(historian,'msb-debit','0','4000000000040067'),bank=randomUUID();
  await control.query("INSERT INTO phonix_private.v2_banks(id,owner_id,bank_name,account_type) VALUES($1,$2,'History Bank','checking')",[bank,historian.id]);
  await rpc(historian.id,'SELECT public.phonix_card_funds($1,$2,\'deposit\',1) AS value',[randomUUID(),c1.id]);
  await rpc(historian.id,'SELECT public.phonix_card_funds($1,$2,\'withdraw\',1) AS value',[randomUUID(),c1.id]);
  const moveId=randomUUID();await rpc(historian.id,'SELECT public.phonix_card_move($1,$2,$3,10) AS value',[moveId,c1.id,c2.id]);
  await rpc(historian.id,'SELECT public.phonix_bank_funds($1,$2,\'deposit\',5) AS value',[randomUUID(),bank]);
  await rpc(historian.id,'SELECT public.phonix_bank_funds($1,$2,\'withdraw\',2) AS value',[randomUUID(),bank]);
  const internal=await history(historian,{kind:'internal'});assert.equal(internal.total_count,5);
  assert.equal(internal.items.filter(item=>item.request_id===moveId).length,1);
  const recipient=await user('HistoryReversalPeer');
  const quote=await rpc(historian.id,'SELECT public.phonix_transfer_quote($1,100) AS value',[recipient.name]);
  const request=randomUUID();await rpc(historian.id,'SELECT public.phonix_transfer_confirm($1,$2) AS value',[request,quote.quote_id]);
  const old=await history(historian,{query:request,limit:1});assert.equal(old.items[0].reversal_status,null);
  await rpc(admin,'SELECT public.phonix_admin_transfer_reverse($1,$2,$3,\'History linked refund\',100) AS value',[randomUUID(),historian.id,request]);
  const pair=await history(historian,{query:request});assert.equal(pair.total_count,2);
  assert.deepEqual(new Set(pair.items.map(item=>item.reversal_status)),new Set(['reversed','reversal']));
  assert.equal((await history(historian,{query:pair.items.find(item=>item.reversal_status==='reversed').public_reference})).total_count,2);
  const pinned=(await control.query('SELECT items FROM phonix_private.v2_activity_snapshots WHERE owner_id=$1 AND as_of=$2',[historian.id,old.as_of])).rows[0].items;
  assert.equal(pinned[0].reversal_status,null);
  check('card/bank internal moves remain visible once and original-UUID/reference search returns both reversal legs');
  check('existing history snapshots retain their exact exported reversal labels');
 }
 phase='reporting and readiness';
 {
  const report=await rpc(admin,'SELECT public.phonix_crs_snapshot() AS value'),economy=await rpc(admin,'SELECT public.phonix_crs_economy() AS value');
  assert(report.operations.some(op=>op.action==='card_benefit_issuance'));
  const sums=(await control.query("SELECT coalesce(sum(amount_crs) FILTER(WHERE kind IN ('fund','admin_payout','card_benefit_issuance')),0)::text AS issued,coalesce(sum(amount_crs) FILTER(WHERE kind IN ('distribute','admin_payout','card_benefit_issuance')),0)::text AS distributed FROM phonix_private.v2_treasury_operations")).rows[0];
  assert.equal(cents(report.treasury.issued_crs),cents(sums.issued));assert.equal(cents(report.treasury.distributed_crs),cents(sums.distributed));
  const economyIssued=(await control.query("SELECT (p.opening_issued_crs+coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind IN ('fund','admin_payout','card_benefit_issuance') AND created_at>=p.effective_at),0))::text AS amount FROM phonix_private.v2_economy_policy p WHERE p.id=1")).rows[0].amount;
  assert.equal(cents(economy.total_issued_crs),cents(economyIssued));
  for(const day of economy.history)assert.equal(cents(day.transferred_crs)+cents(day.reversed_transferred_crs),cents(day.gross_transferred_crs));
  const privateSnapshot=(await control.query("SELECT c.relrowsecurity,has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS member,has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS guest FROM pg_class c WHERE c.oid='phonix_private.v2_activity_snapshots'::regclass")).rows[0];
  assert.equal(privateSnapshot.relrowsecurity,true);assert.equal(privateSnapshot.member,false);assert.equal(privateSnapshot.guest,false);
  await assert.rejects(rpc('','SELECT public.phonix_holdings() AS value',[],'anon'),/permission denied/);
  await assert.rejects(rpc('','SELECT public.phonix_activity_page() AS value',[],'anon'),/permission denied/);
  check('issuance reports include Platinum subsidies and preserve reversal-aware volume; history/holdings enforce client roles');
  const bundle=await readFile(resolve(project,'migration/next-update.sql'),'utf8');
  const beforeBundle=(await control.query("SELECT pg_get_functiondef('phonix_private.v2_operation_begin(uuid,text,jsonb)'::regprocedure) AS value")).rows[0].value;
  await control.query(beforeBundle.replace('BEGIN','BEGIN\n -- bundle_rollback_sentinel'));
  await control.query("UPDATE phonix_private.v2_card_products SET cashback_percent=34 WHERE id='msb-platinum'");
  await assert.rejects(control.query(bundle),/benefits changed/);
  await control.query('ROLLBACK');
  assert.match((await control.query("SELECT pg_get_functiondef('phonix_private.v2_operation_begin(uuid,text,jsonb)'::regprocedure) AS value")).rows[0].value,/bundle_rollback_sentinel/);
  assert.equal(Number((await control.query("SELECT cashback_percent FROM phonix_private.v2_card_products WHERE id='msb-platinum'")).rows[0].cashback_percent),34);
  await control.query(beforeBundle);await control.query("UPDATE phonix_private.v2_card_products SET cashback_percent=35 WHERE id='msb-platinum'");
  check('single-file SQL bundle rolls back financial changes when benefit policy guard fails');
  await control.query(bundle);
  check('exact owner SQL bundle reapplies in one transaction');
  const readiness=(await control.query(await readFile(resolve(project,'migration/next-release-check.sql'),'utf8'))).rows;
  assert(readiness.length>=25);for(const row of readiness)assert.equal(row.ready,true,row.check_name);
  check(`all${readiness.length} combined next-release readiness checks pass`);
 }
 console.log(`PASS: ${passed} next-release groups, previous baseline suites${process.argv.includes('--skip-financial')?' (financial gate skipped for focused iteration)':' and financial gate'}; disposable PostgreSQL17.12 only.`);
}catch(error){console.error('FAIL next release phase:',phase,JSON.stringify({message:error?.message,code:error?.code,where:error?.where,detail:error?.detail,stack:error?.stack}));if(control)await control.query('ROLLBACK').catch(()=>{});process.exitCode=1;}
finally{await Promise.allSettled([...clients].map(c=>c.end()));if(cluster.process?.exitCode!=null)cluster.process=undefined;await cluster.stop();await rm(directory,{recursive:true,force:true});}
