-- Isolated integration tests. Never apply this file to a hosted database.
CREATE TEMP TABLE msb_checks(label text PRIMARY KEY) ON COMMIT DROP;
CREATE TEMP TABLE msb_state(name text PRIMARY KEY,value jsonb) ON COMMIT DROP;
GRANT ALL ON msb_checks,msb_state TO authenticated,anon,service_role;
CREATE FUNCTION pg_temp.msb_assert(p_condition boolean,p_label text)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 IF p_condition IS NOT TRUE THEN RAISE EXCEPTION 'Assertion failed: %',p_label; END IF;
 INSERT INTO msb_checks VALUES(p_label);
END $$;
CREATE FUNCTION pg_temp.msb_error(p_sql text,p_fragment text,p_label text)
RETURNS void LANGUAGE plpgsql AS $$ BEGIN
 BEGIN EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF position(lower(p_fragment) IN lower(SQLERRM))=0 THEN
   RAISE EXCEPTION 'Unexpected failure for %: % (expected %)',p_label,SQLERRM,p_fragment;
  END IF;
  INSERT INTO msb_checks VALUES(p_label); RETURN;
 END;
 RAISE EXCEPTION 'Expected rejection: %',p_label;
END $$;

SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM msb_before_products b LEFT JOIN phonix_private.v2_card_products p USING(id)
 WHERE p.id IS NULL OR to_jsonb(p)-'allowed_regions'-'minimum_balance_crs'-'card_category' IS DISTINCT FROM b.data),'migration preserves every pre-existing product field');
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM msb_before_products b JOIN phonix_private.v2_card_products p USING(id)
 WHERE p.allowed_regions IS NOT NULL OR p.minimum_balance_crs<>0 OR p.card_category IS NOT NULL),'old products remain unrestricted without recategorization');
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM msb_before_cards b LEFT JOIN phonix_private.v2_cards c USING(card_id)
 WHERE c.card_id IS NULL OR to_jsonb(c) IS DISTINCT FROM b.data),'migration leaves issued cards and their money untouched');
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM msb_before_accounts b LEFT JOIN phonix_private.v2_accounts a USING(auth_user_id)
 WHERE a.auth_user_id IS NULL OR to_jsonb(a) IS DISTINCT FROM b.data),'migration leaves existing account data and money untouched');
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM msb_before_routines b JOIN pg_proc p USING(oid) WHERE p.prosrc IS DISTINCT FROM b.prosrc),'migration leaves issuance restoration admin save funding and checkout logic intact');
SELECT pg_temp.msb_assert((SELECT count(*)=4 AND bool_and(region='MLC' AND network='visa' AND is_active AND cashback_percent=5 AND discount_percent=2.5 AND allowed_regions=ARRAY['MLC','IQ','CC'])
 FROM phonix_private.v2_card_products WHERE id IN ('msb-credit','msb-debit','msb-business','msb-platinum')),'four MSB products retain agreed region network benefits and buyer rules');
SELECT pg_temp.msb_assert(NOT has_function_privilege('authenticated','phonix_private.v2_card_purchase_eligibility(uuid,text)','EXECUTE')
 AND NOT has_function_privilege('anon','phonix_private.v2_card_purchase_eligibility(uuid,text)','EXECUTE'),'private eligibility helper cannot expose another user account');
SELECT pg_temp.msb_assert(NOT has_function_privilege('authenticated','phonix_private.v2_issue_card(uuid,text,text,text,text)','EXECUTE')
 AND NOT has_function_privilege('anon','phonix_private.v2_issue_card(uuid,text,text,text,text)','EXECUTE'),'private issuance helper cannot bypass purchase rules');
