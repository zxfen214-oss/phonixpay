# Deploy the MSB regional cards update

> Historical release guide. For the current update and approved Platinum/Business benefits, use `DEPLOY_NEXT_UPDATE.md`. Do not rerun this seed migration to install the next update.

This release is published on `msb-cards-release`, based on the production source `29fa445`. It adds four MSB products and groups the card catalogue by issuing region. Production deployment is left to the owner.

## Included cards

All four cards belong to **MLC — Malice Sterling Bank (MSB)**. Only accounts whose current region is **MLC, IQ, or CC** can purchase them.

| Product | Stable product ID | Purchase price | Main account eligibility balance |
| --- | --- | ---: | ---: |
| MSB Credit | `msb-credit` | 100.00 CRS | Enough to pay 100.00 CRS |
| MSB Debit | `msb-debit` | 100.00 CRS | Enough to pay 100.00 CRS |
| MSB Business | `msb-business` | 5,000.00 CRS | At least 5,000,000.00 CRS |
| MSB Platinum | `msb-platinum` | 12,500.00 CRS | At least 1,000,000,000.00 CRS |

The minimum balance is checked immediately before the card price is deducted, using locked database state. It is not a second charge, reserved deposit, or ongoing spending restriction. Business does not require changing the account type to business.

The cards retain the existing MLC product benefits: **5% cashback and 2.5% payment discount**. The purchase prices above were supplied by the owner. Existing products and issued cards remain intact. The Credit variant uses the app's existing funded credit-card behavior; this update does not introduce a new credit line or interest policy.

The new artwork is flat and contains no example card numbers, expiry date, or cardholder name. Real account-specific details appear through the existing reveal overlay.

For these four MSB designs, wallet controls sit in the cleared lower-left area and move above the details panel when revealed. This keeps the printed card categories visible on phones. Other card designs retain their existing control positions.

## 1. Get the published branch

From your existing PhonixPay folder in PowerShell:

```powershell
git status
git fetch origin msb-cards-release
git switch msb-cards-release
git pull --ff-only origin msb-cards-release
```

Preserve any local changes before switching. Keep the existing `.vercel` link and local environment settings.

## 2. Apply only the new database update

In the Supabase SQL Editor for **`fmodxlwlybwqnptaizkg`**, run the entire file:

```text
supabase/migrations/20261218173407_msb_regional_cards.sql
```

The delta expects the already installed native checkout/admin release. It adds purchase-eligibility metadata, the four MSB product rows, and the server enforcement/catalogue changes. It does not transfer funds or buy cards for existing users.

Do not rerun the historical admin/native migration, the old tax migration bundle, or a blanket `supabase db push`. The new migration checks for unexpected routine changes; do not remove a failing guard without comparing the routines.

Then run the read-only readiness file:

```text
migration/msb-release-check.sql
```

All **11** readiness rows should report `ready = true` before the matching frontend is promoted. An empty value in the migration's `pg_advisory_xact_lock` result is normal; use the separate readiness query to confirm installation.

## 3. Build the production candidate

No global Bun installation is required to submit the build to Vercel:

```powershell
npx vercel --prod --skip-domain --scope zxfen214-oss-projects
```

Use the existing **phonixpay** project. Keep these existing Production settings:

- `VITE_SUPABASE_URL=https://fmodxlwlybwqnptaizkg.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` set to the existing browser-safe project key.
- `VITE_ENABLE_RECOVERY_PREVIEW=true` — the current launch switch, despite its legacy name.

No new secret, Edge Function, storage upload, or scheduled task is required. The four images are part of the GitHub source under `public/card-art/`; Vercel serves them with the frontend. Do not deploy a local `dist` built with test credentials.

## 4. Review and promote

At the returned deployment URL, verify:

- The card catalogue has separate issuing-region sections.
- MLC contains Credit, Debit, Platinum and Business with the correct images and prices.
- Ineligible accounts see the region restriction and cannot purchase MSB products.
- Business and Platinum show the 5M and 1B balance requirements separately from their prices.
- Normal card details are shown only through the real-card reveal control.
- Existing card designs, prices and other screens remain intact.

Then publish the verified candidate:

```powershell
npx vercel promote YOUR_NEW_DEPLOYMENT_URL --scope zxfen214-oss-projects
```

Replace `YOUR_NEW_DEPLOYMENT_URL` with the URL printed by the previous command.

## Database and frontend compatibility

Backend rules always control purchases, including direct API requests. An old frontend cannot bypass the region or minimum-balance checks after the SQL update is applied. Deploy the matching frontend promptly so the new static artwork and explanatory eligibility labels are available.

Reverting the frontend does not require deleting product rows, eligibility metadata, cards, or transaction history. Do not replay product seed inserts to change prices after administrators have edited the catalogue.

## Validation completed for this release

The isolated PostgreSQL **17.12** run passed **132 MSB assertions**, **11 MSB installation checks**, and **7 MSB concurrency scenarios**. The shared runner also passed the existing **105 administrator assertions**, **11 prior concurrency scenarios**, and the preceding wallet/checkout regression suites.

Those checks verified inclusive balance boundaries, exact purchase charges and balanced journals, password and caller permissions, rollback of rejected operations, idempotent retries, and rechecking account/product changes after waiting for locks. The old product configuration and issued-card balances were preserved. The current production routine fingerprints and legacy-table access restrictions were checked read-only before publication.

TypeScript checking and the production-mode portal build passed. The build retains pre-existing warnings about the portal bundle size, browser compatibility data age, and an ambiguous Tailwind easing utility; these do not prevent a successful build.

Browser checks with synthetic responses passed for regional sections, allowed/blocked accounts, exact threshold labels, changing balances before confirmation, password reset, purchase arguments, and admin policy preservation. Final artwork and reveal controls were inspected at a 390-pixel phone viewport, and the catalogue was inspected at a 1440-pixel desktop viewport. This is browser emulation, not a physical iPhone test.

The automated database tests use synthetic accounts in a disposable local cluster. They do not purchase cards or modify accounts on the hosted project. The owner still needs to apply the supplied delta and check the deployed frontend against the hosted project using the sequence above.
