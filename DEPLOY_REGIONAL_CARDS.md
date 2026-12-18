# Regional card collection release

This branch contains the code, product manifest, installer and readiness check for all 11 new cards. **Before building, extract the supplied artwork ZIP into the repository root.** The build deliberately fails until every expected WebP is present and passes its checksum. No existing product is overwritten. Do not apply the SQL before the artwork is ready.

## Windows deployment

1. In the existing PhonixPay folder, fetch and switch to `regional-cards-release`.
2. Extract `phonixpay-regional-cards-artwork.zip` into the repository root. Its files are under `public/card-art/`.
3. Run `node .\migration\tests\verify-regional-card-assets.mjs`.
4. Stage the 11 new WebP paths listed in `migration/regional-card-products.json`, then commit and push them to this branch. Leave unrelated local edits untouched.
5. Stage a candidate with `npx vercel --prod --skip-domain --scope zxfen214-oss-projects`.
6. When the build is ready, run the entire `migration/regional-cards-update.sql` in the Supabase SQL Editor. In PowerShell, `Get-Content -Raw .\migration\regional-cards-update.sql | Set-Clipboard` copies the SQL; paste the clipboard into the SQL Editor, not the PowerShell command.
7. Run `migration/regional-cards-check.sql` the same way. All 16 checks should be true.
8. Open the staged URL and verify the new card images, price/region gates and ADB Platinum minimum. Promote only the reviewed staged deployment.

## Rules

- SUS: SNB debit/credit 20 CRS, 1.5% cashback, 2.5% discount; SIB debit/credit 80 CRS, 2.5% cashback, 5% discount. ADB, CC and IQ accounts only.
- IQ: Silver 1,300, Savor 3,000, Venture 5,500, Platinum 8,500 CRS; 8% cashback and 10% discount. All regions subject to existing regional service availability.
- ADB: Club debit/credit 30 CRS, 1.5% cashback, 3% discount; Platinum 7,500 CRS, 16% cashback, 15% discount and 50M main-wallet minimum before purchase. CC and SUS accounts only.
- Existing products, mobile and desktop navigation, exact money calculations, payment recovery and MSB Platinum's issuer-funded full merchant settlement remain unchanged.
- SNB Credit matches the approved Visa artwork; SIB Credit is Mastercard. IQ cards use Visa. Premium categories retain the installed wallet issuance semantics; no new credit line or borrowing policy is introduced.

The new product installer was validated in a rolled-back database test; the real catalogue remains unchanged until the owner runs the installer. The independent readiness query and staged browser test remain required.
