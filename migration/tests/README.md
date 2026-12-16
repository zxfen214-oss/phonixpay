# Restoration validation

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
