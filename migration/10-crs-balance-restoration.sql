-- Immutable CRS conversion snapshot and one-time administrator-approved restoration.
BEGIN;
CREATE FUNCTION phonix_private.legacy_club_currency(club text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE regexp_replace(lower(btrim(coalesce(club,''))), '\s*city\s*$','')
 WHEN 'iq' THEN 'IQL' WHEN 'cc' THEN 'CCD' WHEN 'sus' THEN 'SUS'
 WHEN 'mlc' THEN 'MLE' WHEN 'adb' THEN 'ADB' WHEN 'huz' THEN 'HUZ'
 WHEN 'qi' THEN 'QIY' ELSE 'CRS' END
$$;
-- Mirror the archived currency.ts, including its CRS fallback for RLC/RSC.
CREATE FUNCTION phonix_private.legacy_to_crs(amount numeric, currency text) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT round(CASE currency WHEN 'IQL' THEN amount/277.8
 WHEN 'CCD' THEN amount*0.00000094/0.0002778
 WHEN 'SUS' THEN amount*0.00000084/0.0002778
 WHEN 'ADB' THEN amount*0.00000028/0.0002778
 WHEN 'HUZ' THEN amount*0.00000022/0.0002778
 WHEN 'MLE' THEN amount/270 WHEN 'QIY' THEN amount/456
 WHEN 'RSC' THEN amount/782 WHEN 'CRS' THEN amount ELSE NULL END,2)
$$;
REVOKE ALL ON FUNCTION phonix_private.legacy_club_currency(text),phonix_private.legacy_to_crs(numeric,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE phonix_private.v2_legacy_balance_snapshot (
 legacy_profile_id uuid PRIMARY KEY,
 username text NOT NULL,
 club_name text NOT NULL,
 original_amount numeric NOT NULL,
 preferred_currency text NOT NULL,
 club_currency text NOT NULL,
 effective_currency text NOT NULL,
 effective_crs numeric(24,2),
 club_crs numeric(24,2),
 captured_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO phonix_private.v2_legacy_balance_snapshot(legacy_profile_id,username,club_name,original_amount,preferred_currency,club_currency,effective_currency,effective_crs,club_crs)
SELECT p.id,p.username,p.club_name,p.balance,coalesce(p.preferred_currency,'AUTO'), c.code,
 e.code,phonix_private.legacy_to_crs(p.balance,e.code),phonix_private.legacy_to_crs(p.balance,c.code)
FROM public.profiles p CROSS JOIN LATERAL (SELECT phonix_private.legacy_club_currency(p.club_name) code) c
CROSS JOIN LATERAL (SELECT CASE WHEN coalesce(p.preferred_currency,'AUTO')='AUTO' THEN c.code ELSE p.preferred_currency END code) e;
CREATE TABLE phonix_private.v2_balance_restorations (
 legacy_profile_id uuid PRIMARY KEY REFERENCES phonix_private.v2_legacy_balance_snapshot(legacy_profile_id),
 target_auth_id uuid NOT NULL UNIQUE,
 approved_by uuid NOT NULL,
 conversion_basis text NOT NULL CHECK(conversion_basis IN ('effective','club')),
 amount_crs numeric(24,2) NOT NULL CHECK(amount_crs>=0),
 previous_balance numeric(24,2) NOT NULL,
 restored_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phonix_private.v2_legacy_balance_snapshot ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_balance_restorations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_legacy_balance_snapshot,phonix_private.v2_balance_restorations FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION phonix_private.v2_is_admin() RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM phonix_private.v2_admins a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE a.auth_user_id=auth.uid() AND lower(u.email)='mahmedkhan1@icloud.com' AND u.deleted_at IS NULL
 AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now()))
$$;
REVOKE ALL ON FUNCTION phonix_private.v2_is_admin() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.phonix_admin_restore_candidates() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT phonix_private.v2_is_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
 'target_id',a.auth_user_id,'username',a.username,'region',a.region,'current_crs',a.balance::text,
 'legacy_id',s.legacy_profile_id,'old_username',s.username,'old_region',s.club_name,
 'original_amount',s.original_amount::text,'effective_currency',s.effective_currency,'club_currency',s.club_currency,
 'effective_crs',s.effective_crs::text,'club_crs',s.club_crs::text,
 'needs_review',s.effective_currency<>s.club_currency AND s.effective_crs IS DISTINCT FROM s.club_crs,
 'duplicate_match',(SELECT count(*) FROM phonix_private.v2_legacy_balance_snapshot d WHERE lower(btrim(d.username))=lower(a.username))>1,
 'restored',EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations r WHERE r.target_auth_id=a.auth_user_id OR r.legacy_profile_id=s.legacy_profile_id)
 ) ORDER BY a.username,s.username,s.legacy_profile_id)
 FROM phonix_private.v2_accounts a JOIN phonix_private.v2_legacy_balance_snapshot s ON lower(btrim(s.username))=lower(a.username)), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.phonix_admin_restore_candidates() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_admin_restore_candidates() TO authenticated;
CREATE FUNCTION public.phonix_admin_restore_balance(p_target uuid,p_legacy uuid,p_basis text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a phonix_private.v2_accounts; s phonix_private.v2_legacy_balance_snapshot; amount numeric(24,2);
BEGIN
 IF NOT phonix_private.v2_is_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_basis IS NULL OR p_basis NOT IN ('effective','club') THEN RAISE EXCEPTION 'Choose conversion basis'; END IF;
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=p_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 SELECT * INTO s FROM phonix_private.v2_legacy_balance_snapshot WHERE legacy_profile_id=p_legacy FOR UPDATE;
 IF NOT FOUND OR lower(btrim(s.username))<>lower(a.username) THEN RAISE EXCEPTION 'Username mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations WHERE target_auth_id=p_target OR legacy_profile_id=p_legacy) THEN
  RAISE EXCEPTION 'Balance already restored'; END IF;
 amount := CASE p_basis WHEN 'effective' THEN s.effective_crs ELSE s.club_crs END;
 IF amount IS NULL OR amount<0 THEN RAISE EXCEPTION 'Balance requires manual reconciliation'; END IF;
 INSERT INTO phonix_private.v2_balance_restorations(legacy_profile_id,target_auth_id,approved_by,conversion_basis,amount_crs,previous_balance)
 VALUES(p_legacy,p_target,auth.uid(),p_basis,amount,a.balance);
 UPDATE phonix_private.v2_accounts SET balance=balance+amount WHERE auth_user_id=p_target;
 RETURN jsonb_build_object('restored_crs',amount::text,'balance_crs',(a.balance+amount)::text);
END $$;
REVOKE ALL ON FUNCTION public.phonix_admin_restore_balance(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_admin_restore_balance(uuid,uuid,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
