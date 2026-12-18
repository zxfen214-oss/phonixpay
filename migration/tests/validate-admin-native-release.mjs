// No database URL is accepted. Both engines create their own disposable cluster.
// Default: isolated PGlite. Set PHONIX_EMBEDDED_PG_ROOT for PostgreSQL 17.12
// and real multi-connection tests. See README.md for pinned dependencies.
import { createRequire } from 'node:module';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { createHash, randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const releaseMigration = 'supabase/migrations/20261217101443_admin_native_checkout_completion.sql';
const withMsb = process.argv.includes('--msb');
const msbMigration = 'supabase/migrations/20261218173407_msb_regional_cards.sql';
const files = [
  'migration/tests/fixture-v2.sql',
  'supabase/migrations/20261216162033_feature_restoration.sql',
  'supabase/migrations/20261216162141_merchant_restoration.sql',
  'supabase/migrations/20261216162443_integrations_restoration.sql',
  'migration/tests/merchant-restoration.sql',
  'migration/tests/integrations-restoration.sql',
  'migration/tests/merchant-legacy-restoration.sql',
  'migration/tests/core-wallet-restoration.sql',
  'migration/tests/admin-restoration.sql',
  'migration/tests/loans-bills-transfers.sql',
  'migration/16-community-economy-update.sql',
  'migration/tests/checkout-taxes-stock.sql',
  'migration/17-tax-destination-setup.sql',
  'migration/18-tax-routing-candidate.sql',
  'migration/19-guest-checkout-candidate.sql',
  'migration/20-stock-notifications-candidate.sql',
  'migration/tests/admin-release-fixture.sql',
  'migration/tests/native-checkout-fixture.sql',
  releaseMigration,
  'migration/tests/checkout-taxes-stock-assertions.sql',
  'migration/tests/admin-release-tests.sql',
  'migration/tests/native-checkout-tests.sql',
  ...(withMsb ? ['migration/tests/msb-release-fixture.sql', msbMigration, 'migration/tests/msb-release-tests.sql'] : []),
];

async function freePort() {
  const server = createServer();
  await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  const port = server.address().port;
  await new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
  return port;
}

let db, cluster, directory, connect, current = 'runtime setup', success = false;
const connections = new Set(), serverMessages = [];
try {
  if (process.env.PHONIX_EMBEDDED_PG_ROOT) {
    const location = process.env.PHONIX_EMBEDDED_PG_ROOT;
    const { default: EmbeddedPostgres } = await import(pathToFileURL(require.resolve('embedded-postgres', { paths: [location] })).href);
    directory = await mkdtemp(join(tmpdir(), 'phonix-release-pg-'));
    const capture = value => { serverMessages.push(String(value)); if (serverMessages.length > 20) serverMessages.shift(); };
    cluster = new EmbeddedPostgres({
      databaseDir: join(directory, 'data'), user: 'postgres', password: randomBytes(24).toString('hex'),
      port: await freePort(), persistent: false, autoRehydrateSymlinks: true,
      postgresFlags: ['-h', '127.0.0.1', '-k', ''], onLog: capture, onError: capture,
    });
    await cluster.initialise();
    await cluster.start();
    connect = async () => {
      const client = cluster.getPgClient('postgres', '127.0.0.1');
      await client.connect(); connections.add(client);
      await client.query("SET statement_timeout='20s'; SET lock_timeout='10s';");
      return client;
    };
    const client = await connect();
    db = { query: (sql, args) => client.query(sql, args), exec: sql => client.query(sql) };
  } else {
    const location = process.env.PHONIX_PGLITE_ROOT || project;
    const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [location] }));
    const { pgcrypto } = require(require.resolve('@electric-sql/pglite/contrib/pgcrypto', { paths: [location] }));
    db = new PGlite({ extensions: { pgcrypto } });
  }
  const version = (await db.query('SHOW server_version')).rows[0].server_version;
  console.log('Isolated PostgreSQL', version, connect ? '(multiple connections)' : '(PGlite)');
  if (connect && !/^17\.12(?:\D|$)/.test(version)) throw new Error('Use embedded-postgres@17.12.0-beta.19 to match the hosted engine.');
  await db.exec("BEGIN; SET LOCAL statement_timeout='120s'; SET LOCAL lock_timeout='10s';");
  for (current of files) {
    if (current === 'migration/tests/merchant-restoration.sql') await db.exec('SAVEPOINT historical_regressions');
    let sql = await readFile(resolve(project, current), 'utf8');
    const fingerprint = createHash('sha256').update(sql).digest('hex').slice(0, 16);
    // Keep fixture setup, the atomic release and assertions in one outer transaction.
    if (current === 'migration/16-community-economy-update.sql' || current === releaseMigration || current === msbMigration) {
      sql = sql.replace(/^BEGIN;\s*$/m, '').replace(/^COMMIT;\s*$/m, '');
    }
    if (current === 'migration/17-tax-destination-setup.sql') {
      sql += "\nINSERT INTO phonix_private.v2_tax_destination(id,owner_id) VALUES(1,'f9100000-0000-4000-8000-000000000003');";
    }
    const started = performance.now();
    await db.exec(sql);
    console.log('PASS', current, `${Math.round(performance.now() - started)}ms`, `sha256:${fingerprint}`);
    if (current === releaseMigration) {
      const checks = (await db.query(await readFile(resolve(project, 'migration/admin-native-release-check.sql'), 'utf8'))).rows;
      const failed = checks.filter(check => check.ready !== true);
      if (failed.length) throw new Error('Installation checks failed: ' + failed.map(check => check.check_name).join(', '));
      console.log('PASS', checks.length, 'read-only release installation checks');
    }
    if (current === msbMigration) {
      const checks = (await db.query(await readFile(resolve(project, 'migration/msb-release-check.sql'), 'utf8'))).rows;
      const failed = checks.filter(check => check.ready !== true);
      if (failed.length) throw new Error('MSB installation checks failed: ' + failed.map(check => check.check_name).join(', '));
      console.log('PASS', checks.length, 'read-only MSB installation checks');
    }
    // These older suites use some of the same synthetic card numbers as the
    // checkout release. Discard only their fixtures before the new suites.
    if (current === 'migration/tests/loans-bills-transfers.sql') await db.exec('ROLLBACK TO SAVEPOINT historical_regressions; RELEASE SAVEPOINT historical_regressions;');
    if (current.endsWith('admin-release-tests.sql')) {
      console.log('PASS', (await db.query('SELECT count(*)::int AS count FROM release_checks')).rows[0].count, 'named administrator assertions');
    }
    if (current.endsWith('msb-release-tests.sql')) {
      console.log('PASS', (await db.query('SELECT count(*)::int AS count FROM msb_checks')).rows[0].count, 'named MSB assertions');
    }
  }
  if (connect) {
    // The cluster belongs solely to this process. Commit synthetic state so
    // distinct connections can compete for the actual PostgreSQL row locks.
    await db.exec('RESET ROLE; COMMIT;');
    current = 'migration/tests/admin-native-concurrency.mjs';
    const { runConcurrency } = await import('./admin-native-concurrency.mjs');
    await runConcurrency({ control: db, connect });
    if (withMsb) {
      current = 'migration/tests/msb-concurrency.mjs';
      const { runMsbConcurrency } = await import('./msb-concurrency.mjs');
      await runMsbConcurrency({ control: db, connect });
    }
  } else {
    await db.exec('ROLLBACK');
  }
  success = true;
} catch (error) {
  console.error('FAIL', current, JSON.stringify({ message: error?.message || String(error), code: error?.code, where: error?.where, detail: error?.detail }));
  if (db) await db.exec('ROLLBACK').catch(() => {});
  if (!db && serverMessages.length) console.error(serverMessages.join('\n'));
  process.exitCode = 1;
} finally {
  if (cluster) {
    await Promise.allSettled([...connections].map(client => client.end()));
    // A failed startup can leave an already-exited child in the library handle.
    if (cluster.process?.exitCode != null) cluster.process = undefined;
    await cluster.stop();
  } else if (db) {
    await db.close();
  }
  if (directory) await rm(directory, { recursive: true, force: true });
}
if (success) console.log('PASS: release regressions complete; disposable database destroyed. No hosted connection was used.');
