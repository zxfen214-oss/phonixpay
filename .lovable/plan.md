
The user wants to bridge their Roblox PhonixPay game with this web app so balances/transactions stay in sync between both platforms. Let me think through the cleanest architecture.

## The Challenge
Roblox games can't directly talk to arbitrary APIs without using `HttpService`, and they need a way to authenticate which Roblox user maps to which PhonixPay web account. We also need two-way sync so transactions made in either place reflect on both.

## Proposed Architecture

```text
┌─────────────────┐         ┌──────────────────┐         ┌─────────────────┐
│  Roblox Game    │ ◄─────► │  Edge Function   │ ◄─────► │  PhonixPay DB   │
│  (Lua scripts)  │  HTTPS  │  roblox-bridge   │         │  (balances,     │
└─────────────────┘         └──────────────────┘         │   transactions) │
        ▲                            ▲                    └─────────────────┘
        │                            │
        │                            │ webhook
        ▼                            ▼
┌─────────────────┐         ┌──────────────────┐
│ Player links    │         │ Web user links   │
│ account in-game │         │ Roblox in /settings│
└─────────────────┘         └──────────────────┘
```

## Plan

### 1. Database
Add to `profiles` table:
- `roblox_user_id` (bigint, unique, nullable) — Roblox's numeric user ID
- `roblox_username` (text, nullable)
- `roblox_link_code` (text, nullable) — temporary 6-digit code for pairing

Create `roblox_link_requests` table for pending pairings (code, expires_at, claimed).

### 2. New Edge Function: `roblox-bridge`
Public endpoints called from Roblox `HttpService`, secured by a shared `ROBLOX_API_KEY` secret:

- `POST /link` — game sends `{robloxUserId, code}`, function matches code → links account
- `GET /balance?robloxUserId=X` — returns current PhonixPay balance
- `POST /transfer` — game reports `{fromRobloxId, toRobloxId, amount, type}` → updates balances + creates transaction row tagged `source: 'roblox'`
- `POST /credit` and `POST /debit` — single-sided adjustments (e.g. game rewards, purchases)

All transactions get `source` column = `'roblox'` or `'web'` so the History page can show a Roblox badge.

### 3. Settings Page UI
New "Roblox Account" section in `src/pages/Settings.tsx`:
- "Link Roblox Account" button → generates a 6-digit code shown to user
- User types `/link <code>` in the Roblox game
- Once linked, shows Roblox username + "Unlink" button

### 4. Roblox-Side Code (delivered as a snippet)
A ready-to-paste Lua script for the user's Roblox game that:
- Calls `/link` when player runs link command
- Calls `/transfer` whenever an in-game transfer happens
- Optionally polls `/balance` to display web balance in-game

This isn't deployed by us — it lives in their Roblox project. We provide it in a new section of the API Docs page.

### 5. Realtime Sync
Enable Supabase realtime on `transactions` so when the Roblox bridge inserts a row, the web `Home` and `Transactions` pages update live without refresh.

### 6. API Docs Update
Add a "Roblox Integration" tab to `/api-docs` with:
- The shared API key (regenerable)
- Endpoint reference
- Copy-pasteable Lua module for Roblox

## Technical Notes
- Roblox `HttpService:RequestAsync` requires HTTPS and works fine with Supabase edge function URLs.
- `ROBLOX_API_KEY` will be a new secret; the game stores it in a server-script (never in a LocalScript) so players can't extract it.
- Linking via short code avoids ever asking users for passwords across platforms.

## Files to Create / Edit
- Migration: add columns + `roblox_link_requests` table + enable realtime on `transactions`
- New: `supabase/functions/roblox-bridge/index.ts`
- Edit: `src/pages/Settings.tsx` (link UI)
- Edit: `src/pages/ApiDocs.tsx` (Roblox tab + Lua snippet)
- Edit: `src/lib/database.ts` (helper for link code generation)
- Add `ROBLOX_API_KEY` secret

## Out of Scope (ask if you want these)
- Auto-creating a PhonixPay account from Roblox (we require pre-existing web account + link code)
- Currency conversion between Robux and PhonixPay dollars
- Anti-cheat / rate limiting beyond a basic per-key limit
