-- MSB regional cards. Apply once after the admin/native checkout release.
-- Only this delta is needed on the hosted project; never run test fixtures there.
-- Prices and requirements are distinct: eligibility uses the locked main-account
-- balance BEFORE the card price is deducted. Already issued cards are unchanged.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
SELECT pg_advisory_xact_lock(hashtextextended('phonixpay:msb-cards:20261218173407',0));

DO $preflight$
DECLARE required text; expected record;
BEGIN
 FOREACH required IN ARRAY ARRAY[
  'phonix_private.v2_accounts','phonix_private.v2_cards',
  'phonix_private.v2_card_products','phonix_private.v2_regions',
  'phonix_private.v2_operations','phonix_private.v2_treasury_operations',
  'phonix_private.v2_tax_destination','phonix_private.v2_native_checkout_requests'
 ] LOOP
  IF to_regclass(required) IS NULL THEN
   RAISE EXCEPTION 'Required installed release object is missing: %',required;
  END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='phonix_private'
  AND table_name='v2_card_products' AND column_name IN ('allowed_regions','minimum_balance_crs','card_category'))
  OR to_regprocedure('phonix_private.v2_card_purchase_eligibility(uuid,text)') IS NOT NULL THEN
  RAISE EXCEPTION 'MSB purchase rules are already installed. Run the read-only MSB release check instead of replaying this migration';
 END IF;
 -- Normalize CRLF so SQL Editor and checked-in LF copies compare identically.
 -- These checks protect newer live financial logic from accidental replacement.
 FOR expected IN SELECT * FROM (VALUES
  ('public.phonix_card_purchase(uuid,text,text,text,numeric)','4f8036eb61af7ba9a7f23fb2a4e3326b'),
  ('public.phonix_my_cards()','a3b8a958eae18dba9d2b10fe62de75a0')
 ) AS x(signature,fingerprint) LOOP
  IF (SELECT md5(replace(p.prosrc,chr(13),'')) FROM pg_proc p WHERE p.oid=to_regprocedure(expected.signature))
   IS DISTINCT FROM expected.fingerprint THEN
   RAISE EXCEPTION 'Routine changed since MSB review: %. Compare its current definition before applying this release',expected.signature;
  END IF;
 END LOOP;
 IF (SELECT count(*) FROM phonix_private.v2_regions WHERE code IN ('MLC','IQ','CC'))<>3 THEN
  RAISE EXCEPTION 'MLC, IQ and CC regions must exist before adding MSB products';
 END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_card_products WHERE id IN ('msb-credit','msb-debit','msb-business','msb-platinum'))
  OR EXISTS(SELECT 1 FROM public.cards WHERE product_id IN ('msb-credit','msb-debit','msb-business','msb-platinum')) THEN
  RAISE EXCEPTION 'An MSB stable product ID is already in use. Review existing products and legacy cards before applying this release';
 END IF;
END $preflight$;

ALTER TABLE phonix_private.v2_card_products
 ADD COLUMN allowed_regions text[],
 ADD COLUMN minimum_balance_crs numeric(24,2) NOT NULL DEFAULT 0,
 ADD COLUMN card_category text,
 ADD CONSTRAINT v2_card_products_allowed_regions_check CHECK (
  allowed_regions IS NULL OR (array_ndims(allowed_regions)=1
   AND cardinality(allowed_regions)>0 AND array_position(allowed_regions,NULL) IS NULL)),
 ADD CONSTRAINT v2_card_products_minimum_balance_check CHECK (
  minimum_balance_crs>=0 AND minimum_balance_crs<1e22),
 ADD CONSTRAINT v2_card_products_category_check CHECK (
  card_category IN ('credit','debit','platinum','business'));
COMMENT ON COLUMN phonix_private.v2_card_products.allowed_regions IS 'Buyer account regions allowed at purchase; NULL preserves unrestricted existing products.';
COMMENT ON COLUMN phonix_private.v2_card_products.minimum_balance_crs IS 'Main-account balance required before purchase-price deduction. Does not restrict use of an owned card.';
COMMENT ON COLUMN phonix_private.v2_card_products.card_category IS 'Product display category; credit issues the existing credit card type, without creating a credit facility.';

INSERT INTO phonix_private.v2_card_products
 (id,region,name,price_crs,network,cashback_percent,discount_percent,benefits,is_active,artwork_url,allowed_regions,minimum_balance_crs,card_category)
