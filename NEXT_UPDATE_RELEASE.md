# PhonixPay next update — 18 December 2026

This release implements the outstanding web-wallet work identified in `PhonixPay_Next_Update_Audit_2026-12-18.md` and the subsequent MSB benefit request. Its source base is the published MSB release, `c15b0a1c9930483ad6e792a74e512e40eeeecef9`.

**Release branch:** `next-update-release`  
**Installation guide:** [DEPLOY_NEXT_UPDATE.md](DEPLOY_NEXT_UPDATE.md)  
**Database installer:** [migration/next-update.sql](migration/next-update.sql)  
**Read-only installation checks:** [migration/next-release-check.sql](migration/next-release-check.sql)

The release is prepared for the owner to deploy. New recovery, reversal, lending, and history changes have not been applied to the hosted database during this work. The earlier Platinum/Business changes were already live and have now been included in versioned, tested source. No payout, purchase, reversal, or successful checkout was performed on real accounts during verification.

## Features and bugs recalled and implemented

| Earlier request or finding | Behavior in this update |
| --- | --- |
| A lost response followed by closing the tab could lose the original request identity | Pending signed-in operations are saved in shared durable storage before submission, with their original UUID and payload. Open legacy session records are migrated. A new request is blocked if storage is unavailable or corrupt. |
| Another tab could start a competing request | Browser Web Locks coordinate request creation across tabs. Database request locks and idempotent receipts remain authoritative. |
| An expired or undelivered request could block every later action | A new server recovery RPC returns the committed receipt, reports processing, or records a durable cancellation. A late request using a cancelled identity cannot deduct funds. |
| Stock Retry was disabled whenever a pending request existed | Retry stays usable and reuses the original stock, share count, price and request identity, regardless of newly edited input. |
| A queued payment could pass the availability check before an administrator suspended its owner | Audited transfer, card, bank, bill, stock and loan-repayment paths recheck membership after obtaining account locks. |
| Reversals lacked a structured relationship to the original transfer | Admin can look up and review a full transfer reversal. The database restores the original journal legs once and records the original/reversal relationship. A second reversal is rejected. |
| The previously completed ADB reversal could still count as qualifying activity | Its original and compensating entries are linked after exact ledger validation, without moving money again. Fully reversed principal is excluded from qualifying lending and net circulation. |
| Three-account transfer cycles could inflate loan qualification | Qualification now uses positive net transfer inflow over 30 days, after full reversals. Repeated transfers to the same peer on the same day count once toward activity scoring. |
| Selected phone cards stayed below other cards, and expanded details overlapped | The selected card moves to the top while expanded; its details reserve full space. Collapsing restores newest-first order. |
| Freeze, Reveal and other controls could toggle the card unexpectedly | Selection belongs to the accessible card-face control. Card actions no longer bubble into selection. |
| Background refresh replaced the wallet with a skeleton | Existing cards, selection and balances remain visible while refreshing. A completed action arriving during an older read queues a fresh read. |
| Wallet and page animation conflicts, plus reduced-motion gaps | Card transitions are simplified, the splash keeps a stable app tree, and reduced-motion settings are respected by the wallet/page treatment. |
| Theme only applied after visiting Settings | Saved theme and accent apply before the first React render, including cold launches and deep links. Optional preference failures do not blank the app. |
| Too many primary tabs and crowded admin tabs | Phone navigation is Home, Wallet, Payments, Activity and More. The supplied reference's glass capsule and separate fifth control are used. Admin tools are grouped under Users, Money, Products and Administration. |
| Admin and loan balances were difficult to read | Shared exact-decimal compact summaries show K/M/B/T. Tap or keyboard activation reveals the full amount. Rounded summaries show `≈`. |
| Sending large amounts was difficult | Send accepts strict entries such as `1M` and `2.5M`, expands them exactly, and requests a server quote using the decimal amount. |
| Home's Total Balance only represented the main account | Home distinguishes available wallet balance, card funds, bank funds, total wallet/card/bank holdings and outstanding loans. |
| Very high tariffs were easy to misread | Transfer review separates the base amount, tax withheld from the recipient, tariff added to the sender, tariff percentage, final debit and recipient proceeds. A tariff at least 100% of the base needs an extra acknowledgement. The authorized 0–1,000% configuration remains available. |
| Tariff From/To terminology was ambiguous | Admin labels identify the region imposing a charge and the sender region subject to it, with a direction example. The calculation is not silently reversed. |
| Checkout success showed gross charge without cashback context | Receipts separately show listed price, discount, gross charge, cashback, net balance reduction, merchant proceeds and issuer subsidy. |
| History search/export stopped at the most recent 100 entries | Server-side search, date filtering and pagination cover the full selected period. Export fetches every page of one immutable server snapshot and stops rather than downloading partial results after an error. |
| Background polling could discard loaded history pages | History preserves the active snapshot and loaded pages; Refresh history explicitly starts a new snapshot. |
| Transaction references were long and reversals unclear | Short public references expand to full UUIDs. Original and compensating records have distinct statuses and a related-payment link. Internal card/bank movements are labeled. |
| Admin search could show results for an older query after a mutation | Reads use a current applied filter and sequence guards. Superseded responses are ignored. |
| Admin monetary edits needed clearer review | Account edits show exact before/after values. Payout review resolves and displays the canonical recipient and exact amount. |
| Generic product validation errors were unhelpful | Stable ID, region, name, network, price and benefit errors identify their field. Platinum's approved 35% cashback is accepted; other products retain their existing cap. |
| Service failures looked like incorrect login credentials | Wrong credentials remain indistinguishable from an unknown account; throttling and service/network failures now show appropriate retry guidance. |
| Loan/payroll scheduling wording was misleading | Loans clearly state manual repayments, due dates, outstanding amounts and overdue status. Payroll describes its actual page-open/manual-run behavior instead of claiming an independent scheduler. |
| Extremely large Treasury values lost cents in chart tooltips | Plot coordinates may be approximate, but tooltip labels retain the exact database decimal strings. Gross, reversed and net transfer principal are distinguished. |
| Too much code and duplicate reads on initial load | Heavy feature screens, charts, scanner and receipt-export code load when needed. Shared region reads are cached. The splash no longer remounts the app. One coordinated refresh updates related balances after confirmed operations. |

