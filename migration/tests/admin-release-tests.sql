-- Isolated synthetic fixtures only; runner owns the surrounding transaction.
CREATE TEMP TABLE release_checks(label text PRIMARY KEY) ON COMMIT DROP;
CREATE TEMP TABLE release_state(name text PRIMARY KEY,value jsonb) ON COMMIT DROP;
GRANT ALL ON release_checks,release_state TO authenticated,anon,service_role;
CREATE FUNCTION pg_temp.release_assert(p_condition boolean,p_label text)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 IF p_condition IS NOT TRUE THEN RAISE EXCEPTION 'Assertion failed: %',p_label; END IF;
 INSERT INTO release_checks VALUES(p_label);
END $$;
CREATE FUNCTION pg_temp.release_error(p_sql text,p_fragment text,p_label text)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF position(lower(p_fragment) IN lower(SQLERRM))=0 THEN
   RAISE EXCEPTION 'Unexpected failure for %: % (expected %)',p_label,SQLERRM,p_fragment;
  END IF;
  INSERT INTO release_checks VALUES(p_label); RETURN;
 END;
 RAISE EXCEPTION 'Expected rejection: %',p_label;
END $$;

-- Historical data is retained while retired regions stop being selectable.
SELECT pg_temp.release_assert((SELECT count(*)=4 AND bool_and(NOT enabled) FROM phonix_private.v2_regions WHERE code IN ('CR','BCC','CV','NMC')),'all four retired regions retained and disabled');
SELECT pg_temp.release_assert((SELECT count(*)=4 AND bool_and(NOT is_active) FROM phonix_private.v2_card_products WHERE id LIKE 'release-historical-%'),'retired card products retained and inactive');
SELECT pg_temp.release_assert((SELECT balance=123.45 AND region='CR' FROM phonix_private.v2_accounts WHERE username='ReleaseHistorical'),'historical account balance and region retained');
SELECT pg_temp.release_assert((SELECT balance_crs=10 FROM phonix_private.v2_cards WHERE card_id='ca220000-0000-4000-8000-000000000007'),'historical card and funds retained');
SELECT pg_temp.release_assert((SELECT public AND file_size_limit=1048576 AND allowed_mime_types=ARRAY['image/webp','image/png','image/jpeg'] FROM storage.buckets WHERE id='phonix-card-art'),'public artwork bucket has one MiB and safe image MIME restrictions');
SELECT pg_temp.release_assert(NOT has_function_privilege('anon','public.phonix_admin_payout(uuid,text,numeric,text)','EXECUTE') AND has_function_privilege('authenticated','public.phonix_admin_payout(uuid,text,numeric,text)','EXECUTE'),'payout authenticated-only execution grant');
SELECT pg_temp.release_assert(NOT has_function_privilege('anon','public.phonix_card_art_admin()','EXECUTE'),'anonymous cannot invoke artwork admin helper');

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',1,'Anonymous attempt')$sql$,'permission denied','anonymous payout rejected');
SELECT pg_temp.release_error($sql$INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art','ca440000-0000-4000-8000-000000000000.png')$sql$,'row-level security','anonymous artwork upload rejected');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000003',true);
SELECT set_config('request.jwt.claims','{"role":"authenticated","is_admin":true,"user_metadata":{"role":"admin"}}',true);
SELECT pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',1,'Spoofed role attempt')$sql$,'Administrator','metadata role spoof cannot issue payout');
SELECT pg_temp.release_error($sql$SELECT public.phonix_admin_account_update(gen_random_uuid(),'ca110000-0000-4000-8000-000000000003','{"credit_score_override":99}','Spoofed score attempt')$sql$,'Administrator','metadata role spoof cannot set score');
SELECT pg_temp.release_error($sql$SELECT public.phonix_crs_operate(gen_random_uuid(),'fund',600000,NULL,'Spoofed printing')$sql$,'manager','unassigned member cannot print');
SELECT pg_temp.release_error($sql$INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art','ca440000-0000-4000-8000-000000000003.png')$sql$,'row-level security','nonadmin artwork upload rejected');
SELECT pg_temp.release_error($sql$UPDATE phonix_private.v2_accounts SET credit_score_override=99 WHERE auth_user_id=auth.uid()$sql$,'permission denied','direct private account updates rejected');
SELECT set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000004',true);
SELECT pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',1,'Manager attempt')$sql$,'Administrator','manager role alone cannot issue admin payout');
RESET ROLE;

-- All Save Changes fields remain atomic and auditable; blank resets the score.
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb; req uuid:=gen_random_uuid(); bad jsonb; snap jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
 r:=public.phonix_admin_account_update(req,'ca110000-0000-4000-8000-000000000002',
  '{"credit_score_override":99,"account_type":"business","salary_crs":"12.34","salary_frequency":"weekly"}','Administrator account update');
 PERFORM pg_temp.release_assert(r->>'credit_score'='99' AND r->>'credit_score_override'='99','admin score update returns effective override');
 PERFORM pg_temp.release_assert(r=public.phonix_admin_account_update(req,'ca110000-0000-4000-8000-000000000002',
  '{"credit_score_override":99,"account_type":"business","salary_crs":"12.34","salary_frequency":"weekly"}','Administrator account update'),'account Save Changes replay is idempotent');
 INSERT INTO release_state VALUES('score_update',r);
 snap:=public.phonix_admin_snapshot('ReleaseRecipient')->'users'->0;
 PERFORM pg_temp.release_assert(snap->>'credit_score'='99' AND snap->>'credit_score_override'='99' AND snap->>'account_type'='business' AND snap->>'salary_crs'='12.34' AND snap->>'salary_frequency'='weekly','admin snapshot persists score and existing fields');
 FOREACH bad IN ARRAY ARRAY['0'::jsonb,'100'::jsonb,'1.5'::jsonb,'true'::jsonb,'"NaN"'::jsonb,'""'::jsonb,'{}'::jsonb] LOOP
  PERFORM pg_temp.release_error(format('SELECT public.phonix_admin_account_update(gen_random_uuid(),%L,%L::jsonb,%L)','ca110000-0000-4000-8000-000000000002',jsonb_build_object('credit_score_override',bad)::text,'Invalid credit score'),'Credit score','invalid score rejected: '||bad::text);
 END LOOP;
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_account_update(gen_random_uuid(),'ca110000-0000-4000-8000-000000000002','{"balance":"999","credit_score_override":1}','Stale account edit',0)$sql$,'Balance changed','stale balance protects combined credit update');
 PERFORM pg_temp.release_assert((public.phonix_admin_snapshot('ReleaseRecipient')->'users'->0->>'credit_score_override')='99','failed combined edit leaves score unchanged');
 PERFORM public.phonix_admin_account_update(gen_random_uuid(),'ca110000-0000-4000-8000-000000000002','{"credit_score_override":null}','Reset score to automatic');
 snap:=public.phonix_admin_snapshot('ReleaseRecipient')->'users'->0;
 PERFORM pg_temp.release_assert(snap->'credit_score_override'='null'::jsonb AND (snap->>'credit_score')::int BETWEEN 1 AND 99 AND snap->>'credit_score'<>'99','clearing override restores automatic score');
 PERFORM public.phonix_admin_account_update(gen_random_uuid(),'ca110000-0000-4000-8000-000000000002','{"credit_score_override":1}','Minimum credit score');
 PERFORM pg_temp.release_assert(public.phonix_admin_snapshot('ReleaseRecipient')->'users'->0->>'credit_score'='1','minimum credit score one accepted');
 PERFORM public.phonix_admin_account_update(gen_random_uuid(),'ca110000-0000-4000-8000-000000000002','{"credit_score_override":99}','Set score for loan verification');
 PERFORM public.phonix_admin_account_update(gen_random_uuid(),'ca110000-0000-4000-8000-000000000003','{"credit_score_override":99}','High score without qualifying volume');
