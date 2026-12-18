-- Next-update financial recovery, suspension checks, full reversals and lending.
-- Apply after the MSB card release. No balance is changed by this migration.
-- Repeatable: cancellation and reversal records are retained on every run.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
SELECT pg_advisory_xact_lock(hashtextextended('phonixpay:financial-recovery:20261218181312',0));

CREATE TABLE IF NOT EXISTS phonix_private.v2_operation_cancellations (
 actor_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 request_id uuid NOT NULL,
 cancelled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(actor_id,request_id)
);
ALTER TABLE phonix_private.v2_operation_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE phonix_private.v2_operation_cancellations FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION phonix_private.v2_assert_request_open(p_actor uuid,p_request uuid)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM phonix_private.v2_operation_cancellations WHERE actor_id=p_actor AND request_id=p_request) THEN
  RAISE EXCEPTION 'This request was safely cancelled. Start a new operation' USING ERRCODE='P0001';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION phonix_private.v2_operation_begin(p_request uuid,p_kind text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior phonix_private.v2_operations;
BEGIN
 IF p_request IS NULL OR p_kind IS NULL OR p_payload IS NULL THEN RAISE EXCEPTION 'Missing operation request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN
  IF prior.kind IS DISTINCT FROM p_kind OR prior.payload IS DISTINCT FROM p_payload THEN RAISE EXCEPTION 'Request ID already used for different operation'; END IF;
  RETURN prior.result;
 END IF;
 PERFORM phonix_private.v2_assert_request_open(actor,p_request);
 RETURN NULL;
END $$;

-- All signed-in receipts, including legacy stock settlement, pass this final
-- barrier. A late call that bypasses operation_begin rolls back its entire SQL
-- transaction if its identity was cancelled. No partial balance writes survive.
CREATE OR REPLACE FUNCTION phonix_private.v2_operation_insert_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.actor_id::text||':'||NEW.request_id::text,0));
 PERFORM phonix_private.v2_assert_request_open(NEW.actor_id,NEW.request_id);
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS v2_operation_cancellation_guard ON phonix_private.v2_operations;
CREATE TRIGGER v2_operation_cancellation_guard BEFORE INSERT ON phonix_private.v2_operations
 FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_operation_insert_guard();

CREATE OR REPLACE FUNCTION phonix_private.v2_operation_finish(p_request uuid,p_kind text,p_payload jsonb,p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
 result jsonb:=coalesce(p_result,'{}'::jsonb)||jsonb_build_object('request_id',p_request,'kind',p_kind,'created_at',now());
BEGIN
 -- A final authorization check is a backstop for metadata-only older paths.
 IF p_kind LIKE 'admin_%' THEN PERFORM phonix_private.v2_require_admin(); END IF;
 PERFORM phonix_private.v2_assert_request_open(actor,p_request);
 INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result) VALUES(actor,p_request,p_kind,p_payload,result);
 PERFORM set_config('phonix.operation_id','',true); PERFORM set_config('phonix.operation_kind','',true);
 PERFORM set_config('phonix.operation_description','',true); PERFORM set_config('phonix.counterparty_id','',true);
 PERFORM set_config('phonix.entry_type','',true);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_operation_resolve(p_request uuid,p_cancel boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); prior jsonb; cancelled timestamptz;
BEGIN
 -- Recovery deliberately remains possible after account suspension. It cannot
 -- submit a new payment or disclose a different account's operation.
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users u JOIN phonix_private.v2_accounts a ON a.auth_user_id=u.id
  WHERE u.id=actor AND u.deleted_at IS NULL AND NOT u.is_anonymous) THEN
  RAISE EXCEPTION 'Sign in to recover this request' USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_cancel IS NULL THEN RAISE EXCEPTION 'Choose a request to recover'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0)) THEN
  RETURN jsonb_build_object('request_id',p_request,'status','processing');
 END IF;
 SELECT result INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN RETURN jsonb_build_object('request_id',p_request,'status','committed','receipt',prior); END IF;
 SELECT cancelled_at INTO cancelled FROM phonix_private.v2_operation_cancellations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN RETURN jsonb_build_object('request_id',p_request,'status','cancelled','cancelled_at',cancelled); END IF;
 IF p_cancel THEN
  INSERT INTO phonix_private.v2_operation_cancellations(actor_id,request_id) VALUES(actor,p_request) RETURNING cancelled_at INTO cancelled;
  RETURN jsonb_build_object('request_id',p_request,'status','cancelled','cancelled_at',cancelled);
 END IF;
 RETURN jsonb_build_object('request_id',p_request,'status','unknown');
