-- Run only on the independent restored project. Keep Data API disabled until reviewed.
BEGIN;
CREATE SCHEMA IF NOT EXISTS phonix_private;
REVOKE ALL ON SCHEMA phonix_private FROM PUBLIC, anon, authenticated;
CREATE TABLE phonix_private.account_identity (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  auth_user_id uuid UNIQUE NOT NULL REFERENCES auth.users(id),
  linked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phonix_private.account_identity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.account_identity FROM PUBLIC, anon, authenticated;
-- Service-only lookup: no email or password exposed to browser.
CREATE FUNCTION public.migration_login_email(p_username text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT u.email FROM phonix_private.account_identity i
JOIN public.profiles p ON p.id=i.profile_id
JOIN auth.users u ON u.id=i.auth_user_id
WHERE p.username=p_username AND u.email_confirmed_at IS NOT NULL $$;
REVOKE ALL ON FUNCTION public.migration_login_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migration_login_email(text) TO service_role;
CREATE FUNCTION public.migration_my_profile() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT jsonb_build_object('id',p.id,'username',p.username,'club_name',p.club_name,'balance',p.balance::text,'account_type',p.account_type)
FROM phonix_private.account_identity i JOIN public.profiles p ON p.id=i.profile_id
WHERE i.auth_user_id=auth.uid() $$;
REVOKE ALL ON FUNCTION public.migration_my_profile() FROM PUBLIC, anon, authenticated;
-- Deliberately no authenticated grant until preview security review.
COMMIT;