END $$;
RESET ROLE;
DO $$DECLARE request uuid; BEGIN
 SELECT (value->>'request_id')::uuid INTO request FROM release_state WHERE name='score_update';
 PERFORM pg_temp.release_assert((SELECT count(*)=1 AND bool_and(after_data->>'credit_score_override'='99') FROM phonix_private.v2_admin_audit WHERE request_id=request),'score edit audited once on retry');
END $$;

-- The lending API uses the saved score, while existing activity limits remain.
SET LOCAL ROLE authenticated;
DO $$DECLARE q jsonb; snap jsonb; r jsonb; req uuid:=gen_random_uuid(); BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000003',true);
 snap:=public.phonix_my_loans()->'snapshot';
 PERFORM pg_temp.release_assert(snap->>'credit_score'='99' AND (snap->>'eligible_loan_crs')::numeric=0,'score override preserves zero-volume eligibility rule');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_loan_request_term(gen_random_uuid(),1,3)$sql$,'eligible loan limit','high score cannot bypass qualifying loan volume');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000008',true);
 q:=public.phonix_transfer_quote('ReleaseRecipient',1000);
 PERFORM public.phonix_transfer_confirm(gen_random_uuid(),(q->>'quote_id')::uuid);
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000002',true);
 snap:=public.phonix_my_loans()->'snapshot';
 PERFORM pg_temp.release_assert(snap->>'credit_score'='99' AND (snap->>'max_loan_crs')::numeric=500000000 AND (snap->>'eligible_loan_crs')::numeric=3000,'loan snapshot uses edited score and qualifying volume');
 r:=public.phonix_loan_request_term(req,2500,3);
 PERFORM pg_temp.release_assert(r->>'credit_score'='99' AND r=public.phonix_loan_request_term(req,2500,3),'loan issuance records override and is idempotent');
 INSERT INTO release_state VALUES('override_loan',r);
