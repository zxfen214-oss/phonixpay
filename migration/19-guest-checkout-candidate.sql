-- Check that the authenticated checkout routines are the reviewed versions.
DO $$ BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='phonix_private.v2_charge_card(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure) IS DISTINCT FROM '0884969f9657f2d4d65871e091166ea5'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='phonix_private.v2_checkout_pay(uuid,text,uuid,numeric,jsonb)'::regprocedure) IS DISTINCT FROM '1e8caedb13f12d2fb590137c493fe714' THEN RAISE EXCEPTION 'Existing checkout changed; review before deploying guest checkout'; END IF;
END $$;
-- Candidate: internal CRS guest checkout; no real payment-card credentials accepted.
CREATE TABLE IF NOT EXISTS phonix_private.v2_guest_cards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash bytea NOT NULL UNIQUE,
 card_id uuid NOT NULL REFERENCES phonix_private.v2_cards(card_id), owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 max_crs numeric(24,2) NOT NULL CHECK(max_crs>0), failed_attempts integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes', created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phonix_private.v2_guest_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_guest_cards FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.phonix_guest_card_issue(p_card uuid,p_password text,p_max numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); token text; c phonix_private.v2_cards; exp timestamptz;
BEGIN
 PERFORM phonix_private.v2_verify_password(p_password);
 PERFORM phonix_private.v2_check_amount(p_max);
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO c FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=actor AND active AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR c.balance_crs<p_max THEN RAISE EXCEPTION 'Card unavailable or insufficient funds'; END IF;
 PERFORM phonix_private.v2_require_region_feature(actor,'cards',c.product_id);
 IF to_date('20'||c.expiry_year||c.expiry_month,'YYYYMM')+interval '1 month'<=now() THEN RAISE EXCEPTION 'Card expired'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_guest_cards WHERE owner_id=actor AND created_at>now()-interval '15 minutes')>=10 THEN RAISE EXCEPTION 'Too many temporary cards; try again later'; END IF;
 token:='PP-'||upper(encode(extensions.gen_random_bytes(16),'hex'));
 INSERT INTO phonix_private.v2_guest_cards(token_hash,card_id,owner_id,max_crs) VALUES(extensions.digest(token,'sha256'),p_card,actor,p_max) RETURNING expires_at INTO exp;
 RETURN jsonb_build_object('number',token,'expires_at',exp,'expiry_month',c.expiry_month,'expiry_year',c.expiry_year,'cardholder_name',c.cardholder_name);
