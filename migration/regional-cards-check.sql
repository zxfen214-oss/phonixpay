-- Read-only verification. All 27 rows should be true immediately after installation.
WITH expected(id,name,region,card_category,network,price_crs,cashback_percent,discount_percent,allowed_regions,minimum_balance_crs,benefits) AS (VALUES
  ('snb-debit', 'SNB Debit', 'SUS', 'debit', 'visa', 20::numeric, 1.5::numeric, 2.5::numeric, ARRAY['ADB','CC','IQ']::text[], 0::numeric, '1.5% cashback and 2.5% payment discount.'),
  ('snb-credit', 'SNB Credit', 'SUS', 'credit', 'visa', 20::numeric, 1.5::numeric, 2.5::numeric, ARRAY['ADB','CC','IQ']::text[], 0::numeric, '1.5% cashback and 2.5% payment discount.'),
  ('sib-debit', 'SIB Debit', 'SUS', 'debit', 'visa', 80::numeric, 2.5::numeric, 5::numeric, ARRAY['ADB','CC','IQ']::text[], 0::numeric, '2.5% cashback and 5% payment discount.'),
  ('sib-credit', 'SIB Credit', 'SUS', 'credit', 'mastercard', 80::numeric, 2.5::numeric, 5::numeric, ARRAY['ADB','CC','IQ']::text[], 0::numeric, '2.5% cashback and 5% payment discount.'),
  ('iq-club-silver', 'IQ Club Silver', 'IQ', 'credit', 'visa', 1300::numeric, 8::numeric, 10::numeric, NULL::text[], 0::numeric, '8% cashback and 10% payment discount.'),
  ('iq-club-savor', 'IQ Club Savor', 'IQ', 'credit', 'visa', 3000::numeric, 8::numeric, 10::numeric, NULL::text[], 0::numeric, '8% cashback and 10% payment discount.'),
  ('iq-club-venture', 'IQ Club Venture', 'IQ', 'credit', 'visa', 5500::numeric, 8::numeric, 10::numeric, NULL::text[], 0::numeric, '8% cashback and 10% payment discount.'),
  ('iq-club-platinum', 'IQ Club Platinum', 'IQ', 'platinum', 'visa', 8500::numeric, 8::numeric, 10::numeric, NULL::text[], 0::numeric, '8% cashback and 10% payment discount.'),
  ('adb-club-debit', 'ADB Club Debit', 'ADB', 'debit', 'visa', 30::numeric, 1.5::numeric, 3::numeric, ARRAY['CC','SUS']::text[], 0::numeric, '1.5% cashback and 3% payment discount.'),
  ('adb-club-credit', 'ADB Club Credit', 'ADB', 'credit', 'visa', 30::numeric, 1.5::numeric, 3::numeric, ARRAY['CC','SUS']::text[], 0::numeric, '1.5% cashback and 3% payment discount.'),
  ('adb-club-platinum', 'ADB Club Platinum', 'ADB', 'platinum', 'visa', 7500::numeric, 16::numeric, 15::numeric, ARRAY['CC','SUS']::text[], 50000000::numeric, '16% cashback and 15% payment discount.'),
  ('qi-bank-debit', 'Bank of QI Debit', 'QI', 'debit', 'visa', 50::numeric, 2::numeric, 3::numeric, ARRAY['QI','CC']::text[], 0::numeric, '2% cashback and 3% payment discount.'),
  ('qi-bank-credit', 'Bank of QI Credit', 'QI', 'credit', 'visa', 150::numeric, 3::numeric, 5::numeric, ARRAY['QI','CC']::text[], 0::numeric, '3% cashback and 5% payment discount.'),
  ('qi-bank-business', 'Bank of QI Business', 'QI', 'business', 'visa', 2500::numeric, 7::numeric, 10::numeric, ARRAY['QI','CC']::text[], 0::numeric, '7% cashback and 10% payment discount.'),
  ('qi-bank-platinum', 'Bank of QI Platinum', 'QI', 'platinum', 'visa', 6000::numeric, 10::numeric, 15::numeric, ARRAY['QI','CC']::text[], 0::numeric, '10% cashback and 15% payment discount.'),
  ('rcc-ibw-debit', 'IBW Debit', 'RCC', 'debit', 'visa', 100::numeric, 2.5::numeric, 4::numeric, ARRAY['RCC','CC']::text[], 0::numeric, '2.5% cashback and 4% payment discount.'),
  ('rcc-ibw-business', 'IBW Business', 'RCC', 'business', 'visa', 2500::numeric, 7::numeric, 10::numeric, ARRAY['RCC','CC']::text[], 0::numeric, '7% cashback and 10% payment discount.'),
  ('rcc-ibw-platinum', 'IBW Platinum Credit', 'RCC', 'credit', 'visa', 6500::numeric, 12::numeric, 15::numeric, ARRAY['RCC','CC']::text[], 0::numeric, '12% cashback and 15% payment discount.'),
  ('rcc-ibw-royal', 'IBW Royal', 'RCC', 'platinum', 'visa', 15000::numeric, 20::numeric, 20::numeric, ARRAY['RCC','CC']::text[], 0::numeric, '20% cashback and 20% payment discount.'),
  ('huz-hbl-base', 'HBL Base', 'HUZ', 'debit', 'visa', 50::numeric, 2::numeric, 3::numeric, ARRAY['HUZ','CC']::text[], 0::numeric, '2% cashback and 3% payment discount.'),
  ('huz-hbl-premium', 'HBL Premium', 'HUZ', 'credit', 'visa', 1500::numeric, 6::numeric, 8::numeric, ARRAY['HUZ','CC']::text[], 0::numeric, '6% cashback and 8% payment discount.'),
  ('huz-hbl-business', 'HBL Business', 'HUZ', 'business', 'visa', 5000::numeric, 10::numeric, 12::numeric, ARRAY['HUZ','CC']::text[], 0::numeric, '10% cashback and 12% payment discount.')
), checks AS (
 SELECT 'Product: '||e.id AS check_name,
  coalesce(ROW(p.name,p.region,p.card_category,p.network,p.price_crs,p.cashback_percent,p.discount_percent,p.allowed_regions,p.minimum_balance_crs,p.benefits,p.is_active)
   IS NOT DISTINCT FROM ROW(e.name,e.region,e.card_category,e.network,e.price_crs,e.cashback_percent,e.discount_percent,e.allowed_regions,e.minimum_balance_crs,e.benefits,true),false) AND p.id IS NOT NULL AS ready
 FROM expected e LEFT JOIN phonix_private.v2_card_products p ON p.id=e.id
 UNION ALL SELECT 'Purchase policy is checked after locking account and product',coalesce((SELECT position('FOR UPDATE' IN prosrc)>0 AND position('FOR SHARE' IN prosrc)>0 AND position('v2_card_purchase_eligibility' IN prosrc)>position('FOR SHARE' IN prosrc) AND position('balance=balance-product.price_crs' IN prosrc)>position('v2_card_purchase_eligibility' IN prosrc) FROM pg_proc WHERE oid=to_regprocedure('public.phonix_card_purchase(uuid,text,text,text,numeric)')),false)
 UNION ALL SELECT 'Eligibility checks regions, minimum, price and card limit',coalesce((SELECT position('allowed_regions' IN prosrc)>0 AND position('minimum_balance_crs' IN prosrc)>0 AND position('a.balance<p.price_crs' IN prosrc)>0 AND position('Maximum 10 cards' IN prosrc)>0 FROM pg_proc WHERE oid=to_regprocedure('phonix_private.v2_card_purchase_eligibility(uuid,text)')),false)
 UNION ALL SELECT 'No direct client issuance or anonymous card purchase',NOT coalesce(has_function_privilege('anon',to_regprocedure('public.phonix_card_purchase(uuid,text,text,text,numeric)'),'EXECUTE'),true) AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('phonix_private.v2_issue_card(uuid,text,text,text,text)'),'EXECUTE'),true)
 UNION ALL SELECT 'Existing ADB and IQ base products retained',(SELECT count(*)=2 FROM phonix_private.v2_card_products WHERE id IN ('adb-debit','iq'))
 UNION ALL SELECT 'MSB Platinum approved benefits and full-price merchant settlement retained',EXISTS(SELECT 1 FROM phonix_private.v2_card_products WHERE id='msb-platinum' AND cashback_percent=35 AND discount_percent=50) AND coalesce(position('IF product.id = ''msb-platinum'' THEN credit := p_amount; END IF;' IN pg_get_functiondef(to_regprocedure('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)')))>0,false)
)
SELECT check_name,coalesce(ready,false) AS ready FROM checks ORDER BY check_name;