INSERT INTO msb_state VALUES('before_auth_denials',jsonb_build_object(
 'cards',(SELECT count(*) FROM phonix_private.v2_cards),'operations',(SELECT count(*) FROM phonix_private.v2_operations),
 'fees',(SELECT count(*) FROM phonix_private.v2_treasury_operations),'journals',(SELECT count(*) FROM phonix_private.v2_account_journal),
 'tax_balance',(SELECT a.balance FROM phonix_private.v2_accounts a JOIN phonix_private.v2_tax_destination t ON t.owner_id=a.auth_user_id WHERE t.id=1)));

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',100)$sql$,'permission denied','anonymous purchase forbidden');
SELECT pg_temp.msb_error($sql$SELECT public.phonix_my_cards()$sql$,'permission denied','anonymous catalogue cannot reveal account data');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000013',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',100)$sql$,'suspended','suspended account purchase forbidden');
SELECT set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000001',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'wrong-password',100)$sql$,'password','purchase requires current server-verified password');
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',99.99)$sql$,'price changed','stale price rejected before charging');
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',NULL)$sql$,'price changed','missing reviewed price rejected');
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',-100)$sql$,'price changed','negative forged price cannot credit a buyer');
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password','NaN'::numeric)$sql$,'price changed','NaN forged price cannot bypass price review');
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password','Infinity'::numeric)$sql$,'price changed','infinite forged price cannot bypass price review');
SELECT pg_temp.msb_error($sql$UPDATE phonix_private.v2_card_products SET minimum_balance_crs=0 WHERE id='msb-business'$sql$,'permission denied','member cannot alter product restrictions');
SELECT pg_temp.msb_error($sql$INSERT INTO phonix_private.v2_cards(owner_id,product_id,type) VALUES(auth.uid(),'msb-platinum','debit_visa')$sql$,'permission denied','member cannot directly insert an MSB card');
RESET ROLE;
SELECT pg_temp.msb_assert((SELECT value FROM msb_state WHERE name='before_auth_denials')=jsonb_build_object(
 'cards',(SELECT count(*) FROM phonix_private.v2_cards),'operations',(SELECT count(*) FROM phonix_private.v2_operations),
 'fees',(SELECT count(*) FROM phonix_private.v2_treasury_operations),'journals',(SELECT count(*) FROM phonix_private.v2_account_journal),
 'tax_balance',(SELECT a.balance FROM phonix_private.v2_accounts a JOIN phonix_private.v2_tax_destination t ON t.owner_id=a.auth_user_id WHERE t.id=1)),
 'authentication and forged-price rejections leave cards receipts journals and tax balance unchanged');
SET LOCAL ROLE authenticated;

-- Each allowed buyer region can acquire each category; checking accounts qualify.
DO $$DECLARE n int; spec record; r jsonb; snap jsonb; req uuid; BEGIN
 FOR n IN 1..3 LOOP
  PERFORM set_config('request.jwt.claim.sub',('ca660000-0000-4000-8000-'||lpad(n::text,12,'0')),true);
  snap:=public.phonix_my_cards();
  PERFORM pg_temp.msb_assert(snap->>'account_region'=CASE n WHEN 1 THEN 'MLC' WHEN 2 THEN 'IQ' ELSE 'CC' END,'catalogue reports buyer region '||n);
  FOR spec IN SELECT * FROM (VALUES('msb-credit',100),('msb-debit',100),('msb-business',5000),('msb-platinum',12500)) t(id,price) LOOP
   PERFORM pg_temp.msb_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'catalog') p WHERE p->>'id'=spec.id AND (p->>'purchase_eligible')::boolean),'eligible catalogue: buyer '||n||' '||spec.id);
   req:=gen_random_uuid(); r:=public.phonix_card_purchase(req,spec.id,NULL,'MSB-fixture-password',spec.price);
   PERFORM pg_temp.msb_assert((r->>'amount_crs')::numeric=spec.price,'exact agreed purchase price: buyer '||n||' '||spec.id);
   PERFORM pg_temp.msb_assert(r=public.phonix_card_purchase(req,spec.id,NULL,'MSB-fixture-password',spec.price),'receipt replay: buyer '||n||' '||spec.id);
   INSERT INTO msb_state VALUES('purchase_'||n||'_'||spec.id,r);
  END LOOP;
 END LOOP;