END $$;
REVOKE ALL ON FUNCTION public.phonix_operation_resolve(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_operation_resolve(uuid,boolean) TO authenticated;
REVOKE ALL ON FUNCTION phonix_private.v2_assert_request_open(uuid,uuid),phonix_private.v2_operation_insert_guard(),
 phonix_private.v2_operation_begin(uuid,text,jsonb),phonix_private.v2_operation_finish(uuid,text,jsonb,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;

-- Preserve each installed operation's payload, price policy, and lock order.
-- Insert the recheck immediately after the existing account lock. Anchors are
-- structural, with explicit drift detection; unrelated live settings survive.
DO $post_lock$
DECLARE item record; body text; marker text:='-- financial_recovery_post_lock';
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('public.phonix_transfer_confirm(uuid,uuid)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,q.recipient_id,tax_owner) ORDER BY auth_user_id FOR UPDATE;'),
  ('public.phonix_bill_pay(uuid,text,text,numeric,uuid)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN(actor,tax_owner) ORDER BY auth_user_id FOR UPDATE;'),
  ('public.phonix_card_issue(uuid,text,text,text,text)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_card_manage(uuid,uuid,text,text)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_card_funds(uuid,uuid,text,numeric)', 'SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_card_move(uuid,uuid,uuid,numeric)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_bank_create(uuid,text,text)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_bank_manage(uuid,uuid,text,text)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_bank_funds(uuid,uuid,text,numeric)', 'SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_loan_repay(uuid,uuid,numeric)', 'SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;'),
  ('public.phonix_legacy_card_claim(uuid,uuid,text)', 'PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;')
 ) AS x(signature,anchor) LOOP
  IF to_regprocedure(item.signature) IS NULL THEN RAISE EXCEPTION 'Required operation is missing: %',item.signature; END IF;
  body:=pg_get_functiondef(item.signature::regprocedure);
  IF position(marker IN body)>0 THEN CONTINUE; END IF;
  IF position(item.anchor IN body)=0 THEN RAISE EXCEPTION 'Account lock changed in %. Review before applying financial recovery',item.signature; END IF;
  body:=replace(body,item.anchor,item.anchor||E'\n '||marker||E'\n PERFORM phonix_private.v2_require_member();');
  EXECUTE body;
 END LOOP;
END $post_lock$;

-- Stock settlement historically acquired the account before its request lock.
-- Take the same request lock as recovery first, and recheck suspension after the
-- account lock, before scheduled-price or share/balance mutations.
CREATE OR REPLACE FUNCTION public.phonix_stock_trade(p_request uuid,p_stock uuid,p_side text,p_shares integer,p_price numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior jsonb; payload jsonb;
BEGIN
 IF p_side IS NULL OR p_side NOT IN ('buy','sell') THEN RAISE EXCEPTION 'Invalid trade action'; END IF;
 payload:=jsonb_build_object('kind','stock_'||p_side,'target',p_stock,'amount',NULL,'shares',p_shares,'expected_price',p_price);
 prior:=phonix_private.v2_operation_begin(p_request,'stock_'||p_side,payload);
 IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM phonix_private.v2_require_member();
 UPDATE phonix_private.v2_stock_catalog SET price_crs=scheduled_price_crs,scheduled_price_crs=NULL,scheduled_at=NULL WHERE stock_id=p_stock AND scheduled_at<=now();
 RETURN phonix_private.v2_settle(p_request,'stock_'||p_side,p_stock,NULL,p_shares,p_price);
END $$;

CREATE TABLE IF NOT EXISTS phonix_private.v2_transfer_reversals (
 original_actor_id uuid NOT NULL,
 original_request_id uuid NOT NULL,
 reversal_actor_id uuid,
 reversal_request_id uuid NOT NULL UNIQUE,
 reversal_scope text NOT NULL DEFAULT 'full' CHECK(reversal_scope='full'),
 principal_crs numeric(24,2) NOT NULL CHECK(principal_crs>0),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 500),
 legacy_link boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(original_actor_id,original_request_id),
 FOREIGN KEY(original_actor_id,original_request_id) REFERENCES phonix_private.v2_operations(actor_id,request_id)
);
ALTER TABLE phonix_private.v2_transfer_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE phonix_private.v2_transfer_reversals FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS v2_transfer_reversals_created_idx ON phonix_private.v2_transfer_reversals(created_at);

-- Attach the already executed ADB reversal only when its entire original and
-- compensation ledger match exactly. This inserts metadata, never money.
DO $legacy_link$
DECLARE original phonix_private.v2_operations; original_count integer; legs integer; compensating integer;
BEGIN
 SELECT count(*) INTO original_count FROM phonix_private.v2_operations
  WHERE request_id='55f4d07a-217d-4235-a0cf-07fc70fc71d8' AND kind='transfer';
 IF original_count=0 THEN RETURN; END IF;
 IF original_count<>1 THEN RAISE EXCEPTION 'Historical reversal reference is ambiguous'; END IF;
 SELECT * INTO original FROM phonix_private.v2_operations WHERE request_id='55f4d07a-217d-4235-a0cf-07fc70fc71d8' AND kind='transfer';
 IF EXISTS(SELECT 1 FROM phonix_private.v2_transfer_reversals WHERE original_actor_id=original.actor_id AND original_request_id=original.request_id
  AND reversal_request_id='a6b35d94-3980-529f-2438-ba517b2573fb') THEN RETURN; END IF;
 SELECT count(*) INTO legs FROM phonix_private.v2_account_journal WHERE request_id=original.request_id;
 SELECT count(*) INTO compensating FROM phonix_private.v2_account_journal WHERE request_id='a6b35d94-3980-529f-2438-ba517b2573fb';
 IF legs<>3 OR compensating<>3 OR (original.result->>'total_crs')::numeric<>1100000000 OR
  (original.result->>'amount_crs')::numeric<>100000000 OR EXISTS(
   SELECT 1 FROM (
    SELECT owner_id,sum(delta_crs) AS delta FROM phonix_private.v2_account_journal WHERE request_id=original.request_id GROUP BY owner_id
   ) a FULL JOIN (
    SELECT owner_id,sum(delta_crs) AS delta FROM phonix_private.v2_account_journal WHERE request_id='a6b35d94-3980-529f-2438-ba517b2573fb' AND kind='transfer_reversal' GROUP BY owner_id
   ) b USING(owner_id) WHERE a.delta IS NULL OR b.delta IS NULL OR a.delta+b.delta<>0
  ) OR coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE request_id IN
   (original.request_id,'a6b35d94-3980-529f-2438-ba517b2573fb') AND kind='transfer_fees'),0)<>0 THEN
  RAISE EXCEPTION 'Historical ADB reversal ledger changed; review its original and compensating entries';
 END IF;
 INSERT INTO phonix_private.v2_transfer_reversals(original_actor_id,original_request_id,reversal_request_id,principal_crs,reason,legacy_link,created_at)
 VALUES(original.actor_id,original.request_id,'a6b35d94-3980-529f-2438-ba517b2573fb',100000000,
  'Linked previously completed full transfer reversal',true,
  (SELECT min(created_at) FROM phonix_private.v2_account_journal WHERE request_id='a6b35d94-3980-529f-2438-ba517b2573fb'));
