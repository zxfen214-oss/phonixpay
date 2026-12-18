# Current update: MSB regional cards

For the current release, follow [DEPLOY_MSB_CARDS.md](./DEPLOY_MSB_CARDS.md). The admin/native checkout release below was already installed and published. Do not rerun its migration for this update.

---

# Previous release: admin and native checkout

The completed source is on `admin-native-checkout-release`. This release finishes the eleven requested features. It contains one new, atomic database migration and the matching frontend. Preparing and testing this release does not apply the migration or publish production.

## Publish order

1. Apply **only** `supabase/migrations/20261217101443_admin_native_checkout_completion.sql` to the existing Supabase project **`fmodxlwlybwqnptaizkg`**.
2. Run `migration/admin-native-release-check.sql`. Every row must report `ready = true`.
3. Build and publish the matching `admin-native-checkout-release` frontend to the existing Vercel **`phonixpay`** project under **`zxfen214-oss-projects`**.

The database must be updated before this frontend is made public. The SQL file includes its own transaction, prerequisite checks, settlement-source drift checks and PostgREST schema refresh. If a check fails, reconcile the reported mismatch; do not remove the checks or run fragments separately.

## 1. Get the completed branch

From your existing repository, first preserve any local work. Then:

```bash
git fetch origin admin-native-checkout-release
git switch admin-native-checkout-release
git pull --ff-only origin admin-native-checkout-release
```

The branch contains the full existing app plus the completed changes. Do not copy individual frontend files from older candidate archives.

## 2. Apply the single database update

In the SQL Editor for `fmodxlwlybwqnptaizkg`, run the complete contents of:

```text
supabase/migrations/20261217101443_admin_native_checkout_completion.sql
```

This is a delta for the currently installed community and checkout/tax release. It adds native card authorization and retry records, credit-score overrides, artwork storage policies and payout processing, and updates the relevant existing functions.

Historical balances and transactions are retained. CR, BCC, CV and NMC are disabled for new selection and their products made inactive; their historical rows, cards and balances remain. The migration does not issue a payout, print CRS or initiate a payment.

Do not replay migrations 16–20, old restoration migrations, or `checkout-release-generated.sql`. The hosted migration history also contains earlier manually installed changes, so **do not use an unreviewed `supabase db push` against this project**. Run this exact new file once. The migration rejects a second application after native checkout is installed.

Next run the read-only check:

```text
migration/admin-native-release-check.sql
```

All eleven rows must be true. The check verifies the new functions and grants, score/artwork columns, native-table RLS, deferred card reference lock, image bucket/policies, and retired-region availability. It does not change user data.

## 3. Build and publish the frontend

Keep the existing Vercel production environment values:

- `VITE_SUPABASE_URL=https://fmodxlwlybwqnptaizkg.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` set to this project's browser-safe publishable key.
- `VITE_ENABLE_RECOVERY_PREVIEW=true` — this is the existing launch switch despite its legacy name. A false or missing value shows the maintenance page.

No new secret, Edge Function deployment, webhook or scheduler is required for the features in this release. Keep the existing tax destination and stock dispatcher configuration.

### From a linked local project

You do not need Bun installed globally to send a deployment to Vercel. From the completed branch in your existing linked folder:

```bash
npx vercel deploy --prod --skip-domain --scope zxfen214-oss-projects
```

Confirm that the linked project is **phonixpay**, ID `prj_vu5RNgwYhzVYbyH5lN8XSGEfdCXZ`. This creates a production build without switching the public domain. Inspect that returned URL, then publish it with:

```bash
npx vercel promote YOUR_STAGED_DEPLOYMENT_URL --scope zxfen214-oss-projects
```

Vercel performs the app dependency installation/build using the repository configuration. Never deploy a local `dist` folder created with the synthetic test key.

### From the Vercel dashboard

Select the **phonixpay** project and the completed **admin-native-checkout-release** commit. Build the production release using the existing production environment, then assign/promote it to the existing production domain after the database check succeeds. Earlier previews on this branch were canceled by the project's ignored-build configuration; a canceled preview is not a successful build or a live release.

## 4. Hosted verification after publication is authorized

The local release gates have already passed. After applying the migration, use accounts you control to check hosted integration: native card checkout and recovery, a small admin payout with its reason, a score edit and reset, and a gallery upload saved to a product. Confirm the recipient/card/merchant values and audit entry before considering the hosted rollout verified.

The automated browser runs use synthetic responses, and the SQL suites use fresh isolated databases. They intentionally do not create real payments, payouts, gallery objects or accounts in production. Physical iPhone/Safari behavior has not been tested; Safari image-capability failures were simulated in the browser suite.

If the frontend needs rollback, promote the preceding production deployment. The old checkout endpoints are retained for compatibility, so frontend rollback does not require deleting new columns, request records or artwork. Do not delete settled/rejected request records to reset a payment.

## Repeat the local checks

See `migration/tests/README.md` and `VALIDATION.md`. Tests use synthetic data and accept no hosted database URL. The production app must be built with its launch switch enabled to exercise the full portal bundle, rather than just the maintenance shell.
