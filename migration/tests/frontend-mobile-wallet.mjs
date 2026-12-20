// Synthetic UI regressions for wallet layout, coordinated refresh, navigation,
// optional storage, and reduced motion. No production requests are permitted.
// PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-mobile-wallet.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const repo = fileURLToPath(new URL('../../', import.meta.url));
const output = process.env.TEST_SCREENSHOTS || '/tmp/phonixpay-mobile-ui';
const port = process.env.TEST_PORT || '5195', base = `http://127.0.0.1:${port}`;
const api = 'https://fmodxlwlybwqnptaizkg.supabase.co';
const uid = '11111111-1111-4111-8111-111111111111', now = new Date().toISOString();
const account = { id: uid, username: 'qa_owner', email: 'qa@example.test', region: 'MLC', balance: '1000000000.00', role: 'user', account_type: 'checking', status: 'active', created_at: now };
const catalog = [{ id: 'msb-platinum', region: 'MLC', name: 'MSB Platinum', price_crs: '12500.00', network: 'visa', cashback_percent: '35.00', discount_percent: '50.00', benefits: '35% cashback and 50% payment discount.', is_active: true, artwork_url: '/card-art/msb-platinum.webp', card_category: 'platinum', allowed_regions: ['MLC', 'IQ', 'CC'], minimum_balance_crs: '1000000000.00' }];
const regions = ['ADB', 'CC', 'HUZ', 'IQ', 'MLC', 'RCC'].map(code => ({ code, name: `${code} City`, enabled: true, credit_debit_enabled: true, bank_transfer_enabled: true, citizen_id_min: 0, citizen_id_max: 9999 }));
const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: uid, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), 'fixture-signature'].join('.');
let cards = [], delayCards = 0, failCards = false, calls = [], browser, vite, page;
const errors = [], unhandled = [], findings = { scope: 'Synthetic Chromium mobile/desktop checks, not physical iPhone performance measurements.', checks: [] };
let logs = '';
function reset(count = 3) {
  cards = Array.from({ length: count }, (_, i) => ({ id: `22222222-2222-4222-8222-${String(i+1).padStart(12, '0')}`, product_id: 'msb-platinum', card_category: 'platinum', issuer_region: 'MLC', artwork_url: '/card-art/msb-platinum.webp', balance_crs: '1000000.01', active: true, type: 'credit_visa', nickname: `Card ${i+1}`, color: '', card_number: '5555555555554444', expiry_month: '12', expiry_year: '30', cvv: '123', cardholder_name: 'QA OWNER', is_imported: false, created_at: new Date(Date.now()-i*86400000).toISOString(), spent_crs: '0.00', cashback_crs: '0.00', discounted_crs: '0.00', payments_count: 0, last_spent_at: null }));
  delayCards = 0; failCards = false; calls = [];
}
const record = message => { findings.checks.push(message); console.log('PASS: ' + message); };
async function mock(context, { splash = false, deniedStorage = false } = {}) {
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    if (url.origin !== api) return route.abort();
    if (url.pathname.startsWith('/auth/v1/')) return route.fulfill({ status:200, contentType:'application/json', body:JSON.stringify({ id:uid, email:account.email, role:'authenticated', aud:'authenticated', user_metadata:{} }) });
    const name = url.pathname.split('/').at(-1), args = route.request().postDataJSON();
    calls.push({ name, args, at:Date.now() });
    let result;
    if (name === 'phonix_regions') result = regions;
    else if (name === 'phonix_my_account') result = account;
    else if (name === 'phonix_my_activity') result = { credits_crs:'0.00', debits_crs:'0.00', items:[] };
    else if (name === 'phonix_my_cards') {
      // Snapshot when the request starts, so a later event must queue a fresh
      // read if a payment commits while the original response is still pending.
      result = structuredClone({ cards, catalog, banks:[], account_region:account.region });
      if (delayCards) await new Promise(resolve => setTimeout(resolve, delayCards));
      if (failCards) return route.fulfill({ status:503, contentType:'application/json', body:JSON.stringify({ message:'Connection unavailable.' }) });
    } else if (name === 'phonix_card_manage') {
      const card = cards.find(c => c.id === args.p_card);
      if (card && ['freeze','unfreeze'].includes(args.p_action)) card.active = args.p_action === 'unfreeze';
      if (card && args.p_action === 'rename') card.nickname = args.p_value;
      result = { request_id:args.p_request, kind:'card_manage', created_at:now };
    } else if (name === 'phonix_operation_resolve') result = { request_id:args.p_request, status:'unknown' };
    else if (name === 'phonix_holdings') result = { wallet_balance:account.balance, card_balance:'3000000.03', bank_balance:'0.00', total_holdings:'1003000000.03', outstanding_loans:'0.00', as_of:now };
    else if (name === 'phonix_activity_page') result = { items:[], next_cursor:null,total_count:0,as_of:now };
    else if (name === 'phonix_connections') result = [];
    else if (name === 'phonix_my_integrations') result = {roblox:null,connections:[]};
    else { unhandled.push(name); return route.fulfill({ status:400, contentType:'application/json', body:JSON.stringify({ code:'P0001', message:`Unmocked RPC ${name}` }) }); }
    return route.fulfill({ status:200, contentType:'application/json', body:JSON.stringify(result) });
  });
  await context.addInitScript(({ uid, jwt, email, splash, deniedStorage }) => {
    if (deniedStorage) {
      for (const key of ['localStorage','sessionStorage']) Object.defineProperty(window,key,{ get(){ throw new DOMException('Storage denied','SecurityError'); } });
      return;
    }
    if (!splash) sessionStorage.setItem('phonixpay_splash_shown','true');
    localStorage.setItem('phoenixpay_theme','dark'); localStorage.setItem('phoenixpay_accent','pink');
    localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token',JSON.stringify({ access_token:jwt, refresh_token:'fixture-only', expires_at:Math.floor(Date.now()/1000)+3600, expires_in:3600, token_type:'bearer', user:{ id:uid, email, role:'authenticated', aud:'authenticated', user_metadata:{} } }));
  }, { uid, jwt, email:account.email, splash, deniedStorage });
}
async function openWallet(count) {
  reset(count); await page.goto(`${base}/virtual-cards`);
  await page.locator('[data-wallet-card]').first().waitFor();
  await page.waitForFunction(n => document.querySelectorAll('[data-wallet-card]').length === n,count);
}
async function waitForRefresh() {
  await page.waitForFunction(() => !Array.from(document.querySelectorAll('[role="status"]')).some(e => e.textContent === 'Refreshing balances…'));
}
async function assertNoOverlap() {
  const bounds = await page.locator('[data-wallet-card]').evaluateAll(nodes => nodes.map(n => ({ id:n.dataset.walletCard,expanded:n.dataset.expanded,top:n.getBoundingClientRect().top,bottom:n.getBoundingClientRect().bottom })));
  assert.equal(bounds[0].expanded,'true');
  if (bounds[1]) assert.ok(bounds[1].top >= bounds[0].bottom+15,`next card must be below all selected details: ${JSON.stringify(bounds.slice(0,2))}`);
}
async function capture(name) { await page.screenshot({ path:`${output}/${name}.png`,fullPage:false,animations:'allow',timeout:20000 }); }
async function tap(locator) {
  // A fixed phone navigation bar has a reserved scroll region. Model the
  // user's scroll to the control, then use a real hit-tested click (never force).
  await locator.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await locator.click();
}