END $$;
RESET ROLE;
SELECT pg_temp.msb_assert((SELECT count(*)=12 AND bool_and(balance_crs=0 AND
 type=CASE WHEN product_id='msb-credit' THEN 'credit_visa' ELSE 'debit_visa' END)
 FROM phonix_private.v2_cards WHERE owner_id IN ('ca660000-0000-4000-8000-000000000001','ca660000-0000-4000-8000-000000000002','ca660000-0000-4000-8000-000000000003')),'MSB categories issue correct types with zero initial card funds');
SELECT pg_temp.msb_assert((SELECT count(*)=3 AND bool_and(balance=2000000000-17700)
 FROM phonix_private.v2_accounts WHERE auth_user_id IN ('ca660000-0000-4000-8000-000000000001','ca660000-0000-4000-8000-000000000002','ca660000-0000-4000-8000-000000000003')),'all purchases debit only 17700 CRS each and never the qualifying balance');
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM msb_state s WHERE name LIKE 'purchase_%' AND (
 (SELECT count(*) FROM phonix_private.v2_operations o WHERE o.request_id=(s.value->>'request_id')::uuid)<>1 OR
 (SELECT count(*) FROM phonix_private.v2_treasury_operations t WHERE t.request_id=(s.value->>'request_id')::uuid)<>1 OR
 (SELECT count(*) FROM phonix_private.v2_account_journal j WHERE j.request_id=(s.value->>'request_id')::uuid)<>2 OR
 (SELECT sum(delta_crs) FROM phonix_private.v2_account_journal j WHERE j.request_id=(s.value->>'request_id')::uuid)<>0)),
 'every MSB purchase has one operation one fee ledger and balanced debit/tax journals');

-- All other current regions are rejected, while all four cards stay readable.
INSERT INTO msb_state VALUES('before_region_denials',jsonb_build_object(
 'cards',(SELECT count(*) FROM phonix_private.v2_cards),'operations',(SELECT count(*) FROM phonix_private.v2_operations),
 'fees',(SELECT count(*) FROM phonix_private.v2_treasury_operations),'journals',(SELECT count(*) FROM phonix_private.v2_account_journal),
 'tax_balance',(SELECT a.balance FROM phonix_private.v2_accounts a JOIN phonix_private.v2_tax_destination t ON t.owner_id=a.auth_user_id WHERE t.id=1)));
SET LOCAL ROLE authenticated;
DO $$DECLARE n int; product text; snap jsonb; BEGIN
 FOR n IN 4..9 LOOP
  PERFORM set_config('request.jwt.claim.sub',('ca660000-0000-4000-8000-'||lpad(n::text,12,'0')),true);
  snap:=public.phonix_my_cards();
  FOREACH product IN ARRAY ARRAY['msb-credit','msb-debit','msb-business','msb-platinum'] LOOP
   PERFORM pg_temp.msb_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'catalog') p WHERE p->>'id'=product
    AND p->>'eligibility_code'='region' AND NOT (p->>'purchase_eligible')::boolean AND p->'allowed_regions'='["MLC","IQ","CC"]'::jsonb),
    'locked readable catalogue: buyer '||n||' '||product);
   PERFORM pg_temp.msb_error(format('SELECT public.phonix_card_purchase(gen_random_uuid(),%L,NULL,%L,%s)',product,'MSB-fixture-password',
    CASE product WHEN 'msb-business' THEN 5000 WHEN 'msb-platinum' THEN 12500 ELSE 100 END),'accounts in MLC, IQ, CC only','region purchase denial: buyer '||n||' '||product);
  END LOOP;
 END LOOP;
END $$;
RESET ROLE;
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_cards WHERE owner_id BETWEEN 'ca660000-0000-4000-8000-000000000004' AND 'ca660000-0000-4000-8000-000000000009'),'rejected regions create no cards');
SELECT pg_temp.msb_assert(NOT EXISTS(SELECT 1 FROM phonix_private.v2_operations WHERE actor_id BETWEEN 'ca660000-0000-4000-8000-000000000004' AND 'ca660000-0000-4000-8000-000000000009'),'rejected regions create no successful receipts');
SELECT pg_temp.msb_assert((SELECT value FROM msb_state WHERE name='before_region_denials')=jsonb_build_object(
 'cards',(SELECT count(*) FROM phonix_private.v2_cards),'operations',(SELECT count(*) FROM phonix_private.v2_operations),
 'fees',(SELECT count(*) FROM phonix_private.v2_treasury_operations),'journals',(SELECT count(*) FROM phonix_private.v2_account_journal),
 'tax_balance',(SELECT a.balance FROM phonix_private.v2_accounts a JOIN phonix_private.v2_tax_destination t ON t.owner_id=a.auth_user_id WHERE t.id=1)),
 'all region rejections roll back cards receipts journals and tax balance');
