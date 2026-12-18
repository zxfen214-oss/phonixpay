-- Read-only checks after installing 20261218181312_financial_recovery_reversals.sql.
-- Every ready value should be true. This performs no payment or balance edit.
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
ORDER BY check_name;
