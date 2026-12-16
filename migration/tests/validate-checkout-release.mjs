// This runner accepts no database URL. It creates an isolated, in-memory
// PostgreSQL instance, uses synthetic fixtures, rolls back and destroys it.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dependencyLocation = process.env.PHONIX_PGLITE_ROOT || project;
let PGlite, pgcrypto;
try {
  ({ PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [dependencyLocation] })));
  ({ pgcrypto } = require(require.resolve('@electric-sql/pglite/contrib/pgcrypto', { paths: [dependencyLocation] })));
} catch {
  console.error('Install @electric-sql/pglite@0.6.3 in an isolated scratch directory, then set PHONIX_PGLITE_ROOT to that directory. See migration/tests/README.md.');
  process.exit(1);
}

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
  'migration/tests/checkout-taxes-stock-assertions.sql',
];
const db = new PGlite({ extensions: { pgcrypto } });
let current;
try {
  const version = await db.query('SHOW server_version');
  console.log('Isolated PostgreSQL', version.rows[0].server_version);
  await db.exec("BEGIN; SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='10s';");
  for (current of files) {
    let sql = await readFile(resolve(project, current), 'utf8');
    // Keep the entire suite in the outer transaction, including migration 16.
    if (current === 'migration/16-community-economy-update.sql') sql = sql.replace(/^BEGIN;\s*$/m,'').replace(/^COMMIT;\s*$/m,'');
    if (current === 'migration/17-tax-destination-setup.sql') sql += "\nINSERT INTO phonix_private.v2_tax_destination(id,owner_id) VALUES(1,'f9100000-0000-4000-8000-000000000003');";
    const start = performance.now();
    await db.exec(sql);
    const fingerprint = createHash('sha256').update(sql).digest('hex').slice(0, 16);
    console.log('PASS', current, `${Math.round(performance.now() - start)}ms`, `sha256:${fingerprint}`);
  }
  await db.exec('ROLLBACK');
  console.log('PASS: all suites; transaction rolled back; isolated database destroyed.');
} catch (error) {
  console.error('FAIL', current, JSON.stringify({ message: error.message, code: error.code, where: error.where }));
  await db.exec('ROLLBACK').catch(() => {});
  process.exitCode = 1;
} finally {
  await db.close();
}
