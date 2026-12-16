-- Verified-email self-service requests. A new email is not proof of ownership
-- of a legacy profile. The administrator reviews ownership independently.
BEGIN;
CREATE TABLE phonix_private.recovery_requests (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  requested_username text NOT NULL CHECK(length(requested_username) BETWEEN 1 AND 100),
  verified_email text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE phonix_private.recovery_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.recovery_requests FROM PUBLIC,anon,authenticated,service_role;

-- Keep the full dashboard implementation private; only a confirmed, non-synthetic
-- identity is allowed to call the public wrapper.
ALTER FUNCTION public.migration_my_dashboard() SET SCHEMA phonix_private;
REVOKE ALL ON FUNCTION phonix_private.migration_my_dashboard() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.migration_my_dashboard() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT phonix_private.migration_my_dashboard()
  WHERE EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id=auth.uid()
      AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL
      AND u.deleted_at IS NULL AND NOT u.is_anonymous
      AND (u.banned_until IS NULL OR u.banned_until<=now())
      AND lower(u.email) NOT LIKE '%@phonixpay.invalid'
      AND NOT (coalesce(u.raw_app_meta_data,'{}'::jsonb) ? 'phonix_preview_profile')
  )
$$;
REVOKE ALL ON FUNCTION public.migration_my_dashboard() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.migration_my_dashboard() TO authenticated;

CREATE FUNCTION public.migration_request_recovery(p_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE uid uuid := auth.uid(); address text; name text := btrim(p_username);
BEGIN
  IF uid IS NULL OR name IS NULL OR length(name) NOT BETWEEN 1 AND 100 THEN RETURN false; END IF;
  SELECT lower(email) INTO address FROM auth.users WHERE id=uid
    AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL AND NOT is_anonymous
    AND (banned_until IS NULL OR banned_until<=now())
    AND lower(email) NOT LIKE '%@phonixpay.invalid'
    AND NOT (coalesce(raw_app_meta_data,'{}'::jsonb) ? 'phonix_preview_profile');
  IF address IS NULL THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM phonix_private.account_identity WHERE auth_user_id=uid) THEN RETURN false; END IF;
  -- Deliberately do not look up the legacy username, so the response cannot
  -- reveal whether it exists. At most one pending request per confirmed identity.
  INSERT INTO phonix_private.recovery_requests(auth_user_id,requested_username,verified_email)
  VALUES(uid,name,address)
  ON CONFLICT(auth_user_id) DO NOTHING;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.migration_request_recovery(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.migration_request_recovery(text) TO authenticated;

CREATE FUNCTION public.migration_recovery_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT jsonb_build_object('username',r.requested_username,'submitted_at',r.submitted_at)
 FROM phonix_private.recovery_requests r JOIN auth.users u ON u.id=r.auth_user_id
 WHERE r.auth_user_id=auth.uid() AND u.email_confirmed_at IS NOT NULL
 AND lower(u.email)=r.verified_email AND u.deleted_at IS NULL AND NOT u.is_anonymous
 AND (u.banned_until IS NULL OR u.banned_until<=now())
$$;
REVOKE ALL ON FUNCTION public.migration_recovery_status() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.migration_recovery_status() TO authenticated;

-- A previously issued, independently authorized code is also usable by a
-- self-service verified email, not just an invited user. No automatic linking.
CREATE OR REPLACE FUNCTION public.migration_claim_account(p_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE uid uuid := auth.uid(); address text; ticket phonix_private.recovery_codes;
BEGIN
  IF uid IS NULL OR p_code IS NULL OR p_code !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  SELECT lower(email) INTO address FROM auth.users WHERE id=uid
    AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL AND NOT is_anonymous
    AND (banned_until IS NULL OR banned_until<=clock_timestamp())
    AND lower(email) NOT LIKE '%@phonixpay.invalid'
    AND NOT (coalesce(raw_app_meta_data,'{}'::jsonb) ? 'phonix_preview_profile');
  IF address IS NULL THEN RETURN false; END IF;
  SELECT * INTO ticket FROM phonix_private.recovery_codes
    WHERE token_hash=sha256(convert_to(p_code,'UTF8')) AND email=address
    AND used_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM phonix_private.account_identity WHERE profile_id=ticket.profile_id OR auth_user_id=uid)
    THEN RETURN false; END IF;
  INSERT INTO phonix_private.account_identity(profile_id,auth_user_id)
    VALUES(ticket.profile_id,uid);
  UPDATE phonix_private.recovery_codes SET used_at=clock_timestamp() WHERE profile_id=ticket.profile_id;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.migration_claim_account(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.migration_claim_account(text) TO authenticated;

-- Retire the undeployed old-password compatibility pathway. Preserve records.
REVOKE EXECUTE ON FUNCTION public.migration_legacy_candidate(text,text,text),
 public.migration_preview_link(uuid,uuid,text),public.migration_preview_gate(text),
 public.migration_preview_login_email(text,text) FROM service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