VALUES
 ('msb-credit','MLC','MSB Credit',100,'visa',5,2.5,'5% cashback and 2.5% payment discount.',true,NULL,ARRAY['MLC','IQ','CC'],0,'credit'),
 ('msb-debit','MLC','MSB Debit',100,'visa',5,2.5,'5% cashback and 2.5% payment discount.',true,NULL,ARRAY['MLC','IQ','CC'],0,'debit'),
 ('msb-business','MLC','MSB Business',5000,'visa',5,2.5,'5% cashback and 2.5% payment discount.',true,NULL,ARRAY['MLC','IQ','CC'],5000000,'business'),
 ('msb-platinum','MLC','MSB Platinum',12500,'visa',5,2.5,'5% cashback and 2.5% payment discount.',true,NULL,ARRAY['MLC','IQ','CC'],1000000000,'platinum');

-- Presentation helper, never a client-callable authorization API. The purchase
-- RPC obtains account/product/region locks before evaluating the same rules.
CREATE FUNCTION phonix_private.v2_card_purchase_eligibility(p_actor uuid,p_product text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE a phonix_private.v2_accounts; p phonix_private.v2_card_products;
 code text; reason text;
BEGIN
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=p_actor;
 SELECT * INTO p FROM phonix_private.v2_card_products WHERE id=p_product;
 IF a.auth_user_id IS NULL OR NOT phonix_private.v2_account_available(p_actor) THEN
  code:='unavailable'; reason:='Account unavailable';
 ELSIF p.id IS NULL OR NOT p.is_active THEN
  code:='unavailable'; reason:='Card product unavailable';
 ELSIF NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions r WHERE r.code=a.region AND r.credit_debit_enabled)
  OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions r WHERE r.code=p.region AND r.credit_debit_enabled) THEN
  code:='unavailable'; reason:='Card services are paused in this region';
 ELSIF p.allowed_regions IS NOT NULL AND NOT (a.region=ANY(p.allowed_regions)) THEN
  code:='region'; reason:='Available to accounts in '||array_to_string(p.allowed_regions,', ')||' only';
 ELSIF a.balance<p.minimum_balance_crs THEN
  code:='minimum_balance'; reason:='Requires a main-account balance of at least '||p.minimum_balance_crs::text||' CRS before purchase';
 ELSIF a.balance<p.price_crs THEN
  code:='price'; reason:='Insufficient CRS to purchase this card';
 ELSIF (SELECT count(*) FROM phonix_private.v2_cards c WHERE c.owner_id=p_actor AND c.deleted_at IS NULL)>=10 THEN
  code:='unavailable'; reason:='Maximum 10 cards';
 END IF;
 RETURN jsonb_build_object('purchase_eligible',code IS NULL,'eligibility_code',code,'eligibility_reason',reason);
