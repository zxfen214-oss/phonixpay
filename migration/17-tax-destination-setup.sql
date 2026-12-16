-- CANDIDATE: apply only after verifying the intended existing tax account UUID.
-- Do not bind a username merely because it matches. Owner must verify ownership.
CREATE TABLE IF NOT EXISTS phonix_private.v2_tax_destination (
 id smallint PRIMARY KEY CHECK(id=1), owner_id uuid NOT NULL UNIQUE REFERENCES phonix_private.v2_accounts(auth_user_id)
);
ALTER TABLE phonix_private.v2_tax_destination ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_tax_destination FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION phonix_private.v2_tax_owner() RETURNS uuid LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE target uuid;
BEGIN
 SELECT d.owner_id INTO target FROM phonix_private.v2_tax_destination d JOIN phonix_private.v2_accounts a ON a.auth_user_id=d.owner_id WHERE d.id=1 AND lower(a.username)='phonixpaytaxes';
 IF target IS NULL OR NOT phonix_private.v2_account_available(target) THEN RAISE EXCEPTION 'Tax destination unavailable; no funds were deducted'; END IF;
 RETURN target;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_protect_tax_name() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM phonix_private.v2_tax_destination WHERE owner_id=OLD.auth_user_id) AND (NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id OR lower(NEW.username)<>'phonixpaytaxes') THEN RAISE EXCEPTION 'Tax account is reserved'; END IF;
 IF lower(NEW.username)='phonixpaytaxes' AND NOT EXISTS(SELECT 1 FROM phonix_private.v2_tax_destination WHERE owner_id=NEW.auth_user_id) THEN RAISE EXCEPTION 'Tax account name is reserved'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS v2_protect_tax_name ON phonix_private.v2_accounts;
CREATE TRIGGER v2_protect_tax_name BEFORE INSERT OR UPDATE OF username,auth_user_id ON phonix_private.v2_accounts FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_protect_tax_name();
REVOKE ALL ON FUNCTION phonix_private.v2_tax_owner(),phonix_private.v2_protect_tax_name() FROM PUBLIC,anon,authenticated,service_role;

