// Browser smoke test using synthetic RPC fixtures only. Does not mutate Supabase.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node migration/tests/frontend-restoration.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5173';
const output = process.env.TEST_SCREENSHOTS || '/tmp/phonixpay-restoration-ui';
await mkdir(output, { recursive: true });
const uid = '11111111-1111-4111-8111-111111111111';
const now = new Date().toISOString();
const account = { id: uid, username: 'qa_owner', email: 'qa@example.test', region: 'RCC', balance: '12345678901234.56', role: 'admin', account_type: 'business', status: 'active', created_at: now, is_crs_manager: true, salary_crs: '0.00', salary_frequency: 'monthly', card_count: 1 };
const regions = ['CC','ADB','IQ','QI','NEX','BCC','HUZ','CV','MLC','CR','SUS','RCC','NMC'].map(code=>({ code, name:code+' City', enabled:true, credit_debit_enabled:true, bank_transfer_enabled:true, citizen_id_min:0, citizen_id_max:9999 }));
const activity = { credits_crs:'250.00', debits_crs:'30.00', items:[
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
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const context = await browser.newContext({viewport:{width:1440,height:1000}});
let lastAdminChange;
const unhandled=[], errors=[];
await context.route('**/rest/v1/rpc/*', async route=>{
  const name=new URL(route.request().url()).pathname.split('/').pop();
  let result=fixture[name];
  if(name==='phonix_admin_account_update'){
    const args=route.request().postDataJSON();lastAdminChange=args;
    Object.assign(account,args.p_changes);
    result={request_id:args.p_request,kind:'admin_account_update',created_at:now};
  }
  if(result===undefined){unhandled.push(name);await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Unmocked RPC '+name})});return;}
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(result)});
});
await context.route('**/auth/v1/**',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:uid,email:account.email,role:'authenticated',aud:'authenticated',user_metadata:{}})}));
const jwt = [Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:uid,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'fixture-signature'].join('.');
await context.addInitScript(({jwt,uid,email})=>{
  sessionStorage.setItem('phonixpay_splash_shown','true');localStorage.setItem('phoenixpay_hide_balance','false');
  localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token',JSON.stringify({access_token:jwt,refresh_token:'fixture-only',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email,role:'authenticated',aud:'authenticated',user_metadata:{}}}));
},{jwt,uid,email:account.email});
const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
const visit=async(path,heading)=>{await page.goto(base+path);await page.getByRole('heading',{name:heading,exact:true}).first().waitFor({timeout:25000});};
try {
  await visit('/home','qa_owner');
  await page.getByText('Recent Activity',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Sent',exact:true}).click();
  assert.equal(await page.getByText('Payment to QA Friend',{exact:true}).count(),1);
  assert.equal(await page.getByText('Payment from QA Friend',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Received',exact:true}).click();
  assert.equal(await page.getByText('Payment from QA Friend',{exact:true}).count(),1);
  await page.getByRole('button',{name:'Sales',exact:true}).last().click();
  assert.equal(await page.getByText('QA product sale',{exact:true}).count(),1);
  await page.getByRole('button',{name:'All',exact:true}).click();
  await page.screenshot({path:output+'/home-desktop.png',fullPage:true,animations:'disabled'});
  assert.equal(await page.getByText('Soon',{exact:true}).count(),0);

  await visit('/admin','Admin Panel');
  await page.getByRole('button',{name:'Edit qa_owner',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Balance (CRS)',{exact:true}).fill('1.25M');
  await dialog.getByLabel('Region',{exact:true}).click();
  await page.getByRole('option',{name:'QI City',exact:true}).click();
  await dialog.getByLabel('Reason (optional)',{exact:true}).fill('Synthetic browser verification');
  await dialog.getByRole('button',{name:'Save Changes',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(lastAdminChange.p_changes.balance,'1250000.00');
  assert.equal(lastAdminChange.p_changes.region,'QI');
  assert.equal(lastAdminChange.p_expected_balance,'12345678901234.56');
  assert.ok(lastAdminChange.p_request);
  await page.screenshot({path:output+'/admin-desktop.png',fullPage:true,animations:'disabled'});

  await visit('/virtual-cards','Cards & Banks');
  for(const tab of ['Cards','Banks','Checkout'])assert.equal(await page.getByRole('tab',{name:tab,exact:true}).count(),1);
  await page.getByRole('tab',{name:'Checkout',exact:true}).click();await page.getByText('QA product',{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'Create Checkout',exact:true}).click();
  await page.getByRole('heading',{name:'Create Checkout',exact:true}).waitFor();
  await page.screenshot({path:output+'/checkout-editor-desktop.png',fullPage:true,animations:'disabled'});
  await visit('/loans','Loans');
  await page.getByText('1,000.00 CRS',{exact:false}).first().waitFor();
  await visit('/bills','Pay Bills');
  await visit('/business','Business');
  await visit('/sales-history','Sales');
  await visit('/api-docs','API & Integration');
  await page.getByRole('tab',{name:'Connected Apps',exact:true}).click();
  await visit('/settings','Settings');
  await page.getByText('Roblox Account',{exact:true}).waitFor();
  await visit('/pay/QA-SHOP','QA Store');
  await page.getByRole('heading',{name:'Payment',exact:true}).waitFor();
  await page.screenshot({path:output+'/pay-desktop.png',fullPage:true,animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  for(const [path,heading]of[['/home','qa_owner'],['/admin','Admin Panel'],['/virtual-cards','Cards & Banks'],['/pay/QA-SHOP','QA Store']]){
    await visit(path,heading);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Horizontal overflow on '+path);
    await page.screenshot({path:output+'/'+(path.includes('pay/')?'pay':path.slice(1))+'-mobile.png',fullPage:true,animations:'disabled'});
  }
  assert.deepEqual(unhandled,[]);assert.deepEqual(errors,[]);
  console.log('PASS: Home filters, navigation, exact admin changes, cards/banks/checkout, loans, bills, business, sales, APIs, settings, checkout and mobile layouts. Synthetic fixtures only.');
} finally { await context.close(); await browser.close(); }
// Signed-out RCC sign-up and connection redirect use a clean isolated browser context.
const browser2=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox']});
const context2=await browser2.newContext({viewport:{width:390,height:844}});
await context2.addInitScript(()=>sessionStorage.setItem('phonixpay_splash_shown','true'));
await context2.route('**/rest/v1/rpc/phonix_regions',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(regions)}));
const page2=await context2.newPage();
try{
  await page2.goto(base+'/register');await page2.getByRole('heading',{name:'Create Account',exact:true}).waitFor();
  await page2.getByRole('combobox').click();await page2.getByRole('option',{name:'RCC City',exact:true}).click();
  assert.equal(await page2.getByRole('option',{name:/RSC|RLC/}).count(),0);
  await page2.screenshot({path:output+'/registration-mobile.png',fullPage:true,animations:'disabled'});
  await page2.goto(base+'/connect?client_id=fixture');
  await page2.waitForURL('**/login?redirect=*');
  assert.equal(new URL(page2.url()).searchParams.get('redirect'),'/connect?client_id=fixture');
  console.log('PASS: RCC region on sign-up and safe connected-app login return.');
}finally{await context2.close();await browser2.close();}
