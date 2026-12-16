# PhonixPay original feature restoration

Prepared on 16 December 2026 for the independent recovery project.

## Release status

The source, three release migrations and Edge functions are implemented and validated locally. Hosted database changes, function deployment and activation on `recovery-preview` require owner approval. Automatic approval review rejected a shared-project rollback test because it included schema/permission changes, existing-record normalization and synthetic Auth rows. That request did not execute. Validation was moved to a new, isolated in-memory PostgreSQL instance.

Automatic approval review also blocked publishing the full source payload to GitHub because that external publication was not explicitly authorized. The completed changes are committed locally on `restore-original-features` and provided in a private source archive; no remote branch or pull request was created.

The existing recovery branch is the base of this review. The release is intended for Supabase project `fmodxlwlybwqnptaizkg` and the existing PhonixPay Vercel project. It does not promote or merge into production.

## Restored areas

| Area | Result |
| --- | --- |
| Home | Original balance panel, quick links, monthly totals and Recent Activity with All, Sent, Received and Sales filters; privacy controls and full-history link. |
| Navigation | Bills, Loans, Business, Sales, API and applicable CRS management entries open their functional screens; no Soon placeholders. |
| Cards | All configured regional products, fixed artwork, default debit/credit Visa/Mastercard products, password-confirmed issue/purchase, exact quoted price, funding, withdrawals, card-to-card moves, freeze, nickname, color and zero-balance closure. |
| Card recovery | Previously owned cards can be claimed only through the existing administrator-approved legacy account mapping; a card balance is restored once. |
| Banks | Owned checking/savings pockets with create, rename, funding, withdrawal and zero-balance closure; Receive shows the actual account identity. |
| Checkout | Create/edit/pause/delete, images, category, periods, colors, original design editor, custom design sandbox, QR and links; authenticated wallet and owned-card settlement. |
| Loans | Original credit score and activity-derived eligibility, request, partial/full repayment and loan history; server-checked ownership and amounts. |
| Bills | Original categories, payment form and receipt; actual CRS ledger debit and government treasury credit. |
| Transfers/history | Server quotes show current tax/tariff before confirmation; exact receipts, CSV, owned transaction lookup, and combined account/card/bank activity. Internal wallet movements do not inflate monthly incoming/outgoing totals. |
| Business | Employee records, roles, payroll amounts and frequencies, pause/remove, manual and due-on-visit payroll processing. |
| Sales/API | Sales totals/details/charts, historical verified receipts, merchant API keys, fixed-price payment sessions, server verification, registration of connected apps and access revocation. |
| Settings | Region, account type, avatar, original theme/icon settings, opt-in app-open alerts, current-password-verified password change, promotion redemption, Roblox link-code and connected-app controls. |
| Admin | Account search and details; exact balance, username, region, type and status edits; salary settings; banks, card products/benefits, stocks/prices/schedules, regions, tariffs, promotions, loans, checkout and transaction overview, treasury managers, audit export and existing account restoration. |
| RCC | Canonical region in sign-up, Settings, checkout, admin and cards. Historical RSC/RLC aliases normalize to RCC. Stable product IDs are retained so existing cards keep their artwork association. |

## Administration and money handling

All money stays in decimal database columns and travels to the UI as decimal strings. Administrator balance edits require an audit reason and the balance originally loaded by the form; a concurrent balance change causes rejection and a fresh review. Browser role flags and Auth user metadata cannot grant administration. The original database administrator assignment remains authoritative.

Card purchase and regional product administration verify the current password on the server. Purchases also compare the displayed price with the locked product price. Wallet/card checkout settlement uses a single atomic card charging routine with its discount/cashback accounting. Repeat requests return the same committed receipt, and changed request payloads are rejected. The browser stores only recovery arguments and the same request ID; it never stores a reauthentication password.

Region signup, card service and bank service switches are separate. Pausing new registrations does not disable existing account payments. Service switches are checked on the server; withdrawals remain available when a regional service is paused. Suspended accounts cannot mutate funds, and suspended administrators cannot use the legacy recovery endpoints.

Regional salaries become due one configured interval after a salary change. An administrator runs due salaries from funded treasury money. Each run processes at most one due period per eligible account, with a per-period receipt and idempotent request; unavailable treasury funds or an account at its balance limit are skipped. It is not a background scheduler.

