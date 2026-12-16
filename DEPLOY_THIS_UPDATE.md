# PhonixPay consolidated checkout release

This is the entire application source, based on the restored-features release, with the previously deployed community update and the checkout/taxes/icon/stock changes merged. No new project, environment reset, or historical migrations are needed. Preserve the original app design. No existing balances have been modified by preparing this archive.

## Release state

The financial changes are a release candidate, not certified production-ready. The hosted database was checked read-only: community transaction references and validation are installed; the new tax mapping, guest cards and notification outbox are not installed. One active PhonixPayTaxes account exists; independently verify that you control the intended account before routing funds. The environment used to prepare this archive could not install the isolated PostgreSQL engine or application dependencies (network unavailable). TypeScript syntax and package checks are not a full typecheck, database test or browser test.

## 1. Test locally (PowerShell)

Extract the ZIP over the existing PhonixPay folder after making a copy of that folder. Preserve `.vercel` and local environment files; this archive deliberately contains no live credentials. Open PowerShell in the project folder. Install the isolated test runtime and run its regression suite:

```powershell
npm install --prefix "$env:TEMP/phonixpay-sql-validation" --save-exact --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3
$env:PHONIX_PGLITE_ROOT = "$env:TEMP/phonixpay-sql-validation"
node migration/tests/validate-checkout-release.mjs
```

This runner creates its own in-memory database, uses synthetic accounts and rolls back. It must pass. It does not test concurrent real PostgreSQL connections, the hosted engine, or real delivery. Also run the original regression suite `node migration/tests/validate-restoration.mjs` against its original baseline. Install the locked application dependencies with `bun install --frozen-lockfile`, then `bunx tsc --noEmit -p tsconfig.app.json` and `bun run build`. If any test fails, stop. Do not apply the migrations or promote the deployment.

## 2. Prepare the one new SQL update

Back up the live database first. In the existing admin panel, verify the existing PhonixPayTaxes account is the intended controlled account, and copy its account UUID from the account details. Do not create a new account or choose someone else's account by name alone.

```powershell
node migration/prepare-checkout-release.mjs YOUR_VERIFIED_TAX_ACCOUNT_UUID
```

This generates `migration/checkout-release-generated.sql` (not a database connection). It combines all four candidates into one transaction and checks the existing settlement function hashes and the chosen tax destination. Review and test against a disposable database copy. Only after review and passing tests, run that generated SQL once in the existing Supabase project SQL Editor. If it errors, stop; the transaction should roll back. Do not rerun the community migration or the old restoration migrations. Do not run the four files separately in addition to the combined file.

## 3. Configure Discord stock delivery

Regenerate both previously exposed Discord webhook URLs. In the Supabase Edge Function Secrets dashboard set `STOCK_BUY_WEBHOOK_URL`, `STOCK_SELL_WEBHOOK_URL`, and a random high-entropy `STOCK_DISPATCH_SECRET`. No token is included in this ZIP. Install/login to the Supabase CLI if necessary; verify the project ID before deploying only `stock-discord-webhook`:

```powershell
npx supabase functions deploy stock-discord-webhook --project-ref fmodxlwlybwqnptaizkg --no-verify-jwt
```

The function rejects every request without the correct `x-stock-dispatch-secret` header. Configure a secure server-side scheduled POST (e.g. Supabase Cron using Vault for the dispatch secret) to `https://fmodxlwlybwqnptaizkg.supabase.co/functions/v1/stock-discord-webhook` every minute, header `x-stock-dispatch-secret` set from the secret store. Do not put the secret in a public URL, frontend, repository, or plaintext scheduled SQL. Confirm delivery in a private test channel before routing notifications to the intended channels. Delivery is asynchronous and uses a lease/retry queue. Rare duplicate notifications are possible on ambiguous external delivery; no duplicate stock settlement results. Rotate both old tokens even if the new dispatcher is not yet enabled.

## 4. Stage and promote

From your existing linked project folder:

```powershell
npx vercel --prod --skip-domain
```

Test the returned staged URL before promotion: guest card checkout including invalid/expired/frozen credentials, stale quotes and repeat requests, wallet/card payments and API payment sessions, transfer taxes/tariffs, bill payments, paid card purchases, the tax recipient journal, stock purchases/sales and notification delivery, admin restoration order, and app installation icon. Check the amount credited exactly equals the fee paid. Use controlled test accounts and small CRS amounts; no historical balance transfers. Verify guest checkout on mobile and desktop. Re-add the app shortcut if the OS caches the old icon. Then `npx vercel promote YOUR_NEW_DEPLOYMENT_URL`. Existing public domain stays the same.

Guest checkout supports only temporary native PP-prefixed card credentials generated under Cards (one payment, 15 minutes). Never enter a real bank card. Existing logged-in wallet and saved-card payments remain available. Wallet-only merchants still require sign-in. The icon and restoration order can be deployed separately using the earlier independent patch if financial tests fail. See RELEASE_NOTES.md for exact scope, and the included test suite for remaining validation.
