# Deploy the PhonixPay next update

Release branch: `next-update-release`  
Source base: `c15b0a1c9930483ad6e792a74e512e40eeeecef9` (`msb-cards-release`)  
Supabase project: `fmodxlwlybwqnptaizkg`  
Vercel team/project: `zxfen214-oss-projects/phonixpay`

The source, SQL, and tests are prepared for this update. The owner performs the hosted database installation and Vercel deployment. The earlier Platinum/Business benefit configuration was already applied live; this release preserves it and brings it into versioned source alongside the new fixes.

## 1. Get the release

In your existing Windows PowerShell PhonixPay folder:

```powershell
git status
git fetch origin next-update-release
git switch next-update-release
git pull --ff-only origin next-update-release
git rev-parse --short HEAD
```

Preserve local changes if Git reports a conflict. The earlier local `.gitignore` change from Vercel can remain. Keep `.vercel` and the existing environment settings. The changed-files ZIP is an alternative for an installation already at `c15b0a1`; the Git branch contains the complete source.

## 2. Apply the database update before the frontend

Open the SQL Editor in the Supabase project above. Copy and execute **the entire** file:

```text
migration/next-update.sql
```

PowerShell can copy it for you:

```powershell
Get-Content -Raw .\migration\next-update.sql | Set-Clipboard
```

This is a single transaction containing exactly the two new migrations:

```text
supabase/migrations/20261218181312_financial_recovery_reversals.sql
supabase/migrations/20261218181537_platinum_benefits_history.sql
```

Use the combined file once. It installs request recovery, full transfer reversals, the revised loan qualification calculation, versioned Platinum settlement, holdings, and complete history. If any guard fails, the combined transaction commits none of these changes.

An empty value in the `pg_advisory_xact_lock` result is normal. It is not the installation check.

Do not rerun the historical admin/native checkout migration, old tax SQL, or the MSB seed migration. Do not use a blanket `supabase db push` against this manually migrated project. If a routine or policy drift guard raises an error, keep the guard and compare the current routine; do not replace a checksum or remove the guard to force installation.

## 3. Check installation

Run the entire read-only file:

```text
migration/next-release-check.sql
```

All **29** rows must show `ready = true`. The query checks recovery permissions, cancellation barriers, reversal support, current MSB policies, Platinum issuance/receipt fields, and history/holdings access. These checks supplement the automated transaction tests; they do not create a live payment.

The migrations do not issue a payout, buy a card, or replay the previous ADB reversal. The existing reversal is linked only after its original and compensating ledger entries match exactly.

## 4. Build a production candidate

From the same PowerShell folder:

```powershell
npx vercel --prod --skip-domain --scope zxfen214-oss-projects
```

Keep these existing Vercel Production settings:

- `VITE_SUPABASE_URL=https://fmodxlwlybwqnptaizkg.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY`: your existing browser-safe project key
- `VITE_ENABLE_RECOVERY_PREVIEW=true`: the existing launch switch, despite its legacy name

No new environment variable, Edge Function deployment, scheduler, or artwork upload is required. Vercel builds using the existing Bun lockfile. Do not deploy a local test `dist` or replace the project key with a fixture key.

`--skip-domain` builds with Production settings while leaving the current production domain on its existing deployment. Vercel documents this at https://vercel.com/docs/cli/deploy#skip-domain.

## 5. Review the candidate, then publish

At the new deployment URL, check:

1. Phone navigation has Home, Wallet, Payments, Activity, and More. More contains Loans, Stocks, Settings, and authorized business/admin tools.
2. Select the third wallet card. It moves to the top, its details remain unobstructed, and Freeze/Reveal/Edit do not collapse it.
3. Tap a compact amount such as `1M` to see the exact amount. Enter `1M` in Send and verify its exact expansion before confirmation. A tariff of at least 100% requires the additional acknowledgement.
4. Activity loads older entries and searches the full period. CSV export includes every matching entry; changing a filter cancels an unfinished export. A background poll does not discard loaded pages.
5. Platinum shows 35% cashback and 50% discount; Business shows 10% and 25%. MSB region eligibility, prices, and purchase balance requirements remain correct.
6. The Admin Reversals tool previews the original sender, recipient, fee destination, and exact compensating entries before confirmation. Reviewing a transfer does not reverse it.

The automated payment tests use disposable accounts and do not touch hosted balances. A real-device smoke check remains necessary before claiming physical iPhone frame-rate improvements.

When the candidate looks correct, publish **that same deployment**:

```powershell
npx vercel promote YOUR_NEW_DEPLOYMENT_URL --scope zxfen214-oss-projects
```

Replace the placeholder with the URL Vercel printed. Promotion is documented at https://vercel.com/docs/cli/promote.

## Compatibility and rollback

The database migration is additive and keeps the existing RPC entry points. Deploy the matching frontend promptly so users see the revised loan eligibility and recovery controls. Existing payments and loans retain their original records and terms.

If a frontend issue appears, promote the previous known-good Vercel deployment. Keep the new database cancellation/reversal records, history journals, MSB products, and issued cards. Deleting them or rerunning old seed migrations is not a safe rollback.

The full changes and limits are in `NEXT_UPDATE_RELEASE.md`. Verification commands are in `migration/tests/README.md`.
