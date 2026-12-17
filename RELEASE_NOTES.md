# Admin and native card checkout completion

Release branch: `admin-native-checkout-release`

Prepared: 17 December 2026

Publication: the database migration and production promotion are separate release steps; see `DEPLOY_THIS_UPDATE.md`.

## Requested features

| Feature | Completed behavior |
| --- | --- |
| Native card checkout | Existing 16-digit PhonixPay card number, CVV, expiry and holder authorize a CRS checkout without login. Merchant, amount, account/card status, expiry, regional access and funds are checked on the server. |
| Remove temporary PP generator | Generator component and its active Cards entry are removed. Existing legacy endpoints remain compatible with older clients. |
| Admin Save Changes | Mobile submission works; the audit reason is optional and receives a server-readable default. Exact balance values, stale-balance guards, score changes and retry identity are retained. |
| Unlimited printing | No daily printing ceiling. Printing and admin payouts are counted in issuance totals. The existing manager distribution allowance of 10,000,000 CRS per rolling three hours remains. |
| Unrestored accounts first | Ordering is applied in the server response and the restoration interface. |
| Tariffs through 1,000% | The interface accepts percentages, converts them to the stored fraction, and the backend validates the full 0–1,000% range. |
| Retire CR, BCC, CV and NMC | Removed from selection and catalogs; registration/configuration cannot re-enable them. Historical records, accounts, cards and balances are retained. |
| Gallery artwork | Admin image upload, storage policies, password-checked product saving, catalog responses and owned-card rendering are connected. PNG/JPEG/WebP inputs are supported, including browser image-decoding/encoding fallbacks. |
| Custom price and cashback | Existing pricing, cashback and discount configuration remains editable and is used by the shared settlement routine. Artwork survives unrelated configuration edits. |
| Credit score 1–99 | Admin overrides persist and affect loan snapshots/issuance; clearing the field restores calculation. Existing loan activity and outstanding-balance limits still apply. |
| Admin Payout | Admin-only issuance to a registered account, exact decimal amounts, reason, audit and ledger. The recipient sees “Received from PhonixPay Payout” and can open the reason in activity/history/lookup. |

## Payment correctness

Saved-card, native-card and legacy guest-card payments share one restricted atomic settlement routine. Discounts, cashback, balance changes, merchant settlement and spending counters therefore use the same rules.

Native payment retries preserve the original UUID, order amount and delivery details without storing PAN, CVV, expiry or cardholder credentials. A successful request cannot be reused for another card, payer or order. Verified rejections durably retire their UUID, so a delayed original request cannot later charge it after the user corrects the form. Unexpected responses preserve the pending request.

Failed authorization attempts persist and trigger a cooldown. A deferred foreign key avoids acquiring a card reference lock before the ordered account locks on first use. The release includes actual PostgreSQL multi-connection tests for this behavior, duplicate requests and overspending.

Browser Web Locks prevent simultaneous tabs from creating separate request IDs for the same checkout. New native charges require shared browser storage and Web Locks; unsupported browsers receive an actionable message before any payment is sent. Existing pending IDs can still be retried. A dedicated anonymous client keeps guest-payment recovery working even if the customer signs in after losing the original reply.

Admin operations also preserve an ambiguous payout's request ID across later permission or validation errors. Matching successful replies clear the pending request.

## Artwork and administration

The public `phonix-card-art` bucket accepts PNG, JPEG and WebP objects up to 1 MiB after resizing. Only an active verified administrator can upload or manage metadata. Uploaded objects are immutable, and objects referenced by a product cannot be deleted. Product attachment and deletion share a lock; both race orders are covered by tests.

Payouts issue new CRS and do not debit the treasury. They have no daily or rolling policy cap. Numeric storage capacity and exact two-decimal validation continue to apply to printing, payouts and balances.

## UI scope

The existing screens, navigation and layout are preserved. Visible changes are the requested native checkout inputs, payment recovery messages, payout reason disclosures, artwork selection and credit-score controls, tariff range, retired options, restoration order and removal of obsolete printing-cap indicators. Existing card artwork dimensions and the latest-created-card ordering remain.

## Verification and release

See `VALIDATION.md` for the recorded local results. The existing checkout/tax/stock regression assertions pass after the new migration, along with the new native/admin assertions. Desktop/mobile browser suites, application typecheck and the full enabled-portal production build pass.

The database and hosted HTTP/storage services have not been modified by these tests. Apply the single new migration, verify its read-only installation check, then publish the matching frontend as described in `DEPLOY_THIS_UPDATE.md`.
