# Card purchase and desktop wallet hotfix

Registered accounts have no fixed card-count limit. Signed-in customers confirm regional card purchases without retyping a password; the database checks a live Auth session belonging to the customer. Old password-supplying clients still work. Free default card creation and legacy recovery keep their password prompts, and guest checkout safeguards are unchanged.

Wallet card width is capped at 460px and the catalogue displays three columns at 1024px and wider. Phone sizing/stacking is unchanged.

## Deployment
Pull regional-cards-release, which already contains the artwork. Stage with npx vercel --prod --skip-domain --scope zxfen214-oss-projects. Run migration/card-purchase-hotfix.sql in Supabase SQL Editor. Verify migration/card-purchase-hotfix-check.sql (6 true results). Test regional card purchases and wide/mobile layouts in the staged deployment, then promote it. Existing product installation is separate (migration/regional-cards-update.sql, if not previously run).

Only the three hash-guarded routine changes were tested with rollback against the live schema; no permanent database installation was performed. Browser regression tests have been updated but not executed here.
