-- Isolated PostgreSQL assertions; all card data below is synthetic fixture data.
CREATE TEMP TABLE native_test_state(name text PRIMARY KEY,value jsonb) ON COMMIT DROP;
GRANT ALL ON native_test_state TO anon,authenticated;
CREATE FUNCTION pg_temp.native_assert(ok boolean,message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Native checkout assertion: %',message; END IF; END $$;
CREATE FUNCTION pg_temp.native_rejected(r jsonb,req uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_temp.native_assert(r->>'kind'='payment_rejected' AND (r->>'retry_safe_to_reset')::boolean,'deterministic rejection permits reset: '||r::text);
 PERFORM pg_temp.native_assert(EXISTS(SELECT 1 FROM phonix_private.v2_operations WHERE request_id=req AND kind='checkout_rejected' AND result=r),'rejected UUID reserved in the shared operation ledger');
 PERFORM pg_temp.native_assert(EXISTS(SELECT 1 FROM phonix_private.v2_native_checkout_requests WHERE request_id=req AND result=r),'terminal native rejection durably recorded');
 PERFORM pg_temp.native_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_checkout_payments WHERE request_id=req),'rejected payment absent');
 PERFORM pg_temp.native_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_card_journal WHERE request_id=req),'rejected card journal absent');
 PERFORM pg_temp.native_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_account_journal WHERE request_id=req),'rejected account journal absent');
END $$;
DO $$ BEGIN
 PERFORM pg_temp.native_assert(has_function_privilege('anon','public.phonix_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)','EXECUTE'),'anonymous endpoint grant');
 PERFORM pg_temp.native_assert(NOT has_function_privilege('authenticated','public.phonix_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)','EXECUTE'),'signed users use saved-card path');
 PERFORM pg_temp.native_assert(NOT has_function_privilege('anon','phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)','EXECUTE'),'anonymous cannot call atomic settlement');
 PERFORM pg_temp.native_assert(NOT has_function_privilege('authenticated','phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)','EXECUTE'),'member cannot call atomic settlement');
 PERFORM pg_temp.native_assert(has_function_privilege('service_role','phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)','EXECUTE'),'service role owns direct core access');
 PERFORM pg_temp.native_assert(NOT has_table_privilege('anon','phonix_private.v2_native_checkout_auth','SELECT,INSERT,UPDATE,DELETE'),'auth counters inaccessible');
 PERFORM pg_temp.native_assert(NOT has_table_privilege('anon','phonix_private.v2_native_checkout_requests','SELECT,INSERT,UPDATE,DELETE'),'private native request journal inaccessible');
 PERFORM pg_temp.native_assert((SELECT condeferrable AND condeferred FROM pg_constraint WHERE conrelid='phonix_private.v2_native_checkout_auth'::regclass AND conname='v2_native_checkout_auth_card_fk'),'first-use auth FK waits until after account/card locks');
END $$;
SET LOCAL ROLE anon;
DO $$ DECLARE r jsonb; again jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 r:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000401','4000 0000 0000 1016','12','99','731',' native fixture payer ',' native-checkout ',100,'{"contact":"native@example.invalid","card_number":"4000000000001016","cvv":"731"}');
 IF r->>'kind' IS DISTINCT FROM 'checkout_payment' THEN RAISE EXCEPTION 'Native authorization/settlement failed: %',r; END IF;
 INSERT INTO native_test_state VALUES('first',r);
 again:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000401','4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 IF again IS DISTINCT FROM r THEN RAISE EXCEPTION 'Normalized native request replay mismatch'; END IF;
 again:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000401','4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',101,'{"contact":"native@example.invalid"}');
 IF again->>'kind' IS DISTINCT FROM 'request_conflict' OR again ? 'retry_safe_to_reset' THEN RAISE EXCEPTION 'Changed native price accepted'; END IF;
 again:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000401','4000000000001024','12','99','732','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 IF again->>'kind' IS DISTINCT FROM 'request_conflict' THEN RAISE EXCEPTION 'Another card on same account charged after replay'; END IF;
 again:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000401','4000000000001032','12','99','733','NATIVE FIXTURE OTHER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 IF again->>'kind' IS DISTINCT FROM 'request_conflict' THEN RAISE EXCEPTION 'Another account charged after replay'; END IF;