### Two additional issues found during implementation

The stock portfolio used a two-decimal parser for the database's eight-decimal average purchase price. A stored value such as `100.00000000` could be treated as an invalid zero cost basis. The new valuation helper preserves eight-decimal precision, multiplies the whole position exactly, and then rounds to cents. Invalid average prices are shown as unavailable rather than invented as zero.

CSV exports now keep validated negative CRS values numeric. Prefixing withdrawals with an apostrophe made spreadsheet sums ignore those cells. Descriptions and other free text remain protected against spreadsheet formula execution, and invalid monetary strings stop the export.

## MSB cards and benefits

| Card | Price | Purchase balance requirement | Cashback | Payment discount |
| --- | ---: | ---: | ---: | ---: |
| MSB Credit | 100 CRS | Enough to pay the price | 5% | 2.5% |
| MSB Debit | 100 CRS | Enough to pay the price | 5% | 2.5% |
| MSB Business | 5,000 CRS | At least 5M CRS | 10% | 25% |
| MSB Platinum | 12,500 CRS | At least 1B CRS | 35% | 50% |

All four remain in MLC's issuer section and can be purchased only by accounts in MLC, IQ or CC. The balance requirement is checked under database locks before the purchase price is deducted. It is not an extra charge or ongoing reserve. Existing card artwork and the credential reveal overlay are retained.

### Platinum settlement

For a listed price of **100.00 CRS**:

