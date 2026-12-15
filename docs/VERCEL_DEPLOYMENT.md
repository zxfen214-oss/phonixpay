# Deploying PhonixPay to Vercel

**Architecture:** Vercel hosts **only the static frontend** (Vite + React SPA).
The backend stays on **Lovable Cloud** (database, auth tables, `avatars` storage,
Realtime, and the 7 Edge Functions). Nothing in this repo creates, migrates or
resets backend data, and Vercel never talks to the database directly: the browser
uses the existing backend URL and publishable key.

## 1. Import the project
1. Vercel -> **Add New -> Project** -> import `zxfen214-oss/phonixpay`.
2. Pick the branch to deploy (use `vercel-migration` for a first preview; `main` after merge).
3. Settings are read from `vercel.json`, but confirm:
   - **Framework Preset:** Vite
   - **Install Command:** default (Vercel detects `bun.lock` and uses Bun)
   - **Build Command:** `bun run build`
   - **Output Directory:** `dist`

## 2. Environment variables (required)
Add in **Project -> Settings -> Environment Variables** for Production **and** Preview:

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | the existing Lovable Cloud backend URL (same as your current `.env`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | the existing publishable key (same as your current `.env`) |
| `VITE_SUPABASE_PROJECT_ID` | optional, not read by app code |

`.env` is no longer tracked in Git, so **the build has no values unless you set them in Vercel.**
Vite inlines `VITE_*` values at build time: **redeploy after changing them.**
Never add a service-role key or any secret with a `VITE_` prefix.

## 3. Deploy and check
- SPA routing is handled by the rewrite in `vercel.json`; refreshing `/pay/<code>`, `/connect`, `/home`, etc. must not 404.
- After the first deploy, test while logged in: login, balances, a transfer, card art on **Virtual Cards**,
  avatar upload, and a Realtime sale notification. These depend on the live backend.

## 4. What still points at Lovable (intentionally unchanged)
- `phonixpay.lovable.app` in the `phonixpay-api` edge function (`appUrl`) and in `src/pages/ApiDocs.tsx`.
  External partners and the `/connect` consent flow use it. Change **only** when the new production domain is decided,
  and keep the old URL working until partners have moved.
- The Edge Functions and database are deployed/managed in Lovable Cloud, not Vercel.
- `index.html` `og:image` / `twitter:image` still use a Lovable-hosted upload. Provide a 1200x630 social image and the
  production domain (OG URLs should be absolute) to replace it.
- `drizzle.config.ts` uses `LOVABLE_DB_MIGRATION_URL` (backend tooling only, not needed to build the frontend).

## 5. Local development
```bash
cp .env.example .env   # fill in the existing backend URL + publishable key
bun install
bun run dev            # http://localhost:8080
bun run build          # production build to dist/
```
`lovable-tagger` is an *optional* dependency (Lovable editor only); builds work without it.

## 6. Rollback
Vercel keeps every deployment: **Deployments -> ... -> Promote to Production** on an earlier build.
The Lovable-hosted app and the backend are not affected by anything done on Vercel.
