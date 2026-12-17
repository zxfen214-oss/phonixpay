# Release validation — 17 December 2026

Scope: completed admin and native card checkout release on `admin-native-checkout-release`.

## Results

| Gate | Result |
| --- | --- |
| Application TypeScript check | PASS — `tsc --noEmit -p tsconfig.app.json` |
| Full enabled-portal production build | PASS — Vite 5.4.19, existing launch flag true, synthetic build key; 2,990 modules transformed |
| Client and integration-boundary tests | PASS — 33 tests, zero failures |
| PostgreSQL 17.12 functional suite | PASS — historical regressions, checkout/tax/stock assertions, 105 named admin assertions, and native checkout assertions |
| PostgreSQL 17.12 concurrency | PASS — 11 scenarios using separate database connections |
| Read-only installation checks | PASS — all 11 checks against the newly migrated isolated schema |
| PGlite functional suite | PASS — PostgreSQL 19.0; no concurrent-connection claim for this engine |
| Focused release browser suite | PASS — desktop 1440×1000 and mobile 390×844, synthetic RPC/storage responses |
| Broad existing browser regression | PASS — navigation, core screens, saved-card checkout, admin saves, signup, connection return and layout overflow checks |
| Diff formatting | PASS — `git diff --check` |
| Independent checkout/retry review | Completed; five concrete findings corrected and regression-tested; no remaining blocker identified |

## Main behavioral evidence

Native checkout accepts issued PhonixPay card credentials and checks merchant, expected price, funds, status, expiry, regional availability and API-session ownership. Tests reconcile discount/cashback math, merchant credit and card counters across signed-in and native paths. Large decimal settlement beyond JavaScript's safe-integer cents is exact. An intentional merchant overflow rolls back the attempted card debit and journals.

Successful retries return the original receipt. Cross-card/payer reuse cannot debit again. Verified rejections permanently reserve the request UUID, including when funds or prices later change. Incorrect authorization attempts persist and enforce cooldown. Browser tests confirm only one RPC across simultaneous tabs, no card credentials in pending storage, recovery after reload/completed or inactive links, and anonymous authorization even after signing in.

Administrator tests cover real role gates, metadata-spoof rejection, suspension, exact payout cents, one credit/ledger/audit on replay, reason visibility and privacy, score 1/99/invalid/automatic behavior, loan propagation, gallery policy restrictions, immutable/referenced artwork, price/cashback preservation, 1,000% tariffs, region retirement and historical-data retention.

Two prints of 6,000,000.01 and 6,000,000.02 CRS both succeed. A 20,000,000.03 CRS admin payout succeeds and is included once in issuance totals. The existing manager distribution boundary remains enforced.

## Runtime and limits

The native database runtime was `embedded-postgres@17.12.0-beta.19`, reporting PostgreSQL 17.12. A read-only check of the hosted project also reported 17.12. Each test run created and destroyed its own cluster; no hosted URL is accepted by the runner. The PGlite dependency was pinned to 0.6.3. Local application commands used Node 24.24.0 and the repository's existing dependencies.

Browser tests ran Chromium and simulated Safari image-decoding and WebP-encoding failures. They do not establish physical iPhone/Safari behavior or hosted Supabase HTTP/storage integration. A hosted integration check follows the authorized release sequence in `DEPLOY_THIS_UPDATE.md`.

The Vite build completed with non-blocking warnings about old Browserslist data, an ambiguous Tailwind easing class and the large portal chunk. No unrelated UI or build optimization was introduced for this release.

No live payment, payout, balance edit, artwork upload, database migration or production deployment was performed during preparation and testing. The branch commit contains source and tests, not a production `dist` build.

## Migration fingerprint

File: `supabase/migrations/20261217101443_admin_native_checkout_completion.sql`

```text
SHA-256 8a31b2f1eeb2f9e560b671d7fb949ae8414d0f3c78d2f4e699b127b44a5e3cfa
```

## PostgreSQL 17.12 integration output

The source fingerprints below identify the tested files. Earlier fixture effects are discarded in a savepoint before the current release tests, avoiding collisions between reused synthetic card numbers.

```text
Isolated PostgreSQL 17.12 (multiple connections)
PASS migration/tests/fixture-v2.sql 94ms sha256:987707b89633c8d3
PASS supabase/migrations/20261216162033_feature_restoration.sql 156ms sha256:ae059d2a4e8b564c
PASS supabase/migrations/20261216162141_merchant_restoration.sql 82ms sha256:547302ae5cf81c6e
PASS supabase/migrations/20261216162443_integrations_restoration.sql 40ms sha256:8c63284963f19638
PASS migration/tests/merchant-restoration.sql 217ms sha256:4b0fc438c4c49c97
PASS migration/tests/integrations-restoration.sql 103ms sha256:f72331e1fad5f172
PASS migration/tests/merchant-legacy-restoration.sql 23ms sha256:edc7003945ce3e64
PASS migration/tests/core-wallet-restoration.sql 121ms sha256:f891bf7b3cd39f95
PASS migration/tests/admin-restoration.sql 75ms sha256:60c67f8e7059dfd6
PASS migration/tests/loans-bills-transfers.sql 66ms sha256:d48c61a9493add0a
PASS migration/16-community-economy-update.sql 64ms sha256:c6e8c4bb823da1d3
PASS migration/tests/checkout-taxes-stock.sql 18ms sha256:b8319279137b5331
PASS migration/17-tax-destination-setup.sql 8ms sha256:18d604e481eb3645
PASS migration/18-tax-routing-candidate.sql 4ms sha256:b802aefc311e5969
PASS migration/19-guest-checkout-candidate.sql 15ms sha256:5fd9c465ab15b31b
PASS migration/20-stock-notifications-candidate.sql 19ms sha256:885ffeca9df6e404
PASS migration/tests/admin-release-fixture.sql 23ms sha256:71d65237f2a8d458
PASS migration/tests/native-checkout-fixture.sql 23ms sha256:eb93017c9145db54
PASS supabase/migrations/20261217101443_admin_native_checkout_completion.sql 46ms sha256:8a31b2f1eeb2f9e5
PASS 11 read-only release installation checks
PASS migration/tests/checkout-taxes-stock-assertions.sql 100ms sha256:3c573d70f12ff9ef
PASS migration/tests/admin-release-tests.sql 354ms sha256:49b1310f2723c088
PASS 105 named administrator assertions
PASS migration/tests/native-checkout-tests.sql 146ms sha256:9362a7245ca5aa96
PASS concurrency: first native use preserves account-before-card lock order
PASS concurrency: four simultaneous native retries settle exactly once
PASS concurrency: one anonymous request cannot charge two different cardholders
PASS concurrency: saved-card and native checkout cannot overspend the same card
PASS concurrency: invalid credential attempts persist and cannot bypass cooldown
PASS concurrency: duplicate admin payouts credit and audit once
PASS concurrency: independent payouts to one account retain both credits
PASS concurrency: printing above the former daily cap retains both issuances
PASS concurrency: treasury distribution cannot exceed its rolling allowance
PASS concurrency: attaching artwork prevents its simultaneous deletion
PASS concurrency: deleted artwork cannot be attached by a waiting product save
PASS: release regressions complete; disposable database destroyed. No hosted connection was used.
```
