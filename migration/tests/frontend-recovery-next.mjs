// Browser contract tests for durable request identity, cross-tab coordination,
// recovery UI, transfer review, login guidance and lazy feature loading.
// All Supabase responses are synthetic; the server cancellation/locking contract
// is independently tested against PostgreSQL in validate-financial-recovery.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const repo=fileURLToPath(new URL('../../',import.meta.url));
const port=process.env.TEST_PORT||'5196',base=`http://127.0.0.1:${port}`,api='https://fmodxlwlybwqnptaizkg.supabase.co';
const output=process.env.TEST_RESULTS||'/tmp/phonixpay-recovery-ui';
const uid='11111111-1111-4111-8111-111111111111',stock='33333333-3333-4333-8333-333333333333';
const key='phonix_pending_v3_'+uid,oldKey='phonix_pending_v2_'+uid;
const now=new Date().toISOString();
const account={id:uid,username:'qa_owner',email:'qa@example.test',region:'MLC',balance:'1000000000.00',role:'user',account_type:'checking',status:'active',created_at:now};
const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture-signature'].join('.');
const regions=['ADB','CC','HUZ','IQ','MLC','RCC'].map(code=>({code,name:code+' City',enabled:true,credit_debit_enabled:true,bank_transfer_enabled:true,citizen_id_min:0,citizen_id_max:9999}));
const mutationNames=new Set(['phonix_card_manage','phonix_card_issue','phonix_transfer_confirm','phonix_stock_trade']);
let browser,vite,context,page,logs='',calls=[],assets=[],errors=[],unhandled=[];
let behavior='success',resolverBehavior='normal',sqlRejection='Quote expired',loginStatus=401,gate=null,tradeCount=0;
const receipts=new Map(),cancelled=new Set(),effects=new Map();
const findings={scope:'Synthetic real-browser client contract tests. No production calls or balances.',checks:[]};
const record=message=>{findings.checks.push(message);console.log('PASS: '+message);};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const count=name=>calls.filter(c=>c.name===name).length;
const mutationCalls=()=>calls.filter(c=>mutationNames.has(c.name));
function makeReceipt(name,args){return {request_id:args.p_request,kind:name==='phonix_transfer_confirm'?'transfer':name==='phonix_stock_trade'?'stock_trade':'card_manage',public_reference:'PP_QA_100',created_at:now,amount_crs:name==='phonix_transfer_confirm'?'1000000.00':'20.00',recipient:'SamadKhan',total_crs:'2000000.00',net_crs:'966500.00',tax_crs:'33500.00',tariff_crs:'1000000.00'};}
function commit(name,args){if(!receipts.has(args.p_request)){receipts.set(args.p_request,makeReceipt(name,args));effects.set(args.p_request,(effects.get(args.p_request)||0)+1);if(name==='phonix_stock_trade')tradeCount+=Number(args.p_shares);}return receipts.get(args.p_request);}
async function mock(ctx,{signedIn=true}={}){
  await ctx.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base){assets.push(url.pathname);return route.continue();}
    if(url.origin!==api)return route.abort();
    if(url.pathname==='/functions/v1/username-login')return route.fulfill({status:loginStatus,contentType:'application/json',body:JSON.stringify({error:loginStatus===401?'invalid_credentials':'unavailable'})});
    if(url.pathname.startsWith('/auth/v1/'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:uid,email:account.email,role:'authenticated',aud:'authenticated',user_metadata:{}})});
    const name=url.pathname.split('/').at(-1),args=route.request().postDataJSON()||{};
    calls.push({name,args,at:Date.now()});
    let result;
    if(name==='phonix_regions')result=regions;
    else if(name==='phonix_my_account')result=account;
    else if(name==='phonix_my_activity')result={credits_crs:'0.00',debits_crs:'0.00',items:[]};
    else if(name==='phonix_holdings')result={wallet_balance:account.balance,card_balance:'0.00',bank_balance:'0.00',total_holdings:account.balance,outstanding_loans:'0.00',as_of:now};
    else if(name==='phonix_my_products')result={stocks:[{id:stock,name:'QA Company',ticker:'QA',price_crs:'10.00',shares:tradeCount,avg_price_crs:'10.00',active:true,logo_url:null,description:'Fixture stock'}],stock_history:[]};
    else if(name==='phonix_transfer_validate')result={recipient_available:true,amount_allowed:args.p_amount?true:null,reason:null};
    else if(name==='phonix_transfer_quote')result={quote_id:'44444444-4444-4444-8444-444444444444',recipient:'SamadKhan',amount_crs:args.p_amount,tax_crs:'33500.00',tariff_crs:'1000000.00',total_crs:'2000000.00',net_crs:'966500.00',tariff_rate:'1',sender_region:'MLC',recipient_region:'CC',expires_at:new Date(Date.now()+60000).toISOString()};
    else if(name==='phonix_transaction_reference')result='PP_QA_100';
    else if(name==='phonix_operation_resolve'){
      if(resolverBehavior==='unavailable')return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Connection lost'})});
      if(resolverBehavior==='processing')result={request_id:args.p_request,status:'processing'};
      else if(resolverBehavior==='mismatched')result={request_id:'99999999-9999-4999-8999-999999999999',status:'cancelled'};
      else if(receipts.has(args.p_request))result={request_id:args.p_request,status:'committed',receipt:receipts.get(args.p_request)};
      else if(cancelled.has(args.p_request))result={request_id:args.p_request,status:'cancelled',cancelled_at:now};
      else if(args.p_cancel){cancelled.add(args.p_request);result={request_id:args.p_request,status:'cancelled',cancelled_at:now};}
      else result={request_id:args.p_request,status:'unknown'};
    }else if(mutationNames.has(name)){
      if(gate)await gate;
      if(cancelled.has(args.p_request))return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'P0001',message:'Request cancelled'})});
      if(behavior==='lost-before')return route.abort('failed');
      if(behavior==='lost-after'){commit(name,args);return route.abort('failed');}
      if(behavior==='reject')return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'P0001',message:sqlRejection})});
      if(behavior==='commit-then-reject'){commit(name,args);return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'P0001',message:'Account status changed before receipt lookup'})});}
      result=commit(name,args);
      if(behavior==='mismatched-receipt')result={...result,request_id:'99999999-9999-4999-8999-999999999999'};
    }else{unhandled.push(name);return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'P0001',message:'Unmocked RPC '+name})});}
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
  });
  await ctx.addInitScript(({uid,jwt,email,signedIn})=>{
    sessionStorage.setItem('phonixpay_splash_shown','true');
    if(signedIn)localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture-only',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email,role:'authenticated',aud:'authenticated',user_metadata:{}}}));
  },{uid,jwt,email:account.email,signedIn});
}
async function attach(ctx=context){const p=await ctx.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));return p;}
async function ready(p=page,path='/home'){await p.goto(base+path);await p.getByRole('navigation',{name:'Mobile navigation',exact:true}).waitFor();}
async function reset(){behavior='success';resolverBehavior='normal';sqlRejection='Quote expired';gate=null;tradeCount=0;receipts.clear();cancelled.clear();effects.clear();calls=[];await page.evaluate(({key,oldKey})=>{localStorage.removeItem(key);localStorage.removeItem(oldKey+'_fallback');sessionStorage.removeItem(oldKey);window.dispatchEvent(new Event('storage'));},{key,oldKey});}
async function run({p=page,fn='phonix_card_manage',args={p_card:'22222222-2222-4222-8222-222222222222',p_action:'freeze',p_value:''},retry=false}={}){
  return p.evaluate(async({uid,fn,args,retry})=>{try{const m=await import('/src/lib/freshOperations.ts');return{ok:true,value:await m.runOperation(uid,fn,args,'QA operation',retry)};}catch(e){return{ok:false,error:e.message};}},{uid,fn,args,retry});
}
async function resolve(cancel=false,p=page){return p.evaluate(async({uid,cancel})=>{try{const m=await import('/src/lib/freshOperations.ts');return{ok:true,value:await m.resolvePendingOperation(uid,cancel)};}catch(e){return{ok:false,error:e.message};}},{uid,cancel});}
async function saved(p=page){return p.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]'),key);}
async function tap(locator){await locator.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await locator.click();}

