# PhonixPay CRS launch checklist

## Current preview
- New Supabase Auth email/password or username/password login, account region, fresh zero balance.
- Owner administrator has been explicitly approved through the project operator; never grant admin based on signup email alone.
- Old username balances available for one-time owner-approved CRS restoration; archived source rows remain private.
- Authenticated transfers, fictional stock buy/sell, internal card wallet creation, deposit and withdrawal, committed balance journal.
- Preview policy: zero transfer fees and fixed archived stock prices. No legacy conversion fee or tariff is applied. Final platform fee, tariff, treasury and market pricing rules must be decided before general release.
- Internal cards are not network payment cards, have no PAN/CVV, and cannot make merchant or NFC payments.
- Loans, bills, business checkout/payroll, external API and Roblox integrations remain disabled. Do not mount legacy UI or old functions.

## Required before public launch
1. Test using two independently registered accounts on the protected preview. Verify email and username login, restore appropriate balances only after confirming ownership, then send/receive CRS in both directions. Test buy/sell, deposit/withdraw, reload, logout, and retry of the same request. Verify exact ledger totals against receipts. Do not use another user's credentials.
2. Validate admin-only restoration on a real session, including duplicate usernames and ambiguous conversion basis. Verify admin role retained only for the explicitly approved owner UUID; keep signup from granting roles. Protect owner credentials and enable leaked-password protection where available.
3. Confirm transfer fee/treasury rules and stock pricing policy. Keep unimplemented features clearly disabled until each has transactional tests and owner checks.
4. Resolve production configuration: correct independent Supabase URL/publishable key, explicit production flag, exact production username-login CORS origin, no secrets in Vite variables. Confirm public production deployment and no connection to old Lovable project.
5. Stage and test production build before promotion. Verify auth settings and password policy; email confirmation is disabled per owner request for ordinary accounts, so no email-based ownership claims. Confirm account recovery procedure and rate limits.
6. Review security advisors, backups, logs and rollback. Monitor journal vs balances and investigate failed/retried operations. Leave archived original database and credentials inaccessible to client roles.

No actual funds are processed: CRS is a fictional community currency.
