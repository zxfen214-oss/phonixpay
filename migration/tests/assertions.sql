BEGIN;
INSERT INTO phonix_private.account_identity(profile_id,auth_user_id) VALUES
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002');
SET LOCAL ROLE service_role;
DO $$ BEGIN
 IF public.migration_login_email('FixtureAlice') IS DISTINCT FROM 'alice@fixture.invalid' THEN RAISE EXCEPTION 'Login lookup failed'; END IF;
 IF public.migration_login_email('unknown') IS NOT NULL THEN RAISE EXCEPTION 'Unknown login resolved'; END IF;
 FOR i IN 1..10 LOOP
  IF NOT public.migration_login_allowed('FixtureAlice') THEN RAISE EXCEPTION 'Throttled too early'; END IF;
 END LOOP;
 IF public.migration_login_allowed('FixtureAlice') THEN RAISE EXCEPTION 'Rate limit failed'; END IF;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE d jsonb; BEGIN
 d:=public.migration_my_dashboard();
 IF d->'profile'->>'username' IS DISTINCT FROM 'FixtureAlice' THEN RAISE EXCEPTION 'Wrong profile'; END IF;
 IF jsonb_array_length(d->'cards')<>1 OR d->'cards'->0->>'last_four' IS DISTINCT FROM '1234' THEN RAISE EXCEPTION 'Card isolation failed'; END IF;
 IF (d->'cards'->0) ? 'card_number' OR (d->'cards'->0) ? 'cvv' OR (d->'profile') ? 'password' THEN RAISE EXCEPTION 'Secret exposure'; END IF;
 BEGIN
  PERFORM balance FROM public.profiles;
  RAISE EXCEPTION 'Direct read unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.migration_login_email('FixtureBob');
  RAISE EXCEPTION 'Email RPC unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.migration_quote_transfer('FixtureBob',100);
  RAISE EXCEPTION 'Draft transfer unexpectedly exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN
 IF public.migration_my_dashboard()->'profile'->>'username' IS DISTINCT FROM 'FixtureBob' THEN RAISE EXCEPTION 'Wrong second profile'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000099',true);
DO $$ BEGIN
 IF public.migration_my_dashboard() IS NOT NULL THEN RAISE EXCEPTION 'Unlinked account accessed data'; END IF;
END $$;
RESET ROLE;
-- Exercise candidate only in this transaction, never grant these in production.
GRANT EXECUTE ON FUNCTION public.migration_quote_transfer(text,numeric),public.migration_confirm_transfer(uuid) TO authenticated;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
DO $$ DECLARE q uuid; a jsonb; b jsonb; BEGIN
 q:=(public.migration_quote_transfer('FixtureBob',100)->>'quote_id')::uuid;
 a:=public.migration_confirm_transfer(q);
 b:=public.migration_confirm_transfer(q);
 IF a IS DISTINCT FROM b OR a->>'status' IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION 'Replay failed'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT balance FROM public.profiles WHERE username='FixtureAlice')<>72220 THEN RAISE EXCEPTION 'Wrong debit'; END IF;
 IF (SELECT balance FROM public.profiles WHERE username='FixtureBob')<>27543.87 THEN RAISE EXCEPTION 'Wrong credit'; END IF;
 IF (SELECT balance FROM public.profiles WHERE username='PhonixPayTax')<>236.13 THEN RAISE EXCEPTION 'Wrong fee'; END IF;
 IF (SELECT count(*) FROM public.transactions)<>3 THEN RAISE EXCEPTION 'Replay duplicated ledger'; END IF;
END $$;
ROLLBACK;
SELECT 'Synthetic security and replay checks passed' AS result;