END $function$;
REVOKE ALL ON FUNCTION phonix_private.v2_card_purchase_eligibility(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.phonix_card_purchase(p_request uuid,p_product text,p_nickname text,p_password text,p_expected_price numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE tax_owner uuid; actor uuid:=phonix_private.v2_require_member(); a phonix_private.v2_accounts;
 product phonix_private.v2_card_products; cid uuid; prior jsonb; eligibility jsonb;
 payload jsonb:=jsonb_build_object('product',p_product,'nickname',p_nickname,'expected_price',p_expected_price);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'card_purchase',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 tax_owner:=phonix_private.v2_tax_owner();
 IF tax_owner=actor THEN RAISE EXCEPTION 'Tax account cannot originate fee-bearing operations'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN(actor,tax_owner) ORDER BY auth_user_id FOR UPDATE;
 PERFORM phonix_private.v2_require_member();
 IF phonix_private.v2_tax_owner() IS DISTINCT FROM tax_owner THEN RAISE EXCEPTION 'Tax destination changed'; END IF;
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 SELECT * INTO product FROM phonix_private.v2_card_products WHERE id=p_product AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card product unavailable'; END IF;
 PERFORM phonix_private.v2_require_region_feature(actor,'cards',product.id);
 IF p_expected_price IS DISTINCT FROM product.price_crs THEN RAISE EXCEPTION 'Card price changed. Review the current price before buying'; END IF;
 -- Eligibility reads fresh, locked account/product rows. A concurrent transfer,
 -- purchase, region change or administrator update must finish before this check.
 eligibility:=phonix_private.v2_card_purchase_eligibility(actor,product.id);
 IF NOT (eligibility->>'purchase_eligible')::boolean THEN
  RAISE EXCEPTION '%',eligibility->>'eligibility_reason';
 END IF;
 cid:=phonix_private.v2_issue_card(actor,
  CASE WHEN product.card_category='credit' THEN 'credit_' ELSE 'debit_' END||product.network,
  coalesce(nullif(btrim(p_nickname),''),product.name),'from-primary to-primary-glow',product.id);
 PERFORM phonix_private.v2_record_event(p_request,'card_purchase','Purchased '||product.name,NULL,'sent');
 UPDATE phonix_private.v2_accounts SET balance=balance-product.price_crs WHERE auth_user_id=actor;
 IF product.price_crs>0 THEN
  PERFORM phonix_private.v2_record_event(p_request,'tax_received','PhonixPay taxes and fees',actor,'received');
  UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance+product.price_crs WHERE auth_user_id=tax_owner;
 END IF;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,request_id,kind,amount_crs,reason)
  VALUES(actor,p_request,'card_purchase',product.price_crs,product.name);
 RETURN phonix_private.v2_operation_finish(p_request,'card_purchase',payload,
  jsonb_build_object('card_id',cid,'amount_crs',product.price_crs::text,'balance_crs',(a.balance-product.price_crs)::text));
END $function$;
REVOKE ALL ON FUNCTION public.phonix_card_purchase(uuid,text,text,text,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.phonix_card_purchase(uuid,text,text,text,numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.phonix_my_cards()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object(
 'account_region',(SELECT a.region FROM phonix_private.v2_accounts a WHERE a.auth_user_id=actor),
 'cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.card_id,'balance_crs',c.balance_crs::text,'active',c.active,
 'artwork_url',p.artwork_url,'card_category',p.card_category,'issuer_region',p.region,
 'is_imported',EXISTS(SELECT 1 FROM phonix_private.v2_legacy_card_claims x WHERE x.card_id=c.card_id),'product_id',c.product_id,'type',c.type,'nickname',c.nickname,'color',c.color,'card_number',c.card_number,'cvv',c.cvv,
 'expiry_month',c.expiry_month,'expiry_year',c.expiry_year,'cardholder_name',c.cardholder_name,'created_at',c.created_at,
 'spent_crs',c.spent_crs::text,'cashback_crs',c.cashback_crs::text,'discounted_crs',c.discounted_crs::text,
 'payments_count',c.payments_count,'last_spent_at',c.last_spent_at) ORDER BY c.created_at DESC,c.card_id DESC)
 FROM phonix_private.v2_cards c LEFT JOIN phonix_private.v2_card_products p ON p.id=c.product_id
 WHERE c.owner_id=actor AND c.deleted_at IS NULL),'[]'::jsonb),
 'catalog',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'region',p.region,'price_crs',p.price_crs::text,
 'price_usd',p.price_crs::text,'network',p.network,'cashback_percent',p.cashback_percent::text,'discount_percent',p.discount_percent::text,
 'artwork_url',p.artwork_url,'benefits',p.benefits,'is_active',p.is_active,'active',p.is_active,
 'allowed_regions',p.allowed_regions,'minimum_balance_crs',p.minimum_balance_crs::text,'card_category',p.card_category)
 ||phonix_private.v2_card_purchase_eligibility(actor,p.id) ORDER BY p.price_crs,p.name)
 FROM phonix_private.v2_card_products p WHERE p.region NOT IN ('CR','BCC','CV','NMC')),'[]'::jsonb),
 'banks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'bank_name',b.bank_name,'account_type',b.account_type,
 'balance_crs',b.balance_crs::text,'active',b.active,'created_at',b.created_at) ORDER BY b.created_at)
 FROM phonix_private.v2_banks b WHERE b.owner_id=actor AND b.deleted_at IS NULL),'[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.phonix_my_cards() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.phonix_my_cards() TO authenticated;

-- Existing administrator saves explicitly update their existing columns, so
-- changing price/benefits/artwork cannot silently erase these purchase rules.
-- Generic card issue has no product parameter. Legacy claims use only approved
-- original snapshots; preflight reserves these four new IDs from that history.
-- Neither existing card funding nor atomic checkout is changed by this release.
NOTIFY pgrst, 'reload schema';
COMMIT;
