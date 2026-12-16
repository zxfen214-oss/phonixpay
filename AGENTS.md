# Architecture rules
- Regional card products live in the database; artwork is mapped by stable product ID through CDN pointers so benefits can change without reissuing cards.
- Card purchase and product administration verify the existing account password on the server; admin privileges are read from user_roles, never trusted from browser storage.
- Both checkout card paths use one service-role-only atomic charging routine for balance checks, merchant settlement, benefits, and spending counters to prevent divergent financial calculations.
- Card artwork uses a fixed 1557:1010 frame; sensitive details are a revealable overlay so uploaded designs remain unchanged.
- CRS management uses database-verified manager assignments and security-definer operations with a server-enforced rolling funding limit and auditable treasury ledger, rather than client-side privileges.
# PhonixPay project instructions

## UI preservation — owner requirement (2026-12-16)

NEVER recreate, redesign, modernize, simplify, or replace an existing PhonixPay UI without the owner's explicit instruction. The visual source of truth is the owner-supplied `phonixpay-main (2)(2).zip`, whose original tab source matches the GitHub main branch at the time of this instruction. Reuse its actual page/component markup, CSS, assets, responsive layout, navigation, animations, icons, dialogs and labels. Treat backend and UI work separately. Change only the data layer, handlers, security checks, CRS-only currency behavior, and small explicitly required status/error messages. Preserve original empty states and layouts even when functionality must remain disabled; never fabricate successful operations or use an insecure legacy backend to achieve visual parity. Do not reinstate the Exchange tab or non-CRS currency controls.

Before changing a screen, compare the original source and record any unavoidable visual deviations. Verify the deployed build and, where possible, compare screenshots at desktop/mobile widths. Apply this rule to login, registration, cards, loans, send/receive, stocks, history, settings, admin and all other tabs.
