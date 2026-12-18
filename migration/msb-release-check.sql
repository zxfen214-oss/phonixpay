-- Read-only installation check for 20261218173407_msb_regional_cards.sql.
-- Run after applying the single MSB delta, before publishing its frontend.
WITH checks(check_name,ready) AS (
 VALUES
 ('MSB credit price and rules installed',EXISTS(SELECT 1 FROM phonix_private.v2_card_products
  WHERE id='msb-credit' AND region='MLC' AND card_category='credit' AND price_crs=100 AND minimum_balance_crs=0
  AND allowed_regions=ARRAY['MLC','IQ','CC'] AND is_active AND network='visa' AND cashback_percent=5 AND discount_percent=2.5)),
 ('MSB debit price and rules installed',EXISTS(SELECT 1 FROM phonix_private.v2_card_products
  WHERE id='msb-debit' AND region='MLC' AND card_category='debit' AND price_crs=100 AND minimum_balance_crs=0
  AND allowed_regions=ARRAY['MLC','IQ','CC'] AND is_active AND network='visa' AND cashback_percent=5 AND discount_percent=2.5)),
 ('MSB business requires 5M before a 5000 CRS purchase',EXISTS(SELECT 1 FROM phonix_private.v2_card_products
  WHERE id='msb-business' AND region='MLC' AND card_category='business' AND price_crs=5000 AND minimum_balance_crs=5000000
  AND allowed_regions=ARRAY['MLC','IQ','CC'] AND is_active AND network='visa' AND cashback_percent=5 AND discount_percent=2.5)),
 ('MSB platinum requires 1B before a 12500 CRS purchase',EXISTS(SELECT 1 FROM phonix_private.v2_card_products
  WHERE id='msb-platinum' AND region='MLC' AND card_category='platinum' AND price_crs=12500 AND minimum_balance_crs=1000000000
  AND allowed_regions=ARRAY['MLC','IQ','CC'] AND is_active AND network='visa' AND cashback_percent=5 AND discount_percent=2.5)),
 ('original MLC product retained',EXISTS(SELECT 1 FROM phonix_private.v2_card_products
  WHERE id='mlc' AND region='MLC' AND allowed_regions IS NULL AND minimum_balance_crs=0)),
 ('private eligibility and issuance helpers inaccessible to clients',
  to_regprocedure('phonix_private.v2_card_purchase_eligibility(uuid,text)') IS NOT NULL
  AND NOT coalesce(has_function_privilege('anon',to_regprocedure('phonix_private.v2_card_purchase_eligibility(uuid,text)'),'EXECUTE'),true)
  AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('phonix_private.v2_card_purchase_eligibility(uuid,text)'),'EXECUTE'),true)
  AND NOT coalesce(has_function_privilege('anon',to_regprocedure('phonix_private.v2_issue_card(uuid,text,text,text,text)'),'EXECUTE'),true)
  AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('phonix_private.v2_issue_card(uuid,text,text,text,text)'),'EXECUTE'),true)),
 ('card purchase and catalogue require authenticated callers',
  has_function_privilege('authenticated','public.phonix_card_purchase(uuid,text,text,text,numeric)','EXECUTE')
  AND has_function_privilege('authenticated','public.phonix_my_cards()','EXECUTE')
  AND NOT has_function_privilege('anon','public.phonix_card_purchase(uuid,text,text,text,numeric)','EXECUTE')
  AND NOT has_function_privilege('anon','public.phonix_my_cards()','EXECUTE')),
 ('purchase evaluates eligibility after account and product locks',(
  SELECT position('FOR UPDATE' IN prosrc)>0 AND position('FOR SHARE' IN prosrc)>0
   AND position('eligibility:=phonix_private.v2_card_purchase_eligibility' IN prosrc)>position('FOR SHARE' IN prosrc)
   AND position('balance=balance-product.price_crs' IN prosrc)>position('eligibility:=phonix_private.v2_card_purchase_eligibility' IN prosrc)
   AND position('product.card_category=''credit''' IN prosrc)>0
  FROM pg_proc WHERE oid='public.phonix_card_purchase(uuid,text,text,text,numeric)'::regprocedure)),
 ('catalogue exposes locked products and exact balance requirements',(
  SELECT position('''account_region''' IN prosrc)>0 AND position('''allowed_regions''' IN prosrc)>0
   AND position('''minimum_balance_crs'',p.minimum_balance_crs::text' IN prosrc)>0
   AND position('phonix_private.v2_card_purchase_eligibility(actor,p.id)' IN prosrc)>0
  FROM pg_proc WHERE oid='public.phonix_my_cards()'::regprocedure)),
 ('owned card funding and checkout do not enforce purchase minimums',NOT EXISTS(
  SELECT 1 FROM pg_proc WHERE oid IN ('public.phonix_card_funds(uuid,uuid,text,numeric)'::regprocedure,
   'phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure)
  AND (position('minimum_balance_crs' IN prosrc)>0 OR position('v2_card_purchase_eligibility' IN prosrc)>0))),
 ('card policy constraints installed',(
  SELECT count(*)=3 AND bool_and(convalidated) FROM pg_constraint
  WHERE conrelid='phonix_private.v2_card_products'::regclass
  AND conname IN ('v2_card_products_allowed_regions_check','v2_card_products_minimum_balance_check','v2_card_products_category_check')))
)
SELECT check_name,coalesce(ready,false) AS ready FROM checks ORDER BY check_name;
