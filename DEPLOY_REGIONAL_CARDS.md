# Complete regional card collection (22 new products)

This supersedes the earlier 11-card release and corrects QI, RCC and HUZ availability to their own region plus CC. IQ retains its plain gradient artwork and all-region availability. It retains the original desktop navigation, mobile Liquid Glass navigation, previous payment recovery changes and MSB benefits.

**Before building:** extract the new `PhonixPay_all_regional_cards_artwork.zip` into the repository root. It replaces the earlier 11-card artwork ZIP and includes all 22 matching WebP files. The build verifies the artwork checksums and product policy manifest; it deliberately fails if the wrong assets are present.

## Deploy from Windows PowerShell

```powershell
git status
git fetch origin regional-cards-release
git switch regional-cards-release
git pull --ff-only origin regional-cards-release
Expand-Archive -Path "$env:USERPROFILE\Downloads\PhonixPay_all_regional_cards_artwork.zip" -DestinationPath . -Force
node .\migration\tests\verify-regional-card-assets.mjs
$art = (Get-Content -Raw .\migration\regional-card-products.json | ConvertFrom-Json).products.artwork
git add -- $art
git commit -m "Add complete regional card artwork"
git push origin regional-cards-release
npx vercel --prod --skip-domain --scope zxfen214-oss-projects
```

Preserve unrelated local modifications and Vercel configuration. If no artwork changes are staged, skip the commit. Use the matching 22-card WebP ZIP, not the previous 11-card ZIP or the PNG archive. The deployed asset manifest expects WebP.

After the production candidate builds, copy the entire SQL installer in PowerShell:

```powershell
Get-Content -Raw .\migration\regional-cards-update.sql | Set-Clipboard
```

Paste the clipboard into the project's Supabase SQL Editor and run. Then run the separate check file:

```powershell
Get-Content -Raw .\migration\regional-cards-check.sql | Set-Clipboard
```

All 27 rows must be true. Confirm card artwork, catalogue grouping, and purchase requirements on the candidate before promoting it. Do not paste PowerShell commands into SQL Editor.

## Catalogue rules

| Card | Region | Price CRS | Cashback % | Discount % | Availability | Minimum CRS |
|---|---|---:|---:|---:|---|---:|
| SNB Debit | SUS | 20 | 1.5 | 2.5 | ADB, CC, IQ | 0 |
| SNB Credit | SUS | 20 | 1.5 | 2.5 | ADB, CC, IQ | 0 |
| SIB Debit | SUS | 80 | 2.5 | 5 | ADB, CC, IQ | 0 |
| SIB Credit | SUS | 80 | 2.5 | 5 | ADB, CC, IQ | 0 |
| IQ Club Silver | IQ | 1300 | 8 | 10 | All enabled regions | 0 |
| IQ Club Savor | IQ | 3000 | 8 | 10 | All enabled regions | 0 |
| IQ Club Venture | IQ | 5500 | 8 | 10 | All enabled regions | 0 |
| IQ Club Platinum | IQ | 8500 | 8 | 10 | All enabled regions | 0 |
| ADB Club Debit | ADB | 30 | 1.5 | 3 | CC, SUS | 0 |
| ADB Club Credit | ADB | 30 | 1.5 | 3 | CC, SUS | 0 |
| ADB Club Platinum | ADB | 7500 | 16 | 15 | CC, SUS | 50000000 |
| Bank of QI Debit | QI | 50 | 2 | 3 | QI, CC | 0 |
| Bank of QI Credit | QI | 150 | 3 | 5 | QI, CC | 0 |
| Bank of QI Business | QI | 2500 | 7 | 10 | QI, CC | 0 |
| Bank of QI Platinum | QI | 6000 | 10 | 15 | QI, CC | 0 |
| IBW Debit | RCC | 100 | 2.5 | 4 | RCC, CC | 0 |
| IBW Business | RCC | 2500 | 7 | 10 | RCC, CC | 0 |
| IBW Platinum Credit | RCC | 6500 | 12 | 15 | RCC, CC | 0 |
| IBW Royal | RCC | 15000 | 20 | 20 | RCC, CC | 0 |
| HBL Base | HUZ | 50 | 2 | 3 | HUZ, CC | 0 |
| HBL Premium | HUZ | 1500 | 6 | 8 | HUZ, CC | 0 |
| HBL Business | HUZ | 5000 | 10 | 12 | HUZ, CC | 0 |

The minimum is measured before deducting the card price. RCC's Platinum Credit uses the existing credit category; Royal uses the existing platinum category. The new cards follow the existing ordinary settlement rules. MSB Platinum remains the only full-recipient-price subsidized product. Existing card products are not overwritten. No new balance or credit issuance feature is introduced.

The installer validates the existing server eligibility and settlement guards, creates missing products atomically, and refuses to overwrite differing product settings. Existing matching rows are safe on retry.
