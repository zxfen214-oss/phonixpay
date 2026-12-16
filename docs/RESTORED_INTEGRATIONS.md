# Restored account integrations

The restored site uses authenticated account RPCs. It does not use the old
`phoenixpay_user` browser record, a typed username, or legacy app tokens as proof
of ownership.

## What is included

- Settings can generate a short-lived Roblox link code, show a verified link,
  and unlink it.
- Settings lists and revokes the signed-in user's connected apps. Connections
  from an original account are visible only after an administrator approves
  the account recovery mapping. Those old tokens do not authorize the restored
  account's balance.
- API → Connected Apps registers an app name, HTTPS origin, and exact HTTPS
  callback. It also shows working integration examples and lets the owner pause
  or reactivate each app.
- `/connect` preserves the original consent screen. It verifies the registered
  callback, shows the requested permissions, and issues a single-use
  authorization code after approval.
- Connected-app access supports `read_profile` and `read_balance`. Spending CRS
  uses the merchant checkout flow, where the user approves the payment.

## Database and Edge Function files

`migration/09-integrations.sql` is the reviewed draft used to construct the
release migration. It follows the account/merchant restoration migrations.
The integration tables live in `phonix_private`, have RLS enabled, and are not
directly accessible to `anon` or `authenticated`.

Deploy only these new integration functions with their shared helper:

- `supabase/functions/phonix-connect-v2/index.ts`
- `supabase/functions/roblox-link-v2/index.ts`
- `supabase/functions/_shared/integrationRpc.ts`

Both new functions use `verify_jwt = false` because they validate their own
credentials: an opaque scoped connection token or the dedicated Roblox server
key. This setting is not a substitute for authorization. The functions call
service-only RPCs using server environment credentials; browser headers never
replace the server credentials. Do not deploy the old `phonix-connect` or
`roblox-bridge` functions against the restored account service.

## Connect API

Base URL:

```text
https://fmodxlwlybwqnptaizkg.supabase.co/functions/v1/phonix-connect-v2
```

| Method | Path | Credentials and result |
| --- | --- | --- |
| POST | `/token` | Exchange a one-time authorization code plus its S256 PKCE verifier for a token. |
| GET | `/me` | Send `Authorization: Bearer TOKEN`. Returns only the approved account fields. |
| POST | `/revoke` | Send the same bearer token to revoke it. |

The `/connect` request requires `client_id`, the exact registered
`redirect_uri`, `scope`, `code_challenge`, `code_challenge_method=S256`, and a
random `state` of 16–512 characters. The developer's callback must verify that
state before exchanging the code. Only HTTPS callbacks on the app's registered
origin are accepted. Tokens are returned in the exchange response, never in a
redirect URL. Authorization codes expire after five minutes and can be
exchanged once. Tokens expire after 30 days; no refresh token is issued.

The token endpoint accepts JSON:

```json
{
  "grant_type": "authorization_code",
  "client_id": "REGISTERED_CLIENT_UUID",
  "redirect_uri": "https://your-site.example/phonix/callback",
  "code": "CODE_FROM_CALLBACK",
  "code_verifier": "THE_ORIGINAL_PKCE_VERIFIER"
}
```

Pausing a registered app revokes its existing connections and pending codes.
Reactivating it allows new consent requests. It does not revive revoked tokens.
Balances remain exact decimal strings in CRS.

## Roblox setup that requires the game owner

The website's code-generation and unlink actions are complete. A Roblox game
must be connected to the new bridge before it can consume a code. No game
credentials were created, changed, or embedded in this repository.

1. Use one random secret of at least 32 characters. Store the same value as
   `ROBLOX_API_KEY` in Supabase Edge Function secrets and as
   `PHONIXPAY_ROBLOX_KEY` in the Roblox experience's Secrets store. Allow that
   Roblox secret to be used for `fmodxlwlybwqnptaizkg.supabase.co`.
2. Enable **Allow HTTP Requests** for the Roblox experience.
3. Put `roblox/PhonixPayLink.server.lua` in **ServerScriptService**. Put
   `roblox/PhonixPayLinkStatus.client.lua` in
   **StarterPlayer → StarterPlayerScripts** as a LocalScript.
4. In PhonixPay Settings, generate a link code. In the game, enter `/link CODE`.
   The server-created `TextChatCommand` suppresses the command message so the
   one-time code is not broadcast to other players. The server obtains the
   Roblox user ID from the originating `TextSource` and `Player`, never from
   user-supplied IDs.
5. Settings polls while the code is active and shows the linked Roblox account.
   Codes expire after 15 minutes; generating another code invalidates the old
   one. Unlinking removes the link and invalidates pending codes.

Roblox bridge URL:

```text
https://fmodxlwlybwqnptaizkg.supabase.co/functions/v1/roblox-link-v2
```

The game server sends its dedicated key in `x-roblox-key`. `POST /link` takes
`code`, `robloxUserId`, and `robloxUsername`. `GET /balance?robloxUserId=ID`
returns the linked username, region, and exact CRS balance. The bridge does
not expose the old unaudited credit/debit endpoints. A missing or too-short
server key produces HTTP 503, and an incorrect key produces HTTP 401.

The adapters are source files for installation into the experience; this
workspace cannot publish them to a Roblox game or exercise that game's live
chat and Secrets configuration.

## Validation

Run the local Edge authentication and decimal checks with:

```sh
node --test migration/tests/integration-edges.mjs
```

These tests mock the network and server environment. They check missing/wrong
Roblox keys, rejection of unsafe IDs and oversized bodies, isolation of server
credentials from request headers, rejection of old tokens and financial
routes, PKCE exchange forwarding, and decimal arithmetic beyond JavaScript
Number precision.

`migration/tests/integrations-restoration.sql` is a database regression script.
Run it in an **isolated test database**, inside an outer transaction that ends
in **ROLLBACK**, after the restoration migrations. It uses synthetic accounts,
registrations, and tokens; it covers ownership, table grants, exact callbacks,
the RFC 7636 S256 test vector, code replay, scopes, token revocation, and Roblox
linking/unlinking. The shared Supabase project is not a test target.

## Implementation references

- [Supabase: Securing Edge Functions](https://supabase.com/docs/guides/functions/auth)
- [RFC 7636: PKCE](https://www.rfc-editor.org/rfc/rfc7636)
- [RFC 9700: OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700)
- [Roblox: TextChatCommand](https://create.roblox.com/docs/reference/engine/classes/TextChatCommand)
- [Roblox: Secrets stores](https://create.roblox.com/docs/cloud-services/secrets)
- [Roblox: In-game HTTP requests](https://create.roblox.com/docs/cloud-services/http-service)