SELECT pg_temp.msb_assert((SELECT count(*)=6 AND bool_and(balance=2000000000) FROM phonix_private.v2_accounts
 WHERE auth_user_id BETWEEN 'ca660000-0000-4000-8000-000000000004' AND 'ca660000-0000-4000-8000-000000000009'),
 'all ineligible region account balances remain untouched');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000010',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-business',NULL,'MSB-fixture-password',5000)$sql$,'at least 5000000.00','business rejects one cent below five million');
SELECT pg_temp.msb_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_my_cards()->'catalog') p WHERE p->>'id'='msb-business' AND p->>'minimum_balance_crs'='5000000.00' AND p->>'eligibility_code'='minimum_balance'),'business minimum returned exactly in catalogue');
SELECT set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000011',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-platinum',NULL,'MSB-fixture-password',12500)$sql$,'at least 1000000000.00','platinum rejects one cent below one billion');
SELECT set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000012',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',100)$sql$,'Insufficient CRS','debit price remains an independent balance gate');
RESET ROLE;
UPDATE phonix_private.v2_accounts SET balance=CASE WHEN username='MSBFixture10' THEN 5000000 WHEN username='MSBFixture11' THEN 1000000000 ELSE 100 END
 WHERE username IN ('MSBFixture10','MSBFixture11','MSBFixture12');
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb; req uuid; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000010',true);
 req:=gen_random_uuid(); r:=public.phonix_card_purchase(req,'msb-business',NULL,'MSB-fixture-password',5000);
 PERFORM pg_temp.msb_assert((r->>'balance_crs')::numeric=4995000 AND (r->>'amount_crs')::numeric=5000,'business accepts exactly five million before fee deduction');
 PERFORM pg_temp.msb_assert(r=public.phonix_card_purchase(req,'msb-business',NULL,'MSB-fixture-password',5000),'completed business retry succeeds below minimum without extra charge');
 PERFORM pg_temp.msb_error(format('SELECT public.phonix_card_purchase(%L,%L,%L,%L,5000)',req,'msb-business','Altered','MSB-fixture-password'),'different operation','replayed request cannot change purchase payload');
 INSERT INTO msb_state VALUES('boundary_business',r);
 PERFORM set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000011',true);
 r:=public.phonix_card_purchase(gen_random_uuid(),'msb-platinum',NULL,'MSB-fixture-password',12500);
 PERFORM pg_temp.msb_assert((r->>'balance_crs')::numeric=999987500,'platinum accepts exactly one billion before fee deduction');
 INSERT INTO msb_state VALUES('boundary_platinum',r);
 PERFORM set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000012',true);
 r:=public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',100);
 PERFORM pg_temp.msb_assert((r->>'balance_crs')::numeric=0,'ordinary debit accepts exactly the one hundred CRS price');
END $$;
RESET ROLE;

-- Eligibility is not an ongoing freeze. Existing atomic checkout applies benefits.
UPDATE phonix_private.v2_checkouts SET is_active=true,deleted_at=NULL,price=100 WHERE checkout_code='NATIVE-CHECKOUT';
UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id='f9200000-0000-4000-8000-000000000002';
UPDATE phonix_private.v2_cards SET expiry_month='12',expiry_year='99'
 WHERE card_id=(SELECT (value->>'card_id')::uuid FROM msb_state WHERE name='boundary_business');
