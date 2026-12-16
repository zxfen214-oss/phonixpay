# PhonixPay independent cloud recovery

**Private read-only preview, not a production release.** The legacy app remains unmounted. Default deployment renders maintenance. The old Lovable backend and main branch are not changed by these commits.

## Deployment order

1. In the independent Supabase project only (fmodxlwlybwqnptaizkg), keep Data API disabled. Confirm the imported record counts and compare every stored account/card balance, stable ID and transaction against a final source snapshot. Preserve original units. Archive backups privately.
2. Execute `01-private-auth.sql`, `02-secure-preview.sql`, and `03-preview-audit.sql` in order using the SQL Editor. Stop on any failure. These are one-time migrations except 03, which is a repeatable audit. Do not use Supabase db push against the restored database: historical migrations already exist in the restored schema.
3. Keep public registration disabled; configure verified email, production SMTP and allowlisted recovery redirect URLs. Independently verify ownership of each pre-existing account. Invite verified addresses via Auth, then use the administrator-only `04-link-account.sql` template. Never accept the old password, passcode, API key, or unverified Roblox link as evidence of ownership.
4. Create a protected Vercel preview from supabase-migration, not main. Use Vite, bun run build, dist. Initially leave VITE_ENABLE_RECOVERY_PREVIEW=false. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY from the independent project only. Do not put service keys in VITE variables. Add the exact HTTPS preview origin to Supabase Auth redirect allowlist.
5. Deploy only the new username-login Edge Function to the independent project. The function requires unauthenticated access for sign-in; use an explicit project ref and no JWT verification for this function only. Set PHONIX_WEB_ORIGINS to the exact trusted preview origin(s), comma-separated. Do not deploy old payment, payroll, Roblox or bank functions yet. The migration branch config identifies the independent project. Still pass the explicit project ref and deploy only username-login.
6. Once the SQL permission audit passes, enable the Data API with public schema only (do not expose phonix_private). Enable VITE_ENABLE_RECOVERY_PREVIEW=true on the protected preview and redeploy. Check sign-in, actual password reset email, recovery, sign-out, two distinct fixture users, unlinked user denial, direct table/RPC denial, rate limiting and masked card display. Turn off the preview and Data API if any isolation check fails.
7. The read-only preview does not allow payments, transfers, card changes, stock trades, loan changes, payroll, merchant changes or new registrations. The draft 05-transfer-candidate.sql is for a disposable synthetic test database ONLY; no execution grants are provided.
8. Rotate old exposed credentials, invalidate old connections and reissue card credentials before payments. Notify affected users. Do not commit private identifiers, secrets, or database exports. Keep the original site in maintenance with its backend access contained.
9. Restore full UI functionality incrementally with narrow authenticated backend calls and atomic operations. Reconcile again after the final source write freeze. Public cutover requires tested authorization, concurrency, payment idempotency, independent backup/rollback, storage and all required function migrations.

## Checks

The GitHub Actions migration-checks workflow builds the website and runs SQL against synthetic disposable PostgreSQL records. It does not connect to production. Check the actual workflow results; committed tests are not proof that they passed. Real Supabase Auth and Edge Function tests are still required.

## CLI example (from repository root)

```sh
supabase functions deploy username-login --project-ref fmodxlwlybwqnptaizkg --no-verify-jwt
supabase secrets set PHONIX_WEB_ORIGINS=https://YOUR-PROTECTED-PREVIEW.vercel.app --project-ref fmodxlwlybwqnptaizkg
```

No production credentials are required in this repository.

## Recovery preview operational note

A separate Vercel recovery-preview branch is protected by Vercel Authentication. The public production build remains maintenance-only. Do not set VITE_ENABLE_RECOVERY_PREVIEW=true in production.

The independent project's Data API was initially disabled. After the permission audit passed, the PostgREST authenticator role was explicitly configured with `pgrst.db_schemas = 'public'` and its configuration/schema cache reloaded. The preview probe confirmed HTTP 401 permission errors (42501) for anonymous profile reads and dashboard RPC calls, successful login CORS preflight, and rejection of malformed and unknown username login requests. No authenticated-user end-to-end test has been performed. The private schema must never be added to the exposed schemas.

The database-level override can differ from the Dashboard setting. To return management to the Dashboard, enable Data API there with public only, then reset the role override and reload config/schema; re-run the permission and connectivity checks. To close the Data API, disable it in Dashboard and reset the role override, then verify the preview cannot reach it.

```sql
ALTER ROLE authenticator RESET pgrst.db_schemas;
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
```

The live Auth settings check found email enabled but public signup not disabled. Turn off new-user signup via Authentication settings before any pilot invites; add the exact protected preview URL to the Auth redirect allowlist. Invite an independently verified account owner and link the existing profile UUID to their confirmed Auth UUID using 04-link-account.sql. Never auto-link a claimant using legacy passwords. Payments are still disabled.
