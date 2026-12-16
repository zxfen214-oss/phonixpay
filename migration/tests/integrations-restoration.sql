-- Run after 07/08/09 inside a transaction that is always rolled back.
-- All accounts, app registrations, codes and tokens below are synthetic.
CREATE TEMP TABLE integration_test_state(name text PRIMARY KEY,value jsonb) ON COMMIT DROP;
GRANT ALL ON integration_test_state TO authenticated,anon,service_role;
INSERT INTO auth.users(id,email,aud,role,encrypted_password,email_confirmed_at,is_anonymous,raw_app_meta_data,raw_user_meta_data)
VALUES
 ('e9100000-0000-4000-8000-000000000001','integration-owner@phonixpay.invalid','authenticated','authenticated',extensions.crypt('Fixture-only-password',extensions.gen_salt('bf')),now(),false,'{}','{}'),
 ('e9100000-0000-4000-8000-000000000002','integration-user@phonixpay.invalid','authenticated','authenticated',extensions.crypt('Fixture-only-password',extensions.gen_salt('bf')),now(),false,'{}','{}'),
 ('e9100000-0000-4000-8000-000000000003','integration-outsider@phonixpay.invalid','authenticated','authenticated',extensions.crypt('Fixture-only-password',extensions.gen_salt('bf')),now(),false,'{}','{}');
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,account_type) VALUES
 ('e9100000-0000-4000-8000-000000000001','IntegrationAppFixture','RCC',0,'business'),
 ('e9100000-0000-4000-8000-000000000002','IntegrationUserFixture','RCC',123.45,'checking'),
 ('e9100000-0000-4000-8000-000000000003','IntegrationOutsiderFixture','RCC',0,'checking');

SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; request_id uuid:=gen_random_uuid(); BEGIN
 PERFORM set_config('request.jwt.claim.sub','e9100000-0000-4000-8000-000000000001',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"e9100000-0000-4000-8000-000000000001"}',true);
 BEGIN
  PERFORM public.phonix_connected_app_save(gen_random_uuid(),'Fixture','https://example.invalid','https://attacker.invalid/callback');
  RAISE EXCEPTION 'Foreign callback was accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='Foreign callback was accepted' THEN RAISE; END IF; END;
 result:=public.phonix_connected_app_save(request_id,'Fixture app','https://example.invalid','https://example.invalid/callback');
 IF result IS DISTINCT FROM public.phonix_connected_app_save(request_id,'Fixture app','https://example.invalid','https://example.invalid/callback') THEN RAISE EXCEPTION 'App creation was not idempotent'; END IF;
 INSERT INTO integration_test_state VALUES('app',result);
 BEGIN PERFORM * FROM phonix_private.v2_connections; RAISE EXCEPTION 'Direct private connection access allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SET LOCAL ROLE anon;
DO $$ BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 BEGIN PERFORM public.phonix_my_integrations(); RAISE EXCEPTION 'Anonymous integrations read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.phonix_roblox_code(gen_random_uuid()); RAISE EXCEPTION 'Anonymous link code creation allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$ DECLARE client uuid; result jsonb; request_id uuid:=gen_random_uuid(); BEGIN
 PERFORM set_config('request.jwt.claim.sub','e9100000-0000-4000-8000-000000000002',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"e9100000-0000-4000-8000-000000000002"}',true);
 SELECT (value->>'client_id')::uuid INTO client FROM integration_test_state WHERE name='app';
 BEGIN PERFORM public.phonix_connected_app_status(gen_random_uuid(),client,false); RAISE EXCEPTION 'Non-owner paused app'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Non-owner paused app' THEN RAISE; END IF; END;
 BEGIN PERFORM public.phonix_connection_info(client,'https://example.invalid/not-registered',ARRAY['read_profile']); RAISE EXCEPTION 'Mismatched callback accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Mismatched callback accepted' THEN RAISE; END IF; END;
 BEGIN PERFORM public.phonix_connection_info(client,'https://example.invalid/callback',ARRAY['charge']); RAISE EXCEPTION 'Financial scope accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Financial scope accepted' THEN RAISE; END IF; END;
 -- RFC 7636 Appendix B's independent S256 known-answer vector.
 result:=public.phonix_connection_approve(request_id,client,'https://example.invalid/callback',ARRAY['read_profile'],
  'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM','fixture-random-state-at-least-16');
 IF result IS DISTINCT FROM public.phonix_connection_approve(request_id,client,'https://example.invalid/callback',ARRAY['read_profile'],
  'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM','fixture-random-state-at-least-16') THEN RAISE EXCEPTION 'Approval replay changed code'; END IF;
 INSERT INTO integration_test_state VALUES('approval',result);
 BEGIN PERFORM public.phonix_connection_exchange(result->>'code',client,'https://example.invalid/callback',repeat('a',43)); RAISE EXCEPTION 'Client invoked service-only exchange'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$ DECLARE client uuid; code text; result jsonb; profile jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SELECT (value->>'client_id')::uuid INTO client FROM integration_test_state WHERE name='app';
 SELECT value->>'code' INTO code FROM integration_test_state WHERE name='approval';
 BEGIN PERFORM public.phonix_connection_exchange(code,client,'https://example.invalid/callback',repeat('a',43)); RAISE EXCEPTION 'Wrong PKCE verifier accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Wrong PKCE verifier accepted' THEN RAISE; END IF; END;
 result:=public.phonix_connection_exchange(code,client,'https://example.invalid/callback','dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
 INSERT INTO integration_test_state VALUES('token',result);
 BEGIN PERFORM public.phonix_connection_exchange(code,client,'https://example.invalid/callback','dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'); RAISE EXCEPTION 'Authorization code reused'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Authorization code reused' THEN RAISE; END IF; END;
 profile:=public.phonix_connection_token_action(result->>'access_token','me');
 IF profile->'user'->>'username' IS DISTINCT FROM 'IntegrationUserFixture' OR profile->'user' ? 'balance_crs' THEN RAISE EXCEPTION 'Profile scope leaked balance or wrong account'; END IF;
 BEGIN PERFORM public.phonix_connection_token_action(result->>'access_token','charge'); RAISE EXCEPTION 'Read-only token charged account'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Read-only token charged account' THEN RAISE; END IF; END;
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$ DECLARE connection_id uuid; result jsonb; BEGIN
 SELECT (value->>'connection_id')::uuid INTO connection_id FROM integration_test_state WHERE name='token';
 PERFORM set_config('request.jwt.claim.sub','e9100000-0000-4000-8000-000000000003',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"e9100000-0000-4000-8000-000000000003"}',true);
 IF jsonb_array_length(public.phonix_my_integrations()->'connections')<>0 THEN RAISE EXCEPTION 'Connections crossed account boundary'; END IF;
 BEGIN PERFORM public.phonix_connection_revoke(gen_random_uuid(),connection_id); RAISE EXCEPTION 'Another user revoked connection'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Another user revoked connection' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claim.sub','e9100000-0000-4000-8000-000000000002',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"e9100000-0000-4000-8000-000000000002"}',true);
 result:=public.phonix_my_integrations();
 IF jsonb_array_length(result->'connections')<>1 OR result::text LIKE '%pxc_v2_%' OR result::text LIKE '%token_hash%' THEN RAISE EXCEPTION 'Connection list or secret exposure failed'; END IF;
 PERFORM public.phonix_connection_revoke(gen_random_uuid(),connection_id);
 INSERT INTO integration_test_state VALUES('roblox_old_code',public.phonix_roblox_code(gen_random_uuid()));
 INSERT INTO integration_test_state VALUES('roblox_code',public.phonix_roblox_code(gen_random_uuid()));
