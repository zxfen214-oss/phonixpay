-- Run only against an isolated test database, inside a caller-owned transaction
-- ending in ROLLBACK, after all restoration migrations. No real users or funds.
CREATE OR REPLACE FUNCTION pg_temp.wallet_expect_error(p_sql text,p_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN
  EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF position(lower(p_message) in lower(SQLERRM))=0 THEN RAISE EXCEPTION 'Unexpected failure: % (wanted %)',SQLERRM,p_message; END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'Expected rejection containing %',p_message;
END $$;

INSERT INTO auth.users(id,email,aud,role,encrypted_password,is_anonymous)
VALUES ('e7100000-0000-4000-8000-000000000001','wallet-owner@example.invalid','authenticated','authenticated',extensions.crypt('wallet-test-password',extensions.gen_salt('bf')),false),
 ('e7100000-0000-4000-8000-000000000002','wallet-other@example.invalid','authenticated','authenticated',extensions.crypt('wallet-test-password',extensions.gen_salt('bf')),false);
INSERT INTO phonix_private.v2_regions(code,name) VALUES('TWA','Wallet test owner'),('TWP','Wallet test product'),('TWM','Wallet test merchant');
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance)
VALUES('e7100000-0000-4000-8000-000000000001','wallet_test_owner','TWA',1000),
 ('e7100000-0000-4000-8000-000000000002','wallet_test_other','TWM',1000);
INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network)
VALUES('wallet-test-product','TWP','Wallet test card',1,'visa'),
 ('wallet-test-free-product','TWP','Wallet free test card',0,'visa');
INSERT INTO phonix_private.v2_cards(card_id,owner_id,nickname,product_id)
VALUES('e7100000-0000-4000-8000-000000000101','e7100000-0000-4000-8000-000000000001','Owner card','wallet-test-product'),
 ('e7100000-0000-4000-8000-000000000102','e7100000-0000-4000-8000-000000000002','Other card',NULL);
SELECT set_config('request.jwt.claims','{"sub":"e7100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','e7100000-0000-4000-8000-000000000001',true);

DO $$
DECLARE c uuid:='e7100000-0000-4000-8000-000000000101'; owner_id uuid:='e7100000-0000-4000-8000-000000000001';
 other_id uuid:='e7100000-0000-4000-8000-000000000002'; r uuid:=gen_random_uuid(); old_request uuid:=gen_random_uuid();
 issue_request uuid:=gen_random_uuid(); purchase_request uuid:=gen_random_uuid(); result jsonb; replay jsonb; bank_id uuid; before_balance numeric; before_card numeric;
