-- PhonixPay regional card collection, after next-update-release (e9fa063).
-- Installs 22 new product IDs; does not alter balances, existing products,
-- purchase/settlement functions, or the MSB Platinum issuer-funded policy.
-- Run this after staging the frontend with all 22 matching WebP assets.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '90s';
SELECT pg_advisory_xact_lock(hashtextextended('phonixpay:regional-card-collection:20261219',0));
DO $regional_cards$
DECLARE item record; existing phonix_private.v2_card_products; purchase_body text; eligibility_body text;
BEGIN
 IF to_regprocedure('phonix_private.v2_card_purchase_eligibility(uuid,text)') IS NULL
 OR to_regprocedure('public.phonix_card_purchase(uuid,text,text,text,numeric)') IS NULL
 OR to_regprocedure('public.phonix_operation_resolve(uuid,boolean)') IS NULL THEN
  RAISE EXCEPTION 'Install and verify the preceding PhonixPay release before adding these cards';
 END IF;
 purchase_body := pg_get_functiondef('public.phonix_card_purchase(uuid,text,text,text,numeric)'::regprocedure);
 eligibility_body := pg_get_functiondef('phonix_private.v2_card_purchase_eligibility(uuid,text)'::regprocedure);
 IF position('FOR UPDATE' IN purchase_body)=0 OR position('FOR SHARE' IN purchase_body)=0
 OR position('v2_card_purchase_eligibility' IN purchase_body)=0
 OR position('allowed_regions' IN eligibility_body)=0 OR position('minimum_balance_crs' IN eligibility_body)=0
 OR position('v2_operation_begin' IN purchase_body)=0 OR position('v2_operation_finish' IN purchase_body)=0 THEN
  RAISE EXCEPTION 'The reviewed card purchase guards are missing; inspect the installed routines';
 END IF;
 IF (SELECT count(*) FROM phonix_private.v2_regions WHERE code IN ('SUS','IQ','ADB','CC','QI','RCC','HUZ'))<>7 THEN
  RAISE EXCEPTION 'A required region is missing; no products were created';
 END IF;
 FOR item IN SELECT * FROM (VALUES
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
 ) AS v(id,name,region,card_category,network,price_crs,cashback_percent,discount_percent,allowed_regions,minimum_balance_crs,benefits) LOOP
  INSERT INTO phonix_private.v2_card_products(id,name,region,card_category,network,price_crs,cashback_percent,discount_percent,allowed_regions,minimum_balance_crs,benefits,is_active)
  VALUES(item.id,item.name,item.region,item.card_category,item.network,item.price_crs,item.cashback_percent,item.discount_percent,item.allowed_regions,item.minimum_balance_crs,item.benefits,true)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO STRICT existing FROM phonix_private.v2_card_products WHERE id=item.id FOR SHARE;
  -- Preserve any later admin edits: reject conflicting IDs rather than silently resetting them.
  IF ROW(existing.name,existing.region,existing.card_category,existing.network,existing.price_crs,existing.cashback_percent,existing.discount_percent,existing.allowed_regions,existing.minimum_balance_crs,existing.benefits,existing.is_active)
   IS DISTINCT FROM ROW(item.name,item.region,item.card_category,item.network,item.price_crs,item.cashback_percent,item.discount_percent,item.allowed_regions,item.minimum_balance_crs,item.benefits,true) THEN
   RAISE EXCEPTION 'Existing product % differs from this release; review instead of overwriting it',item.id;
  END IF;
 END LOOP;
END $regional_cards$;
COMMIT;
