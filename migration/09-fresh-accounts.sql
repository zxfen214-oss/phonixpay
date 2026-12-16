-- Fresh PhonixPay generation. Historical data is quarantined, not reused.
BEGIN;
CREATE TABLE phonix_private.v2_accounts (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL CHECK(username ~ '^[A-Za-z0-9_.-]{3,32}$'),
  region text NOT NULL CHECK(region IN ('CC','ADB','IQ','QI','NEX','MLC','HUZ','SUS')),
  balance numeric(24,2) NOT NULL DEFAULT 0 CHECK(balance>=0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX v2_username_unique ON phonix_private.v2_accounts(lower(username));
CREATE TABLE phonix_private.v2_admins (
  auth_user_id uuid PRIMARY KEY REFERENCES phonix_private.v2_accounts(auth_user_id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phonix_private.v2_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_accounts,phonix_private.v2_admins FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.phonix_register_profile(p_username text,p_region text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $$
DECLARE uid uuid := auth.uid(); name text := btrim(p_username); rg text := upper(btrim(p_region));
BEGIN
 IF uid IS NULL OR name IS NULL OR name !~ '^[A-Za-z0-9_.-]{3,32}$'
 OR rg IS NULL OR rg NOT IN ('CC','ADB','IQ','QI','NEX','MLC','HUZ','SUS') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=uid AND email IS NOT NULL
  AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until<=now())) THEN RETURN false; END IF;
 INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region)
 VALUES(uid,name,rg) ON CONFLICT(auth_user_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM phonix_private.v2_accounts WHERE auth_user_id=uid);
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.phonix_register_profile(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_register_profile(text,text) TO authenticated;

CREATE FUNCTION public.phonix_my_account() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT jsonb_build_object('username',a.username,'region',a.region,'balance',a.balance::text,
 'email',u.email,'role',CASE WHEN d.auth_user_id IS NOT NULL AND lower(u.email)='mahmedkhan1@icloud.com' THEN 'admin' ELSE 'user' END)
 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
 LEFT JOIN phonix_private.v2_admins d ON d.auth_user_id=a.auth_user_id
 WHERE a.auth_user_id=auth.uid() AND u.deleted_at IS NULL AND NOT u.is_anonymous
 AND (u.banned_until IS NULL OR u.banned_until<=now())
$$;
REVOKE ALL ON FUNCTION public.phonix_my_account() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_my_account() TO authenticated;

-- Admin is granted only to the independently identified owner UUID by the
-- database operator, never by an unverified email string or user metadata.
CREATE FUNCTION phonix_private.approve_v2_admin(p_auth_user_id uuid) RETURNS boolean
LANGUAGE plpgsql SET search_path=''
AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
  WHERE u.id=p_auth_user_id AND lower(u.email)='mahmedkhan1@icloud.com'
  AND u.deleted_at IS NULL AND NOT u.is_anonymous) THEN RETURN false; END IF;
 INSERT INTO phonix_private.v2_admins(auth_user_id) VALUES(p_auth_user_id) ON CONFLICT DO NOTHING;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION phonix_private.approve_v2_admin(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- The existing rate-limited username login endpoint now resolves ONLY fresh accounts.
CREATE OR REPLACE FUNCTION public.migration_login_email(p_username text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $$
 SELECT u.email FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE lower(a.username)=lower(btrim(p_username)) AND u.deleted_at IS NULL
 AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
$$;
REVOKE ALL ON FUNCTION public.migration_login_email(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.migration_login_email(text) TO service_role;

-- Retire all routes to old account data and recovery.
REVOKE EXECUTE ON FUNCTION public.migration_my_dashboard(),public.migration_claim_account(text),
 public.migration_request_recovery(text),public.migration_recovery_status()
 FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
NOTIFY pgrst,'reload schema';
