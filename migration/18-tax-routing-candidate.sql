-- Preconditions: the existing live function bodies were checked against these hashes on 2026-12-16.
DO $$ BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.phonix_transfer_confirm(uuid,uuid)'::regprocedure) IS DISTINCT FROM '715128196b8ec0ca568f90d2ad0da87a'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.phonix_bill_pay(uuid,text,text,numeric,uuid)'::regprocedure) IS DISTINCT FROM '2b812580441652af8e7267d1d5b56ce8'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.phonix_card_purchase(uuid,text,text,text,numeric)'::regprocedure) IS DISTINCT FROM 'cb2c52b06a914c58e442a1e538509d43' THEN RAISE EXCEPTION 'Existing settlement changed; review before replacing'; END IF;
END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_tax_destination WHERE id=1) THEN RAISE EXCEPTION 'First configure verified tax account in setup step'; END IF; END $$;
CREATE OR REPLACE FUNCTION public.phonix_transfer_confirm(p_request uuid,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tax_owner uuid; actor uuid:=phonix_private.v2_require_member(); q phonix_private.v2_transfer_quotes; terms jsonb; prior jsonb; balance numeric;
 debit numeric; credit numeric; fees numeric; payload jsonb:=jsonb_build_object('quote',p_quote);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'transfer',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 SELECT * INTO q FROM phonix_private.v2_transfer_quotes WHERE id=p_quote AND sender_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote not found'; END IF;
 tax_owner:=phonix_private.v2_tax_owner();
 IF tax_owner=actor THEN RAISE EXCEPTION 'Tax account cannot originate fee-bearing operations'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,q.recipient_id,tax_owner) ORDER BY auth_user_id FOR UPDATE;
 IF phonix_private.v2_tax_owner() IS DISTINCT FROM tax_owner THEN RAISE EXCEPTION 'Tax destination changed'; END IF;
 SELECT * INTO q FROM phonix_private.v2_transfer_quotes WHERE id=p_quote AND sender_id=actor FOR UPDATE;
 IF q.completed_request IS NOT NULL THEN RAISE EXCEPTION 'This quote has already been paid'; END IF;
 IF q.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Quote expired. Review a fresh quote'; END IF;
 terms:=phonix_private.v2_transfer_terms(actor,q.recipient_id,q.amount_crs);
 IF terms IS DISTINCT FROM q.terms THEN RAISE EXCEPTION 'Transfer terms changed. Review a fresh quote'; END IF;
 debit:=(terms->>'total_crs')::numeric; credit:=(terms->>'net_crs')::numeric; fees:=debit-credit;
 SELECT a.balance INTO balance FROM phonix_private.v2_accounts a WHERE a.auth_user_id=actor;
 IF balance<debit THEN RAISE EXCEPTION 'Insufficient CRS including transfer fees'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'transfer','Sent to @'||(terms->>'recipient'),q.recipient_id,'sent');
 UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance-debit WHERE auth_user_id=actor;
 PERFORM phonix_private.v2_record_event(p_request,'transfer','Received from @'||(SELECT username FROM phonix_private.v2_accounts WHERE auth_user_id=actor),actor,'received');
 UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance+credit WHERE auth_user_id=q.recipient_id;
 IF fees>0 THEN
  PERFORM phonix_private.v2_record_event(p_request,'tax_received','PhonixPay taxes and fees',actor,'received');
  UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance+fees WHERE auth_user_id=tax_owner;
 END IF;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES(actor,q.recipient_id,p_request,'transfer_fees',fees,'Transfer fees and regional tariff');
 UPDATE phonix_private.v2_transfer_quotes SET completed_request=p_request WHERE id=p_quote;
 RETURN phonix_private.v2_operation_finish(p_request,'transfer',payload,terms||jsonb_build_object('balance_crs',(balance-debit)::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_card_purchase(p_request uuid,p_product text,p_nickname text,p_password text,p_expected_price numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tax_owner uuid; actor uuid:=phonix_private.v2_require_member(); a phonix_private.v2_accounts; product phonix_private.v2_card_products; cid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('product',p_product,'nickname',p_nickname,'expected_price',p_expected_price);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'card_purchase',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 tax_owner:=phonix_private.v2_tax_owner();
 IF tax_owner=actor THEN RAISE EXCEPTION 'Tax account cannot originate fee-bearing operations'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN(actor,tax_owner) ORDER BY auth_user_id FOR UPDATE;
 IF phonix_private.v2_tax_owner() IS DISTINCT FROM tax_owner THEN RAISE EXCEPTION 'Tax destination changed'; END IF;
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 SELECT * INTO product FROM phonix_private.v2_card_products WHERE id=p_product AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card product unavailable'; END IF;
 PERFORM phonix_private.v2_require_region_feature(actor,'cards',product.id);
 IF p_expected_price IS DISTINCT FROM product.price_crs THEN RAISE EXCEPTION 'Card price changed. Review the current price before buying'; END IF;
 IF a.balance<product.price_crs THEN RAISE EXCEPTION 'Insufficient CRS to purchase this card'; END IF;
 cid:=phonix_private.v2_issue_card(actor,'debit_'||product.network,coalesce(nullif(btrim(p_nickname),''),product.name),'from-primary to-primary-glow',product.id);
 PERFORM phonix_private.v2_record_event(p_request,'card_purchase','Purchased '||product.name,NULL,'sent');
 UPDATE phonix_private.v2_accounts SET balance=balance-product.price_crs WHERE auth_user_id=actor;
 IF product.price_crs>0 THEN
  PERFORM phonix_private.v2_record_event(p_request,'tax_received','PhonixPay taxes and fees',actor,'received');
  UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance+product.price_crs WHERE auth_user_id=tax_owner;
 END IF;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,request_id,kind,amount_crs,reason) VALUES(actor,p_request,'card_purchase',product.price_crs,product.name);
 RETURN phonix_private.v2_operation_finish(p_request,'card_purchase',payload,jsonb_build_object('card_id',cid,'amount_crs',product.price_crs::text,'balance_crs',(a.balance-product.price_crs)::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_bill_pay(p_request uuid,p_category text,p_reference text,p_amount numeric,p_card uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tax_owner uuid; actor uuid:=phonix_private.v2_require_member(); account phonix_private.v2_accounts; card phonix_private.v2_cards; bid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('category',p_category,'reference',p_reference,'amount',p_amount,'card',p_card);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'bill_payment',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_category IS NULL OR p_category NOT IN ('electricity','gas','water','internet','phone','cable','vehicle','property','municipal') THEN RAISE EXCEPTION 'Choose a bill category'; END IF;
 IF p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Enter a bill reference (up to 160 characters)'; END IF;
 tax_owner:=phonix_private.v2_tax_owner();
 IF tax_owner=actor THEN RAISE EXCEPTION 'Tax account cannot originate fee-bearing operations'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN(actor,tax_owner) ORDER BY auth_user_id FOR UPDATE;
 IF phonix_private.v2_tax_owner() IS DISTINCT FROM tax_owner THEN RAISE EXCEPTION 'Tax destination changed'; END IF;
 SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 PERFORM phonix_private.v2_record_event(p_request,'bill_payment',initcap(p_category)||' bill — '||btrim(p_reference),NULL,'sent');
 IF p_card IS NULL THEN
  IF account.balance<p_amount THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
  UPDATE phonix_private.v2_accounts SET balance=balance-p_amount WHERE auth_user_id=actor;
 ELSE
  SELECT * INTO card FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=actor AND active AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
  PERFORM phonix_private.v2_require_region_feature(actor,'cards',card.product_id);
  IF to_date('20'||card.expiry_year||card.expiry_month,'YYYYMM')+interval '1 month'<=now() THEN RAISE EXCEPTION 'Card expired'; END IF;
  IF card.balance_crs<p_amount THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
  UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-p_amount,spent_crs=spent_crs+p_amount,payments_count=payments_count+1,last_spent_at=now() WHERE card_id=p_card;
 END IF;
 IF p_amount>0 THEN
  PERFORM phonix_private.v2_record_event(p_request,'tax_received','PhonixPay taxes and fees',actor,'received');
  UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance+p_amount WHERE auth_user_id=tax_owner;
 END IF;
 INSERT INTO phonix_private.v2_bills(owner_id,request_id,category,reference,amount_crs,card_id,region) VALUES(actor,p_request,p_category,btrim(p_reference),p_amount,p_card,account.region) RETURNING id INTO bid;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,request_id,kind,amount_crs,reason) VALUES(actor,p_request,'bill_payment',p_amount,p_category||': '||btrim(p_reference));
 RETURN phonix_private.v2_operation_finish(p_request,'bill_payment',payload,jsonb_build_object('payment_id',bid,'amount_crs',p_amount::text,'reference',btrim(p_reference),'category',p_category,'region',account.region,'status','completed'));
END $$;
