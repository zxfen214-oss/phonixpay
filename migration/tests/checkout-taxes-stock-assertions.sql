-- Runs only in isolated runner after synthetic tax destination has been bound.
INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits) VALUES('fixture-new-checkout','RCC','Fixture card',5,'visa',2,10,'Fixture');
INSERT INTO phonix_private.v2_cards(card_id,owner_id,balance_crs,active,product_id,type,nickname,card_number,cvv,expiry_month,expiry_year,cardholder_name) VALUES('f9100000-0000-4000-8000-000000000101','f9100000-0000-4000-8000-000000000001',500,true,'fixture-new-checkout','debit_visa','Fixture card','4000000000000069','123','12','99','FIXTUREPAYER');
INSERT INTO phonix_private.v2_stock_catalog(stock_id,ticker,company_name,price_crs,active) VALUES('f9100000-0000-4000-8000-000000000201','FXT','Fixture company',10,true);
CREATE TEMP TABLE new_release_state(name text PRIMARY KEY,value jsonb) ON COMMIT DROP;
GRANT ALL ON new_release_state TO anon,authenticated,service_role;
SET LOCAL ROLE authenticated;
DO $$DECLARE r jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','f9100000-0000-4000-8000-000000000002',true);
 r:=public.phonix_checkout_save(gen_random_uuid(),NULL,'{"product_name":"Fixture product","store_name":"Fixture store","price":"100.00","category":"Digital Products","payment_methods":{"wallet":{"enabled":true},"cards":{"enabled":true}}}');
 INSERT INTO new_release_state VALUES('checkout',r->'checkout');
END $$;
DO $$DECLARE q jsonb; r jsonb; req uuid:=gen_random_uuid(); BEGIN
 PERFORM set_config('request.jwt.claim.sub','f9100000-0000-4000-8000-000000000001',true);
 q:=public.phonix_transfer_quote('FixtureMerchant',100);
 r:=public.phonix_transfer_confirm(req,(q->>'quote_id')::uuid);
 IF r IS DISTINCT FROM public.phonix_transfer_confirm(req,(q->>'quote_id')::uuid) THEN RAISE EXCEPTION 'Transfer replay mismatch'; END IF;
 INSERT INTO new_release_state VALUES('transfer',q);
 req:=gen_random_uuid(); r:=public.phonix_bill_pay(req,'electricity','FIXTURE',12.34,NULL);
 IF r IS DISTINCT FROM public.phonix_bill_pay(req,'electricity','FIXTURE',12.34,NULL) THEN RAISE EXCEPTION 'Bill replay mismatch'; END IF;
 req:=gen_random_uuid(); r:=public.phonix_card_purchase(req,'fixture-new-checkout','Fixture purchase','Fixture-password-2026',5);
 IF r IS DISTINCT FROM public.phonix_card_purchase(req,'fixture-new-checkout','Fixture purchase','Fixture-password-2026',5) THEN RAISE EXCEPTION 'Card purchase replay mismatch'; END IF;
 r:=public.phonix_guest_card_issue('f9100000-0000-4000-8000-000000000101','Fixture-password-2026',100);
 INSERT INTO new_release_state VALUES('guest',r);
 req:=gen_random_uuid(); r:=public.phonix_stock_trade(req,'f9100000-0000-4000-8000-000000000201','buy',5,10);
 IF r IS DISTINCT FROM public.phonix_stock_trade(req,'f9100000-0000-4000-8000-000000000201','buy',5,10) THEN RAISE EXCEPTION 'Stock replay mismatch'; END IF;
 PERFORM public.phonix_stock_trade(gen_random_uuid(),'f9100000-0000-4000-8000-000000000201','sell',2,10);
END $$;
RESET ROLE;
DO $$DECLARE q jsonb; BEGIN
 SELECT value INTO q FROM new_release_state WHERE name='transfer';
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE username='PhonixPayTaxes') IS DISTINCT FROM ((q->>'total_crs')::numeric-(q->>'net_crs')::numeric+12.34+5) THEN RAISE EXCEPTION 'Tax destination reconciliation failed'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_stock_notifications)<>2 THEN RAISE EXCEPTION 'Stock notification replay or omission'; END IF;
 IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_stock_notifications WHERE side='buy' AND shares=5 AND total_crs=50) OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_stock_notifications WHERE side='sell' AND shares=2 AND total_crs=20) THEN RAISE EXCEPTION 'Incorrect notification payload'; END IF;
 IF has_function_privilege('anon','public.phonix_guest_card_issue(uuid,text,numeric)','EXECUTE') OR has_function_privilege('authenticated','public.phonix_stock_notifications_claim()','EXECUTE') THEN RAISE EXCEPTION 'Unsafe API grants'; END IF;
END $$;
SET LOCAL ROLE anon;
DO $$DECLARE g jsonb; c jsonb; r jsonb; BEGIN
 PERFORM set_config('request.jwt.claim.sub','',true);
 SELECT value INTO g FROM new_release_state WHERE name='guest'; SELECT value INTO c FROM new_release_state WHERE name='checkout';
 r:=public.phonix_guest_checkout_pay(g->>'number','12','99','000','FIXTUREPAYER',c->>'checkout_code',100,'{}');
 IF r->>'kind' IS DISTINCT FROM 'authorization_failed' THEN RAISE EXCEPTION 'Invalid security code accepted'; END IF;
 r:=public.phonix_guest_checkout_pay(g->>'number','12','99','123','FIXTUREPAYER',c->>'checkout_code',100,'{}');
 IF r->>'kind' IS DISTINCT FROM 'checkout_payment' OR (r->>'merchant_crs')::numeric<>88.20 THEN RAISE EXCEPTION 'Guest settlement incorrect'; END IF;
 IF r IS DISTINCT FROM public.phonix_guest_checkout_pay(g->>'number','12','99','123','FIXTUREPAYER',c->>'checkout_code',100,'{}') THEN RAISE EXCEPTION 'Guest replay mismatch'; END IF;
 BEGIN
  PERFORM public.phonix_guest_checkout_pay(g->>'number','12','99','123','FIXTUREPAYER',c->>'checkout_code',100,'{"contact":"different"}');
  RAISE EXCEPTION 'Guest replay accepted altered payload';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM='Guest replay accepted altered payload' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
DO $$DECLARE q jsonb; BEGIN
 SELECT value INTO q FROM new_release_state WHERE name='transfer';
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE username='FixtureMerchant') IS DISTINCT FROM ((q->>'net_crs')::numeric+88.20) OR (SELECT balance_crs FROM phonix_private.v2_cards WHERE card_id='f9100000-0000-4000-8000-000000000101')<>411.80 THEN RAISE EXCEPTION 'Guest balances failed to reconcile'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_checkout_payments WHERE payer_id='f9100000-0000-4000-8000-000000000001')<>1 THEN RAISE EXCEPTION 'Guest duplicate charge'; END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$DECLARE j jsonb; first_job jsonb; BEGIN
 j:=public.phonix_stock_notifications_claim();
 IF jsonb_array_length(j)<>2 OR jsonb_array_length(public.phonix_stock_notifications_claim())<>0 THEN RAISE EXCEPTION 'Outbox lease failed'; END IF;
 first_job:=j->0;
 IF NOT public.phonix_stock_notifications_ack((first_job->>'id')::uuid,(first_job->>'lease')::uuid,true) THEN RAISE EXCEPTION 'Outbox acknowledgment failed'; END IF;
END $$;
RESET ROLE;