BEGIN
 IF NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.phonix_card_funds(uuid,uuid,text,numeric)'::regprocedure)
 THEN RAISE EXCEPTION 'Card funds must execute through its controlled definer boundary'; END IF;
 IF NOT has_function_privilege('authenticated','public.phonix_card_funds(uuid,uuid,text,numeric)','EXECUTE')
 OR has_function_privilege('authenticated','phonix_private.v2_settle(uuid,text,uuid,numeric,integer,numeric)','EXECUTE')
 THEN RAISE EXCEPTION 'Card funds or private settlement grant is wrong'; END IF;

 result:=public.phonix_card_funds(r,c,'deposit',100.01);
 replay:=public.phonix_card_funds(r,c,'deposit',100.01);
 IF replay<>result OR (result->>'balance_crs')::numeric<>899.99 OR (result->>'card_crs')::numeric<>100.01 THEN RAISE EXCEPTION 'Deposit replay changed funds'; END IF;
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=owner_id)<>899.99
 OR (SELECT balance_crs FROM phonix_private.v2_cards WHERE card_id=c)<>100.01 THEN RAISE EXCEPTION 'Deposit did not conserve exact funds'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_account_journal WHERE request_id=r AND kind='card_deposit')<>1
 OR (SELECT count(*) FROM phonix_private.v2_card_journal WHERE request_id=r AND kind='card_deposit')<>1 THEN RAISE EXCEPTION 'Deposit journal missing or duplicated'; END IF;
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(%L,%L,''deposit'',100.02)',r,c),'already used');

 -- Completed requests issued before the override retain their original shape.
 INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result)
 VALUES(owner_id,old_request,'card_deposit',jsonb_build_object('kind','card_deposit','target',c,'amount',3,'shares',NULL,'expected_price',NULL),'{"legacy_receipt":true}');
 IF public.phonix_card_funds(old_request,c,'deposit',3)<>'{"legacy_receipt":true}'::jsonb THEN RAISE EXCEPTION 'Old request was not replayed'; END IF;
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=owner_id)<>899.99 THEN RAISE EXCEPTION 'Old request moved funds again'; END IF;

 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',0)',c),'positive CRS');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',1.001)',c),'positive CRS');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',''NaN''::numeric)',c),'positive CRS');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',9999)',c),'Insufficient');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''withdraw'',9999)',c),'Insufficient');
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_card_funds(gen_random_uuid(),''e7100000-0000-4000-8000-000000000102'',''withdraw'',1)','Card unavailable');
 UPDATE phonix_private.v2_cards SET active=false WHERE card_id=c;
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',1)',c),'Card unavailable');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''withdraw'',1)',c),'Card unavailable');
 UPDATE phonix_private.v2_cards SET active=true,deleted_at=now() WHERE card_id=c;
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',1)',c),'Card unavailable');
 UPDATE phonix_private.v2_cards SET deleted_at=NULL WHERE card_id=c;
 UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id=owner_id;
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''withdraw'',1)',c),'suspended');
 UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id=owner_id;

 -- Pausing signup does not turn off an existing member's services.
 UPDATE phonix_private.v2_regions SET enabled=false WHERE code='TWA';
 result:=public.phonix_card_issue(issue_request,'debit_visa','Signup paused','from-primary to-primary-glow','wallet-test-password');
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=false WHERE code='TWA';
 IF public.phonix_card_issue(issue_request,'debit_visa','Signup paused','from-primary to-primary-glow','')<>result THEN RAISE EXCEPTION 'Committed issue did not replay after region pause'; END IF;
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_card_issue(gen_random_uuid(),''debit_visa'',''Blocked'',''from-primary to-primary-glow'',''wallet-test-password'')','paused');
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_card_purchase(gen_random_uuid(),''wallet-test-product'',''Blocked'',''wallet-test-password'',1)','paused');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',1)',c),'paused');
 PERFORM pg_temp.wallet_expect_error(format('SELECT phonix_private.v2_charge_card(%L,%L,1,%L,gen_random_uuid(),''Blocked'')',owner_id,c,other_id),'paused');
 PERFORM public.phonix_card_funds(gen_random_uuid(),c,'withdraw',1.01);
 UPDATE phonix_private.v2_regions SET enabled=true,credit_debit_enabled=true WHERE code='TWA';

 UPDATE phonix_private.v2_regions SET credit_debit_enabled=false WHERE code='TWP';
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_card_purchase(gen_random_uuid(),''wallet-test-product'',''Blocked'',''wallet-test-password'',1)','card region');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_card_funds(gen_random_uuid(),%L,''deposit'',1)',c),'card region');
 PERFORM pg_temp.wallet_expect_error(format('SELECT phonix_private.v2_charge_card(%L,%L,1,%L,gen_random_uuid(),''Blocked'')',owner_id,c,other_id),'card region');
 PERFORM public.phonix_card_funds(gen_random_uuid(),c,'withdraw',1);
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=true WHERE code='TWP';
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=false WHERE code='TWM';
 PERFORM pg_temp.wallet_expect_error(format('SELECT phonix_private.v2_charge_card(%L,%L,1,%L,gen_random_uuid(),''Blocked'')',owner_id,c,other_id),'paused');
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=true WHERE code='TWM';

 before_balance:=(SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=owner_id);
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_card_purchase(gen_random_uuid(),''wallet-test-product'',''Stale price'',''wallet-test-password'',0)','price changed');
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=owner_id)<>before_balance THEN RAISE EXCEPTION 'Stale product price charged the wallet'; END IF;
 result:=public.phonix_card_purchase(purchase_request,'wallet-test-product','Price confirmed','wallet-test-password',1);
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=owner_id)<>before_balance-1
 OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_cards issued WHERE issued.card_id=(result->>'card_id')::uuid AND issued.owner_id='e7100000-0000-4000-8000-000000000001' AND issued.product_id='wallet-test-product') THEN RAISE EXCEPTION 'Confirmed-price purchase did not issue the correct card'; END IF;
 UPDATE phonix_private.v2_card_products SET price_crs=2 WHERE id='wallet-test-product';
 IF public.phonix_card_purchase(purchase_request,'wallet-test-product','Price confirmed','',1)<>result THEN RAISE EXCEPTION 'Completed purchase was not replayed after price change'; END IF;
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_card_purchase(gen_random_uuid(),''wallet-test-product'',''Stale price'',''wallet-test-password'',1)','price changed');
 result:=public.phonix_card_purchase(gen_random_uuid(),'wallet-test-free-product','Free card','wallet-test-password',0);
 IF (result->>'amount_crs')::numeric<>0 OR (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=owner_id)<>before_balance-1 THEN RAISE EXCEPTION 'Zero-price purchase was rejected or charged money'; END IF;

 result:=public.phonix_bank_create(gen_random_uuid(),'Test checking','checking'); bank_id:=(result->>'bank_id')::uuid;
 PERFORM public.phonix_bank_funds(gen_random_uuid(),bank_id,'deposit',10);
 UPDATE phonix_private.v2_regions SET bank_transfer_enabled=false WHERE code='TWA';
 PERFORM pg_temp.wallet_expect_error('SELECT public.phonix_bank_create(gen_random_uuid(),''Blocked'',''checking'')','paused');
 PERFORM pg_temp.wallet_expect_error(format('SELECT public.phonix_bank_funds(gen_random_uuid(),%L,''deposit'',1)',bank_id),'paused');
 PERFORM public.phonix_bank_funds(gen_random_uuid(),bank_id,'withdraw',10);
 IF (SELECT balance_crs FROM phonix_private.v2_banks WHERE id=bank_id)<>0 THEN RAISE EXCEPTION 'Region pause trapped bank funds'; END IF;
 UPDATE phonix_private.v2_regions SET bank_transfer_enabled=true WHERE code='TWA';