END $$;
RESET ROLE;
DO $$ DECLARE c phonix_private.v2_cards; r jsonb; BEGIN
 SELECT * INTO c FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000101';
 PERFORM pg_temp.native_assert(c.balance_crs=911.80 AND c.spent_crs=90 AND c.cashback_crs=1.80 AND c.discounted_crs=10 AND c.payments_count=1,'native benefits and card counters');
 PERFORM pg_temp.native_assert((SELECT balance=88.20 FROM phonix_private.v2_accounts WHERE auth_user_id='f9200000-0000-4000-8000-000000000002'),'merchant/card conservation');
 PERFORM pg_temp.native_assert((SELECT balance=1000 FROM phonix_private.v2_accounts WHERE auth_user_id='f9200000-0000-4000-8000-000000000001'),'card checkout leaves available wallet balance intact');
 PERFORM pg_temp.native_assert((SELECT count(*)=1 FROM phonix_private.v2_checkout_payments WHERE request_id='f9200000-0000-4000-8000-000000000401'),'replay creates one payment');
 PERFORM pg_temp.native_assert((SELECT bool_and(actor_id='f9200000-0000-4000-8000-000000000001') FROM phonix_private.v2_account_journal WHERE request_id='f9200000-0000-4000-8000-000000000401'),'guest merchant journal verified actor');
 PERFORM pg_temp.native_assert((SELECT bool_and(actor_id='f9200000-0000-4000-8000-000000000001') FROM phonix_private.v2_card_journal WHERE request_id='f9200000-0000-4000-8000-000000000401'),'guest card journal verified actor');
 PERFORM pg_temp.native_assert((SELECT (payload->'details')-'region'='{"contact":"native@example.invalid"}'::jsonb FROM phonix_private.v2_native_checkout_requests WHERE request_id='f9200000-0000-4000-8000-000000000401'),'unknown credential fields stripped from request ledger');
 UPDATE phonix_private.v2_cards SET active=false WHERE card_id=c.card_id;
 UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
 r:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000401','4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(r=(SELECT value FROM native_test_state WHERE name='first'),'settled receipt survives later card/merchant state change');
 UPDATE phonix_private.v2_cards SET active=true WHERE card_id=c.card_id;
 UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
END $$;
-- A signed-in card purchase and the new anonymous path share the same math.
SET LOCAL ROLE authenticated;
DO $$ DECLARE r jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','f9200000-0000-4000-8000-000000000001',true);
 r:=public.phonix_checkout_pay('f9200000-0000-4000-8000-000000000402','NATIVE-CHECKOUT','f9200000-0000-4000-8000-000000000102',100,'{"contact":"native@example.invalid"}');
 INSERT INTO native_test_state VALUES('signed',r);
 IF r IS DISTINCT FROM public.phonix_checkout_pay('f9200000-0000-4000-8000-000000000402','NATIVE-CHECKOUT','f9200000-0000-4000-8000-000000000102',100,'{"contact":"native@example.invalid"}') THEN RAISE EXCEPTION 'Signed replay diverged'; END IF;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