## UI preservation and recorded deviations

The attached original pages and components remain the visual reference. Original page markup, navigation, glass panels, card frame, tabs, icons, dialogs, colors and motion were reused. Browser checks covered desktop 1440px and mobile 390px widths.

Necessary differences are functional: controls formerly marked Soon now open their screens; account and payment data come from authenticated RPCs; unsafe browser-generated bank credentials are replaced by the real internal account ID; unavailable provider imports are explained; payment progress resolves to a server receipt; quoted fees and save/retry errors are visible. Admin's additional information and controls use its original components and layout. The existing CRS-only restriction is retained.

The RCC asset is `public/card-art/rcc-card.png`, mapped from stable product ID `rsc`. It was generated by editing the original card artwork with this instruction: replace only the middle S of the top-left RSC with C, preserving the Arabic text, composition, colors, border, chip, NFC and network symbols. No other artwork was redesigned.

## External dependencies and limits

- Roblox linking needs the supplied `roblox/` server/client scripts installed in the owner's game and a matching dedicated server secret. That game was not published or tested in this work. See `RESTORED_INTEGRATIONS.md`.
- Connected apps support explicit `read_profile` and `read_balance` consent with fixed HTTPS callbacks and S256 PKCE. Financial approval uses checkout; arbitrary old client-controlled balance credit/debit endpoints are not exposed.
- Stripe/Google Pay links lead to configured provider pages. Verified provider settlement and webhooks require a provider integration; following a link does not create a completed PhonixPay receipt.
- Subscription checkout describes and charges one period. No off-session recurring charge is implied.
- Business payroll processes due payments on a Business visit or explicit Run Payroll action. Legacy schedules are not imported automatically.
- Only administrator-mapped original CRS checkout pages and completed receipts are restored. Non-CRS prices and unknown external bank/card balances require reconciliation rather than an assumed conversion or arbitrary imported amount.
- Browser notifications are opt-in and operate while the app is open.

## Validation

- Frontend TypeScript compilation and Vite production build passed.
- Browser fixture tests passed Home filters, exact large-balance admin payloads, RCC signup, the restored route set, checkout editor/public checkout, connected-app login return and mobile overflow checks. These are synthetic API fixtures, not real account transactions.
- Six isolated SQL suites passed against the exact three release migration files: merchant payments/API/payroll, legacy checkout history, wallet/card/bank ownership and regional controls, administration/salaries, transfers/loans/bills, and app/Roblox integrations.
- Six merchant HTTP boundary tests, seven integration/decimal tests and four pending-operation tests passed without network or real credentials.
- SQL validation used PGlite 0.6.3, reporting PostgreSQL 19.0; the hosted project uses PostgreSQL 17. Hosted Auth, HTTP, storage and concurrent connections remain release checks after authorization. No hosted test mutation was performed.

See `migration/tests/README.md` for reproducible commands. Its runner accepts no hosted database URL and creates/destroys its own in-memory database.

## Activation sequence after approval

1. Confirm the recovery branch head, Supabase project and Vercel target still match this review.
2. Apply only these three new, reviewed migrations in this order:
   - `supabase/migrations/20261216162033_feature_restoration.sql`
   - `supabase/migrations/20261216162141_merchant_restoration.sql`
   - `supabase/migrations/20261216162443_integrations_restoration.sql`
3. Deploy only `phonixpay-api`, `phonix-connect-v2` and `roblox-link-v2`, including their shared files. Their `verify_jwt=false` settings are specific to their custom merchant key, PKCE token or Roblox server-key authentication. Keep the existing `username-login` function.
4. Preserve existing preview configuration for the independent Supabase URL, its public publishable key and `VITE_ENABLE_RECOVERY_PREVIEW=true`. Never put server secrets in a Vite variable.
5. Update `recovery-preview`, confirm its Vercel deployment is READY at the intended commit, check public/unauthorized behavior and perform authorized account-level acceptance checks.

The repository contains historical migrations and legacy functions for reference. Do not deploy that entire historical stack to the independent recovery project. The three files above depend on its existing v2 baseline. The readable `migration/07*`, `08*`, `09*` source modules mirror the formal release files; do not apply them a second time.