END $$;
REVOKE ALL ON FUNCTION public.phonix_guest_card_issue(uuid,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_guest_card_issue(uuid,text,numeric) TO authenticated;

CREATE OR REPLACE FUNCTION phonix_private.v2_charge_guest_card(p_owner uuid,p_card uuid,p_amount numeric,p_merchant uuid,p_request uuid,p_description text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE card phonix_private.v2_cards; product phonix_private.v2_card_products; discounted numeric(24,2); cashback numeric(24,2); credit numeric(24,2); discount numeric(8,4):=0; rate numeric(8,4):=0;
BEGIN
 IF NOT phonix_private.v2_account_available(p_owner) OR p_owner=p_merchant THEN RAISE EXCEPTION 'Invalid card payer'; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (p_owner,p_merchant) ORDER BY auth_user_id FOR UPDATE;
 IF NOT phonix_private.v2_account_available(p_merchant) THEN RAISE EXCEPTION 'Merchant unavailable'; END IF;
 SELECT * INTO card FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=p_owner AND active AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
 PERFORM phonix_private.v2_require_region_feature(p_owner,'cards',card.product_id);
 PERFORM phonix_private.v2_require_region_feature(p_merchant,'cards');
 IF to_date('20'||card.expiry_year||card.expiry_month,'YYYYMM')+interval '1 month' <= now() THEN RAISE EXCEPTION 'Card expired'; END IF;
 SELECT * INTO product FROM phonix_private.v2_card_products WHERE id=card.product_id FOR SHARE;
 IF FOUND THEN discount:=product.discount_percent; rate:=product.cashback_percent; END IF;
 discounted:=round(p_amount*(1-discount/100),2); cashback:=round(discounted*rate/100,2); credit:=discounted-cashback;
 IF discounted<=0 OR credit<=0 THEN RAISE EXCEPTION 'Payment is too small after benefits'; END IF;
 IF card.balance_crs<discounted THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'checkout_payment',p_description,p_merchant,'sent');
 UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-discounted+cashback,spent_crs=spent_crs+discounted,
 cashback_crs=cashback_crs+cashback,discounted_crs=discounted_crs+(p_amount-discounted),payments_count=payments_count+1,last_spent_at=now() WHERE card_id=p_card;
 PERFORM phonix_private.v2_record_event(p_request,'checkout_sale',p_description,p_owner,'sale');
 UPDATE phonix_private.v2_accounts SET balance=balance+credit WHERE auth_user_id=p_merchant;
 RETURN jsonb_build_object('amount_crs',discounted::text,'cashback_crs',cashback::text,'discount_crs',(p_amount-discounted)::text,
 'merchant_crs',credit::text,'card_balance_crs',(card.balance_crs-discounted+cashback)::text);
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_charge_guest_card(uuid,uuid,numeric,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

create or replace function public.phonix_guest_checkout_pay(p_number text,p_month text,p_year text,p_security text,p_holder text,p_code text,p_expected_price numeric,p_details jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; p_request uuid; p_card uuid; t phonix_private.v2_guest_cards; native phonix_private.v2_cards; old_operation phonix_private.v2_operations; payload jsonb; prior jsonb; c phonix_private.v2_checkouts;
 a phonix_private.v2_accounts; api_session phonix_private.v2_api_payment_sessions; result jsonb; charge jsonb; payment uuid; settled numeric; paid numeric; discount numeric:=0; cashback numeric:=0; details jsonb; source text;
begin
 -- Reject conventional bank-card numbers before lookup. All inputs are native-only.
 if auth.uid() is not null or p_number is null or p_number !~ '^PP-[A-F0-9]{32}$' or p_month is null or p_month !~ '^(0[1-9]|1[0-2])$' or p_year is null or p_year !~ '^[0-9]{2}$' or p_security is null or p_security !~ '^[0-9]{3}$' or p_holder is null or length(p_holder)>100 then raise exception 'Payment could not be authorized'; end if;
 select * into t from phonix_private.v2_guest_cards where token_hash=extensions.digest(p_number,'sha256') for update;
 if not found or t.expires_at<=now() or t.failed_attempts>=5 or not phonix_private.v2_account_available(t.owner_id) then raise exception 'Payment could not be authorized'; end if;
 actor:=t.owner_id; p_card:=t.card_id; p_request:=t.id;
 select * into native from phonix_private.v2_cards where card_id=p_card and owner_id=actor and active and deleted_at is null;
 if not found or native.cvv is distinct from p_security or native.expiry_month is distinct from p_month or native.expiry_year is distinct from p_year or upper(btrim(native.cardholder_name)) is distinct from upper(btrim(p_holder)) then update phonix_private.v2_guest_cards set failed_attempts=failed_attempts+1 where id=t.id; return jsonb_build_object('kind','authorization_failed'); end if;
 if p_expected_price is null or p_expected_price>t.max_crs then raise exception 'Payment exceeds authorized limit'; end if;
 if p_details is null or jsonb_typeof(p_details)<>'object' or octet_length(p_details::text)>12000 then raise exception 'Invalid checkout details'; end if;
 p_details:=jsonb_strip_nulls(jsonb_build_object('contact',left(p_details->>'contact',200),'first_name',left(p_details->>'first_name',100),'last_name',left(p_details->>'last_name',100),'region',left(p_details->>'region',20),'address',left(p_details->>'address',300),'apartment',left(p_details->>'apartment',100),'city',left(p_details->>'city',100),'postal_code',left(p_details->>'postal_code',30),'billing_address',left(p_details->>'billing_address',500),'api_payment_id',left(p_details->>'api_payment_id',36)));
 payload:=jsonb_build_object('code',p_code,'card',p_card,'expected_price',p_expected_price,'details',p_details);
 perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 select * into old_operation from phonix_private.v2_operations where actor_id=actor and request_id=p_request;
 if found then
   if old_operation.kind is distinct from 'checkout_payment' or old_operation.payload is distinct from payload then raise exception 'Temporary card already used'; end if;
   return old_operation.result;
 end if;
 perform phonix_private.v2_check_amount(p_expected_price);

 if p_code is null or char_length(p_code)>64 then raise exception 'Checkout not found or inactive'; end if;
 select * into c from phonix_private.v2_checkouts where checkout_code=upper(btrim(p_code));
 if not found or not c.is_active or c.deleted_at is not null then raise exception 'Checkout not found or inactive'; end if;
 if c.owner_id=actor then raise exception 'You cannot pay your own checkout'; end if;
 -- Every wallet mutation uses the same account lock order as transfers and cards.
 perform 1 from phonix_private.v2_accounts where auth_user_id in(actor,c.owner_id) order by auth_user_id for update;
 select * into c from phonix_private.v2_checkouts where id=c.id and is_active and deleted_at is null for update;
 if not found then raise exception 'Checkout not found or inactive'; end if;
 if not phonix_private.v2_account_available(actor) then raise exception 'Payment could not be authorized'; end if;
 if not phonix_private.v2_account_available(c.owner_id) then raise exception 'Merchant unavailable'; end if;
 if nullif(p_details->>'api_payment_id','') is not null then
   select * into api_session from phonix_private.v2_api_payment_sessions where id=(p_details->>'api_payment_id')::uuid and checkout_id=c.id and owner_id=c.owner_id for update;
   if not found then raise exception 'Payment session not found'; end if;
   if api_session.status<>'pending' then raise exception 'This payment has already been completed'; end if;
   if api_session.expires_at<=now() then raise exception 'Payment session expired. Request a new payment link'; end if;
   c.price:=api_session.amount_crs;
   c.product_name:=api_session.product_name;
   c.store_name:=api_session.store_name;
 end if;
 if c.price is distinct from p_expected_price then raise exception 'Price changed. Refresh the checkout before paying'; end if;
 if p_card is null and not coalesce((c.payment_methods#>>'{wallet,enabled}')::boolean,false) then raise exception 'Wallet payment is not accepted'; end if;
 if p_card is not null and not coalesce((c.payment_methods#>>'{cards,enabled}')::boolean,false) then raise exception 'Card payment is not accepted'; end if;
 details:=jsonb_strip_nulls(jsonb_build_object(
   'contact',left(p_details->>'contact',200),'first_name',left(p_details->>'first_name',100),'last_name',left(p_details->>'last_name',100),
   'region',phonix_private.v2_region(left(p_details->>'region',20)),'address',left(p_details->>'address',300),'apartment',left(p_details->>'apartment',100),
   'city',left(p_details->>'city',100),'postal_code',left(p_details->>'postal_code',30),'billing_address',left(p_details->>'billing_address',500)
 ));
 source:=case when api_session.id is not null then 'api' else 'checkout' end;
 charge:=phonix_private.v2_charge_guest_card(actor,p_card,c.price,c.owner_id,p_request,'Payment for '||c.product_name);
 settled:=(charge->>'merchant_crs')::numeric; paid:=(charge->>'amount_crs')::numeric;
 discount:=coalesce((charge->>'discount_crs')::numeric,0); cashback:=coalesce((charge->>'cashback_crs')::numeric,0);
 insert into phonix_private.v2_checkout_payments(checkout_id,merchant_id,payer_id,request_id,product_name,store_name,listed_price_crs,amount_crs,paid_crs,discount_crs,cashback_crs,payment_method,card_id,source,details,api_payment_id)
 values(c.id,c.owner_id,actor,p_request,c.product_name,c.store_name,c.price,settled,paid,discount,cashback,case when p_card is null then 'wallet' else 'card' end,p_card,source,details,api_session.id) returning id into payment;
 if api_session.id is not null then
   update phonix_private.v2_api_payment_sessions set status='completed',paid_by=actor,payment_id=payment,completed_at=now() where id=api_session.id;
 end if;
 result:=jsonb_build_object('payment_id',payment,'checkout_id',c.id,'amount_crs',paid::text,'merchant_crs',settled::text,'discount_crs',discount::text,'cashback_crs',cashback::text,'product_name',c.product_name,'api_payment_id',api_session.id);
 result:=result||jsonb_build_object('request_id',p_request,'kind','checkout_payment','created_at',now());
 insert into phonix_private.v2_operations(actor_id,request_id,kind,payload,result) values(actor,p_request,'checkout_payment',payload,result);
 -- Journal triggers use auth.uid(); guest has no session. Record verified card owner explicitly.
 update phonix_private.v2_account_journal set actor_id=actor where request_id=p_request and actor_id is null and owner_id in (actor,c.owner_id);
 update phonix_private.v2_card_journal set actor_id=actor where request_id=p_request and actor_id is null and owner_id in (actor,c.owner_id);
 perform set_config('phonix.operation_id','',true); perform set_config('phonix.operation_kind','',true);
 perform set_config('phonix.operation_description','',true); perform set_config('phonix.counterparty_id','',true); perform set_config('phonix.entry_type','',true);
 return result;
end $$;
REVOKE ALL ON FUNCTION public.phonix_guest_checkout_pay(text,text,text,text,text,text,numeric,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_guest_checkout_pay(text,text,text,text,text,text,numeric,jsonb) TO anon;