SET LOCAL ROLE authenticated;
DO $$DECLARE card uuid; r jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000010',true);
 SELECT (value->>'card_id')::uuid INTO card FROM msb_state WHERE name='boundary_business';
 r:=public.phonix_card_funds(gen_random_uuid(),card,'deposit',100);
 PERFORM pg_temp.msb_assert((r->>'card_crs')::numeric=100,'owned business card can be funded below purchase minimum');
 r:=public.phonix_checkout_pay(gen_random_uuid(),'NATIVE-CHECKOUT',card,100,'{}');
 PERFORM pg_temp.msb_assert((r->>'amount_crs')::numeric=97.50 AND (r->>'cashback_crs')::numeric=4.88 AND
  (r->>'discount_crs')::numeric=2.50 AND (r->>'merchant_crs')::numeric=92.62,'owned MSB card spends below minimum with exact original benefits');
 PERFORM pg_temp.msb_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_my_cards()->'cards') c
  WHERE c->>'id'=card::text AND c->>'card_category'='business' AND c->>'issuer_region'='MLC' AND (c->>'balance_crs')::numeric=7.38),
  'owned card exposes business label issuer and reconciled funds');
END $$;
RESET ROLE;

-- Old products and generic issuance cannot be confused with restricted products.
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000004',true);
 r:=public.phonix_card_purchase(gen_random_uuid(),'mlc',NULL,'MSB-fixture-password',10);
 PERFORM pg_temp.msb_assert((r->>'amount_crs')::numeric=10,'original MLC product remains purchasable by an existing outside region');
 r:=public.phonix_card_issue(gen_random_uuid(),'credit_visa','MSB Platinum','from-primary','MSB-fixture-password');
 INSERT INTO msb_state VALUES('generic_card',r);
 PERFORM pg_temp.msb_error($sql$SELECT public.phonix_legacy_card_claim(gen_random_uuid(),gen_random_uuid(),'MSB-fixture-password')$sql$,'No approved original card','legacy restoration cannot invent an MSB original card');
 PERFORM set_config('request.jwt.claim.sub','ca110000-0000-4000-8000-000000000001',true);
 PERFORM public.phonix_admin_product_save(gen_random_uuid(),'msb-business','{"price_crs":"5001","cashback_percent":"6","benefits":"Synthetic edit"}','Release-fixture-password');
 PERFORM pg_temp.msb_assert(EXISTS(SELECT 1 FROM jsonb_array_elements(public.phonix_admin_snapshot()->'card_products') p
  WHERE p->>'id'='msb-business' AND (p->>'minimum_balance_crs')::numeric=5000000 AND p->'allowed_regions'='["MLC","IQ","CC"]'::jsonb
  AND p->>'card_category'='business' AND (p->>'price_crs')::numeric=5001),'admin snapshot and ordinary product edit preserve all eligibility metadata');
 PERFORM public.phonix_admin_product_save(gen_random_uuid(),'msb-business','{"price_crs":"5000","cashback_percent":"5","benefits":"5% cashback and 2.5% payment discount."}','Release-fixture-password');
END $$;
RESET ROLE;
SELECT pg_temp.msb_assert((SELECT product_id IS NULL FROM phonix_private.v2_cards WHERE card_id=(SELECT (value->>'card_id')::uuid FROM msb_state WHERE name='generic_card')),'generic card nickname cannot attach MSB product or benefits');

-- Pausing either issuer or buyer service still blocks new purchases.
UPDATE phonix_private.v2_regions SET credit_debit_enabled=false WHERE code='MLC';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','ca660000-0000-4000-8000-000000000002',true);
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',100)$sql$,'paused','issuer service pause blocks MSB purchase');
RESET ROLE;
UPDATE phonix_private.v2_regions SET credit_debit_enabled=true WHERE code='MLC';
UPDATE phonix_private.v2_card_products SET is_active=false WHERE id='msb-debit';
SET LOCAL ROLE authenticated;
SELECT pg_temp.msb_error($sql$SELECT public.phonix_card_purchase(gen_random_uuid(),'msb-debit',NULL,'MSB-fixture-password',100)$sql$,'unavailable','inactive MSB product cannot be purchased');
RESET ROLE;
UPDATE phonix_private.v2_card_products SET is_active=true WHERE id='msb-debit';