try{
  await mkdir(output,{recursive:true});
  vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',port,'--strictPort'],{cwd:repo,env:{...process.env,VITE_ENABLE_RECOVERY_PREVIEW:'true',VITE_SUPABASE_URL:api,VITE_SUPABASE_PUBLISHABLE_KEY:'synthetic-fixture-only'},stdio:'pipe'});
  vite.stdout.on('data',data=>logs+=data);vite.stderr.on('data',data=>logs+=data);
  let started=false;for(let i=0;i<150;i++){try{if((await fetch(base)).ok){started=true;break;}}catch{}await sleep(100);}assert.ok(started,'local Vite starts');
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:process.env.CHROMIUM_ARGS?JSON.parse(process.env.CHROMIUM_ARGS):['--no-sandbox']});
  context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});await mock(context);page=await attach();
  await ready();await page.waitForFunction(()=>document.body.textContent.includes('Available wallet balance'));
  const heavy=assets.filter(path=>/Original(Admin|CRSManagement|StockMarket|QRScanner)|html2canvas|html5-qrcode|recharts/.test(path));
  assert.deepEqual(heavy,[]);record('Ordinary Home loads without Admin, Treasury, Stock Market, scanner, receipt-export or chart modules.');

  await reset();behavior='lost-after';resolverBehavior='unavailable';
  const lost=await run();assert.equal(lost.ok,false);assert.match(lost.error,/not confirmed/);
  const original=(await saved())[0].args.p_request;assert.equal(effects.get(original),1);assert.equal(mutationCalls().length,1);
  await page.close();page=await attach();await ready();
  assert.equal((await saved())[0].args.p_request,original);
  resolverBehavior='normal';behavior='success';
  await page.getByRole('region',{name:'Pending request'}).getByRole('button',{name:'Check status',exact:true}).click();
  await page.getByText(/Completed: PP_QA_100/).waitFor();
  assert.deepEqual(await saved(),[]);assert.equal(mutationCalls().length,1);assert.equal(effects.get(original),1);
  record('A lost committed response survives tab closure/reopening with the same UUID. Check status recovers its server receipt without sending a second payment.');

  await reset();let releaseGate;gate=new Promise(resolve=>{releaseGate=resolve;});
  const second=await attach();await ready(second);calls=[];
  await page.evaluate(uid=>{window.qaRunning=import('/src/lib/freshOperations.ts').then(m=>m.runOperation(uid,'phonix_card_manage',{p_card:null,p_action:'freeze_all',p_value:''},'Concurrent fixture')).then(value=>({ok:true,value}),e=>({ok:false,error:e.message}));},uid);
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length===1,key);
  const firstID=(await saved())[0].args.p_request;
  const sameTab=await run();const otherTab=await run({p:second});
  assert.equal(sameTab.ok,false);assert.match(sameTab.error,/already processing/);
  assert.equal(otherTab.ok,false);assert.match(otherTab.error,/another tab/);
  assert.equal((await saved(second))[0].args.p_request,firstID);assert.equal(mutationCalls().length,1);
  releaseGate();gate=null;assert.equal((await page.evaluate(()=>window.qaRunning)).ok,true);await second.close();
  assert.equal(effects.get(firstID),1);record('Same-tab double actions and a second tab cannot create another request while the original browser lock is held.');

  await reset();behavior='lost-before';assert.equal((await run()).ok,false);const cancelledID=(await saved())[0].args.p_request;
  assert.equal(effects.size,0);assert.equal((await resolve(true)).value.status,'cancelled');assert.ok(cancelled.has(cancelledID));assert.deepEqual(await saved(),[]);
  behavior='success';const afterCancel=await run();assert.equal(afterCancel.ok,true);assert.notEqual(afterCancel.value.request_id,cancelledID);
  assert.equal(effects.get(cancelledID),undefined);assert.equal(effects.size,1);record('Only a matching durable server cancellation clears an uncompleted request; the next action gets a fresh identity and the cancelled request has no effect.');

  await reset();behavior='lost-before';await run();const retryID=(await saved())[0].args.p_request;
  behavior='reject';const rejected=await run({retry:true});assert.equal(rejected.ok,false);assert.equal(rejected.error,'Quote expired');assert.ok(cancelled.has(retryID));assert.deepEqual(await saved(),[]);assert.equal(effects.size,0);
  const cancelCalls=calls.filter(c=>c.name==='phonix_operation_resolve'&&c.args.p_cancel===true);assert.equal(cancelCalls.at(-1).args.p_request,retryID);
  await reset();behavior='lost-before';await run();const committedID=(await saved())[0].args.p_request;
  behavior='commit-then-reject';const confirmed=await run({retry:true});assert.equal(confirmed.ok,true);assert.equal(confirmed.value.request_id,committedID);assert.equal(effects.get(committedID),1);assert.deepEqual(await saved(),[]);
  record('A definitive SQL error during retry is reconciled under the original UUID: terminal cancellation clears a rejected quote; an already committed receipt is returned as success.');

  await reset();behavior='lost-before';await run();const unresolvedID=(await saved())[0].args.p_request;
  resolverBehavior='processing';const processing=await run({retry:true});assert.equal(processing.ok,false);assert.match(processing.error,/still processing/);assert.equal(mutationCalls().length,1);
  resolverBehavior='mismatched';assert.equal((await resolve(true)).ok,false);assert.equal((await saved())[0].args.p_request,unresolvedID);
  resolverBehavior='normal';await resolve(true);record('Processing requests are not replayed, and a mismatched resolution identity cannot discard the original pending operation.');

  await reset();behavior='lost-before';
  const secrets={p_type:'debit_visa',p_password:'fixture-password-private',p_meta:{cvv:'fixture-cvv-private',items:[{token:'fixture-token-private',safe:'keep'}],nested:{passcode:'fixture-passcode-private',label:'keep'}}};
  await run({fn:'phonix_card_issue',args:secrets});
  const stored=JSON.stringify(await saved());for(const forbidden of ['fixture-password-private','fixture-cvv-private','fixture-token-private','fixture-passcode-private'])assert.ok(!stored.includes(forbidden));
  assert.ok(stored.includes('keep'));assert.equal(mutationCalls()[0].args.p_password,secrets.p_password);
  const beforeMissing=mutationCalls().length;assert.match((await run({retry:true})).error,/password/);assert.equal(mutationCalls().length,beforeMissing);
  await resolve(true);record('Passwords and nested CVV/token/passcode fields never enter durable pending storage; retry requires a freshly provided account password.');

  await reset();await page.evaluate(key=>localStorage.setItem(key,'{broken'),key);assert.equal((await run()).ok,false);assert.equal(mutationCalls().length,0);
  await page.evaluate(key=>localStorage.removeItem(key),key);
  await page.evaluate(()=>{window.qaSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('phonix_pending_'))throw new DOMException('Denied','SecurityError');return window.qaSetItem.call(this,k,v);};});
  assert.equal((await run()).ok,false);assert.equal(mutationCalls().length,0);
  await page.evaluate(()=>{Storage.prototype.setItem=window.qaSetItem;});
  record('Corrupt pending JSON and denied durable storage fail closed before any mutation RPC.');

  await reset();const legacyID='55555555-5555-4555-8555-555555555555';
  await page.evaluate(({oldKey,legacyID})=>sessionStorage.setItem(oldKey,JSON.stringify({fn:'phonix_card_manage',args:{p_request:legacyID,p_card:null,p_action:'freeze_all',p_value:''},label:'Legacy fixture'})),{oldKey,legacyID});
  await page.reload();await page.waitForFunction(({key,legacyID})=>JSON.parse(localStorage.getItem(key)||'[]').some(p=>p.args.p_request===legacyID),{key,legacyID});
  await page.close();page=await attach();await ready();assert.equal((await saved())[0].args.p_request,legacyID);await resolve(true);
  record('An open pre-update session request is migrated to durable storage before its tab closes.');

  await reset();await ready(page,'/transfer');await page.getByLabel('Recipient Username').fill('SamadKhan');await page.getByLabel('Amount',{exact:true}).fill('1M');
  await page.getByText('Amount entered: 1,000,000.00 CRS. You can enter 1K, 1M or 2.5M.',{exact:true}).waitFor();
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Continue'&&!b.disabled));
  await tap(page.getByRole('button',{name:'Continue',exact:true}));
  const review=page.getByRole('dialog');await review.getByRole('heading',{name:'Confirm transfer',exact:true}).waitFor();
  assert.equal(calls.filter(c=>c.name==='phonix_transfer_quote').at(-1).args.p_amount,'1000000.00');
  assert.match(await review.innerText(),/Tariff added to sender \(100%\)/);assert.match(await review.innerText(),/2,000,000\.00 CRS/);assert.match(await review.innerText(),/966,500\.00 CRS/);
  const confirmButton=review.getByRole('button',{name:'Confirm transfer · 2,000,000.00 CRS',exact:true});assert.equal(await confirmButton.isDisabled(),true);
  await review.getByRole('checkbox').check();assert.equal(await confirmButton.isEnabled(),true);
  calls=[];await confirmButton.click();await page.getByRole('heading',{name:'Transfer Successful',exact:true}).waitFor();
  await page.waitForFunction(()=>document.body.textContent.includes('PP_QA_100'));await sleep(150);
  assert.equal(count('phonix_transfer_confirm'),1);assert.equal(count('phonix_my_account'),1);assert.equal(count('phonix_my_activity'),1);
  record('1M expands to exactly 1,000,000.00 CRS before quote. A 100% tariff shows the exact 2,000,000.00 debit and 966,500.00 proceeds and requires acknowledgement. Success refreshes account/activity once.');

  await reset();await ready(page,'/stocks');await page.getByText('QA Company',{exact:true}).waitFor();await tap(page.getByRole('button',{name:'Buy',exact:true}));
  const trade=page.getByRole('dialog');await trade.getByPlaceholder('Enter shares').fill('2');behavior='lost-before';
  await trade.getByRole('button',{name:'Buy Shares',exact:true}).click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length===1,key);
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Processing...'));
  const stockID=(await saved())[0].args.p_request;
  await trade.getByPlaceholder('Enter shares').fill('0');await trade.getByRole('button',{name:'Close',exact:true}).click();
  const retryButton=page.getByRole('button',{name:'Retry same request',exact:true});assert.equal(await retryButton.isEnabled(),true);
  behavior='success';await tap(retryButton);await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length===0,key);
  assert.equal(calls.filter(c=>c.name==='phonix_stock_trade').length,2);
  const stockCalls=calls.filter(c=>c.name==='phonix_stock_trade');for(const c of stockCalls){assert.equal(c.args.p_request,stockID);assert.equal(c.args.p_shares,2);assert.equal(c.args.p_stock,stock);assert.equal(c.args.p_price,'10.00');}
  assert.equal(effects.get(stockID),1);assert.equal(tradeCount,2);record('Stock Retry remains enabled after editing the current share count to zero and replays the saved original two-share payload once.');

  const signedOut=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});await mock(signedOut,{signedIn:false});const login=await attach(signedOut);await login.goto(base+'/login');
  const guidance=new Map([[429,'Too many attempts. Wait a few minutes before trying again.'],[503,'Sign-in is temporarily unavailable. Check your connection and try again shortly.'],[401,'Invalid login. Check your username or email and password, or use Forgot Password.']]);
  for(const [status,message] of guidance){loginStatus=status;await login.getByLabel('Username',{exact:true}).fill('qa_login');await login.getByLabel('Password',{exact:true}).fill('fixture-only');await login.getByRole('button',{name:'Continue',exact:true}).click();await login.getByText(message,{exact:true}).waitFor();assert.equal(await login.getByLabel('Password',{exact:true}).inputValue(),'');}
  await signedOut.close();record('Login 429, 503 and 401 responses show distinct safe retry/credential guidance and clear the password field.');

  assert.deepEqual(errors,[]);assert.deepEqual([...new Set(unhandled)],[]);
  await writeFile(output+'/findings.json',JSON.stringify(findings,null,2)+'\n');
}catch(error){console.error(logs.slice(-4000));console.error('Unhandled RPCs:',[...new Set(unhandled)]);console.error('Browser errors:',errors);throw error;}
finally{await browser?.close();vite?.kill('SIGTERM');}