END $$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$ DECLARE token text; code text; old_code text; result jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SELECT value->>'access_token' INTO token FROM integration_test_state WHERE name='token';
 BEGIN PERFORM public.phonix_connection_token_action(token,'me'); RAISE EXCEPTION 'Revoked token still worked'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Revoked token still worked' THEN RAISE; END IF; END;
 SELECT value->>'code' INTO old_code FROM integration_test_state WHERE name='roblox_old_code';
 SELECT value->>'code' INTO code FROM integration_test_state WHERE name='roblox_code';
 BEGIN PERFORM public.phonix_roblox_link_consume(old_code,960000001,'FixturePlayer'); RAISE EXCEPTION 'Superseded Roblox code accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Superseded Roblox code accepted' THEN RAISE; END IF; END;
 result:=public.phonix_roblox_link_consume(code,960000001,'FixturePlayer');
 IF result IS DISTINCT FROM public.phonix_roblox_link_consume(code,960000001,'FixturePlayer') THEN RAISE EXCEPTION 'Roblox server retry not idempotent'; END IF;
 BEGIN PERFORM public.phonix_roblox_link_consume(code,960000002,'OtherPlayer'); RAISE EXCEPTION 'Consumed code reassigned identity'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Consumed code reassigned identity' THEN RAISE; END IF; END;
 IF public.phonix_roblox_account(960000001)->>'balance_crs' IS DISTINCT FROM '123.45' THEN RAISE EXCEPTION 'Roblox lookup lost decimal precision'; END IF;
END $$;
RESET ROLE;

SET LOCAL ROLE authenticated;
DO $$ DECLARE result jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','e9100000-0000-4000-8000-000000000003',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"e9100000-0000-4000-8000-000000000003"}',true);
 IF public.phonix_my_integrations()->'roblox' <> 'null'::jsonb THEN RAISE EXCEPTION 'Roblox link crossed account boundary'; END IF;
 BEGIN PERFORM public.phonix_roblox_link_consume('0000000000',960000003,'Forged'); RAISE EXCEPTION 'User forged server identity'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','e9100000-0000-4000-8000-000000000002',true);
 PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"e9100000-0000-4000-8000-000000000002"}',true);
 result:=public.phonix_my_integrations();
 IF result->'roblox'->>'user_id' IS DISTINCT FROM '960000001' THEN RAISE EXCEPTION 'Verified link missing'; END IF;
 PERFORM public.phonix_roblox_unlink(gen_random_uuid());
END $$;
RESET ROLE;

SET LOCAL ROLE service_role;
DO $$ DECLARE code text; BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SELECT value->>'code' INTO code FROM integration_test_state WHERE name='roblox_code';
 BEGIN PERFORM public.phonix_roblox_account(960000001); RAISE EXCEPTION 'Unlinked Roblox user could read account'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Unlinked Roblox user could read account' THEN RAISE; END IF; END;
 BEGIN PERFORM public.phonix_roblox_link_consume(code,960000001,'FixturePlayer'); RAISE EXCEPTION 'Used code relinked after unlink'; EXCEPTION WHEN raise_exception THEN IF SQLERRM='Used code relinked after unlink' THEN RAISE; END IF; END;
END $$;
RESET ROLE;

DO $$ BEGIN
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id='e9100000-0000-4000-8000-000000000002')<>123.45 THEN RAISE EXCEPTION 'Read-only integration changed balance'; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_operations WHERE actor_id IN ('e9100000-0000-4000-8000-000000000001','e9100000-0000-4000-8000-000000000002') AND result::text LIKE '%pxc_v2_%') THEN RAISE EXCEPTION 'Raw connection token persisted in operation receipt'; END IF;
END $$;
SELECT 'Integration ownership, replay, PKCE, scopes, revocation and Roblox link checks passed' AS result;
