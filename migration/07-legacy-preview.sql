-- Temporary old-password compatibility, for the authenticated Vercel preview only.
-- No financial write access. Never expose this schema or the server gate.
BEGIN;
CREATE TABLE phonix_private.preview_gate (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  key_hash bytea NOT NULL
);
CREATE TABLE phonix_private.legacy_preview_credentials (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  internal_email text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  migrated_at timestamptz
);
ALTER TABLE phonix_private.preview_gate ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.legacy_preview_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.preview_gate,phonix_private.legacy_preview_credentials FROM PUBLIC,anon,authenticated,service_role;

-- Hash in the database. No old credential or hash is returned to the caller.
INSERT INTO phonix_private.legacy_preview_credentials(profile_id,internal_email,password_hash)
SELECT id,replace(gen_random_uuid()::text,'-','')||'@phonixpay.invalid',
  extensions.crypt(password,extensions.gen_salt('bf',10))
FROM public.profiles
WHERE password IS NOT NULL AND length(password)>=6 AND octet_length(password)<=72;

CREATE FUNCTION public.migration_preview_gate(p_gate text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT coalesce(length(p_gate)=64 AND EXISTS (
  SELECT 1 FROM phonix_private.preview_gate WHERE key_hash=sha256(convert_to(p_gate,'UTF8'))
),false) $$;
REVOKE ALL ON FUNCTION public.migration_preview_gate(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.migration_preview_gate(text) TO service_role;

CREATE FUNCTION public.migration_preview_login_email(p_username text,p_gate text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT u.email FROM phonix_private.account_identity i
JOIN public.profiles p ON p.id=i.profile_id JOIN auth.users u ON u.id=i.auth_user_id
WHERE p.username=p_username AND u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
AND public.migration_preview_gate(p_gate) $$;
REVOKE ALL ON FUNCTION public.migration_preview_login_email(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.migration_preview_login_email(text,text) TO service_role;

CREATE FUNCTION public.migration_legacy_candidate(p_username text,p_password text,p_gate text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE c phonix_private.legacy_preview_credentials;
BEGIN
 IF NOT public.migration_preview_gate(p_gate) OR p_password IS NULL OR octet_length(p_password)>72 THEN RETURN NULL; END IF;
 SELECT l.* INTO c FROM phonix_private.legacy_preview_credentials l
 JOIN public.profiles p ON p.id=l.profile_id
 WHERE p.username=p_username AND l.migrated_at IS NULL
 AND NOT EXISTS (SELECT 1 FROM phonix_private.account_identity i WHERE i.profile_id=l.profile_id);
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF extensions.crypt(p_password,c.password_hash) IS DISTINCT FROM c.password_hash THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('profile_id',c.profile_id,'email',c.internal_email);
END $$;
REVOKE ALL ON FUNCTION public.migration_legacy_candidate(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.migration_legacy_candidate(text,text,text) TO service_role;

CREATE FUNCTION public.migration_preview_link(p_profile_id uuid,p_auth_id uuid,p_gate text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE c phonix_private.legacy_preview_credentials;
BEGIN
 IF NOT public.migration_preview_gate(p_gate) THEN RETURN false; END IF;
 SELECT * INTO c FROM phonix_private.legacy_preview_credentials WHERE profile_id=p_profile_id FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=p_auth_id
 AND u.email=c.internal_email AND u.email_confirmed_at IS NOT NULL
 AND u.deleted_at IS NULL AND NOT u.is_anonymous
 AND u.raw_app_meta_data->>'phonix_preview_profile'=p_profile_id::text) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.account_identity WHERE profile_id=p_profile_id AND auth_user_id=p_auth_id) THEN RETURN true; END IF;
 IF c.migrated_at IS NOT NULL OR EXISTS(SELECT 1 FROM phonix_private.account_identity WHERE profile_id=p_profile_id OR auth_user_id=p_auth_id) THEN RETURN false; END IF;
 INSERT INTO phonix_private.account_identity(profile_id,auth_user_id) VALUES(p_profile_id,p_auth_id);
 UPDATE phonix_private.legacy_preview_credentials SET migrated_at=clock_timestamp() WHERE profile_id=p_profile_id;
 RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.migration_preview_link(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.migration_preview_link(uuid,uuid,text) TO service_role;

-- Existing public-origin username-login must not allow old-password preview identities.
CREATE OR REPLACE FUNCTION public.migration_login_email(p_username text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT u.email FROM phonix_private.account_identity i
JOIN public.profiles p ON p.id=i.profile_id JOIN auth.users u ON u.id=i.auth_user_id
WHERE p.username=p_username AND u.email_confirmed_at IS NOT NULL
AND NOT (coalesce(u.raw_app_meta_data,'{}'::jsonb) ? 'phonix_preview_profile') $$;
REVOKE ALL ON FUNCTION public.migration_login_email(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.migration_login_email(text) TO service_role;
COMMIT;
