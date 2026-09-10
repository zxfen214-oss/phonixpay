# Currency-aware balance limits

## Implementation

- Add one shared client-side helper that converts CRS-based caps into a club’s domestic currency using the existing exchange-rate formula.
- Update transfer receive validation to load the recipient’s club and compare their domestic balance against the converted 1,000,000 CRS business cap.
- Update card deposits to compare card balances against the converted 10,000,000 CRS card cap for the owner’s club.
- Update card withdrawals to compare the resulting account balance against the converted 1,000,000 CRS business cap.
- Update payroll to convert the recipient business cap from CRS into the employee’s club currency before deciding whether to pay or skip.
- Keep Checking Accounts uncapped and preserve the original CRS limits for clubs without a domestic currency.

## Technical details

- Conversion: `CRS cap × (CRS USD value ÷ club-currency USD value)`.
- Cap errors will show the converted amount, symbol, and currency code so the limit matches the displayed balance.
- Deploy the updated payroll function and verify the app build and affected flows.