try {
  await mkdir(output,{ recursive:true });
  vite = spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',port,'--strictPort'],{ cwd:repo, env:{ ...process.env,VITE_ENABLE_RECOVERY_PREVIEW:'true',VITE_SUPABASE_URL:api,VITE_SUPABASE_PUBLISHABLE_KEY:'synthetic-fixture-only' },stdio:'pipe' });
  vite.stdout.on('data',data => logs += data); vite.stderr.on('data',data => logs += data);
  let started = false;
  for (let i=0;i<150;i++) { try { if ((await fetch(base)).ok) { started=true;break; } } catch {} await new Promise(resolve => setTimeout(resolve,100)); }
  assert.ok(started,'local Vite starts');
  browser = await chromium.launch({ headless:true, executablePath:process.env.CHROMIUM_EXECUTABLE, args:process.env.CHROMIUM_ARGS?JSON.parse(process.env.CHROMIUM_ARGS):['--no-sandbox'] });
  const context = await browser.newContext({ viewport:{width:390,height:844},isMobile:true,hasTouch:true });
  await mock(context); page=await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror',error => errors.push(error.message));

  for (const count of [1,3,10,12]) {
    await openWallet(count);
    assert.deepEqual(await page.locator('[data-wallet-card]').evaluateAll(nodes => nodes.map(n => n.dataset.walletCard)),cards.map(c=>c.id));
    if (count===1) { assert.equal(await page.locator('[data-wallet-card]').first().getAttribute('data-expanded'),'true'); continue; }
    const selectedId=cards[2].id;
    await page.getByRole('button',{name:'Expand Card 3 card',exact:true}).click({position:{x:20,y:20}});
    await page.waitForFunction(id => document.querySelector('[data-wallet-card]')?.getAttribute('data-wallet-card')===id,selectedId);
    await assertNoOverlap();
    await page.getByRole('button',{name:'Collapse Card 3 card',exact:true}).click({position:{x:20,y:20}});
    assert.deepEqual(await page.locator('[data-wallet-card]').evaluateAll(nodes => nodes.map(n => n.dataset.walletCard)),cards.map(c=>c.id));
  }
  record('Wallets with 1, 3, 10 and 12 cards retain newest-first default; selected third card moves first, reserves its full detail height, and restores order on collapse.');

  await openWallet(3);
  await page.getByRole('button',{name:'Expand Card 2 card',exact:true}).click({position:{x:20,y:20}});
  const selected = () => page.locator('[data-wallet-card]').first();
  await selected().getByRole('button',{name:'Show card details',exact:true}).click();
  assert.equal(await selected().locator('.wallet-card-details').count(),1);
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  await selected().getByRole('button',{name:'Edit card name'}).click();
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  const beforeFreeze=calls.length;
  await selected().getByRole('switch',{name:'Freeze Card 2',exact:true}).click();
  await selected().getByRole('switch',{name:'Unfreeze Card 2',exact:true}).waitFor();
  await waitForRefresh();
  assert.equal(await selected().getAttribute('data-wallet-card'),cards[1].id);
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  assert.equal(calls.slice(beforeFreeze).filter(c=>c.name==='phonix_card_manage').length,1);
  assert.equal(calls.slice(beforeFreeze).filter(c=>c.name==='phonix_my_cards').length,1);
  await selected().getByRole('switch',{name:'Unfreeze Card 2',exact:true}).click();
  await selected().getByRole('switch',{name:'Freeze Card 2',exact:true}).waitFor();
  await selected().getByRole('button',{name:'Add funds',exact:true}).click();
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await tap(selected().getByRole('button',{name:'Move funds',exact:true}));
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await tap(selected().getByRole('button',{name:'Delete card',exact:true}));
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  record('Reveal, edit, freeze, add funds, move and delete controls preserve selection. A successful Freeze makes one card mutation and one coordinated card refresh.');

  delayCards=1000;
  await page.evaluate(uid=>window.dispatchEvent(new CustomEvent('phonix:data-refresh',{detail:{userId:uid,reason:'remote'}})),uid);
  await page.getByText('Refreshing balances…',{exact:true}).waitFor();
  assert.equal(await page.locator('.wallet-card-face').count(),3);
  assert.equal(await selected().getAttribute('data-wallet-card'),cards[1].id);
  cards[1].balance_crs='2000000.02';
  await page.evaluate(uid=>window.dispatchEvent(new CustomEvent('phonix:data-refresh',{detail:{userId:uid,reason:'operation'}})),uid);
  await page.waitForFunction(() => document.querySelector('[data-wallet-card]')?.textContent?.includes('2M'));
  await waitForRefresh();
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  await assertNoOverlap();
  await capture('wallet-selected-mobile');
  record('Slow background refresh keeps card faces and selection visible. A payment event arriving during an older read queues a fresh response and shows the new balance.');

  delayCards=0; failCards=true;
  await page.evaluate(uid=>window.dispatchEvent(new CustomEvent('phonix:data-refresh',{detail:{userId:uid,reason:'offline-test'}})),uid);
  await page.getByRole('alert').waitFor();
  assert.equal(await page.locator('.wallet-card-face').count(),3);
  failCards=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>!document.querySelector('[role="alert"]'));
  assert.equal(await selected().getAttribute('data-expanded'),'true');
  record('A failed refresh preserves the displayed wallet and shows an error; reconnect refresh clears it without losing selection.');

  const nav=page.getByRole('navigation',{name:'Mobile navigation',exact:true});
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['Home','Wallet','Payments','Activity','More']);
  await nav.getByRole('button',{name:'More',exact:true}).click();
  const drawer=page.getByRole('dialog');
  for (const name of ['Loans','Stocks','Settings']) assert.equal(await drawer.getByRole('button',{name,exact:true}).count(),1);
  assert.equal(await drawer.getByRole('button',{name:'Admin',exact:true}).count(),0);
  assert.equal(await drawer.getByRole('button',{name:'CRS Treasury',exact:true}).count(),0);
  await drawer.getByRole('button',{name:'Settings',exact:true}).click();
  await page.getByRole('heading',{name:'Settings',exact:true}).waitFor();
  await nav.getByRole('button',{name:'Wallet',exact:true}).click();
  await page.getByRole('heading',{name:'Cards & Banks',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.classList.contains('dark'),document.documentElement.getAttribute('data-accent')]),[true,'pink']);
  await page.reload(); await page.locator('[data-wallet-card]').first().waitFor();
  assert.deepEqual(await page.evaluate(()=>[document.documentElement.classList.contains('dark'),document.documentElement.getAttribute('data-accent')]),[true,'pink']);
  record('Five mobile destinations match the requested floating glass layout. More preserves secondary features and hides privileged tools; saved theme survives navigation, direct wallet entry and reload.');

  for (const width of [320,390,768]) {
    await page.setViewportSize({width,height:844});
    const size=await nav.evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,viewport:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth}));
    assert.ok(size.left>=0&&size.right<=size.viewport&&!size.overflow,`navigation fits ${width}px`);
  }
  for (const width of [1024,1280]) {
    await page.setViewportSize({width,height:900});
    assert.equal(await nav.isVisible(),false);
    const desktop=page.getByRole('navigation',{name:'Main navigation',exact:true});
    assert.equal(await desktop.isVisible(),true);
    assert.deepEqual(await desktop.getByRole('button').allTextContents(),['Home','Send','Receive','Bills','Cards','Loans','History','Stocks','Settings','Log Out']);
    assert.equal(await desktop.getByRole('button',{name:'Cards',exact:true}).getAttribute('aria-current'),'page');
    assert.ok(await page.locator('.wallet-card-face').first().evaluate(el=>el.getBoundingClientRect().width<=461),'Desktop card width is capped at 460px');
  }
  await page.waitForFunction(()=>document.querySelectorAll('[data-wallet-card][data-expanded="true"]').length===3);
  record('Phone navigation fits narrow widths; the original sidebar returns at 1024px and wider with the correct role-gated items and expanded cards.');

  const reduced = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  await mock(reduced,{splash:true}); const reducedPage=await reduced.newPage();
  await reducedPage.goto(`${base}/virtual-cards`); await reducedPage.locator('[data-wallet-card]').first().waitFor();
  assert.equal(await reducedPage.locator('[data-app-shell]').getAttribute('hidden'),null);
  const durations=await reducedPage.locator('[data-wallet-card]').first().evaluate(el=>({animation:getComputedStyle(el).animationDuration,transition:getComputedStyle(el).transitionDuration}));
  assert.ok(parseFloat(durations.animation)<=0.00001&&parseFloat(durations.transition)<=0.00001,JSON.stringify(durations));
  await reduced.close();
  record('Reduced-motion preference skips the animated splash and disables wallet/page CSS motion.');

  const splash = await browser.newContext({viewport:{width:390,height:844}});
  await mock(splash,{splash:true}); const splashPage=await splash.newPage(); calls=[];
  await splashPage.goto(`${base}/virtual-cards`);
  await splashPage.waitForFunction(()=>document.querySelector('[data-app-shell]')?.hasAttribute('hidden')===false);
  await splashPage.locator('[data-wallet-card]').first().waitFor();
  assert.equal(calls.filter(c=>c.name==='phonix_my_account').length,1);
  assert.equal(calls.filter(c=>c.name==='phonix_my_activity').length,1);
  assert.equal(calls.filter(c=>c.name==='phonix_my_cards').length,1);
  await splash.close();
  record('Finishing the splash does not remount the app: one initial account, activity and card read.');

  const blocked = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await mock(blocked,{deniedStorage:true}); const blockedPage=await blocked.newPage();
  const blockedErrors=[]; blockedPage.on('pageerror',e=>blockedErrors.push(e.message));
  await blockedPage.goto(base);
  await blockedPage.getByRole('button',{name:'Log In',exact:true}).waitFor();
  assert.equal((await blockedPage.locator('body').innerText()).includes('Create Account'),true);
  assert.deepEqual(blockedErrors,[]);
  await blocked.close();
  record('Blocked local/session preference storage still renders the entry screen; no blank application or uncaught render error.');

  assert.deepEqual(errors,[]); assert.deepEqual([...new Set(unhandled)],[]);
  await writeFile(`${output}/findings.json`,JSON.stringify(findings,null,2)+'\n');
} catch(error) { console.error(logs.slice(-4000)); console.error('Unhandled RPCs:',[...new Set(unhandled)]); console.error('Page errors:',errors); throw error; }
finally { await browser?.close(); vite?.kill('SIGTERM'); }