| Entry | Exact CRS |
| --- | ---: |
| Listed price | 100.00 |
| 50% discount | 50.00 |
| Gross card charge | 50.00 |
| 35% cashback on the discounted charge | 17.50 |
| Final card reduction | 32.50 |
| Merchant receives | 100.00 |
| PhonixPay issuance | 67.50 |

The card must cover the gross charge before cashback. The merchant receives the full listed price. The discount plus cashback is recorded as new issuance, with a unique request constraint preventing duplicate subsidy records. Card, merchant, payment, journal and issuance changes commit together or roll back together. Signed, anonymous native and retained guest paths use the same atomic settlement implementation; new receipts include exact listed, net-debit and issuance fields.

This full-price merchant guarantee is specific to **MSB Platinum**. Business and other products retain their configured settlement model. Their benefits, purchase rules and prices were not silently converted to a different funding policy.

## Financial rules and recovery boundaries

### Request recovery

The pending record contains the operation identity and non-secret arguments. Passwords, CVVs and nested secret/token fields are removed before durable storage. Recovery never infers success from a timeout or merely deletes a pending browser record to unblock payments.

The signed-in recovery RPC is account-scoped and takes the original request lock. A committed request returns its original receipt. An in-progress request remains pending. An uncommitted request can be durably cancelled, and the operation-begin check plus receipt-insert barrier prevent delayed execution from committing after that cancellation. Recovery can return an existing outcome for a suspended account without granting permission for a new payment.

Open legacy session records can be migrated. A request ID already lost by an older version before this update cannot be reconstructed from browser storage; activity/support lookup remains necessary for that historical case.

### Full reversals

The Admin review uses recorded original journal entries, not current tariff rates. It shows the sender, recipient, fee destination and each exact compensating amount. Execution locks the affected accounts in a consistent order and rechecks the reviewed debit, available funds and administrator access.

The receiving pockets must still cover their compensating debits. If they cannot, the reversal fails without partially restoring the sender. Both the current tax-account model and archived treasury-fee transfers are handled. Partial reversals and card-checkout refunds need their own allocation policy and are not represented as supported by this release.

The known ADB reversal is linked to its original only after validating the complete already-executed compensation. Neither that reversal nor the 445M CRS APL payout is repeated.

### Lending

The qualifying volume rule is:

```text
max(0, unreversed incoming transfer principal
       - unreversed outgoing transfer principal)
```

It uses a 30-day window. Two-, three- and four-account round trips with zero net inflow therefore add no qualifying volume. The available borrowing calculation retains the score-based limit, the three-times-qualifying-volume ceiling, and subtraction of outstanding debt. Scores remain 1–99, the maximum remains 500M CRS, and administrator score overrides remain supported. Existing loan contracts and balances are not changed by the migration.

Contributor count and concentration are displayed as explanatory data. There is no hidden concentration-based amount haircut. This is a transfer-flow guardrail, not proof that every person controls only one account.

## History and amount accuracy

History snapshots are account-owned, private and immutable for pagination/export. They expire after 30 minutes and are bounded to 20 active snapshots per account. This avoids a subtle timestamp-only pagination failure: a transaction can begin before the first page and commit between later pages. The fixed snapshot includes only rows visible when it was created; a new snapshot sees later commits.

Search, filters and date boundaries are part of the snapshot identity. Altering those fields or reusing another account's cursor is rejected. Background wallet polling does not replace a snapshot being read. Exporting a full period never falls back to exporting only the visible rows.

Financial calculations use database decimals or integer cents. Compact labels are presentation only. Payment confirmations, edit reviews, receipts, reversal entries and exports retain exact values. Total holdings are specifically wallet, card and bank CRS funds; stock portfolio valuation and loans are separate.

## Verification completed

