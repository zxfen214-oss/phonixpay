# CRS Transfers and Admin Payouts

## What will change
- Make transfer amounts and transfer previews consistently use CRS, with recipients shown their CRS-equivalent receive amount.
- Set the exact CRS exchange rates for MLC, RSC, and QI, while leaving personal account balances in their existing domestic currency.
- Add an Admin “Add Funds” area to issue CRS-denominated payouts with a required reason, show payout records, and refund them later. Refunds may make a recipient balance negative, as requested.
- Show transaction history, home activity, exports, and admin transaction amounts in CRS, converting older records for display without changing historical balances.

## Technical approach
- Store an optional CRS-equivalent alongside transaction amounts to preserve display accuracy while account balances remain domestic.
- Add database-secured payout and refund routines that verify the admin’s role and password, perform the balance change atomically, and write linked audit transactions.
- Update shared currency conversion data and the CRS transfer, Home, History, and Admin views; add focused tests for the requested exchange rates.