END $$;
RESET ROLE;
SELECT pg_temp.release_assert((SELECT credit_score_at_issue=99 FROM phonix_private.v2_loans WHERE id=(SELECT (value->>'loan_id')::uuid FROM release_state WHERE name='override_loan')),'issued loan saves overridden score');

-- Direct admin payouts create new CRS, with a single receipt, audit and ledger.
INSERT INTO release_state VALUES('treasury_before_payout',to_jsonb((SELECT available_crs::text FROM phonix_private.v2_treasury WHERE id=1)));
INSERT INTO release_state VALUES('recipient_before_payout',to_jsonb((SELECT balance::text FROM phonix_private.v2_accounts WHERE username='ReleaseRecipient')));
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb; req uuid:=gen_random_uuid(); before_economy jsonb; after_economy jsonb; lookup jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
 before_economy:=public.phonix_crs_economy();
 r:=public.phonix_admin_payout(req,'@ReleaseRecipient',20000000.03,'Synthetic release payout reason');
 PERFORM pg_temp.release_assert(r->>'amount_crs'='20000000.03' AND r->>'reason'='Synthetic release payout reason','admin payout exceeds distribution cap with exact cents');
 PERFORM pg_temp.release_assert(r=public.phonix_admin_payout(req,'@ReleaseRecipient',20000000.03,'Synthetic release payout reason'),'payout retry returns exact original response');
 PERFORM pg_temp.release_error(format('SELECT public.phonix_admin_payout(%L,%L,20000000.04,%L)',req,'@ReleaseRecipient','Synthetic release payout reason'),'different operation','payout request ID cannot be reused for different amount');
 after_economy:=public.phonix_crs_economy();
 PERFORM pg_temp.release_assert((after_economy->>'total_issued_crs')::numeric-(before_economy->>'total_issued_crs')::numeric=20000000.03 AND (after_economy->>'printed_today_crs')::numeric-(before_economy->>'printed_today_crs')::numeric=20000000.03,'payout counted exactly once in economy total and daily issuance');
 PERFORM pg_temp.release_assert((public.phonix_crs_snapshot()->'limits'->>'used_crs')::numeric=0,'admin payout does not consume treasury distribution allowance');
 INSERT INTO release_state VALUES('payout',r);
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseSuspended',1,'Inactive recipient')$sql$,'unavailable','suspended recipient cannot receive payout');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'DoesNotExist',1,'Unknown recipient')$sql$,'not found','unknown payout recipient rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseCapacity',0.01,'Precision boundary')$sql$,'precision','payout balance overflow rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',0,'Zero payout')$sql$,'amount','zero payout rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',1.001,'Fractional payout')$sql$,'amount','sub-cent payout rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',1,'')$sql$,'reason','missing payout reason rejected');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000002',true);
 lookup:=public.phonix_transaction_lookup(req::text)->'items'->0;
 PERFORM pg_temp.release_assert(lookup->>'kind'='admin_payout' AND lookup->>'counterparty'='PhonixPay Payout' AND lookup->>'description'='Synthetic release payout reason' AND lookup->>'delta_crs'='20000000.03','recipient lookup contains payout label reason and exact amount');
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_my_activity()->'items') x WHERE x->>'request_id'=req::text AND x->>'counterparty'='PhonixPay Payout' AND x->>'description'='Synthetic release payout reason'),'recipient activity contains labelled payout reason');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000003',true);
 PERFORM pg_temp.release_assert(jsonb_array_length(public.phonix_transaction_lookup(req::text)->'items')=0,'unrelated member cannot inspect payout receipt');
