# PhonixPay release validation

## Current MSB regional card release

Run the complete installed baseline and the MSB delta in a disposable PostgreSQL 17.12 cluster:

```bash
PHONIX_EMBEDDED_PG_ROOT=/tmp/phonixpay-pg17 node migration/tests/validate-msb-release.mjs
```

Use the pinned runtime installation below. This runner accepts no hosted connection string. It adds 132 named MSB assertions, 11 MSB installation checks, and seven real multi-connection scenarios to the existing admin/native regression suite. The new scenarios cover simultaneous retries, independent purchases at the exact qualifying balance, a concurrent stock debit, and account region/status or product price/eligibility changes while a purchase waits on locks.

The functional assertions cover all four products for MLC/IQ/CC, denial for every other current region, exact 5M/1B thresholds and one-cent-below rejection, the separate purchase price, current password verification, malformed or stale reviewed prices, client privilege boundaries, transaction rollback, journal conservation, ordinary product administration, preserved legacy products, and spending from an owned card below its original purchase threshold.

Run the browser checks with Playwright and Chromium available:

```bash
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-msb-cards.mjs
```

The browser runner starts Vite with a synthetic key unless `TEST_BASE_URL` is supplied, intercepts the backend requests, and serves the actual MSB WebP assets. It covers the regional catalogue, eligibility and price labels, purchase confirmation, the existing admin product editor, and phone/desktop layouts. Set `TEST_SCREENSHOTS` to choose an output folder. It never performs a hosted purchase.

Use `DEPLOY_MSB_CARDS.md` for the owner-operated publication sequence. Only the new migration and the read-only `migration/msb-release-check.sql` belong in the hosted SQL Editor; no fixture or test file does.

## Previous admin and native checkout release

`validate-admin-native-release.mjs` creates a new isolated database, loads the historical schema, validates the older regression suites in a savepoint, applies the current release stack, and tests the combined new migration. It accepts no hosted database URL. Synthetic fixture changes are rolled back or the complete disposable cluster is destroyed.

### PostgreSQL 17.12 and simultaneous connections

Install the pinned runtime outside the application:

```bash
npm install --prefix /tmp/phonixpay-pg17 --save-exact --no-audit --no-fund embedded-postgres@17.12.0-beta.19
PHONIX_EMBEDDED_PG_ROOT=/tmp/phonixpay-pg17 node migration/tests/validate-admin-native-release.mjs
```

Run as a normal user, because PostgreSQL does not run as root. The runner starts its own server on an available loopback TCP port, disables Unix sockets, uses a random fixture password, and deletes the cluster on completion. The package's local binary symlinks are rehydrated if install scripts were disabled. It does not create system users or connect to Supabase.

The eleven concurrency scenarios cover first-use account/card lock order, identical native retries, the same UUID across different cardholders, signed/native overspending, concurrent credential failures, identical payouts, independent payouts to one account, printing, the manager distribution allowance, and both artwork attachment/deletion orders.

### Portable PGlite check

```bash
npm install --prefix /tmp/phonixpay-sql-validation --save-exact --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3
PHONIX_PGLITE_ROOT=/tmp/phonixpay-sql-validation node migration/tests/validate-admin-native-release.mjs
```

This uses PostgreSQL 19.0 in one connection. It runs all functional assertions and installation checks but deliberately omits the multi-connection scenarios. The native PostgreSQL 17.12 run covers the hosted engine version.

### Client and frontend checks

With application dependencies already installed:

```bash
node_modules/.bin/tsc --noEmit -p tsconfig.app.json --pretty false
node --test migration/tests/integration-edges.mjs migration/tests/pending-operations.mjs migration/tests/native-checkout-client.mjs migration/tests/card-artwork-client.mjs
VITE_ENABLE_RECOVERY_PREVIEW=true VITE_SUPABASE_URL=https://fmodxlwlybwqnptaizkg.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=synthetic-build-only npm run build
```

The key above is intentionally not a usable credential. That build exercises the full portal and must never be deployed as a prebuilt artifact. Vercel production builds use the existing production environment.

The dependency lock is `bun.lock`. If Bun is not installed, `npm exec --yes --package=bun@1.4.5 -- bun install --frozen-lockfile` runs the locked install without a global Bun installation.

Both browser suites require Playwright/Chromium and a local Vite server using:

```text
VITE_ENABLE_RECOVERY_PREVIEW=true
VITE_SUPABASE_URL=https://fmodxlwlybwqnptaizkg.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=synthetic-fixture-only
```

Run `migration/tests/frontend-restoration.mjs` and `migration/tests/frontend-native-release.mjs`. Configure `TEST_BASE_URL`, `PLAYWRIGHT_MODULE`, `CHROMIUM_EXECUTABLE` and `TEST_SCREENSHOTS` as needed. Both suites intercept backend requests with synthetic responses. They verify desktop and mobile layouts; the release suite also covers gallery capability fallbacks, cross-tab locking and anonymous recovery after signing in. Start Vite and the browser in the same execution environment/process tree if the executor isolates loopback networks.

