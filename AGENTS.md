# Architecture rules
- Regional card products live in the database; artwork is mapped by stable product ID through CDN pointers so benefits can change without reissuing cards.
- Card purchase and product administration verify the existing account password on the server; admin privileges are read from user_roles, never trusted from browser storage.
- Both checkout card paths use one service-role-only atomic charging routine for balance checks, merchant settlement, benefits, and spending counters to prevent divergent financial calculations.
- Card artwork uses a fixed 1557:1010 frame; sensitive details are a revealable overlay so uploaded designs remain unchanged.
- CRS management uses database-verified manager assignments and security-definer operations with a server-enforced rolling funding limit and auditable treasury ledger, rather than client-side privileges.