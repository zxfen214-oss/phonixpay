# Independent migration (not production ready)

The entry point intentionally renders maintenance only. Do not restore the legacy entry point until the financial and identity paths are rewritten and tested. Keep the new Data API disabled for now.

1. Reconcile restored IDs, balances and transactions with a final source snapshot. Preserve currencies.
2. Review and apply 01-private-auth.sql on the independent project only. It creates a private mapping between existing profile IDs and verified Supabase Auth identities. No browser grants are added.
3. Verify each existing user's ownership through independently trusted evidence, not legacy passwords, passcodes, or unverified Roblox links. Invite a verified email via Supabase Auth and link the verified Auth UUID to the existing profile using an administrator-only process. Do not auto-link by username or email supplied by a claimant.
4. Rotate exposed credentials, invalidate old connections and card credentials, and notify affected users. Do not commit backups or secrets.
5. Implement rate-limited username login and recovery, narrow authenticated RPCs, atomic transfers, merchant authorization, and all other financial operations. Never grant broad table writes to make the old UI work.
6. Audit all seven legacy Edge Functions before deploying. Keep public registration disabled. Test cross-account denial, duplicate and concurrent payments, and account recovery.
7. A Vercel preview may show maintenance only; do not enable the live app or switch the domain until the above checks pass.

No live database changes or deployment are performed by this branch.
