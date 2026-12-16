-- One-time, administrator-approved recovery. Never use legacy passwords as proof.
BEGIN;
CREATE TABLE phonix_private.recovery_codes (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  email text UNIQUE NOT NULL,
  token_hash bytea UNIQUE NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);
ALTER TABLE phonix_private.recovery_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.recovery_codes FROM PUBLIC, anon, authenticated, service_role;

-- SQL Editor administrator only. First independently verify the legacy owner's identity.
CREATE FUNCTION phonix_private.issue_recovery_code(p_username text, p_email text)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE pid uuid; address text := lower(btrim(p_email)); token text;
BEGIN
  IF address IS NULL OR length(address) NOT BETWEEN 3 AND 254 OR position('@' in address)<2
    THEN RAISE EXCEPTION 'A verified email is required'; END IF;
  SELECT id INTO STRICT pid FROM public.profiles WHERE username=btrim(p_username);
  IF EXISTS (SELECT 1 FROM phonix_private.account_identity WHERE profile_id=pid)
    THEN RAISE EXCEPTION 'Account already linked; use standard password recovery'; END IF;
  IF EXISTS (SELECT 1 FROM phonix_private.account_identity i JOIN auth.users u ON u.id=i.auth_user_id
    WHERE lower(u.email)=address) THEN RAISE EXCEPTION 'Email already linked'; END IF;
  token := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
  INSERT INTO phonix_private.recovery_codes(profile_id,email,token_hash,expires_at)
  VALUES(pid,address,sha256(convert_to(token,'UTF8')),clock_timestamp()+interval '48 hours')
  ON CONFLICT(profile_id) DO UPDATE SET email=excluded.email,token_hash=excluded.token_hash,
      issued_at=clock_timestamp(),expires_at=excluded.expires_at,used_at=NULL;
  RETURN token;
END $$;
REVOKE ALL ON FUNCTION phonix_private.issue_recovery_code(text,text) FROM PUBLIC, anon, authenticated, service_role;

-- Only an invited, email-confirmed Auth user with the matching one-time code can claim.
CREATE FUNCTION public.migration_claim_account(p_code text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid := auth.uid(); address text; ticket phonix_private.recovery_codes;
BEGIN
  IF uid IS NULL OR p_code IS NULL OR p_code !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  SELECT lower(email) INTO address FROM auth.users WHERE id=uid
    AND invited_at IS NOT NULL AND email_confirmed_at IS NOT NULL
    AND deleted_at IS NULL AND NOT is_anonymous
    AND (banned_until IS NULL OR banned_until<=clock_timestamp());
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
REVOKE ALL ON FUNCTION public.migration_claim_account(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.migration_claim_account(text) TO authenticated;
COMMIT;
