-- Read-only combined next-release readiness check. Every ready value must be true.
-- Run after both 20261218181312 and 20261218181537 migrations, before the frontend.
WITH financial_checks AS (
SELECT check_name,ready FROM (
 VALUES
 ('signed-in operation recovery installed',
  to_regprocedure('public.phonix_operation_resolve(uuid,boolean)') IS NOT NULL),
 ('anonymous callers cannot inspect signed-in receipts',
  NOT has_function_privilege('anon','public.phonix_operation_resolve(uuid,boolean)','EXECUTE')),
 ('durable cancellations block late operation receipts',
  EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='phonix_private.v2_operations'::regclass AND tgname='v2_operation_cancellation_guard' AND tgenabled='O')),
 ('cancellation and reversal data protected by RLS and no client grants',
  (SELECT count(*)=2 AND bool_and(c.relrowsecurity AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')
   AND NOT has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE'))
   FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='phonix_private'
    AND c.relname IN ('v2_operation_cancellations','v2_transfer_reversals'))),
 ('audited wallet operations recheck suspension after account locks',
  (SELECT count(*)=11 AND bool_and(position('financial_recovery_post_lock' IN p.prosrc)>0)
   FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN
    ('phonix_transfer_confirm','phonix_bill_pay','phonix_card_issue','phonix_card_manage','phonix_card_funds','phonix_card_move',
     'phonix_bank_create','phonix_bank_manage','phonix_bank_funds','phonix_loan_repay','phonix_legacy_card_claim'))),
 ('stock retries participate in durable recovery before balance locks',
  position('v2_operation_begin' IN pg_get_functiondef('public.phonix_stock_trade(uuid,uuid,text,integer,numeric)'::regprocedure))>0),
 ('administrator full reversal review and execution installed',
  to_regprocedure('public.phonix_admin_transfer_review(text)') IS NOT NULL AND
  to_regprocedure('public.phonix_admin_transfer_reverse(uuid,uuid,uuid,text,numeric)') IS NOT NULL),
 ('loan qualification uses unreversed net transfer inflow',
  position('net_transfer_inflow_30d' IN pg_get_functiondef('phonix_private.v2_credit_snapshot(uuid)'::regprocedure))>0),
 ('economy distinguishes gross transfers and full reversals',
  position('reversed_transferred_crs' IN pg_get_functiondef('public.phonix_crs_economy()'::regprocedure))>0),
 ('existing ADB reversal linked without replaying balances',
  NOT EXISTS(SELECT 1 FROM phonix_private.v2_operations WHERE request_id='55f4d07a-217d-4235-a0cf-07fc70fc71d8' AND kind='transfer')
  OR EXISTS(SELECT 1 FROM phonix_private.v2_transfer_reversals WHERE original_request_id='55f4d07a-217d-4235-a0cf-07fc70fc71d8'
   AND reversal_request_id='a6b35d94-3980-529f-2438-ba517b2573fb' AND legacy_link))
) AS checks(check_name,ready)

), msb_checks AS (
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
  AND allowed_regions=ARRAY['MLC','IQ','CC'] AND is_active AND network='visa' AND cashback_percent=10 AND discount_percent=25)),
 ('MSB platinum requires 1B before a 12500 CRS purchase',EXISTS(SELECT 1 FROM phonix_private.v2_card_products
  WHERE id='msb-platinum' AND region='MLC' AND card_category='platinum' AND price_crs=12500 AND minimum_balance_crs=1000000000
  AND allowed_regions=ARRAY['MLC','IQ','CC'] AND is_active AND network='visa' AND cashback_percent=35 AND discount_percent=50)),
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
SELECT check_name,coalesce(ready,false) AS ready FROM checks ORDER BY check_name
), extra_checks(check_name,ready) AS (
 VALUES
 ('Platinum full-price settlement and explicit debit receipt installed',
  position('IF product.id = ''msb-platinum'' THEN credit := p_amount; END IF;' IN pg_get_functiondef('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure))>0
  AND position('''net_debit_crs''' IN pg_get_functiondef('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure))>0),
 ('Platinum subsidy has an independent unique ledger barrier',
  EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass('phonix_private.v2_card_benefit_once_idx') AND indisunique AND indisvalid)),
 ('direct atomic card settlement remains unavailable to browser clients',
  NOT has_function_privilege('anon','phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)','EXECUTE')
  AND NOT has_function_privilege('authenticated','phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)','EXECUTE')),
 ('all checkout receipt builders retain the exact net debit and listed price',
  (SELECT count(*)=3 AND bool_and(position('''net_debit_crs''' IN prosrc)>0 AND position('''listed_crs''' IN prosrc)>0
   AND position('''benefit_issuance_crs''' IN prosrc)>0) FROM pg_proc WHERE oid IN (
    'phonix_private.v2_checkout_pay(uuid,text,uuid,numeric,jsonb)'::regprocedure,
    'phonix_private.v2_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)'::regprocedure,
    'public.phonix_guest_checkout_pay(text,text,text,text,text,text,numeric,jsonb)'::regprocedure))),
 ('exact holdings and complete history RPCs installed',
  to_regprocedure('public.phonix_holdings()') IS NOT NULL
  AND to_regprocedure('public.phonix_activity_page(text,text,timestamptz,timestamptz,jsonb,integer)') IS NOT NULL),
 ('history snapshots are private and row-level protected',
  (SELECT relrowsecurity AND NOT has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')
   AND NOT has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') FROM pg_class WHERE oid='phonix_private.v2_activity_snapshots'::regclass)),
 ('history snapshot expiry and owner indexes installed',
  to_regclass('phonix_private.v2_activity_snapshots_owner_idx') IS NOT NULL AND to_regclass('phonix_private.v2_activity_snapshots_expiry_idx') IS NOT NULL),
 ('treasury reporting includes Platinum-funded benefits',
  position('''card_benefit_issuance''' IN pg_get_functiondef('public.phonix_crs_snapshot()'::regprocedure))>0
  AND position('''card_benefit_issuance''' IN pg_get_functiondef('public.phonix_crs_economy()'::regprocedure))>0)
)
SELECT check_name,coalesce(ready,false) AS ready FROM (
 SELECT * FROM financial_checks UNION ALL SELECT * FROM msb_checks UNION ALL SELECT * FROM extra_checks
) checks ORDER BY check_name;
