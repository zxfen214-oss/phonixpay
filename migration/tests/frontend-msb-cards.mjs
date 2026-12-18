// MSB catalogue and purchase UI regression checks. Every API request is synthetic.
// Usage: PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-msb-cards.mjs
// Starts Vite locally unless TEST_BASE_URL is supplied. Real card art is served from public/card-art.
// TEST_PHASE=artwork, admin, or eligibility allows focused reruns after a scoped change; the default runs all checks.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const repo = fileURLToPath(new URL('../../', import.meta.url));
const output = process.env.TEST_SCREENSHOTS || '/tmp/phonixpay-msb-cards-ui';
const port = process.env.TEST_PORT || '5192';
const base = process.env.TEST_BASE_URL || `http://127.0.0.1:${port}`;
const api = 'https://fmodxlwlybwqnptaizkg.supabase.co';
await mkdir(output, { recursive: true });
const now = new Date().toISOString(), uid = '11111111-1111-4111-8111-111111111111';
const account = { id: uid, username: 'qa_owner', email: 'qa@example.test', region: 'MLC', balance: '1000000000.00', role: 'user', account_type: 'checking', status: 'active', created_at: now };
const regions = ['ADB', 'CC', 'HUZ', 'IQ', 'MLC', 'RCC'].map(code => ({ code, name: `${code} City`, enabled: true, credit_debit_enabled: true, bank_transfer_enabled: true, citizen_id_min: 0, citizen_id_max: 9999 }));
const oldProduct = (id, region, name) => ({ id, region, name, price_crs: '10.00', network: 'visa', cashback_percent: '5.00', discount_percent: '2.50', benefits: 'Existing regional card benefits', is_active: true, artwork_url: null, card_category: null, allowed_regions: null, minimum_balance_crs: '0.00', purchase_eligible: true, eligibility_code: null, eligibility_reason: null });
const originalProducts = [oldProduct('adb-debit', 'ADB', 'ADB Debit'), oldProduct('cc', 'CC', 'CC Card'), oldProduct('huz', 'HUZ', 'HUZ Card'), oldProduct('iq', 'IQ', 'IQ Platinum'), oldProduct('mlc', 'MLC', 'MLC Card'), oldProduct('rsc', 'RCC', 'RCC Card')];
const newProducts = [
  ['credit', '100.00', '0.00'], ['debit', '100.00', '0.00'],
  ['business', '5000.00', '5000000.00'], ['platinum', '12500.00', '1000000000.00'],
].map(([category, price, minimum]) => ({ ...oldProduct(`msb-${category}`, 'MLC', `MSB ${category[0].toUpperCase()}${category.slice(1)}`), price_crs: price, minimum_balance_crs: minimum, card_category: category, allowed_regions: ['MLC', 'IQ', 'CC'], benefits: '5% cashback and 2.5% payment discount.' }));
let catalog = [], cards = [], omitAccountRegion = false;
const calls = [], unhandled = [], errors = [];
const findings = { scope: 'Synthetic browser fixtures only; no production API calls or financial mutations.', checks: [], artwork: [] };
const phase = process.env.TEST_PHASE || 'all';
assert.ok(['all', 'eligibility', 'artwork', 'admin'].includes(phase), 'TEST_PHASE must be all, eligibility, artwork or admin');
const runPhase = name => phase === 'all' || phase === name;
const makeCard = product => ({ id: '22222222-2222-4222-8222-222222222222', product_id: product.id, card_category: product.card_category, issuer_region: product.region, artwork_url: null, balance_crs: '0.00', active: true, type: 'debit_visa', nickname: product.name, color: 'from-blue-600 to-blue-800', card_number: '5555555555554444', expiry_month: '12', expiry_year: '30', cvv: '123', cardholder_name: 'QA OWNER', is_imported: false, created_at: now, spent_crs: '0.00', cashback_crs: '0.00', discounted_crs: '0.00', payments_count: 0, last_spent_at: null });
const cents = value => BigInt(value.replace('.', ''));
const decimal = value => `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'), Buffer.from(JSON.stringify({ sub: uid, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'fixture-signature'].join('.');
let vite, logs = '', browser, page;
const record = message => { findings.checks.push(message); console.log('PASS: ' + message); };
async function screenshot(path) {
  await page.bringToFront();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  try { await page.screenshot({ path, fullPage: false, animations: 'allow', timeout: 20000 }); }
  catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    // Packaged headless Chromium can miss its first capture after a large modal scroll.
    await page.screenshot({ path, fullPage: false, animations: 'allow', timeout: 20000 });
  }
}

async function mockContext(context) {
  // Block external requests except the local app and these fulfilled API fixtures.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    if (url.origin !== api) return route.abort();
    if (url.pathname.startsWith('/auth/v1/')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: uid, email: account.email, role: 'authenticated', aud: 'authenticated', user_metadata: {} }) });
    const name = url.pathname.split('/').at(-1), args = route.request().postDataJSON();
    let result;
    if (name === 'phonix_regions') result = regions;
    else if (name === 'phonix_my_account') result = account;
    else if (name === 'phonix_my_activity') result = { credits_crs: '0.00', debits_crs: '0.00', items: [] };
    else if (name === 'phonix_my_cards') result = { cards, catalog, banks: [], ...(omitAccountRegion ? {} : { account_region: account.region }) };
    else if (name === 'phonix_admin_snapshot') result = { stats: {}, users: [], regions, card_products: catalog.map(p => ({ ...p, minimum_balance_crs: Number(p.minimum_balance_crs) })), stocks: [], promotions: [], treasury: {}, managers: [], audit: [], loans: [], banks: [], checkouts: [], transactions: [], tariffs: [] };
    else if (name === 'phonix_card_purchase') {
      calls.push({ name, args });
      const product = catalog.find(p => p.id === args.p_product);
      assert.ok(product, 'purchase refers to a stable catalogue ID');
      cards = [makeCard(product)];
      account.balance = decimal(cents(account.balance) - cents(product.price_crs));
      result = { request_id: args.p_request, kind: 'card_purchase', created_at: now };
    } else if (name === 'phonix_admin_product_save') {
      calls.push({ name, args });
      Object.assign(catalog.find(p => p.id === args.p_product), args.p_data);
      result = { request_id: args.p_request, kind: 'admin_product_save', created_at: now };
    } else {
      unhandled.push(name);
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: `Unmocked RPC ${name}` }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
  });
  await context.addInitScript(({ uid, jwt, email }) => {
    sessionStorage.setItem('phonixpay_splash_shown', 'true');
    localStorage.setItem('sb-fmodxlwlybwqnptaizkg-auth-token', JSON.stringify({ access_token: jwt, refresh_token: 'fixture-only', expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: 'bearer', user: { id: uid, email, role: 'authenticated', aud: 'authenticated', user_metadata: {} } }));
  }, { uid, jwt, email: account.email });
}

function reset(region = 'MLC', balance = '1000000000.00') {
  account.region = region; account.balance = balance; account.role = 'user';
  catalog = structuredClone([...originalProducts, ...newProducts]); cards = []; omitAccountRegion = false;
}
const productCard = id => page.locator(`[data-product-id="${id}"]`);
const selectProduct = id => productCard(id).getByRole('button');
const picker = () => page.getByRole('dialog');
async function openPicker(region = 'MLC', balance = '1000000000.00', modify) {
  reset(region, balance); if (modify) modify();
  await page.goto(`${base}/virtual-cards`);
  await page.getByRole('button', { name: 'Create Card', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Create Card', exact: true }).click();
  await picker().getByRole('heading', { name: 'Choose your card', exact: true }).waitFor();
}
async function chooseRegion(region) {
  await picker().getByLabel('Card region', { exact: true }).click();
  await page.getByRole('option', { name: region, exact: true }).click();
}
async function assertNoOverflow(label) {
  const dimensions = await picker().evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth, left: el.getBoundingClientRect().left, right: el.getBoundingClientRect().right, viewport: innerWidth }));
  assert.ok(dimensions.scroll <= dimensions.width + 1, `${label}: dialog has no horizontal overflow`);
  assert.ok(dimensions.left >= 0 && dimensions.right <= dimensions.viewport, `${label}: dialog fits viewport`);
}
async function refreshBalance(balance) {
  account.balance = balance;
  const refreshed = page.waitForResponse(response => response.url().endsWith('/phonix_my_account'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await refreshed;
}
async function waitForImages() {
  const images = picker().locator('[data-product-id^="msb-"] img');
  for (let index = 0; index < await images.count(); index++) {
    await images.nth(index).scrollIntoViewIfNeeded();
    await images.nth(index).evaluate(img => img.decode());
  }
}

try {
  if (!process.env.TEST_BASE_URL) {
    vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', port, '--strictPort'], { cwd: repo, env: { ...process.env, VITE_ENABLE_RECOVERY_PREVIEW: 'true', VITE_SUPABASE_URL: api, VITE_SUPABASE_PUBLISHABLE_KEY: 'synthetic-fixture-only' }, stdio: 'pipe' });
    vite.stdout.on('data', data => logs += data); vite.stderr.on('data', data => logs += data);
    let started = false;
    for (let index = 0; index < 150; index++) { try { if ((await fetch(base)).ok) { started = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 100)); }
    assert.ok(started, 'local Vite starts');
  }
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE, args: process.env.CHROMIUM_ARGS ? JSON.parse(process.env.CHROMIUM_ARGS) : ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await mockContext(context); page = await context.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));

  if (runPhase('eligibility')) {
  await openPicker();
  assert.deepEqual(await picker().locator('section h3').allTextContents(), ['ADB cards', 'CC cards', 'HUZ cards', 'IQ cards', 'MLC cards', 'RCC cards']);
  assert.equal(await picker().locator('article').count(), 10);
  const mlc = picker().getByRole('region', { name: 'MLC cards', exact: true });
  assert.equal(await mlc.locator('article').count(), 5);
  for (const p of newProducts) {
    assert.equal(await mlc.locator(`[data-product-id="${p.id}"]`).count(), 1);
    assert.equal(await selectProduct(p.id).isEnabled(), true);
    assert.match(await productCard(p.id).innerText(), /Available to MLC, IQ, CC accounts only/);
  }
  assert.equal(await picker().getByRole('region', { name: 'IQ cards', exact: true }).locator('article').count(), 1);
  assert.equal(await picker().getByRole('region', { name: 'CC cards', exact: true }).locator('article').count(), 1);
  await chooseRegion('MLC'); await waitForImages(); await assertNoOverflow('390px phone');
  await picker().evaluate(el => el.scrollTop = 0);
  await screenshot(`${output}/catalogue-mlc-mobile.png`);
  await productCard('msb-business').scrollIntoViewIfNeeded();
  await screenshot(`${output}/catalogue-msb-business-mobile.png`);
  record('Distinct issuing-region sections; four MSB cards listed once under MLC alongside original MLC card; actual assets load at 390px without horizontal overflow.');

  console.log('Checking selection/password resets');
  // Switching a region/filter and reopening the dialog must clear both selection and password.
  await selectProduct('msb-credit').click(); await picker().getByLabel('Account password').fill('fixture-password');
  console.log('Switching selected MLC to IQ');
  await chooseRegion('IQ'); assert.equal(await picker().getByLabel('Account password').count(), 0);
  await chooseRegion('MLC'); await selectProduct('msb-credit').click();
  assert.equal(await picker().getByLabel('Account password').inputValue(), '');
  await picker().getByLabel('Account password').fill('fixture-password');
  await picker().getByRole('checkbox').check(); assert.equal(await picker().getByLabel('Account password').count(), 0);
  await picker().getByRole('checkbox').uncheck(); await selectProduct('msb-credit').click();
  await picker().getByLabel('Account password').fill('fixture-password');
  await picker().getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Choose a new card' }).click();
  assert.equal(await picker().getByLabel('Account password').count(), 0);
  record('Region/filter changes and closing/reopening clear stale selection and password.');

  for (const region of ['MLC', 'IQ', 'CC']) {
    await openPicker(region);
    for (const p of newProducts) assert.equal(await selectProduct(p.id).isEnabled(), true, `${region} can select ${p.id}`);
  }
  await openPicker('ADB');
  for (const p of newProducts) assert.equal(await selectProduct(p.id).isDisabled(), true, `ADB cannot select ${p.id}`);
  assert.equal(await selectProduct('mlc').isEnabled(), true, 'unrestricted original MLC card remains available');
  await picker().getByRole('checkbox').check(); assert.equal(await picker().locator('[data-product-id^="msb-"]').count(), 0);
  assert.equal(await productCard('mlc').count(), 1);
  await openPicker('MLC', '1000000000.00', () => { omitAccountRegion = true; });
  assert.equal(await selectProduct('msb-credit').isDisabled(), true); assert.equal(await selectProduct('mlc').isEnabled(), true);
  await openPicker('MLC', '1000000000.00', () => Object.assign(catalog.find(p => p.id === 'msb-credit'), { purchase_eligible: false, eligibility_code: 'unavailable', eligibility_reason: 'Temporarily unavailable.' }));
  assert.equal(await selectProduct('msb-credit').isDisabled(), true);
  record('MLC/IQ/CC accepted; ADB and missing region rejected; legacy unrestricted products preserved; non-balance server rejection respected.');

  for (const [id, below, exact, label, expanded, price] of [
    ['msb-business', '4999999.99', '5000000.00', '5M', '5,000,000.00', '5,000.00'],
    ['msb-platinum', '999999999.99', '1000000000.00', '1B', '1,000,000,000.00', '12,500.00'],
  ]) {
    await openPicker('MLC', below);
    assert.equal(await selectProduct(id).isDisabled(), true);
    assert.equal(await selectProduct(id).innerText(), `Requires ${label} CRS`);
    await productCard(id).locator('summary').click();
    assert.match(await productCard(id).innerText(), new RegExp(`At least ${expanded.replaceAll('.', '\\.')} CRS in your main account before purchase`));
    assert.match(await productCard(id).innerText(), new RegExp(`Purchase price\\s+₡${price.replaceAll('.', '\\.')} CRS`));
    await openPicker('MLC', exact); assert.equal(await selectProduct(id).isEnabled(), true);
  }
  await openPicker('MLC', '99.99'); assert.equal(await selectProduct('msb-credit').isDisabled(), true); assert.equal(await selectProduct('msb-debit').isDisabled(), true);
  await openPicker('MLC', '100.00'); assert.equal(await selectProduct('msb-credit').isEnabled(), true); assert.equal(await selectProduct('msb-debit').isEnabled(), true);
  record('Exact inclusive 5M/1B eligibility boundaries, one-cent-below failures, compact and expanded minimum labels, and distinct 5000/12500 prices; Credit/Debit 100 CRS price boundary.');

  await openPicker('MLC', '5000000.00'); await selectProduct('msb-business').click();
  await picker().getByLabel('Account password').fill('fixture-password');
  const before = calls.length;
  await refreshBalance('4999999.99');
  await picker().getByRole('button', { name: 'Purchase requirements not met', exact: true }).waitFor();
  assert.equal(await picker().getByLabel('Account password').isDisabled(), true);
  assert.equal(await picker().getByRole('button', { name: 'Purchase requirements not met', exact: true }).isDisabled(), true);
  assert.equal(calls.length, before);
  await refreshBalance('5000000.00');
  await picker().getByRole('button', { name: 'Buy for ₡5,000.00 CRS', exact: true }).waitFor();
  await picker().getByRole('button', { name: 'Buy for ₡5,000.00 CRS', exact: true }).click();
  await picker().waitFor({ state: 'hidden' });
  const purchase = calls.at(-1); assert.equal(purchase.name, 'phonix_card_purchase');
  assert.equal(purchase.args.p_product, 'msb-business'); assert.equal(purchase.args.p_expected_price, '5000.00'); assert.equal(purchase.args.p_password, 'fixture-password');
  assert.equal(account.balance, '4995000.00'); assert.equal(cards[0].balance_crs, '0.00');
  assert.ok(!('minimum_balance_crs' in purchase.args));
  assert.equal(await page.evaluate(() => Object.keys(sessionStorage).some(key => key.startsWith('phonix_pending_v2_'))), false);
  record('Selected purchase disables after fresh balance drops; exact threshold re-enables; request sends stable ID, current password and 5000 price, not 5M threshold; receipt clears pending state.');
  }

  // Check every actual MSB image in the original phone wallet, including hidden details and control placement.
  if (runPhase('artwork')) {
  for (const product of newProducts) {
    reset(); cards = [makeCard(product)];
    await page.goto(`${base}/virtual-cards`); await page.locator('.wallet-card-face').waitFor();
    const face = page.locator('.wallet-card-face');
    await face.locator('img').evaluate(img => img.decode());
    assert.match(await face.locator('img').getAttribute('src'), new RegExp(`/card-art/${product.id}\\.webp$`));
    assert.equal(await face.locator('.wallet-card-details').count(), 0);
    await face.click({ position: { x: 40, y: 100 } });
    await page.getByText(`${product.card_category} · Visa`, { exact: true }).waitFor();
    await screenshot(`${output}/owned-${product.id}-mobile.png`);
    const placement = await face.evaluate((el, id) => { const r = el.getBoundingClientRect(), a = el.querySelector('.wallet-card-controls').getBoundingClientRect(); return { id, width: r.width, height: r.height, controls: { x: a.x - r.x, y: a.y - r.y, width: a.width, height: a.height } }; }, product.id);
    findings.artwork.push(placement);
    assert.ok(Math.abs(placement.controls.x - 12) < 1 && placement.controls.y > placement.height / 2, `${product.id}: controls leave upper-right branding unobstructed`);
    await page.getByRole('button', { name: 'Show card details', exact: true }).click();
    await face.locator('.wallet-card-details').waitFor();
    await screenshot(`${output}/owned-${product.id}-revealed-mobile.png`);
    assert.equal(await page.getByRole('button', { name: 'Hide card details', exact: true }).isEnabled(), true);
    const overlap = await face.evaluate(el => {
      const controls = el.querySelector('.wallet-card-controls').getBoundingClientRect();
      const details = el.querySelector('.wallet-card-details').getBoundingClientRect();
      return Math.min(controls.right, details.right) > Math.max(controls.left, details.left) && Math.min(controls.bottom, details.bottom) > Math.max(controls.top, details.top);
    });
    assert.equal(overlap, false, `${product.id}: controls and revealed details do not overlap`);
  }
  reset(); cards = [makeCard(originalProducts.find(product => product.id === 'mlc'))];
  await page.goto(`${base}/virtual-cards`); await page.locator('.wallet-card-controls').waitFor();
  const legacyPlacement = await page.locator('.wallet-card-face').evaluate(el => { const r = el.getBoundingClientRect(), a = el.querySelector('.wallet-card-controls').getBoundingClientRect(); return { top: a.top - r.top, right: r.right - a.right }; });
  assert.ok(Math.abs(legacyPlacement.top - 12) < 1 && Math.abs(legacyPlacement.right - 12) < 1, 'original MLC toolbar remains at its existing upper-right position');
  record('Actual MSB artwork, category labels, reveal controls and card details inspected at phone width.');
  await openPicker(); await chooseRegion('MLC'); await waitForImages();
  await productCard('msb-business').scrollIntoViewIfNeeded();
  await screenshot(`${output}/catalogue-msb-business-mobile.png`);
  }

  if (runPhase('admin')) {
  reset(); account.role = 'admin';
  await page.goto(`${base}/admin`); await page.getByRole('heading', { name: 'Admin Panel', exact: true }).waitFor();
  await page.getByRole('tab', { name: 'Cards', exact: true }).click();
  await page.getByRole('button', { name: 'Edit MSB Business', exact: true }).click();
  assert.equal(await picker().getByLabel('Purchase Price (CRS)', { exact: true }).inputValue(), '5000.00');
  assert.match(await picker().innerText(), /Available to MLC, IQ, CC accounts only/);
  await picker().locator('summary').click(); assert.match(await picker().innerText(), /5,000,000(?:\.00)? CRS in the main account before purchase/);
  await picker().getByLabel('Purchase Price (CRS)', { exact: true }).fill('5200'); await picker().getByLabel('Cashback (%)', { exact: true }).fill('6');
  await picker().getByLabel('Current Password', { exact: true }).fill('fixture-password');
  await picker().getByRole('button', { name: 'Save', exact: true }).click(); await picker().waitFor({ state: 'hidden' });
  const save = calls.at(-1); assert.equal(save.name, 'phonix_admin_product_save'); assert.deepEqual(save.args.p_data.allowed_regions, ['MLC', 'IQ', 'CC']); assert.equal(save.args.p_data.minimum_balance_crs, 5000000); assert.equal(save.args.p_data.card_category, 'business');
  record('Admin displays read-only account restrictions and exact minimum from numeric snapshot; existing price/benefit edit preserves eligibility/category payload.');
  }

  if (runPhase('artwork')) {
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); await mockContext(desktop);
  page = await desktop.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
  await openPicker(); await chooseRegion('MLC'); await waitForImages(); await assertNoOverflow('1440px desktop');
  await picker().evaluate(el => el.scrollTop = 0);
  await screenshot(`${output}/catalogue-mlc-desktop.png`);
  const positions = await picker().locator('[data-product-id^="msb-"]').evaluateAll(elements => elements.map(el => ({ x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y })));
  assert.ok(new Set(positions.map(position => position.x)).size === 2, 'desktop cards use two columns');
  record('1440px desktop catalogue keeps the existing two-column card layout and fits its modal.');
  await desktop.close();
  }
  assert.deepEqual(unhandled, []); assert.deepEqual(errors, []);
  await writeFile(`${output}/results.json`, JSON.stringify(findings, null, 2));
  console.log(JSON.stringify(findings, null, 2));
  await context.close();
} catch (error) {
  console.error(error);
  if (page && !page.isClosed()) { console.error(JSON.stringify({ url: page.url(), body: (await page.locator('body').innerText()).slice(0, 5500), unhandled, errors })); await screenshot(`${output}/failure.png`); }
  console.error(logs.slice(-2500)); throw error;
} finally { if (browser) await browser.close(); vite?.kill('SIGTERM'); }