END $legacy_link$;

-- One canonical review determines both the displayed review and the locked
-- execution. Monetary legs come from immutable journals, never current fees.
CREATE OR REPLACE FUNCTION phonix_private.v2_transfer_reversal_review(p_original_actor uuid,p_original_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE original phonix_private.v2_operations; q phonix_private.v2_transfer_quotes;
 reversal phonix_private.v2_transfer_reversals; legs jsonb; account_sum numeric; treasury_delta numeric:=0;
 debit numeric; credit numeric; fees numeric; safe boolean:=true; detail text;
BEGIN
 SELECT * INTO original FROM phonix_private.v2_operations WHERE actor_id=p_original_actor AND request_id=p_original_request AND kind='transfer';
 IF NOT FOUND THEN RAISE EXCEPTION 'Completed transfer not found'; END IF;
 SELECT * INTO q FROM phonix_private.v2_transfer_quotes WHERE sender_id=p_original_actor AND completed_request=p_original_request;
 IF NOT FOUND THEN RAISE EXCEPTION 'This legacy transfer requires a separate ledger review'; END IF;
 debit:=(original.result->>'total_crs')::numeric; credit:=(original.result->>'net_crs')::numeric; fees:=debit-credit;
 IF debit IS NULL OR credit IS NULL OR debit<=0 OR credit<=0 OR fees<0 THEN RAISE EXCEPTION 'Original transfer amounts need review'; END IF;
 IF coalesce((SELECT sum(delta_crs) FROM phonix_private.v2_account_journal
  WHERE actor_id=p_original_actor AND request_id=p_original_request AND owner_id=p_original_actor AND kind='transfer'),0)<>-debit
 OR coalesce((SELECT sum(delta_crs) FROM phonix_private.v2_account_journal
  WHERE actor_id=p_original_actor AND request_id=p_original_request AND owner_id=q.recipient_id AND kind='transfer'),0)<>credit
 OR EXISTS(SELECT 1 FROM phonix_private.v2_account_journal WHERE actor_id=p_original_actor AND request_id=p_original_request
  AND (kind NOT IN ('transfer','tax_received') OR (delta_crs<0 AND owner_id<>p_original_actor))) THEN
  RAISE EXCEPTION 'Original transfer ledger does not match its receipt';
 END IF;
 SELECT sum(delta_crs) INTO account_sum FROM phonix_private.v2_account_journal WHERE actor_id=p_original_actor AND request_id=p_original_request;
 IF account_sum=0 THEN treasury_delta:=0;
 ELSIF account_sum=-fees AND coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations
  WHERE actor_id=p_original_actor AND request_id=p_original_request AND kind='transfer_fees'),0)=fees THEN treasury_delta:=-fees;
 ELSE RAISE EXCEPTION 'Original transfer legs do not reconcile'; END IF;
 SELECT jsonb_agg(jsonb_build_object('owner_id',j.owner_id,'username',a.username,'source','wallet',
  'original_delta_crs',j.delta::text,'reversal_delta_crs',(-j.delta)::text,'current_balance_crs',a.balance::text,
  'can_reverse',a.auth_user_id IS NOT NULL AND a.balance-j.delta>=0 AND a.balance-j.delta<1e22) ORDER BY j.owner_id),
  coalesce(bool_and(a.auth_user_id IS NOT NULL AND a.balance-j.delta>=0 AND a.balance-j.delta<1e22),false)
 INTO legs,safe
 FROM (SELECT owner_id,sum(delta_crs) AS delta FROM phonix_private.v2_account_journal
  WHERE actor_id=p_original_actor AND request_id=p_original_request GROUP BY owner_id) j
 LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.owner_id;
 IF treasury_delta<>0 THEN
  legs:=legs||jsonb_build_array(jsonb_build_object('username','CRS Treasury','source','treasury','original_delta_crs',(-treasury_delta)::text,
   'reversal_delta_crs',treasury_delta::text,'current_balance_crs',(SELECT available_crs::text FROM phonix_private.v2_treasury WHERE id=1),
   'can_reverse',coalesce((SELECT available_crs+treasury_delta>=0 FROM phonix_private.v2_treasury WHERE id=1),false)));
  safe:=safe AND coalesce((SELECT available_crs+treasury_delta>=0 FROM phonix_private.v2_treasury WHERE id=1),false);
 END IF;
 SELECT * INTO reversal FROM phonix_private.v2_transfer_reversals WHERE original_actor_id=p_original_actor AND original_request_id=p_original_request;
 IF FOUND THEN safe:=false; detail:='This transfer was already fully reversed';
 ELSIF NOT safe THEN detail:='A recipient or fee destination no longer has enough funds, or the refund would exceed an account limit'; END IF;
 RETURN jsonb_build_object('original_actor',p_original_actor,'original_request',p_original_request,
  'public_reference',phonix_private.v2_reference_text(p_original_request),'created_at',original.created_at,
  'sender',(SELECT username FROM phonix_private.v2_accounts WHERE auth_user_id=p_original_actor),
  'recipient',(SELECT username FROM phonix_private.v2_accounts WHERE auth_user_id=q.recipient_id),
  'amount_crs',q.amount_crs::text,'total_crs',debit::text,'net_crs',credit::text,
  'tax_crs',original.result->>'tax_crs','tariff_crs',original.result->>'tariff_crs',
  'reversed',reversal.original_request_id IS NOT NULL,'reversal_request',reversal.reversal_request_id,
  'reversal_reference',phonix_private.v2_reference_text(reversal.reversal_request_id),
  'legs',coalesce(legs,'[]'::jsonb),'treasury_delta_crs',treasury_delta::text,'can_reverse',safe,'reason',detail);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_transfer_review(p_reference text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); request uuid; sender uuid; matches integer;
 reference text:=btrim(p_reference);
