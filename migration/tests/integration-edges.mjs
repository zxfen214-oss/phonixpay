// Run with: node --test migration/tests/integration-edges.mjs
// All transport and environment values are synthetic. No network is contacted.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const project = resolve(import.meta.dirname, '../..');
const temporary = await mkdtemp(join(tmpdir(), 'phonix-integration-tests-'));
const environment = new Map();
const originalFetch = globalThis.fetch;
const originalDeno = globalThis.Deno;
globalThis.Deno = { env: { get: key => environment.get(key) }, serve: () => ({}) };

for (const path of ['_shared/integrationRpc', 'roblox-link-v2/index', 'phonix-connect-v2/index']) {
  const source = await readFile(join(project, 'supabase/functions', `${path}.ts`), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.ESNext } }).outputText
    .replace('../_shared/integrationRpc.ts', '../_shared/integrationRpc.mjs');
  await mkdir(join(temporary, path, '..'), { recursive: true });
  await writeFile(join(temporary, `${path}.mjs`), output);
}
const moneySource = await readFile(join(project, 'src/lib/cardMoney.ts'), 'utf8');
await writeFile(join(temporary, 'cardMoney.mjs'), ts.transpileModule(moneySource, { compilerOptions: { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.ESNext } }).outputText);
const { handler: roblox } = await import(pathToFileURL(join(temporary, 'roblox-link-v2/index.mjs')));
const { handler: connect } = await import(pathToFileURL(join(temporary, 'phonix-connect-v2/index.mjs')));
const money = await import(pathToFileURL(join(temporary, 'cardMoney.mjs')));
let calls = [];
let upstreamData = {};

beforeEach(() => {
  calls = []; upstreamData = {};
  environment.clear();
  environment.set('SUPABASE_URL', 'https://fixture.supabase.invalid');
  environment.set('SUPABASE_SECRET_KEYS', JSON.stringify({ default: 'sb_secret_fixture_only' }));
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options, body: JSON.parse(options.body) });
    return new Response(JSON.stringify(upstreamData), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
});
after(async () => { globalThis.fetch = originalFetch; globalThis.Deno = originalDeno; await rm(temporary, { recursive: true, force: true }); });

const gameKey = 'fixture-game-key-that-is-longer-than-32-characters';
const post = (path, body, headers = {}) => new Request(`https://edge.invalid/${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('Roblox is fail-closed when its game key is absent or incorrect', async () => {
  assert.equal((await roblox(post('roblox-link-v2/link', { code: 'ABC1234567', robloxUserId: '123', robloxUsername: 'Fixture' }))).status, 503);
  environment.set('ROBLOX_API_KEY', gameKey);
  assert.equal((await roblox(post('roblox-link-v2/link', {}, { 'x-roblox-key': 'incorrect' }))).status, 401);
  assert.equal(calls.length, 0);
});

test('Verified Roblox bridge calls only the service RPC using server credentials', async () => {
  environment.set('ROBLOX_API_KEY', gameKey);
  upstreamData = { linked: true, roblox_user_id: '123' };
  const response = await roblox(post('roblox-link-v2/link', { code: 'ABC1234567', robloxUserId: '123', robloxUsername: 'Fixture' }, { 'x-roblox-key': gameKey, authorization: 'Bearer attacker-value' }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).linked, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://fixture.supabase.invalid/rest/v1/rpc/phonix_roblox_link_consume');
  assert.deepEqual(calls[0].body, { p_code: 'ABC1234567', p_roblox_id: '123', p_username: 'Fixture' });
  assert.equal(calls[0].options.headers.apikey, 'sb_secret_fixture_only');
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('Roblox rejects imprecise IDs, oversized bodies and the old credit endpoint', async () => {
  environment.set('ROBLOX_API_KEY', gameKey);
  const headers = { 'x-roblox-key': gameKey };
  assert.equal((await roblox(post('roblox-link-v2/link', { code: 'ABC1234567', robloxUserId: 9007199254740992, robloxUsername: 'Fixture' }, headers))).status, 400);
  assert.equal((await roblox(post('roblox-link-v2/link', { code: 'x'.repeat(17000) }, headers))).status, 413);
  assert.equal((await roblox(post('roblox-link-v2/credit', { robloxUserId: '123', amount: '1000' }, headers))).status, 404);
  assert.equal(calls.length, 0);
});

test('Connect does not accept legacy tokens or unsupported grant types', async () => {
  assert.equal((await connect(new Request('https://edge.invalid/phonix-connect-v2/me', { headers: { 'x-connection-token': 'pxc_old_unscoped_token' } }))).status, 401);
  assert.equal((await connect(post('phonix-connect-v2/token', { grant_type: 'password' }))).status, 400);
  assert.equal(calls.length, 0);
});

test('Connect forwards the bound authorization-code exchange without changing its verifier', async () => {
  const body = { grant_type: 'authorization_code', client_id: 'e9100000-0000-4000-8000-000000000001', code: `pxa_${'a'.repeat(64)}`, redirect_uri: 'https://example.invalid/callback', code_verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' };
  upstreamData = { access_token: `pxc_v2_${'b'.repeat(64)}`, token_type: 'Bearer', expires_in: 2592000 };
  const response = await connect(post('phonix-connect-v2/token', body));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(calls[0].url, 'https://fixture.supabase.invalid/rest/v1/rpc/phonix_connection_exchange');
  assert.deepEqual(calls[0].body, { p_code: body.code, p_client: body.client_id, p_redirect_uri: body.redirect_uri, p_verifier: body.code_verifier });
});

test('Connect reads with a v2 bearer token and never exposes arbitrary financial actions', async () => {
  const token = `pxc_v2_${'c'.repeat(64)}`;
  upstreamData = { user: { username: 'Fixture', balance_crs: '9007199254740993.01' }, scopes: ['read_balance'] };
  const response = await connect(new Request('https://edge.invalid/phonix-connect-v2/me', { headers: { authorization: `Bearer ${token}` } }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.balance_crs, '9007199254740993.01');
  assert.deepEqual(calls[0].body, { p_token: token, p_action: 'me' });
  assert.equal((await connect(post('phonix-connect-v2/charge', { amount: '10' }, { authorization: `Bearer ${token}` }))).status, 404);
  assert.equal(calls.length, 1);
});

test('Exact CRS arithmetic handles cents beyond Number precision and rejects invalid amounts', () => {
  assert.equal(money.positiveAmount('9,007,199,254,740,993.01'), '9007199254740993.01');
  assert.equal(money.amountRemaining('9007199254740993.01', '0.02'), '9007199254740992.99');
  assert.equal(money.amountFraction('99.99', 25), '24.99');
  assert.equal(money.amountExceeds('9007199254740993.02', '9007199254740993.01'), true);
  for (const invalid of ['NaN', 'Infinity', '-1', '1e3', '1.001', '1.2.3', '', '0']) assert.equal(money.positiveAmount(invalid), null);
});