END $$;
RESET ROLE;
DO $$DECLARE request uuid; BEGIN
 SELECT (value->>'request_id')::uuid INTO request FROM release_state WHERE name='payout';
 PERFORM pg_temp.release_assert((SELECT count(*)=1 AND sum(amount_crs)=20000000.03 FROM phonix_private.v2_treasury_operations WHERE request_id=request AND kind='admin_payout'),'payout has one issuance ledger entry');
 PERFORM pg_temp.release_assert((SELECT count(*)=1 AND bool_and(reason='Synthetic release payout reason') FROM phonix_private.v2_admin_audit WHERE request_id=request AND action='payout'),'payout has one audit entry with reason');
 PERFORM pg_temp.release_assert((SELECT count(*)=1 AND sum(delta_crs)=20000000.03 FROM phonix_private.v2_account_journal WHERE request_id=request),'payout has one balance journal entry');
 PERFORM pg_temp.release_assert((SELECT balance-(SELECT (value#>>'{}')::numeric FROM release_state WHERE name='recipient_before_payout')=20000000.03 FROM phonix_private.v2_accounts WHERE username='ReleaseRecipient'),'payout credits recipient exactly once');
 PERFORM pg_temp.release_assert((SELECT available_crs=(SELECT (value#>>'{}')::numeric FROM release_state WHERE name='treasury_before_payout') FROM phonix_private.v2_treasury WHERE id=1),'new issuance does not debit existing treasury');
 PERFORM pg_temp.release_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_treasury_operations WHERE target_id IN ('ca110000-0000-4000-8000-000000000005','ca110000-0000-4000-8000-000000000009') AND kind='admin_payout'),'rejected payouts leave no ledger side effects');
END $$;

-- Printing has no policy ceiling; the existing rolling distribution guard stays.
SET LOCAL ROLE authenticated;
DO $$DECLARE first_request uuid:=gen_random_uuid(); first_result jsonb; before_state jsonb; after_state jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000004',true);
 before_state:=public.phonix_crs_snapshot();
 first_result:=public.phonix_crs_operate(first_request,'fund',6000000.01,NULL,'First unrestricted print');
 PERFORM pg_temp.release_assert(first_result=public.phonix_crs_operate(first_request,'fund',6000000.01,NULL,'First unrestricted print'),'printing retries remain idempotent');
 PERFORM public.phonix_crs_operate(gen_random_uuid(),'fund',6000000.02,NULL,'Second unrestricted print');
 after_state:=public.phonix_crs_snapshot();
 PERFORM pg_temp.release_assert((after_state->'treasury'->>'balance_crs')::numeric-(before_state->'treasury'->>'balance_crs')::numeric=12000000.03,'two prints above old daily cap both succeed');
 PERFORM pg_temp.release_assert((public.phonix_crs_economy()->>'printing_unlimited')::boolean AND public.phonix_crs_economy()->'maximum_crs'='null'::jsonb AND public.phonix_crs_economy()->'printing_remaining_crs'='null'::jsonb,'economy endpoint advertises unlimited printing');
 PERFORM public.phonix_crs_operate(gen_random_uuid(),'distribute',9000000,'ReleaseRecipient','Distribution below rolling cap');
 PERFORM public.phonix_crs_operate(gen_random_uuid(),'distribute',1000000,'ReleaseRecipient','Exact rolling distribution boundary');
 PERFORM pg_temp.release_assert((public.phonix_crs_snapshot()->'limits'->>'used_crs')::numeric=10000000 AND (public.phonix_crs_snapshot()->'limits'->>'remaining_crs')::numeric=0,'rolling distribution allowance is enforced at exact boundary');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_crs_operate(gen_random_uuid(),'distribute',0.01,'ReleaseRecipient','Over rolling cap')$sql$,'limit','distribution above ten million rolling cap rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_crs_operate(gen_random_uuid(),'distribute',1,'ReleaseSuspended','Inactive target')$sql$,'unavailable','treasury distribution rejects suspended recipient');
END $$;
RESET ROLE;

-- Gallery uploads are admin-only, immutable and linked through stable products.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
INSERT INTO storage.objects(bucket_id,name) VALUES
 ('phonix-card-art','ca440000-0000-4000-8000-000000000001.webp'),
 ('phonix-card-art','ca440000-0000-4000-8000-000000000002.png'),
 ('phonix-card-art','ca440000-0000-4000-8000-000000000003.jpg');
SELECT pg_temp.release_assert((SELECT count(*)=3 FROM storage.objects WHERE bucket_id='phonix-card-art'),'admin uploads all supported artwork filename formats');
SELECT pg_temp.release_error($sql$INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art','ca440000-0000-4000-8000-000000000004.svg')$sql$,'row-level security','SVG artwork blocked');
SELECT pg_temp.release_error($sql$INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art','folder/ca440000-0000-4000-8000-000000000004.png')$sql$,'row-level security','unexpected artwork folder blocked');
DO $$DECLARE r jsonb; req uuid:=gen_random_uuid(); url text:='https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/ca440000-0000-4000-8000-000000000001.webp'; p jsonb; BEGIN
 p:=jsonb_build_object('name','Gallery release card','region','RCC','price_crs','123.45','network','visa','cashback_percent','7.5','discount_percent','12.5','benefits','Uploaded artwork fixture','is_active',true,'artwork_url',url);
 PERFORM pg_temp.release_error(format('SELECT public.phonix_admin_product_save(gen_random_uuid(),%L,%L::jsonb,%L)','release-gallery',p::text,'wrong-password'),'password','artwork product save requires current account password');
 r:=public.phonix_admin_product_save(req,'release-gallery',p,'Release-fixture-password');
 PERFORM pg_temp.release_assert(r=public.phonix_admin_product_save(req,'release-gallery',p,'Release-fixture-password'),'product artwork save retries are idempotent');
 INSERT INTO release_state VALUES('artwork_product',r);
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_admin_snapshot()->'card_products') x WHERE x->>'id'='release-gallery' AND x->>'artwork_url'=url AND (x->>'price_crs')::numeric=123.45 AND (x->>'cashback_percent')::numeric=7.5),'admin product snapshot retains artwork pricing and cashback');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_product_save(gen_random_uuid(),'release-gallery','{"artwork_url":"https://example.invalid/card.png"}','Release-fixture-password')$sql$,'Upload card artwork','external artwork URL rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_product_save(gen_random_uuid(),'release-gallery','{"artwork_url":"https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/ca440000-0000-4000-8000-000000000099.webp"}','Release-fixture-password')$sql$,'Upload card artwork','unuploaded artwork reference rejected');
 PERFORM pg_temp.release_assert(NOT public.phonix_card_art_can_delete('ca440000-0000-4000-8000-000000000001.webp'),'referenced artwork cannot be deleted');
END $$;
UPDATE storage.objects SET name='ca440000-0000-4000-8000-000000000099.webp' WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000001.webp';
DELETE FROM storage.objects WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000001.webp';
SELECT pg_temp.release_assert(EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000001.webp'),'referenced artwork survives update and delete attempts');
DELETE FROM storage.objects WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000002.png';
SELECT pg_temp.release_assert(NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000002.png'),'administrator can clean up unused artwork');
SELECT set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000003',true);
SELECT pg_temp.release_assert((SELECT count(*)=0 FROM storage.objects WHERE bucket_id='phonix-card-art'),'nonadmin cannot list artwork storage metadata');
DELETE FROM storage.objects WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000003.jpg';
RESET ROLE;
SELECT pg_temp.release_assert(EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='phonix-card-art' AND name='ca440000-0000-4000-8000-000000000003.jpg'),'nonadmin cannot delete unused artwork');
INSERT INTO phonix_private.v2_cards(card_id,owner_id,product_id,balance_crs) VALUES
 ('ca220000-0000-4000-8000-000000000002','ca110000-0000-4000-8000-000000000002','release-gallery',0);
SET LOCAL ROLE authenticated;
DO $$DECLARE mycards jsonb; url text:='https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/ca440000-0000-4000-8000-000000000001.webp'; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000002',true);
 mycards:=public.phonix_my_cards();
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(mycards->'cards') x WHERE x->>'id'='ca220000-0000-4000-8000-000000000002' AND x->>'artwork_url'=url),'owned cards receive uploaded artwork');
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(mycards->'catalog') x WHERE x->>'id'='release-gallery' AND x->>'artwork_url'=url AND (x->>'cashback_percent')::numeric=7.5),'card catalog receives artwork and configured benefits');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
 PERFORM public.phonix_admin_product_save(gen_random_uuid(),'release-gallery','{"is_active":false,"price_crs":"456.78","cashback_percent":"8.25"}','Release-fixture-password');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000002',true);
 mycards:=public.phonix_my_cards();
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(mycards->'cards') x WHERE x->>'id'='ca220000-0000-4000-8000-000000000002' AND x->>'artwork_url'=url),'disabling product retains owned-card artwork');
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(mycards->'catalog') x WHERE x->>'id'='release-gallery' AND (x->>'price_crs')::numeric=456.78 AND (x->>'cashback_percent')::numeric=8.25 AND x->>'artwork_url'=url),'price and cashback edits preserve existing uploaded artwork');
END $$;
RESET ROLE;

