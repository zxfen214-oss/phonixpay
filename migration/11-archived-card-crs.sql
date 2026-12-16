-- Archive separate card funds in CRS as well; do not silently combine them
-- with the profile balance. Cards have not been relaunched.
BEGIN;
CREATE TABLE phonix_private.v2_legacy_card_funds (
 legacy_card_id uuid PRIMARY KEY,
 legacy_profile_id uuid NOT NULL,
 original_amount numeric NOT NULL,
 original_currency text NOT NULL,
 balance_crs numeric(24,2),
 captured_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO phonix_private.v2_legacy_card_funds(legacy_card_id,legacy_profile_id,original_amount,original_currency,balance_crs)
SELECT c.id,c.profile_id,coalesce(c.balance,0),s.club_currency,
 phonix_private.legacy_to_crs(coalesce(c.balance,0),s.club_currency)
FROM public.cards c JOIN phonix_private.v2_legacy_balance_snapshot s ON s.legacy_profile_id=c.profile_id;
ALTER TABLE phonix_private.v2_legacy_card_funds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_legacy_card_funds FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
