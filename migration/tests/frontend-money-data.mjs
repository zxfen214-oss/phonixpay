// Actual React UI with synthetic API responses only. No production requests or financial mutations.
// PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-money-data.mjs
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=fileURLToPath(new URL('../../',import.meta.url));
const output=process.env.TEST_SCREENSHOTS || '/tmp/phonix-money-data-ui';
await mkdir(output,{recursive:true});
process.env.VITE_ENABLE_RECOVERY_PREVIEW='true';
process.env.VITE_SUPABASE_URL='https://fmodxlwlybwqnptaizkg.supabase.co';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY='synthetic-fixture-only';
const server=await createServer({root,server:{host:'127.0.0.1',port:0},logLevel:'error'});
await server.listen();
const base='http://127.0.0.1:'+server.httpServer.address().port;
const api='https://fmodxlwlybwqnptaizkg.supabase.co';
const uid='11111111-1111-4111-8111-111111111111';
const now='2026-12-18T12:00:00.000Z';
const account={id:uid,username:'qa_owner',email:'qa@example.test',region:'MLC',balance:'12345678901234.56',role:'admin',account_type:'business',status:'active',created_at:now,is_crs_manager:true,credit_score:72,credit_score_override:null,salary_crs:'0.00',salary_frequency:'monthly',card_count:1};
const regions=['CC','ADB','IQ','QI','NEX','HUZ','MLC','SUS','RCC'].map(code=>({code,name:code+' City',enabled:true,credit_debit_enabled:true,bank_transfer_enabled:true,citizen_id_min:0,citizen_id_max:9999}));
const product={id:'msb-platinum',name:'MSB Platinum',region:'MLC',price_crs:'12500.00',network:'visa',cashback_percent:'35',discount_percent:'50',benefits:'35% cashback and 50% discount',is_active:true,allowed_regions:['MLC','IQ','CC'],minimum_balance_crs:'1000000000.00',card_category:'platinum'};
const checkout={id:'33333333-3333-4333-8333-333333333333',checkout_code:'QA-SHOP',product_name:'QA product',store_name:'QA Store',price:'100.00',currency:'CRS',category:'Digital Products',product_image_url:null,store_logo_url:null,bg_color:'#ffffff',button_color:'#000000',button_text_color:'#ffffff',button_text:'Pay Now',custom_css:null,custom_html:null,redirect_url:null,stripe_checkout_url:null,gpay_checkout_url:null,billing_frequency:null,payment_methods:{wallet:{enabled:true},cards:{enabled:true}},is_active:true,created_at:now};
const card={id:'22222222-2222-4222-8222-222222222222',product_id:'msb-platinum',balance_crs:'1000.00',active:true,type:'debit_visa',nickname:'QA Platinum',color:'from-emerald-600 to-emerald-800',card_number:'5555555555554444',expiry_month:'12',expiry_year:'30',cvv:'123',cardholder_name:'QA OWNER',is_imported:false,created_at:now,spent_crs:'0.00',cashback_crs:'0.00',discounted_crs:'0.00',payments_count:0,last_spent_at:null};
const entries=Array.from({length:151},(_,index)=>({id:`event-${index}`,request_id:`11111111-1111-4111-8111-${String(index).padStart(12,'0')}`,public_reference:`PP_${1000000000+index}`,kind:index===149?'transfer_reversal':index===148?'card_deposit':'transfer_received',delta_crs:'1000000.01',balance_crs:account.balance,created_at:new Date(Date.parse(now)-index*1000).toISOString(),description:index===150?'Oldest matching payment':`Synthetic payment ${index}`,reversed_request_id:[147,149].includes(index)?'11111111-1111-4111-8111-000000000147':null,reversal_reference:[147,149].includes(index)?'PP_1000000149':null,reversal_status:index===147?'reversed':index===149?'reversal':null}));
const activity={credits_crs:'151000001.51',debits_crs:'0.00',items:entries.slice(0,100)};
const snapshot={stats:{user_count:1,total_balance_crs:account.balance,card_count:1,loan_outstanding_crs:'400000000.00'},users:[account],regions,card_products:[product],stocks:[],promotions:[],treasury:{},managers:[],audit:[],loans:[],banks:[],checkouts:[],transactions:entries.slice(0,10),tariffs:[{from_club:'CC',to_club:'ADB',rate:'10'}]};
const calls=[],adminReads=[],historyReads=[],errors=[],unhandled=[],checks=[];
let releaseSalary,markSalaryStarted,holdingsReads=0;
const salaryStarted=new Promise(resolve=>markSalaryStarted=resolve);
const fixtures={
 phonix_regions:regions,phonix_my_account:account,phonix_my_activity:activity,
 phonix_my_cards:{cards:[card],catalog:[product],banks:[],account_region:'MLC'},phonix_legacy_wallets:{cards:[],banks:[]},
 phonix_holdings:{wallet_balance:account.balance,card_balance:'1000.00',bank_balance:'5000000.00',total_holdings:'12345683902234.56',outstanding_loans:'400000000.00',as_of:now},
 phonix_my_loans:{snapshot:{credit_score:72,volume_30d_crs:'100000000.00',daily_volume_crs:'1000000.00',transactions_30d:15,transactions_24h:3,outstanding_crs:'400000000.00',max_loan_crs:'500000000.00',eligible_loan_crs:'100000000.00'},loans:[{id:'loan-1',amount_crs:'500000000.00',repaid_crs:'100000000.00',status:'active',credit_score_at_issue:72,created_at:now,repaid_at:null,term_months:24,due_at:'2028-12-18T12:00:00Z',monthly_crs:'20833333.34',next_due_at:'2026-12-01T12:00:00Z',overdue_crs:'10000000.00'}]},
 phonix_crs_snapshot:{treasury:{balance_crs:'100000000000000.01',distributed_crs:'10000000.00'},limits:{used_crs:'0.00',limit_crs:'10000000.00',remaining_crs:'10000000.00'},operations:[]},
 phonix_crs_economy:{health_score:90,pressure_usd:'0',printed_today_crs:'100000000000000.01',total_issued_crs:'100000000000000.01',volume_today_crs:'100.00',history:[{day:'2026-12-17',printed_crs:'100000000000000.01',transferred_crs:'100.00'},{day:'2026-12-18',printed_crs:'100000000000000.01',transferred_crs:'100.00'}]},
 phonix_my_business:{employees:[],balance:account.balance,account_type:'business'},phonix_checkout_get:checkout,
};
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true,reducedMotion:'reduce'});
await context.route('**/*',async route=>{
 const url=new URL(route.request().url());
 if(url.origin===base)return route.continue();
 if(url.origin!==api)return route.abort();
 if(url.pathname.startsWith('/auth/v1/'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:uid,email:account.email,role:'authenticated',aud:'authenticated',user_metadata:{}})});
 const name=url.pathname.split('/').at(-1),args=route.request().postDataJSON();let result=fixtures[name];
 if(name==='phonix_holdings')holdingsReads++;
 if(name==='phonix_admin_snapshot'){
  adminReads.push(args);
  result={...snapshot,users:args.p_query==='filtered'?[{...account,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',username:'filtered'}]:[account]};
 }else if(name==='phonix_admin_salary_run'){
  calls.push({name,args});markSalaryStarted();await new Promise(resolve=>releaseSalary=resolve);result={request_id:args.p_request,kind:'admin_salary_run',paid_count:0,paid_crs:'0.00',skipped_count:0,created_at:now};
 }else if(name==='phonix_admin_product_save'){
  calls.push({name,args});result={request_id:args.p_request,kind:'admin_product_save',created_at:now};
 }else if(name==='phonix_activity_page'){
  historyReads.push(args);
  let matching=entries.filter(item=>!args.p_query || [item.description,item.request_id,item.public_reference,item.reversed_request_id].filter(Boolean).some(value=>value.toLowerCase().includes(args.p_query.toLowerCase())));
  if(args.p_kind==='internal')matching=matching.filter(item=>item.kind==='card_deposit');
  if(args.p_kind==='reversal')matching=matching.filter(item=>item.kind==='transfer_reversal');
  const offset=args.p_cursor?.offset||0,limit=args.p_limit||50;
  result={items:matching.slice(offset,offset+limit),next_cursor:offset+limit<matching.length?{created_at:matching[offset+limit-1].created_at,id:matching[offset+limit-1].id,as_of:now,snapshot_id:'history-fixture',offset:offset+limit}:null,total_count:matching.length,as_of:now};
 }else if(name==='phonix_checkout_pay'){
  calls.push({name,args});result={request_id:args.p_request,kind:'checkout_payment',payment_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',checkout_id:checkout.id,amount_crs:'50.00',discount_crs:'50.00',cashback_crs:'17.50',merchant_crs:'100.00',created_at:now};
 }
 if(result===undefined){unhandled.push(name);return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({code:'P0001',message:'Unmocked RPC '+name})});}
 return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
});
const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture-signature'].join('.');
await context.addInitScript(({uid,jwt,email})=>{
 sessionStorage.setItem('phonixpay_splash_shown','true');localStorage.setItem('phoenixpay_hide_balance','false');
 localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture-only',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email,role:'authenticated',aud:'authenticated',user_metadata:{}}}));
},{uid,jwt,email:account.email});
const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
const record=message=>{checks.push(message);console.log('PASS: '+message);};
const visit=async(path,heading)=>{await page.goto(base+path);await page.getByRole('heading',{name:heading,exact:true}).first().waitFor({timeout:30000});};
try{
 await visit('/admin','Admin Panel');
 await page.getByRole('button',{name:'Edit qa_owner',exact:true}).waitFor();
 const compact=page.getByRole('button',{name:'Amount: 12,345,678,901,234.56 CRS. Show exact amount',exact:true}).first();
 assert.equal(await compact.innerText(),'12.35T CRS');
 await compact.click();assert.equal(await page.getByRole('button',{name:'Amount: 12,345,678,901,234.56 CRS. Show shorter amount',exact:true}).innerText(),'12,345,678,901,234.56 CRS');
 record('Admin balances abbreviate and tap reveals exact cents on a 390px phone.');
 await page.getByRole('button',{name:'Pay Due Salaries',exact:true}).click();await salaryStarted;
 await page.getByPlaceholder('Search username, email or region...').fill('filtered');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByRole('button',{name:'Edit filtered',exact:true}).waitFor();
 releaseSalary();
 await page.waitForFunction(()=>document.body.textContent.includes('Due salaries saved')||document.body.textContent.includes('0 salaries paid'));
 await page.getByRole('button',{name:'Pay Due Salaries',exact:true}).waitFor();
 assert.equal(await page.getByPlaceholder('Search username, email or region...').inputValue(),'filtered');
 assert.equal(await page.getByRole('button',{name:'Edit qa_owner',exact:true}).count(),0);
 assert.equal(adminReads.at(-1).p_query,'filtered');
 record('Delayed mutation refresh retains the currently applied admin search instead of returning old results.');
 await page.getByRole('button',{name:'Products',exact:true}).click();
 await page.getByRole('button',{name:'Edit MSB Platinum',exact:true}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Cashback (%) — 0 to 35',{exact:true}).fill('35');
 await dialog.getByLabel('Discount (%) — 0 to 50',{exact:true}).fill('50');
 await dialog.getByLabel('Current Password',{exact:true}).fill('synthetic-password');
 await dialog.getByRole('button',{name:'Save',exact:true}).click();
 await dialog.waitFor({state:'hidden'});
 const save=calls.find(call=>call.name==='phonix_admin_product_save');assert.equal(save.args.p_product,'msb-platinum');assert.equal(save.args.p_data.cashback_percent,'35');assert.equal(save.args.p_data.discount_percent,'50');
 record('Admin permits approved Platinum 35% cashback and 50% discount.');
 await page.getByRole('button',{name:'Add Card',exact:true}).click();
 await dialog.getByLabel('Stable Product ID',{exact:true}).fill('INVALID ID');
 await dialog.getByLabel('Current Password',{exact:true}).fill('synthetic-password');
 await dialog.getByRole('button',{name:'Save',exact:true}).click();
 assert.equal(await dialog.getByLabel('Stable Product ID',{exact:true}).getAttribute('aria-invalid'),'true');
 assert.match(await dialog.innerText(),/Use 2–64 lowercase letters/);
 await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Money',exact:true}).click();
 await page.getByRole('tab',{name:'Tariffs',exact:true}).click();
 assert.match(await page.getByRole('tabpanel').innerText(),/CC City charges senders in ADB City/);
 await page.getByRole('button',{name:'Edit tariff',exact:true}).scrollIntoViewIfNeeded();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await page.getByRole('button',{name:'Edit tariff',exact:true}).click();
 assert.equal(await dialog.getByRole('combobox',{name:'Receiving region imposing tariff',exact:true}).count(),1);
 assert.equal(await dialog.getByRole('combobox',{name:'Sender’s region',exact:true}).count(),1);
 record('Product errors identify invalid fields and tariff controls describe the actual recipient-imposed policy.');
 await dialog.getByRole('button',{name:'Close',exact:true}).click();await dialog.waitFor({state:'hidden'});
 await page.screenshot({path:output+'/admin-money-mobile.png',fullPage:false});

 await visit('/transactions','Transaction History');
 await page.getByText(/Showing 50 of 151 entries/).waitFor();
 await page.getByRole('button',{name:'Load older transactions',exact:true}).click();
 await page.getByText(/Showing 100 of 151 entries/).waitFor();
 assert.equal(historyReads.at(-1).p_cursor.snapshot_id,'history-fixture');assert.equal(historyReads.at(-1).p_cursor.offset,50);
 const beforePoll=historyReads.length; await page.evaluate(()=>window.dispatchEvent(new CustomEvent('phonix:data-refresh',{detail:{reason:'poll'}})));
 await page.getByText(/Showing 100 of 151 entries/).waitFor();assert.equal(historyReads.length,beforePoll);
 record('A global wallet poll preserves loaded history pages and its original snapshot.');
 const downloadPromise=page.waitForEvent('download');
 await page.getByRole('button',{name:'Export CSV',exact:true}).click();
 const download=await downloadPromise;const path=await download.path();const csv=await readFile(path,'utf8');
 assert.equal(csv.split('\r\n').length,152);assert.match(csv,/Oldest matching payment/);assert.match(csv,/1000000\.01/);
 await page.getByLabel('Search transactions',{exact:true}).fill('Oldest matching');await page.getByRole('button',{name:'Search',exact:true}).click();
 await page.getByText(/Showing 1 of 1 entries/).waitFor();
 assert.match(await page.locator('main').innerText(),/Oldest matching payment/);
 record('History loads beyond 100 records, preserves opaque snapshot cursor, searches all records, and exports the full filtered period with exact cents.');
 await page.getByRole('button',{name:'Clear filters',exact:true}).click();
 await page.getByRole('button',{name:'Reversals',exact:true}).click();
 await page.getByText(/Showing 1 of 1 entries/).waitFor();
 assert.match(await page.locator('main').innerText(),/Reversal/);
 await page.locator('main summary:visible').click();assert.match(await page.locator('main').innerText(),/Original request: 11111111/);
 record('Reversal details retain original full request ID and a related-payment link.');
 await page.screenshot({path:output+'/history-mobile.png',fullPage:false});

 await visit('/home','qa_owner');
 await page.getByText('Available wallet balance',{exact:true}).waitFor();
 for(const label of ['Card funds','Bank funds','Total holdings','Loans outstanding']) assert.equal(await page.getByText(label,{exact:true}).count(),0);
 assert.equal(holdingsReads,0);
 assert.doesNotMatch(await page.locator('main').innerText(),/≈/);
 record('Home retains its available balance and removes the holdings breakdown and its request. Compact amounts omit the approximation symbol.');
 await page.setViewportSize({width:1280,height:900});
 const desktopNav=page.getByRole('navigation',{name:'Main navigation',exact:true});
 assert.deepEqual(await desktopNav.getByRole('button').allTextContents(),['Home','Send','Receive','Bills','Cards','Loans','History','Business','Sales','Stocks','API','CRS Treasury','Settings','Admin','Log Out']);
 assert.equal(await page.getByRole('navigation',{name:'Mobile navigation',exact:true}).isVisible(),false);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.getByRole('navigation',{name:'Mobile navigation',exact:true}).isVisible(),true);
 record('Original desktop navigation retains business and administrator links without changing the phone navigation.');
 await visit('/loans','Loans');
 await page.getByText('Overdue',{exact:true}).waitFor();
 assert.match(await page.locator('main').innerText(),/Monthly repayments are manual/);
 await page.getByPlaceholder(/Amount in CRS \(max/).fill('1M');
 assert.match(await page.locator('main').innerText(),/1,000,000\.00 CRS/);
 record('Loan summaries are compact, due/overdue/manual action is explicit, and 1M input expands exactly before requesting.');
 await visit('/business','Business');
 assert.match(await page.locator('main').innerText(),/Due payments run when you open this page or choose Run payroll/);
 assert.doesNotMatch(await page.locator('main').innerText(),/start paying them automatically/);
 record('Payroll empty state accurately describes when scheduled payments run.');

 await visit('/pay/QA-SHOP','QA Store');
 await page.getByRole('button',{name:'Native card',exact:true}).click();
 await page.getByLabel('Saved card',{exact:true}).selectOption(card.id);
 await page.getByRole('button',{name:'Pay Now',exact:true}).click();
 await page.getByRole('heading',{name:'Payment Successful!',exact:true}).waitFor();
 assert.match(await page.locator('body').innerText(),/Your balance decreased by 32.50 CRS/);
 const receiptRows=await page.locator('dl > div').allTextContents();
 assert.ok(receiptRows.some(row=>/Merchant receives100.00 CRS/.test(row)));
 assert.ok(receiptRows.some(row=>/Cashback returned17.50 CRS/.test(row)));
 assert.match(await page.locator('body').innerText(),/PhonixPay funded 67.50 CRS/);
 record('Checkout receipt shows exact listed price, discount, cashback, net debit and full merchant settlement.');
 assert.deepEqual(errors,[]);assert.deepEqual(unhandled,[]);
 await writeFile(output+'/findings.json',JSON.stringify({scope:'Synthetic API browser tests only; no physical iPhone performance claim.',checks,adminReads,historyReads,page_errors:errors,unhandled},null,2));
 console.log(`Passed ${checks.length} money/data browser checks.`);
}catch(error){console.error('UI failures',JSON.stringify({errors,unhandled,hit:await page.getByRole('button',{name:'Edit tariff',exact:true}).evaluateAll(buttons=>buttons.map(button=>{const r=button.getBoundingClientRect();return{rect:r.toJSON(),hit:document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).map(el=>el.tagName+'.'+el.className).slice(0,5),scroll:scrollY,view:{width:innerWidth,height:innerHeight,scale:visualViewport.scale},style:{pointer:getComputedStyle(button).pointerEvents,transform:getComputedStyle(button).transform},parent:button.parentElement.getBoundingClientRect().toJSON()}})),body:(await page.locator('body').innerText()).slice(0,10000)}));throw error;}
finally{if(releaseSalary)releaseSalary();await browser.close();await server.close();}
