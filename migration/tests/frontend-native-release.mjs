// Focused release UI test: mobile admin saves, artwork fallbacks, payout, and guest native retry. Synthetic fixtures only; no Supabase mutation.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node migration/tests/frontend-restoration.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5173';
const output = process.env.TEST_SCREENSHOTS || '/tmp/phonixpay-native-release-ui';
await mkdir(output, { recursive: true });
const uid = '11111111-1111-4111-8111-111111111111';
const now = new Date().toISOString();
const account = { id: uid, username: 'qa_owner', email: 'qa@example.test', region: 'RCC', balance: '12345678901234.56', role: 'admin', account_type: 'business', status: 'active', created_at: now, is_crs_manager: true, credit_score:72, credit_score_override:null, salary_crs: '0.00', salary_frequency: 'monthly', card_count: 1 };
const regions = ['CC','ADB','IQ','QI','NEX','BCC','HUZ','CV','MLC','CR','SUS','RCC','NMC'].map(code=>({ code, name:code+' City', enabled:true, credit_debit_enabled:true, bank_transfer_enabled:true, citizen_id_min:0, citizen_id_max:9999 }));
const activity = { credits_crs:'250.00', debits_crs:'30.00', items:[
  { id:'qa_payout',request_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',kind:'admin_payout',delta_crs:'25.00',balance_crs:account.balance,created_at:now,description:'Synthetic event prize',counterparty:'PhonixPay Payout',type:'received' },
  { id:'qa_sent', request_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', kind:'transfer_sent', delta_crs:'-30.00',balance_crs:account.balance,created_at:now,description:'Payment to QA Friend',type:'sent' },
  { id:'qa_received',kind:'transfer_received',delta_crs:'100.00',balance_crs:account.balance,created_at:now,description:'Payment from QA Friend',type:'received' },
  { id:'qa_sale',kind:'checkout_sale',delta_crs:'150.00',balance_crs:account.balance,created_at:now,description:'QA product sale',type:'sale' },
] };
const product = { id:'rsc',region:'RCC',name:'RCC Card',price_crs:'500.00',network:'Mastercard',cashback_percent:'5.00',discount_percent:'10.00',benefits:'RCC rewards',is_active:true };
const card = { id:'22222222-2222-4222-8222-222222222222',product_id:'rsc',balance_crs:'1000.00',active:true,type:'mastercard',nickname:'QA RCC Card',color:'from-emerald-600 to-emerald-800',card_number:'5555555555554444',expiry_month:'12',expiry_year:'30',cvv:'123',cardholder_name:'QA OWNER',is_imported:false,created_at:now,spent_crs:'20.00',cashback_crs:'1.00',discounted_crs:'2.00',payments_count:1,last_spent_at:now };
const checkout = { id:'33333333-3333-4333-8333-333333333333',checkout_code:'QA-SHOP',product_name:'QA product',store_name:'QA Store',price:'10.00',currency:'CRS',category:'Digital Products',product_image_url:null,store_logo_url:null,bg_color:'#ffffff',button_color:'#000000',button_text_color:'#ffffff',button_text:'Pay Now',custom_css:null,custom_html:null,redirect_url:null,stripe_checkout_url:null,gpay_checkout_url:null,billing_frequency:null,payment_methods:{wallet:{enabled:true},cards:{enabled:true}},is_active:true,created_at:now };
const snapshot = { stats:{user_count:1,total_balance_crs:account.balance,card_count:1,loan_outstanding_crs:'0.00'},users:[account],regions,card_products:[product],stocks:[],promotions:[],treasury:{},managers:[],audit:[],loans:[],banks:[],checkouts:[],transactions:activity.items,tariffs:[] };
const fixture = {
  phonix_regions:regions, phonix_my_account:account, phonix_my_activity:activity, phonix_my_cards:{cards:[card],catalog:[product],banks:[]},
  phonix_my_loans:{snapshot:{credit_score:72,volume_30d_crs:'10000.00',daily_volume_crs:'1000.00',transactions_30d:15,transactions_24h:3,outstanding_crs:'0.00',max_loan_crs:'100000.00',eligible_loan_crs:'1000.00'},loans:[]},
  phonix_my_checkouts:{checkouts:[checkout],account_type:'business'},phonix_checkout_get:checkout,
  phonix_admin_snapshot:snapshot,phonix_admin_restore_candidates:[],phonix_legacy_wallets:{cards:[],banks:[]},
  phonix_crs_snapshot:{treasury:{balance_crs:'10000.00',issued_crs:'10000.00',distributed_crs:'0.00'},limits:{used_crs:'0.00',limit_crs:'10000000.00',remaining_crs:'10000000.00'},operations:[]},
  phonix_my_business:{employees:[],balance:account.balance,account_type:'business'},phonix_my_sales:{sales:[],api_payments:[]},
  phonix_api_settings:{key_prefix:null,key_created_at:null,checkouts:[checkout]},phonix_my_integrations:{roblox:null,connections:[]},phonix_my_registered_apps:{apps:[]},
  phonix_my_products:{stocks:[],stock_history:[]},phonix_my_bills:[],
};
fixture.phonix_crs_economy={health_score:90,pressure_usd:'0',printed_today_crs:'15000000.00',total_issued_crs:'25000000.00',volume_today_crs:'100.00',history:[]};
fixture.phonix_transaction_lookup={items:[activity.items[0]]};
fixture.phonix_admin_restore_candidates=[
 {target_id:'a',legacy_id:'a',username:'already_restored',old_username:'already_restored',region:'RCC',old_region:'RCC',current_crs:'1',effective_crs:'1',restored:true},
 {target_id:'b',legacy_id:'b',username:'awaiting_restore',old_username:'awaiting_restore',region:'RCC',old_region:'RCC',current_crs:'1',effective_crs:'1',restored:false},
];
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const calls=[],unhandled=[],errors=[],uploads=[];
await context.route('**/rest/v1/rpc/*',async route=>{
 const name=new URL(route.request().url()).pathname.split('/').pop();const args=route.request().postDataJSON();let result=fixture[name];
 if(['phonix_admin_account_update','phonix_admin_tariff_save','phonix_admin_product_save','phonix_admin_payout','phonix_crs_operate'].includes(name)){
  calls.push({name,args});result={request_id:args.p_request,kind:name.replace('phonix_',''),created_at:now};
  if(name==='phonix_admin_account_update')Object.assign(account,args.p_changes);
  if(name==='phonix_admin_product_save')Object.assign(product,args.p_data);
  if(name==='phonix_admin_tariff_save')snapshot.tariffs=[{from_club:args.p_from,to_club:args.p_to,rate:args.p_rate}];
 }
 if(result===undefined){unhandled.push(name);await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Unmocked RPC '+name})});return;}
 await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
});
await context.route('**/storage/v1/object/**',async route=>{
 if(route.request().method()==='POST'){uploads.push({url:route.request().url(),body:route.request().postDataBuffer()?.toString('latin1')||''});await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({Key:'synthetic-art'})});}
 else await route.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
});
await context.route('**/auth/v1/**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:uid,email:account.email,role:'authenticated',aud:'authenticated',user_metadata:{}})}));
const jwt=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture-signature'].join('.');
await context.addInitScript(({jwt,uid,email})=>{
 sessionStorage.setItem('phonixpay_splash_shown','true');localStorage.setItem('phoenixpay_hide_balance','false');
 localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture-only',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email,role:'authenticated',aud:'authenticated',user_metadata:{}}}));
 // Exercise browsers that lack bitmap decode/WebP encode without changing app code.
 window.createImageBitmap=undefined;
 const original=HTMLCanvasElement.prototype.toBlob;
 HTMLCanvasElement.prototype.toBlob=function(callback){return original.call(this,callback,'image/png');};
},{jwt,uid,email:account.email});
const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
const visit=async(path,heading)=>{await page.goto(base+path);await page.getByRole('heading',{name:heading,exact:true}).first().waitFor({timeout:25000});};
const last=name=>calls.filter(call=>call.name===name).at(-1)?.args;
const dialog=page.getByRole('dialog');
try{
 await visit('/admin','Admin Panel');
 await page.getByRole('button',{name:'Edit qa_owner',exact:true}).tap();
 await dialog.getByLabel('Balance (CRS)',{exact:true}).fill('1.25M');
 await dialog.getByLabel('Credit score (1–99; blank = automatic)',{exact:true}).fill('99');
 await dialog.getByLabel('Region',{exact:true}).tap();
 for(const retired of ['CR','BCC','CV','NMC'])assert.equal(await page.getByRole('option',{name:retired+' City',exact:true}).count(),0);
 await page.getByRole('option',{name:'QI City',exact:true}).tap();
 await dialog.getByRole('button',{name:'Save Changes',exact:true}).tap();await dialog.waitFor({state:'hidden'});
 assert.equal(last('phonix_admin_account_update').p_changes.balance,'1250000.00');
 assert.equal(last('phonix_admin_account_update').p_changes.credit_score_override,99);
 assert.equal(last('phonix_admin_account_update').p_reason,'Administrator account update');
 assert.equal(last('phonix_admin_account_update').p_expected_balance,'12345678901234.56');
 await page.getByRole('button',{name:'Edit qa_owner',exact:true}).tap();
 await dialog.getByLabel('Credit score (1–99; blank = automatic)',{exact:true}).fill('100');
 const beforeInvalid=calls.length;
 await dialog.getByRole('button',{name:'Save Changes',exact:true}).tap();
 await dialog.getByText('Credit score must be 1–99, or blank for automatic.',{exact:true}).waitFor();assert.equal(calls.length,beforeInvalid);
 await dialog.getByLabel('Credit score (1–99; blank = automatic)',{exact:true}).fill('');
 await dialog.getByRole('button',{name:'Save Changes',exact:true}).tap();await dialog.waitFor({state:'hidden'});assert.equal(last('phonix_admin_account_update').p_changes.credit_score_override,null);
 await page.screenshot({path:output+'/admin-mobile.png',fullPage:true,animations:'disabled'});

 await page.getByRole('tab',{name:'Tariffs',exact:true}).tap();await page.getByRole('button',{name:'Set Tariff',exact:true}).tap();
 await dialog.getByLabel('Tariff (%) — 0 to 1000',{exact:true}).fill('1000');await dialog.getByRole('button',{name:'Save',exact:true}).tap();await dialog.waitFor({state:'hidden'});assert.equal(last('phonix_admin_tariff_save').p_rate,'10.00000000');
 await page.getByRole('button',{name:'Edit tariff',exact:true}).tap();assert.equal(await dialog.getByLabel('Tariff (%) — 0 to 1000',{exact:true}).inputValue(),'1000');
 await dialog.getByLabel('Tariff (%) — 0 to 1000',{exact:true}).fill('1000.01');await dialog.getByRole('button',{name:'Save',exact:true}).tap();await dialog.getByText('Enter a tariff from 0 to 1000 percent.',{exact:true}).waitFor();
 await dialog.getByLabel('Tariff (%) — 0 to 1000',{exact:true}).fill('0.5');await dialog.getByRole('button',{name:'Save',exact:true}).tap();await dialog.waitFor({state:'hidden'});assert.equal(last('phonix_admin_tariff_save').p_rate,'0.00500000');

 await page.getByRole('tab',{name:'Cards',exact:true}).tap();await page.getByRole('button',{name:'Edit RCC Card',exact:true}).tap();
 await dialog.getByLabel('Purchase Price (CRS)',{exact:true}).fill('250');await dialog.getByLabel('Cashback (%)',{exact:true}).fill('7.5');
 await dialog.getByLabel('Card artwork (gallery)',{exact:true}).setInputFiles({name:'gallery.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
 await dialog.getByAltText('Card artwork preview').waitFor();assert.equal(uploads.length,1);assert.ok(uploads[0].url.endsWith('.png'));assert.match(uploads[0].body,/image\/png/);
 await dialog.getByLabel('Current Password',{exact:true}).fill('synthetic-password');
 await page.screenshot({path:output+'/artwork-mobile.png',fullPage:true,animations:'disabled'});
 await dialog.getByRole('button',{name:'Save',exact:true}).tap();await dialog.waitFor({state:'hidden'});
 assert.equal(last('phonix_admin_product_save').p_data.price_crs,'250.00');assert.equal(last('phonix_admin_product_save').p_data.cashback_percent,'7.5');assert.ok(last('phonix_admin_product_save').p_data.artwork_url.endsWith('.png'));

 await page.getByRole('tab',{name:'Restore',exact:true}).tap();await page.getByText('awaiting_restore',{exact:true}).waitFor();assert.deepEqual(await page.locator('article strong').allTextContents(),['awaiting_restore','already_restored']);
 await page.getByRole('tab',{name:'CRS Treasury',exact:true}).tap();await page.getByRole('heading',{name:'CRS Currency Desk',exact:true}).waitFor();
 await page.getByRole('tab',{name:'Print CRS',exact:true}).tap();await page.getByRole('button',{name:'500,000 CRS',exact:true}).tap();assert.equal(await page.getByLabel('Amount in CRS',{exact:true}).inputValue(),'500000');
 await page.getByLabel('Amount in CRS',{exact:true}).fill('25000000');await page.getByLabel('Issuance reason',{exact:true}).fill('Synthetic issue above old daily cap');await page.getByRole('button',{name:'Print CRS',exact:true}).tap();
 await page.getByText('Treasury operation completed',{exact:true}).waitFor();assert.equal(last('phonix_crs_operate').p_amount,'25000000');
 await page.getByRole('tab',{name:'Account funding',exact:true}).tap();await page.getByLabel('Recipient username',{exact:true}).fill('qa_owner');await page.getByLabel('Amount in CRS',{exact:true}).fill('10000001');await page.getByLabel('Reason',{exact:true}).fill('Too much for funding');assert.equal(await page.getByRole('button',{name:'Add CRS funds',exact:true}).isDisabled(),true);

 await page.getByRole('tab',{name:'Payout',exact:true}).tap();await page.getByLabel('Recipient username',{exact:true}).fill('qa_owner');await page.getByLabel('Amount (CRS)',{exact:true}).fill('1.2M');await page.getByLabel('Reason',{exact:true}).fill('Synthetic event prize');await page.getByRole('button',{name:'Send Payout',exact:true}).tap();await page.getByText('Payout saved',{exact:true}).waitFor();assert.equal(last('phonix_admin_payout').p_amount,'1200000.00');assert.equal(last('phonix_admin_payout').p_reason,'Synthetic event prize');
 await visit('/home','qa_owner');await page.getByText('Received from PhonixPay Payout',{exact:true}).waitFor();await page.getByText('Payout reason',{exact:true}).tap();await page.getByText('Synthetic event prize',{exact:true}).waitFor();assert.ok(page.url().endsWith('/home'));
 await visit('/transactions','Transaction History');await page.locator('summary:visible').filter({hasText:'Payout reason'}).tap();await page.getByText('Synthetic event prize',{exact:true}).last().waitFor();
 await page.setViewportSize({width:1440,height:1000});await page.locator('summary:visible').filter({hasText:'Payout reason'}).click();await page.getByText('Synthetic event prize',{exact:true}).first().waitFor();await page.screenshot({path:output+'/payout-history-desktop.png',fullPage:true,animations:'disabled'});
 await visit('/transaction-lookup','Find Transaction');await page.getByPlaceholder('Enter transaction or receipt ID').fill('dddddddd-dddd-4ddd-8ddd-dddddddddddd');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('PhonixPay Payout',{exact:true}).waitFor();await page.getByText('Payout reason',{exact:true}).click();await page.getByText('Synthetic event prize',{exact:true}).waitFor();
 assert.deepEqual(unhandled,[]);assert.deepEqual(errors,[]);

 const guest=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const nativeCalls=[],nativeHeaders=[];let checkoutStatus='pending',failRead=false,releaseFirstResponse,markFirstStarted;const firstStarted=new Promise(resolve=>{markFirstStarted=resolve});
 await guest.addInitScript(()=>sessionStorage.setItem('phonixpay_splash_shown','true'));
 await guest.route('**/auth/v1/**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:uid,email:account.email,role:'authenticated',aud:'authenticated',user_metadata:{}})}));
 await guest.route('**/rest/v1/rpc/*',async route=>{
  const name=new URL(route.request().url()).pathname.split('/').pop();const args=route.request().postDataJSON();let result;
  if(name==='phonix_regions')result=regions;
  else if(['phonix_my_account','phonix_my_activity','phonix_my_cards'].includes(name))result=fixture[name];
  else if(name==='phonix_checkout_get'||name==='phonix_api_payment_get'){
   if(failRead){await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Checkout inactive'})});return;}
   result={...checkout,status:checkoutStatus,expires_at:'2099-01-01T00:00:00Z'};
  }else if(name==='phonix_native_checkout_pay'){
   nativeCalls.push(args);nativeHeaders.push(await route.request().allHeaders());
   if(nativeCalls.length===1){markFirstStarted();await new Promise(resolve=>{releaseFirstResponse=resolve});checkoutStatus='completed';await route.abort('failed');return;}
   result={kind:'checkout_payment',request_id:args.p_request,payment_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',checkout_id:checkout.id,api_payment_id:args.p_details.api_payment_id,amount_crs:'10.00',created_at:now};
  }else{unhandled.push(name);await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Unmocked guest RPC '+name})});return;}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
 });
 const guestPage=await guest.newPage();guestPage.on('pageerror',error=>errors.push(error.message));const paymentPath='/pay/QA-SHOP?payment_id=ffffffff-ffff-4fff-8fff-ffffffffffff';
 const fillCard=async(target=guestPage)=>{
  await target.getByLabel('PhonixPay card number',{exact:true}).fill('5555555555554444');await target.getByLabel('Expiry month',{exact:true}).fill('12');await target.getByLabel('Expiry year',{exact:true}).fill('30');await target.getByLabel('PhonixPay security code',{exact:true}).fill('123');await target.getByLabel('Name on card',{exact:true}).fill('SYNTHETIC CARDHOLDER');
 };
 await guestPage.goto(base+paymentPath);await guestPage.getByLabel('PhonixPay card number',{exact:true}).waitFor();await guestPage.getByPlaceholder('Email or mobile phone number').fill('guest@example.test');await fillCard();
 await guestPage.screenshot({path:output+'/native-checkout-mobile.png',fullPage:true,animations:'disabled'});
 const rival=await guest.newPage();await rival.goto(base+paymentPath);await rival.getByLabel('PhonixPay card number',{exact:true}).waitFor();await rival.getByPlaceholder('Email or mobile phone number').fill('other-tab@example.test');await fillCard(rival);
 await guestPage.getByRole('button',{name:'Pay Now',exact:true}).tap();await firstStarted;
 await rival.getByRole('button',{name:/^(Pay Now|Retry same request)$/}).tap();await rival.getByRole('alert').filter({hasText:'already processing in another tab'}).waitFor();assert.equal(nativeCalls.length,1);releaseFirstResponse();
 await guestPage.getByRole('button',{name:'Retry same request',exact:true}).waitFor();await rival.close();
 const pendingText=await guestPage.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('phonix_native_checkout_')).map(([,value])=>value).join(''));assert.ok(!pendingText.includes('5555555555554444'));assert.ok(!pendingText.includes('SYNTHETIC CARDHOLDER'));assert.ok(!pendingText.includes('security'));assert.ok(!pendingText.includes('holder'));
 // Completed API link must still permit confirmation after a reload.
 await guestPage.reload();await guestPage.getByRole('button',{name:'Retry same request',exact:true}).waitFor();assert.equal(await guestPage.getByPlaceholder('Email or mobile phone number').isDisabled(),true);assert.equal(await guestPage.getByPlaceholder('Email or mobile phone number').inputValue(),'guest@example.test');assert.equal(await guestPage.getByLabel('PhonixPay card number',{exact:true}).inputValue(),'');
 // Signing in must not change the native RPC to an authenticated role.
 await guestPage.evaluate(({jwt,uid,email})=>localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture-only',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email,role:'authenticated',aud:'authenticated',user_metadata:{}}})),{jwt,uid,email:account.email});
 // Recovery also works when the merchant disables the checkout after charging.
 failRead=true;await guestPage.reload();await guestPage.getByRole('heading',{name:'Checkout Unavailable',exact:true}).waitFor();await fillCard();await guestPage.getByRole('button',{name:'Retry same request',exact:true}).tap();await guestPage.getByRole('heading',{name:'Payment Successful!',exact:true}).waitFor();
 assert.equal(nativeCalls.length,2);assert.equal(nativeHeaders[1].authorization,'Bearer '+nativeHeaders[1].apikey);assert.notEqual(nativeHeaders[1].authorization,'Bearer '+jwt);assert.equal(nativeCalls[1].p_request,nativeCalls[0].p_request);assert.deepEqual(nativeCalls[1].p_details,nativeCalls[0].p_details);assert.equal(nativeCalls[1].p_expected_price,nativeCalls[0].p_expected_price);assert.equal(nativeCalls[1].p_number,'5555555555554444');
 assert.equal(await guestPage.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('phonix_native_checkout_')).length),0);
 assert.deepEqual(unhandled,[]);assert.deepEqual(errors,[]);await guest.close();
 console.log('PASS: mobile account save/credit score, retired regions, percentage tariffs, Safari gallery fallback, custom pricing/cashback, restoration order, unlimited issuance with funding limit, payout reason on all views, guest native checkout, cross-tab locking, anonymous authorization after sign-in, and reload-safe recovery.');
}catch(error){console.error(JSON.stringify({unhandled,errors,url:page.url(),body:(await page.locator('body').innerText()).slice(0,3000)}));await page.screenshot({path:output+'/failure.png',fullPage:true,animations:'disabled'});throw error;}finally{await browser.close();}