BEGIN
 IF reference~*'^PP_[0-9]{1,20}$' THEN
  SELECT operation_id INTO request FROM phonix_private.v2_transaction_refs WHERE reference_no::text=substring(reference FROM 4);
 ELSIF reference~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN request:=reference::uuid;
 ELSE RAISE EXCEPTION 'Enter the full transaction UUID or its PP_ reference'; END IF;
 SELECT count(*) INTO matches FROM phonix_private.v2_operations WHERE request_id=request AND kind='transfer';
 IF matches<>1 THEN RAISE EXCEPTION 'Completed transfer not found or reference is ambiguous'; END IF;
 SELECT actor_id INTO sender FROM phonix_private.v2_operations WHERE request_id=request AND kind='transfer';
 RETURN phonix_private.v2_transfer_reversal_review(sender,request);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_transfer_reverse(p_request uuid,p_original_actor uuid,p_original_request uuid,p_reason text,p_expected_debit numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); prior jsonb; review jsonb; leg jsonb; result jsonb;
 payload jsonb:=jsonb_build_object('original_actor',p_original_actor,'original_request',p_original_request,'reason',btrim(p_reason),'expected_debit',p_expected_debit);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_transfer_reversal',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a reversal reason (3–500 characters)'; END IF;
 IF p_original_actor IS NULL OR p_original_request IS NULL OR p_request=p_original_request THEN RAISE EXCEPTION 'Choose a completed original transfer'; END IF;
 -- Different reversal request IDs still serialize against the one original.
 PERFORM 1 FROM phonix_private.v2_operations WHERE actor_id=p_original_actor AND request_id=p_original_request AND kind='transfer' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Completed transfer not found'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor OR auth_user_id IN (
  SELECT owner_id FROM phonix_private.v2_account_journal WHERE actor_id=p_original_actor AND request_id=p_original_request
 ) ORDER BY auth_user_id FOR UPDATE;
 PERFORM phonix_private.v2_require_admin();
 -- Treasury follows accounts, consistent with existing treasury operations.
 PERFORM 1 FROM phonix_private.v2_treasury WHERE id=1 FOR UPDATE;
 review:=phonix_private.v2_transfer_reversal_review(p_original_actor,p_original_request);
 IF NOT (review->>'can_reverse')::boolean THEN RAISE EXCEPTION '%',review->>'reason'; END IF;
 IF p_expected_debit IS NULL OR p_expected_debit IS DISTINCT FROM (review->>'total_crs')::numeric THEN
  RAISE EXCEPTION 'Review and confirm the exact original sender debit before reversing';
 END IF;
 FOR leg IN SELECT value FROM jsonb_array_elements(review->'legs') LOOP
  IF leg->>'source'='wallet' THEN
   PERFORM phonix_private.v2_record_event(p_request,'transfer_reversal','Full reversal of '||coalesce(review->>'public_reference',p_original_request::text)||': '||btrim(p_reason),
    p_original_actor,CASE WHEN (leg->>'reversal_delta_crs')::numeric>0 THEN 'received' ELSE 'sent' END);
   UPDATE phonix_private.v2_accounts SET balance=balance+(leg->>'reversal_delta_crs')::numeric,updated_at=now() WHERE auth_user_id=(leg->>'owner_id')::uuid;
  ELSE
   UPDATE phonix_private.v2_treasury SET available_crs=available_crs+(leg->>'reversal_delta_crs')::numeric,updated_at=now() WHERE id=1;
  END IF;
 END LOOP;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason)
 VALUES(actor,p_original_actor,p_request,'transfer_fees',-((review->>'total_crs')::numeric-(review->>'net_crs')::numeric),'Reversed transfer fees: '||btrim(p_reason));
 INSERT INTO phonix_private.v2_transfer_reversals(original_actor_id,original_request_id,reversal_actor_id,reversal_request_id,principal_crs,reason)
 VALUES(p_original_actor,p_original_request,actor,p_request,(review->>'amount_crs')::numeric,btrim(p_reason));
 result:=jsonb_build_object('original_actor',p_original_actor,'original_request',p_original_request,'original_reference',review->>'public_reference',
  'reversal_scope','full','amount_crs',review->>'amount_crs','refunded_crs',review->>'total_crs','reason',btrim(p_reason),
  'public_reference',phonix_private.v2_reference_text(p_request),'legs',review->'legs');
 INSERT INTO phonix_private.v2_admin_audit(actor_id,target_id,request_id,action,reason,before_data,after_data)
 VALUES(actor,p_original_actor,p_request,'full_transfer_reversal',btrim(p_reason),review,result);
 RETURN phonix_private.v2_operation_finish(p_request,'admin_transfer_reversal',payload,result);
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_transfer_reversal_review(uuid,uuid),
 public.phonix_admin_transfer_review(text),public.phonix_admin_transfer_reverse(uuid,uuid,uuid,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_admin_transfer_review(text),public.phonix_admin_transfer_reverse(uuid,uuid,uuid,text,numeric) TO authenticated;

-- Net-inflow rule: only unreversed net transfer principal retained over the
-- last 30 days supports borrowing. A round trip of any length contributes zero.
-- Activity scoring counts a counterparty/day once; repeated splitting cannot
-- inflate peer-days. Concentration is explicit, with no hidden volume haircut.
CREATE OR REPLACE FUNCTION phonix_private.v2_credit_snapshot(p_actor uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH transfers AS (
  SELECT CASE WHEN q.sender_id=p_actor THEN q.recipient_id ELSE q.sender_id END AS peer,
   CASE WHEN q.sender_id=p_actor THEN -q.amount_crs ELSE q.amount_crs END AS signed_amount,o.created_at
  FROM phonix_private.v2_transfer_quotes q JOIN phonix_private.v2_operations o
   ON o.actor_id=q.sender_id AND o.request_id=q.completed_request AND o.kind='transfer'
  WHERE (q.sender_id=p_actor OR q.recipient_id=p_actor) AND o.created_at>now()-interval '30 days'
   AND NOT EXISTS(SELECT 1 FROM phonix_private.v2_transfer_reversals r WHERE r.original_actor_id=o.actor_id AND r.original_request_id=o.request_id)
 ), peers AS (
  SELECT peer,sum(signed_amount) AS net_amount FROM transfers GROUP BY peer HAVING sum(signed_amount)<>0
 ), vol AS (
  SELECT greatest(0,coalesce(sum(net_amount),0)) AS qualifying,
   coalesce(sum(greatest(net_amount,0)),0) AS net_receipts,
   coalesce(max(greatest(net_amount,0)),0) AS largest_peer,
   count(*) FILTER(WHERE net_amount>0) AS contributing_peers FROM peers
 ), stats AS (
  SELECT coalesce(sum(abs(t.signed_amount)) FILTER(WHERE t.created_at>now()-interval '24 hours'),0) AS daily,
   coalesce(sum(abs(t.signed_amount)),0) AS gross,
   count(*) AS tx30,count(*) FILTER(WHERE t.created_at>now()-interval '24 hours') AS tx24,
   count(DISTINCT (t.peer,(t.created_at AT TIME ZONE 'UTC')::date)) FILTER(WHERE p.net_amount>0) AS peer_days,
   count(DISTINCT (t.created_at AT TIME ZONE 'UTC')::date) FILTER(WHERE p.net_amount>0) AS active_days
  FROM transfers t LEFT JOIN peers p ON p.peer=t.peer
 ), loans AS (
  SELECT coalesce(sum(amount_crs-repaid_crs) FILTER(WHERE status='active'),0) AS outstanding,
   count(*) AS total,count(*) FILTER(WHERE status='repaid' AND (term_months IS NULL OR repaid_at<=created_at+make_interval(months=>term_months))) AS ontime,
   count(*) FILTER(WHERE status='active' AND term_months IS NOT NULL AND repaid_crs<coalesce((SELECT max(round(amount_crs*n/term_months,2))
    FROM generate_series(1,term_months) AS x(n) WHERE created_at+make_interval(months=>n)<=now()),0)) AS overdue
  FROM phonix_private.v2_loans WHERE owner_id=p_actor
 ), age AS (
  SELECT greatest(0,extract(epoch FROM (now()-created_at))/86400) AS days FROM phonix_private.v2_accounts WHERE auth_user_id=p_actor
 ), calculated AS (
  SELECT greatest(1,least(99,floor(
   CASE WHEN vol.qualifying>0 THEN least(25,25*stats.peer_days/60.0)+least(20,20*stats.active_days/30.0) ELSE 0 END+
   least(25,25*ln(1+vol.qualifying)/ln(500000001.0))+
   CASE WHEN loans.total=0 THEN 10 ELSE greatest(0,20*loans.ontime::numeric/loans.total-5*loans.overdue) END+
   least(10,10*age.days/90.0))))::int AS value FROM stats,vol,loans,age
 ), score AS (
  SELECT coalesce(a.credit_score_override,c.value)::int AS value,c.value AS calculated_value,a.credit_score_override AS override_value
  FROM calculated c JOIN phonix_private.v2_accounts a ON a.auth_user_id=p_actor
 ), limits AS (SELECT round(500000000.0*power((score.value-1)/98.0,2),2) AS max_amount FROM score)
 SELECT jsonb_build_object('credit_score',score.value,'calculated_credit_score',score.calculated_value,'credit_score_override',score.override_value,
  'volume_30d_crs',vol.qualifying::text,'qualifying_rule','net_transfer_inflow_30d','gross_volume_30d_crs',stats.gross::text,
  'daily_volume_crs',stats.daily::text,'transactions_30d',stats.tx30,'transactions_24h',stats.tx24,
  'active_days',CASE WHEN vol.qualifying>0 THEN stats.active_days ELSE 0 END,'contributing_peers',vol.contributing_peers,
  'largest_peer_share_percent',round(CASE WHEN vol.net_receipts>0 THEN 100*vol.largest_peer/vol.net_receipts ELSE 0 END,2)::text,
  'outstanding_crs',loans.outstanding::text,'max_loan_crs',limits.max_amount::text,
  'eligible_loan_crs',round(greatest(0,least(limits.max_amount,3*vol.qualifying)-loans.outstanding),2)::text)
 FROM vol,stats,loans,score,limits
$$;

-- Modify only the transfer-reporting CTEs, preserving any installed Platinum
-- issuance accounting and treasury policy. Net volume excludes fully reversed
-- originals; gross and reversed amounts remain separately visible for audit.
DO $economy$
DECLARE body text; anchor text; replacement text;
BEGIN
 body:=pg_get_functiondef('public.phonix_crs_economy()'::regprocedure);
 IF position('reversed_transferred_crs' IN body)>0 THEN RETURN; END IF;
 anchor:=$old$SELECT (o.created_at AT TIME ZONE 'UTC')::date AS day,sum(q.amount_crs) AS amount FROM phonix_private.v2_transfer_quotes q$old$;
 replacement:=$new$SELECT (o.created_at AT TIME ZONE 'UTC')::date AS day,
   sum(q.amount_crs) FILTER(WHERE NOT EXISTS(SELECT 1 FROM phonix_private.v2_transfer_reversals r WHERE r.original_actor_id=o.actor_id AND r.original_request_id=o.request_id)) AS amount,
   sum(q.amount_crs) AS gross_amount,
   sum(q.amount_crs) FILTER(WHERE EXISTS(SELECT 1 FROM phonix_private.v2_transfer_reversals r WHERE r.original_actor_id=o.actor_id AND r.original_request_id=o.request_id)) AS reversed_amount
  FROM phonix_private.v2_transfer_quotes q$new$;
 IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Economy transfer reporting changed; review before applying reversal reporting'; END IF;
 body:=replace(body,anchor,replacement);
 anchor:='coalesce(c.amount,0) AS transferred';
 IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Economy series changed'; END IF;
 body:=replace(body,anchor,'coalesce(c.amount,0) AS transferred,coalesce(c.gross_amount,0) AS gross_transferred,coalesce(c.reversed_amount,0) AS reversed_transferred');
 anchor:=$old$'transferred_crs',transferred::text$old$;
 IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Economy history changed'; END IF;
 body:=replace(body,anchor,$new$'transferred_crs',transferred::text,'gross_transferred_crs',gross_transferred::text,'reversed_transferred_crs',reversed_transferred::text$new$);
 EXECUTE body;
END $economy$;

COMMIT;