END $$;

-- Exercise the actual authenticated role after EXECUTE on v2_settle is revoked.
SET LOCAL ROLE authenticated;
SELECT public.phonix_card_funds('e7100000-0000-4000-8000-000000000201','e7100000-0000-4000-8000-000000000101','withdraw',0.01)->>'kind' AS controlled_fund_rpc;
RESET ROLE;

-- A broad permissive policy for another bucket cannot reopen avatar writes.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname IN ('Anyone can upload avatars','Anyone can update avatars','Anyone can delete avatars'))
 THEN RAISE EXCEPTION 'Legacy avatar write policy remains'; END IF;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'phonix_avatar_write_%_guard' AND permissive='RESTRICTIVE')<>3
 THEN RAISE EXCEPTION 'Avatar guards must restrict every write command'; END IF;
END $$;
INSERT INTO storage.buckets(id,name,public) VALUES('wallet-unrelated-test','Unrelated bucket',false);
CREATE POLICY wallet_test_other_bucket_policy ON storage.objects FOR ALL TO PUBLIC USING(true) WITH CHECK(true);
INSERT INTO storage.objects(bucket_id,name) VALUES
 ('avatars','e7100000-0000-4000-8000-000000000002/other.png'),
 ('wallet-unrelated-test','someone-else/allowed.png');
SET LOCAL ROLE authenticated;
INSERT INTO storage.objects(bucket_id,name) VALUES('avatars','e7100000-0000-4000-8000-000000000001/own.png');
SELECT pg_temp.wallet_expect_error('INSERT INTO storage.objects(bucket_id,name) VALUES(''avatars'',''e7100000-0000-4000-8000-000000000002/attack.png'')','row-level security');
SELECT pg_temp.wallet_expect_error('UPDATE storage.objects SET name=''e7100000-0000-4000-8000-000000000002/moved.png'' WHERE bucket_id=''avatars'' AND name=''e7100000-0000-4000-8000-000000000001/own.png''','row-level security');
DO $$ DECLARE changed integer; BEGIN
 UPDATE storage.objects SET name='attacker.png' WHERE bucket_id='avatars' AND name='e7100000-0000-4000-8000-000000000002/other.png';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'Cross-owner avatar overwrite permitted'; END IF;
 DELETE FROM storage.objects WHERE bucket_id='avatars' AND name='e7100000-0000-4000-8000-000000000002/other.png';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>0 THEN RAISE EXCEPTION 'Cross-owner avatar delete permitted'; END IF;
 UPDATE storage.objects SET name='someone-else/still-allowed.png' WHERE bucket_id='wallet-unrelated-test';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 THEN RAISE EXCEPTION 'Unrelated bucket policy changed'; END IF;
 DELETE FROM storage.objects WHERE bucket_id='avatars' AND name='e7100000-0000-4000-8000-000000000001/own.png';
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 THEN RAISE EXCEPTION 'Owner cannot manage their own avatar'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"role":"anon"}',true);
SELECT set_config('request.jwt.claim.sub','',true);
SET LOCAL ROLE anon;
SELECT pg_temp.wallet_expect_error('INSERT INTO storage.objects(bucket_id,name) VALUES(''avatars'',''anonymous.png'')','row-level security');
RESET ROLE;
SELECT 'Core wallet, region, idempotency, ledger and avatar-policy assertions passed' AS result;