These checks do not exercise a physical iPhone or hosted Supabase HTTP/storage. Follow the publication sequence in `DEPLOY_THIS_UPDATE.md` for that final integration check after deployment is authorized.

## Earlier restoration validation


The new feature migrations are checked against an isolated PostgreSQL database
using PGlite. The runner has no database URL or hosted-project connection. It
creates the schema-only fixture, loads the restoration migrations, runs synthetic
transactions under the anonymous/authenticated/service roles, rolls back, and
destroys the in-memory database.

Install the pinned test runtime outside the application, then run:

```bash
npm install --prefix /tmp/phonixpay-sql-validation --save-exact --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3
PHONIX_PGLITE_ROOT=/tmp/phonixpay-sql-validation node migration/tests/validate-restoration.mjs
```

The runner prints a pass/fail result and source fingerprint for each file.
`fixture-v2.sql` reconstructs the required existing v2 schema and trigger/function
definitions plus minimal Supabase authentication and storage schemas. It contains
no real account rows, balances, credentials, API keys, checkout records or sales.
The old `fixture.sql`/`assertions.sql` files target a different historical migration
stack and are not loaded by this runner.

The suites cover:

- Checkout ownership, anonymous permissions, exact wallet/card settlement,
  card benefits, repeat requests, stale prices, sales journals and payroll.
- Merchant API secret hashing, service-only dispatch, fixed payment quotes,
  reference deduplication, one settlement per session and revocation.
- Verified original CRS checkout ownership and read-only historic receipts,
  exclusion of ambiguous/unverified data and no historical balance replay.
- Connected app callback matching, permitted scopes, PKCE, token/code expiry
  and revocation, service authorization and Roblox linking ownership.
- Wallet/card/bank exact conservation, idempotency, ownership, suspension,
  regional service switches, and storage ownership under permissive policies.
- Administrator role checks, metadata spoof rejection, exact balance edits
  above JavaScript's safe integer range, stale guards, audit records, bank
  journal lookup, paused stock holdings and treasury-funded salaries.
- Transfer fee conservation and quote validation, loan eligibility/repayment,
  bill settlement to the treasury, ownership and suspension.

The pinned PGlite 0.6.3 runtime reports PostgreSQL 19.0; the hosted Supabase
project uses PostgreSQL 17. These checks therefore validate the SQL and
transaction behavior in the isolated runtime, and do not establish exact
hosted-engine compatibility. The runner prints the actual PostgreSQL version
before testing and executes the three formal release migration files.

The suites do not exercise the hosted HTTP/auth/storage services, provider
payments, deployment settings or multiple simultaneous database connections.
Hosted release verification remains a separate step after deployment is
authorized.

## Frontend and request-boundary tests

From the application directory after `bun install --frozen-lockfile`:

```bash
bun run build
bunx tsc -p tsconfig.app.json --pretty false
bun test supabase/functions/phonixpay-api/index.test.ts
node --test migration/tests/integration-edges.mjs migration/tests/pending-operations.mjs
```

The browser smoke test needs Playwright and an installed Chromium. Start the
application locally, then run `node migration/tests/frontend-restoration.mjs`.
`TEST_BASE_URL`, `PLAYWRIGHT_MODULE`, `CHROMIUM_EXECUTABLE` and `TEST_SCREENSHOTS`
can select an isolated local server, external runtime and screenshot location.
The test intercepts Supabase requests with synthetic fixtures, including admin
edits; it does not authenticate to or mutate the hosted project.


## Next update: financial recovery, wallet and readable data

Apply the old baseline assertions before the revised lending policy. The complete new SQL gate creates disposable PostgreSQL 17.12 clusters and accepts no hosted connection string:

```bash
PHONIX_EMBEDDED_PG_ROOT=/path/to/embedded-pg-runtime node migration/tests/validate-next-release.mjs
```

The runtime must provide `embedded-postgres@17.12.0-beta.19`. The runner includes the financial recovery suite, historical administrator/MSB/native checks, real concurrency cases, Platinum settlement, immutable history snapshots, exact holdings, and the actual single-file owner SQL bundle. `migration/next-release-check.sql` is the read-only hosted installation query (29 checks).

Pure precision/export checks:

```bash
node migration/tests/money-data-regressions.mjs
```

Browser regression suites run the actual app with synthetic RPCs and block unmocked production requests. Supply Playwright and Chromium paths available in your environment:

```bash
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-mobile-wallet.mjs
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-recovery-next.mjs
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs CHROMIUM_EXECUTABLE=/path/to/chromium node migration/tests/frontend-money-data.mjs
```

Run `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json` and the production portal build after changes. Synthetic browser viewport checks do not establish physical iPhone/Safari frame times. Do not deploy a local build made with synthetic test credentials.