-- Limits use stored fractions: 10 is 1000%; retired regions cannot be revived.
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb; req uuid:=gen_random_uuid(); region text; candidates jsonb; previous_restored boolean:=false; item jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
 r:=public.phonix_admin_tariff_save(req,'RCC','ADB',10);
 PERFORM pg_temp.release_assert(r=public.phonix_admin_tariff_save(req,'RCC','ADB',10),'1000 percent tariff saves idempotently');
 PERFORM pg_temp.release_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_admin_snapshot()->'tariffs') x WHERE x->>'from_club'='RCC' AND x->>'to_club'='ADB' AND (x->>'rate')::numeric=10),'1000 percent tariff reads back as exact stored fraction');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_tariff_save(gen_random_uuid(),'RCC','ADB',10.0001)$sql$,'1000 percent','tariff above 1000 percent rejected');
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_tariff_save(gen_random_uuid(),'RCC','ADB',-0.01)$sql$,'1000 percent','negative tariff rejected');
 FOREACH region IN ARRAY ARRAY['CR','BCC','CV','NMC'] LOOP
  PERFORM pg_temp.release_error(format('SELECT public.phonix_admin_region_save(gen_random_uuid(),%L,%L::jsonb)',region,'{"name":"Revived region","enabled":true}'),'retired','retired region cannot be re-enabled: '||region);
  PERFORM pg_temp.release_error(format('SELECT public.phonix_admin_account_update(gen_random_uuid(),%L,%L::jsonb,%L)','ca110000-0000-4000-8000-000000000002',jsonb_build_object('region',region)::text,'Retired region attempt'),'available region','account cannot enter retired region: '||region);
  PERFORM pg_temp.release_error(format('SELECT public.phonix_admin_tariff_save(gen_random_uuid(),%L,%L,1)',region,'RCC'),'available regions','retired tariff endpoint rejected: '||region);
 END LOOP;
 PERFORM pg_temp.release_error($sql$SELECT public.phonix_admin_product_save(gen_random_uuid(),'release-historical-cr','{"is_active":true}','Release-fixture-password')$sql$,'available card region','retired card product cannot be re-enabled');
 PERFORM pg_temp.release_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_admin_snapshot()->'regions') x WHERE x->>'code' IN ('CR','BCC','CV','NMC')),'admin region list excludes retired regions');
 PERFORM pg_temp.release_assert(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_my_cards()->'catalog') x WHERE x->>'region' IN ('CR','BCC','CV','NMC')),'card catalog excludes retired regions');
 candidates:=public.phonix_admin_restore_candidates();
 FOR item IN SELECT value FROM jsonb_array_elements(candidates) LOOP
  IF previous_restored AND NOT (item->>'restored')::boolean THEN RAISE EXCEPTION 'Unrestored candidate appeared after restored account'; END IF;
  previous_restored:=(item->>'restored')::boolean;
 END LOOP;
 PERFORM pg_temp.release_assert(candidates->0->>'restored'='false' AND candidates->(jsonb_array_length(candidates)-1)->>'restored'='true','unrestored candidates are ordered before restored accounts');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000006',true);
 FOREACH region IN ARRAY ARRAY['CR','BCC','CV','NMC'] LOOP
  PERFORM pg_temp.release_assert(NOT public.phonix_register_profile('ReleaseRegistration',region),'registration rejects retired region: '||region);
 END LOOP;
 PERFORM pg_temp.release_assert(public.phonix_register_profile('ReleaseRegistration','RCC'),'registration to active region still works');
END $$;
RESET ROLE;

-- Suspension removes the admin's capabilities even when their assignment remains.
UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id='ca110000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
SELECT pg_temp.release_error($sql$SELECT public.phonix_admin_payout(gen_random_uuid(),'ReleaseRecipient',1,'Suspended administrator')$sql$,'suspended','suspended administrator cannot issue payouts');
SELECT pg_temp.release_error($sql$INSERT INTO storage.objects(bucket_id,name) VALUES('phonix-card-art','ca440000-0000-4000-8000-000000000005.png')$sql$,'row-level security','suspended administrator cannot upload artwork');
RESET ROLE;
UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id='ca110000-0000-4000-8000-000000000001';
SELECT count(*) AS assertions_passed FROM release_checks;
