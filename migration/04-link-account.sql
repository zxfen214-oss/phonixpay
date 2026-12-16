-- Run only after independently verifying ownership of the EXISTING profile.
-- A verified new email alone does NOT prove ownership of an old profile.
-- Do not use old exposed passwords, passcodes, API keys, or unverified legacy links as proof.
-- Invite the verified email in Authentication > Users. After the invitation has
-- been accepted, obtain the Auth UUID and separately identify the existing profile UUID.
-- Replace both placeholders locally; never commit real user IDs or email addresses.

BEGIN;
DO $$
DECLARE
  existing_profile uuid := 'REPLACE_WITH_EXISTING_PROFILE_UUID';
  verified_auth_user uuid := 'REPLACE_WITH_VERIFIED_AUTH_UUID';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=existing_profile) THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id=verified_auth_user
      AND email IS NOT NULL AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Auth user must first confirm their verified email';
  END IF;
  -- No upsert: refuse to overwrite a prior ownership mapping.
  INSERT INTO phonix_private.account_identity(profile_id,auth_user_id)
  VALUES (existing_profile,verified_auth_user);
END $$;
COMMIT;