| Gate | Result |
| --- | --- |
| Recovery, cancellation, suspension races, reversals and lending | 27 passing PostgreSQL test groups |
| Benefit settlement, holdings, history, integration and owner SQL bundle | 27 passing PostgreSQL test groups |
| Previous administrator release assertions | 105 passed |
| Previous MSB release assertions | 132 passed |
| Previous administrator/native concurrency | 11 scenarios passed |
| Previous MSB concurrency | 7 scenarios passed |
| Previous native/historical wallet regressions | Passed |
| Next-release readiness query | All 29 checks true in disposable PostgreSQL |
| Exact money, complete export, stock valuation and product validation | 50 pure regression checks passed |
| Mobile wallet, navigation, theme and refresh | 9 browser groups passed |
| Durable client recovery, cross-tab locking, stock retry, fees and login guidance | 12 browser groups passed |
| Admin search/review, money display, history, holdings and checkout receipts | 11 browser scenarios passed |
| TypeScript and production-mode portal build | Passed |

Database tests ran on disposable PostgreSQL **17.12**, matching the hosted major/minor engine. Tests exercised public signed and anonymous native checkout functions, real competing connections, incorrect credentials, insufficient balances, overflow, duplicate requests, cent rounding and very large exact decimals. The actual owner SQL bundle was tested for repeatable installation and full rollback when a later benefit guard rejects unexpected policy changes.

Browser tests used the real React app with synthetic API responses, blocked unmocked production requests, and included 320px/390px/tablet/desktop layouts, 1/3/10-card wallets, offline/reconnect, reduced motion, an interrupted response followed by closing/reopening a tab, complete exports and stale-response races.

The production build splits the formerly approximately 1.8MB Portal chunk. The new Portal chunk is approximately **530kB minified / 161kB gzipped**, with chart, scanner and receipt-export code in separate on-demand chunks. This is a bundle measurement, not a claim of a fixed real-device loading or frame-rate improvement. Existing Browserslist-age, Tailwind easing ambiguity and the remaining over-500kB chunk warnings do not fail the build.

Read-only hosted checks confirmed all eleven account-lock patch anchors still match the reviewed routines. Supabase reported complete security/performance/health check coverage and one warning: leaked-password protection remains disabled.

## Carried forward from earlier releases

This update retains native card-number/CVV/expiry/name checkout, the removed PP generator UI, admin save fixes, unlimited CRS issuance, unrestored-account sorting, 0–1,000% tariffs, retirement of CR/BCC/CV/NMC products and regions, custom artwork uploads, custom pricing, score editing, admin payouts, and the four MSB cards. Historical migrations and product seeds should not be rerun to install this delta.

## Separate follow-up work and practical limits

- **Physical iPhone/Safari/PWA profiling:** browser emulation passed, but physical device frame times were not measured. The first deployed candidate should be checked on the phone that showed the lag.
- **Roblox NFC, disposable tokenization, reader proximity preparation, passes/doors and biometric authorization:** these remain a separate integration project. This web update does not claim that a Roblox reader or a real biometric verification flow has been implemented.
- **Unattended payroll and automatic monthly loan debits:** this release makes current behavior clear. It does not introduce a scheduler or a new authority to debit scheduled installments.
- **Legacy temporary-card integration retirement:** the generator UI remains removed. Existing secured backend compatibility paths are retained so a UI cleanup does not silently break an integration.
- **Source-aware login limiting:** safe throttling/outage guidance is fixed. Changing the server's shared limiter requires a verified trusted source-identity contract; spoofable client IP headers were not substituted for that contract.
- **Leaked-password protection:** Supabase reported it disabled. Its built-in protection requires Pro or above. No plan upgrade or account setting change was performed. Documentation: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection.
- **Platinum issuance policy:** the requested benefits intentionally create CRS. For a 100 CRS purchase, 67.50 CRS is issued. Repeated qualifying sales, including transactions between accounts controlled together, can expand supply under an uncapped policy. This release accounts for that issuance exactly; caps, approved-merchant restrictions or purchase validation would be separate product decisions.

The verification establishes the scenarios above. It does not establish that every possible race, browser behavior, integration or misuse is impossible.