DO $$ DECLARE n jsonb; s jsonb; r jsonb; BEGIN
 SELECT value INTO n FROM native_test_state WHERE name='first'; SELECT value INTO s FROM native_test_state WHERE name='signed';
 PERFORM pg_temp.native_assert(n->'amount_crs'=s->'amount_crs' AND n->'cashback_crs'=s->'cashback_crs' AND n->'discount_crs'=s->'discount_crs' AND n->'merchant_crs'=s->'merchant_crs','signed/native benefit parity');
 PERFORM pg_temp.native_assert((SELECT balance_crs=911.80 AND payments_count=1 FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000102'),'signed counters are atomic');
 r:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000402','4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(r->>'kind'='request_conflict','native request cannot collide with existing signed operation');
END $$;
-- Authorization failures return instead of raising, retaining rate-limit state.
SET LOCAL ROLE anon;
DO $$ DECLARE r jsonb; BEGIN
 FOR i IN 1..5 LOOP
  r:=public.phonix_native_checkout_pay(gen_random_uuid(),'4000000000001032','12','99','000','NATIVE FIXTURE OTHER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
  IF r->>'kind' IS DISTINCT FROM 'authorization_failed' OR r ? 'retry_safe_to_reset' THEN RAISE EXCEPTION 'Invalid CVV authorization/retry semantics'; END IF;
 END LOOP;
 r:=public.phonix_native_checkout_pay(gen_random_uuid(),'4000000000001032','12','99','733','NATIVE FIXTURE OTHER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 IF r->>'kind' IS DISTINCT FROM 'authorization_failed' THEN RAISE EXCEPTION 'Card cooldown bypassed'; END IF;
END $$;
RESET ROLE;
DO $$ DECLARE r jsonb; BEGIN
 PERFORM pg_temp.native_assert((SELECT failed_attempts=5 AND blocked_until>now() FROM phonix_private.v2_native_checkout_auth WHERE card_id='f9200000-0000-4000-8000-000000000103'),'five failed attempts persist across RPC returns');
 PERFORM pg_temp.native_assert((SELECT balance_crs=1000 AND payments_count=0 FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000103'),'blocked authorization never charges');
 UPDATE phonix_private.v2_native_checkout_auth SET window_started_at=now()-interval '16 minutes',blocked_until=now()-interval '1 minute' WHERE card_id='f9200000-0000-4000-8000-000000000103';
 r:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000403','4000000000001032','12','99','733','NATIVE FIXTURE OTHER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(r->>'kind'='checkout_payment','authorization recovers after cooldown');
 PERFORM pg_temp.native_assert((SELECT failed_attempts=0 AND blocked_until IS NULL FROM phonix_private.v2_native_checkout_auth WHERE card_id='f9200000-0000-4000-8000-000000000103'),'success resets attempt window');
END $$;
-- Deterministic failures must explicitly confirm no charge and leave no journal.
DO $$ DECLARE r jsonb; again jsonb; req uuid; balance_before numeric; count_before bigint; code text; wrong_details jsonb; BEGIN
 SELECT balance_crs INTO balance_before FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000101';
 SELECT count(*) INTO count_before FROM phonix_private.v2_checkout_payments;
 FOREACH code IN ARRAY ARRAY['NATIVE-WALLET','NATIVE-SELF','NATIVE-PHYSICAL','MISSING-CHECKOUT'] LOOP
  req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER',code,100,'{"contact":"native@example.invalid"}');
  PERFORM pg_temp.native_rejected(r,req);
 END LOOP;
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',99.99,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_checkouts SET price=99.99 WHERE id='f9200000-0000-4000-8000-000000000201';
 again:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',99.99,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(again=r,'delayed request remains rejected after its price becomes valid');
 again:=public.phonix_native_checkout_pay(req,'4000000000001024','12','99','732','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',99.99,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(again->>'kind'='request_conflict','rejected UUID cannot charge a different card');
 UPDATE phonix_private.v2_checkouts SET price=100 WHERE id='f9200000-0000-4000-8000-000000000201';
 FOREACH wrong_details IN ARRAY ARRAY['{}'::jsonb,'[]'::jsonb,'{"contact":"native@example.invalid","api_payment_id":"bad-id"}'::jsonb,'{"contact":"native@example.invalid","api_payment_id":"f9200000-0000-4000-8000-000000000302"}'::jsonb,'{"contact":"native@example.invalid","api_payment_id":"f9200000-0000-4000-8000-000000000303"}'::jsonb] LOOP
  req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,wrong_details); PERFORM pg_temp.native_rejected(r,req);
 END LOOP;
 UPDATE phonix_private.v2_cards SET active=false WHERE card_id='f9200000-0000-4000-8000-000000000101';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_cards SET active=true,deleted_at=now() WHERE card_id='f9200000-0000-4000-8000-000000000101';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_cards SET deleted_at=NULL,expiry_year='20' WHERE card_id='f9200000-0000-4000-8000-000000000101';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','20','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_cards SET expiry_year='99',balance_crs=1 WHERE card_id='f9200000-0000-4000-8000-000000000101';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_cards SET balance_crs=balance_before WHERE card_id='f9200000-0000-4000-8000-000000000101';
 again:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(again=r,'delayed insufficient-funds attempt remains rejected after funding');
 UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id='f9200000-0000-4000-8000-000000000001';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id='f9200000-0000-4000-8000-000000000001';
 UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
 UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id='f9200000-0000-4000-8000-000000000001';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE auth.users SET banned_until=NULL WHERE id='f9200000-0000-4000-8000-000000000001';
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=false WHERE v2_regions.code='RCC';
 req:=gen_random_uuid(); r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}'); PERFORM pg_temp.native_rejected(r,req);
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=true WHERE v2_regions.code='RCC';
 PERFORM pg_temp.native_assert((SELECT balance_crs=balance_before AND payments_count=1 FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000101'),'rejections preserve card balance and counters');
 PERFORM pg_temp.native_assert((SELECT count(*)=count_before FROM phonix_private.v2_checkout_payments),'rejections create no payments');
END $$;
-- Failure after a card debit must roll back the debit, counters and trigger rows.
DO $$ DECLARE r jsonb; req uuid:=gen_random_uuid(); before_card jsonb; before_merchant numeric; BEGIN
 SELECT to_jsonb(c) INTO before_card FROM phonix_private.v2_cards c WHERE card_id='f9200000-0000-4000-8000-000000000101';
 SELECT balance INTO before_merchant FROM phonix_private.v2_accounts WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
 UPDATE phonix_private.v2_accounts SET balance=9999999999999999999999.99 WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
 r:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_rejected(r,req);
 PERFORM pg_temp.native_assert((SELECT to_jsonb(c)=before_card FROM phonix_private.v2_cards c WHERE card_id='f9200000-0000-4000-8000-000000000101'),'merchant overflow rolls back entire card update');
 PERFORM pg_temp.native_assert((SELECT balance=9999999999999999999999.99 FROM phonix_private.v2_accounts WHERE auth_user_id='f9200000-0000-4000-8000-000000000002'),'merchant overflow leaves merchant intact');
 UPDATE phonix_private.v2_accounts SET balance=before_merchant WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
END $$;
-- API sessions supply the amount and product on the server, and can settle once.
DO $$ DECLARE r jsonb; again jsonb; req uuid; details jsonb:='{"contact":"native@example.invalid","api_payment_id":"f9200000-0000-4000-8000-000000000301"}'; BEGIN
 r:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000404','4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',75.50,details);
 PERFORM pg_temp.native_assert(r->>'kind'='checkout_payment' AND r->>'product_name'='API native product' AND (r->>'amount_crs')::numeric=67.95 AND (r->>'cashback_crs')::numeric=1.36 AND (r->>'merchant_crs')::numeric=66.59,'API overrides immutable price and rounds benefits to cents');
 again:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000404','4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',75.50,details);
 PERFORM pg_temp.native_assert(again=r,'API replay preserves original receipt');
 PERFORM pg_temp.native_assert((SELECT status='completed' AND paid_by='f9200000-0000-4000-8000-000000000001' AND payment_id=(r->>'payment_id')::uuid FROM phonix_private.v2_api_payment_sessions WHERE id='f9200000-0000-4000-8000-000000000301'),'API receipt linked atomically');
 req:=gen_random_uuid(); again:=public.phonix_native_checkout_pay(req,'4000000000001016','12','99','731','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',75.50,details); PERFORM pg_temp.native_rejected(again,req);
END $$;
-- Keep decimal cents exact beyond JavaScript's safe-integer cents range.
DO $$ DECLARE r jsonb; before_card numeric; before_merchant numeric; BEGIN
 SELECT balance_crs INTO before_card FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000102';
 SELECT balance INTO before_merchant FROM phonix_private.v2_accounts WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
 UPDATE phonix_private.v2_cards SET product_id='fixture-native-plain',balance_crs=90071992547410.91 WHERE card_id='f9200000-0000-4000-8000-000000000102';
 UPDATE phonix_private.v2_checkouts SET price=90071992547409.91 WHERE id='f9200000-0000-4000-8000-000000000201';
 r:=public.phonix_native_checkout_pay('f9200000-0000-4000-8000-000000000405','4000000000001024','12','99','732','NATIVE FIXTURE PAYER','NATIVE-CHECKOUT',90071992547409.91,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(r->>'kind'='checkout_payment' AND r->>'amount_crs'='90071992547409.91' AND r->>'merchant_crs'='90071992547409.91','large amount receipt returns exact decimal strings');
 PERFORM pg_temp.native_assert((SELECT balance_crs=1 FROM phonix_private.v2_cards WHERE card_id='f9200000-0000-4000-8000-000000000102'),'large payment retains last exact cent');
 PERFORM pg_temp.native_assert((SELECT balance-before_merchant=90071992547409.91 FROM phonix_private.v2_accounts WHERE auth_user_id='f9200000-0000-4000-8000-000000000002'),'large merchant credit reconciles exactly');
 UPDATE phonix_private.v2_cards SET product_id='fixture-native-card',balance_crs=before_card WHERE card_id='f9200000-0000-4000-8000-000000000102';
 UPDATE phonix_private.v2_checkouts SET price=100 WHERE id='f9200000-0000-4000-8000-000000000201';
 UPDATE phonix_private.v2_accounts SET balance=before_merchant WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
END $$;
-- Public request ledgers and receipts must contain identifiers, never credentials.
DO $$ DECLARE text_dump text; r jsonb; BEGIN
 SELECT string_agg(payload::text||result::text,'') INTO text_dump FROM phonix_private.v2_native_checkout_requests;
 PERFORM pg_temp.native_assert(text_dump !~ '(4000000000001016|4000000000001024|4000000000001032|NATIVE FIXTURE PAYER|NATIVE FIXTURE OTHER|"cvv"|"card_number"|"p_security")','no card credentials in native idempotency records');
 SELECT string_agg(payload::text||result::text,'') INTO text_dump FROM phonix_private.v2_operations WHERE actor_id IN ('f9200000-0000-4000-8000-000000000001','f9200000-0000-4000-8000-000000000003');
 PERFORM pg_temp.native_assert(text_dump !~ '(4000000000001016|4000000000001024|4000000000001032|"cvv"|"card_number"|"p_security")','no card credentials in shared operation journal');
 r:=public.phonix_native_checkout_pay(gen_random_uuid(),'4111111111111111','12','99','123','EXTERNAL HOLDER','NATIVE-CHECKOUT',100,'{"contact":"native@example.invalid"}');
 PERFORM pg_temp.native_assert(r->>'kind'='authorization_failed' AND NOT r ? 'retry_safe_to_reset','unissued card is rejected without revealing existence');
 PERFORM pg_temp.native_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_native_checkout_auth WHERE card_id NOT IN ('f9200000-0000-4000-8000-000000000101','f9200000-0000-4000-8000-000000000102','f9200000-0000-4000-8000-000000000103')),'unknown cards do not allocate unbounded throttle rows');
END $$;
-- Check deferred references before the outer runner rolls its fixtures back.
SET CONSTRAINTS phonix_private.v2_native_checkout_auth_card_fk IMMEDIATE;
SET CONSTRAINTS phonix_private.v2_native_checkout_auth_card_fk DEFERRED;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true),
       set_config('phonix.operation_id','',true),set_config('phonix.operation_kind','',true),
       set_config('phonix.operation_description','',true),set_config('phonix.counterparty_id','',true),
       set_config('phonix.entry_type','',true);
