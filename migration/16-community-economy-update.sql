-- Apply once after feature_restoration, merchant_restoration and integrations_restoration.
-- This is additive: no account, role, existing balance, or prior loan is reset.
BEGIN;

-- Stable, globally unique references. UUIDs remain the internal keys.
CREATE TABLE IF NOT EXISTS phonix_private.v2_transaction_refs (
  operation_id uuid PRIMARY KEY,
  reference_no bigint GENERATED ALWAYS AS IDENTITY (START WITH 1000000000) UNIQUE NOT NULL
);
ALTER TABLE phonix_private.v2_transaction_refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE phonix_private.v2_transaction_refs FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON SEQUENCE phonix_private.v2_transaction_refs_reference_no_seq FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION phonix_private.v2_register_transaction_ref()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 INSERT INTO phonix_private.v2_transaction_refs(operation_id) VALUES(coalesce(NEW.request_id,NEW.event_id)) ON CONFLICT(operation_id) DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_register_transaction_ref() FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['v2_account_journal','v2_card_journal','v2_bank_journal'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS phonix_transaction_ref ON phonix_private.%I',t);
  EXECUTE format('CREATE TRIGGER phonix_transaction_ref AFTER INSERT ON phonix_private.%I FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_register_transaction_ref()',t);
  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON phonix_private.%I(owner_id,request_id)',t||'_owner_request_idx',t);
  EXECUTE format('INSERT INTO phonix_private.v2_transaction_refs(operation_id) SELECT DISTINCT coalesce(request_id,event_id) FROM phonix_private.%I ON CONFLICT(operation_id) DO NOTHING',t);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_reference_text(p_id uuid)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT 'PP_'||reference_no::text FROM phonix_private.v2_transaction_refs WHERE operation_id=p_id
$$;
REVOKE ALL ON FUNCTION phonix_private.v2_reference_text(uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Exact username availability and amount validation, without creating a quote
-- or revealing the other account's email, balance, id, or private information.
CREATE OR REPLACE FUNCTION public.phonix_transfer_validate(p_username text,p_amount numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); recipient uuid; terms jsonb; sender_balance numeric; normalized text;
BEGIN
 normalized:=ltrim(btrim(coalesce(p_username,'')),'@');
 IF normalized !~ '^[A-Za-z0-9_.-]{3,32}$' THEN RETURN jsonb_build_object('recipient_available',false,'amount_allowed',NULL,'reason','invalid_recipient'); END IF;
 SELECT auth_user_id INTO recipient FROM phonix_private.v2_accounts WHERE lower(username)=lower(normalized);
 IF recipient IS NULL OR recipient=actor OR NOT phonix_private.v2_account_available(recipient) THEN
   RETURN jsonb_build_object('recipient_available',false,'amount_allowed',NULL,'reason','invalid_recipient');
 END IF;
 IF p_amount IS NULL THEN RETURN jsonb_build_object('recipient_available',true,'amount_allowed',NULL); END IF;
 BEGIN terms:=phonix_private.v2_transfer_terms(actor,recipient,p_amount);
 EXCEPTION WHEN raise_exception OR numeric_value_out_of_range THEN
   RETURN jsonb_build_object('recipient_available',true,'amount_allowed',false,'reason','invalid_amount');
 END;
 SELECT balance INTO sender_balance FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 RETURN jsonb_build_object('recipient_available',true,'amount_allowed',sender_balance>=(terms->>'total_crs')::numeric,
 'reason',CASE WHEN sender_balance<(terms->>'total_crs')::numeric THEN 'insufficient_funds' ELSE 'ok' END);
END $$;
REVOKE ALL ON FUNCTION public.phonix_transfer_validate(text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_transfer_validate(text,numeric) TO authenticated;

-- Existing loans stay on their original terms. Only newly issued loans
-- have scheduled repayment dates, with no automatic debits or interest.
ALTER TABLE phonix_private.v2_loans ADD COLUMN IF NOT EXISTS term_months integer;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='phonix_private.v2_loans'::regclass AND conname='v2_loan_term_valid') THEN
  ALTER TABLE phonix_private.v2_loans ADD CONSTRAINT v2_loan_term_valid CHECK(term_months IS NULL OR term_months IN (3,6,12,24,36));
 END IF;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_credit_snapshot(p_actor uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 WITH transfers AS (
  SELECT CASE WHEN q.sender_id=p_actor THEN q.recipient_id ELSE q.sender_id END AS peer,
    CASE WHEN q.sender_id=p_actor THEN -q.amount_crs ELSE q.amount_crs END AS signed_amount,
    o.created_at
  FROM phonix_private.v2_transfer_quotes q JOIN phonix_private.v2_operations o
  ON o.actor_id=q.sender_id AND o.request_id=q.completed_request AND o.kind='transfer'
  WHERE (q.sender_id=p_actor OR q.recipient_id=p_actor) AND o.created_at>now()-interval '30 days'
 ), peers AS (
  SELECT peer,sum(signed_amount) AS net_amount FROM transfers GROUP BY peer HAVING sum(signed_amount)<>0
 ), vol AS (
  SELECT coalesce(sum(abs(net_amount)),0) AS qualifying FROM peers
 ), stats AS (
  SELECT coalesce(sum(abs(t.signed_amount)) FILTER(WHERE t.created_at>now()-interval '24 hours'),0) AS daily,
   count(*) AS tx30,count(*) FILTER(WHERE t.created_at>now()-interval '24 hours') AS tx24,
   count(DISTINCT (t.peer,(t.created_at AT TIME ZONE 'UTC')::date)) FILTER(WHERE p.peer IS NOT NULL) AS peer_days,
   count(DISTINCT (t.created_at AT TIME ZONE 'UTC')::date) FILTER(WHERE p.peer IS NOT NULL) AS active_days
  FROM transfers t LEFT JOIN peers p ON p.peer=t.peer
 ), loans AS (
  SELECT coalesce(sum(amount_crs-repaid_crs) FILTER(WHERE status='active'),0) AS outstanding,
    count(*) AS total, count(*) FILTER(WHERE status='repaid' AND (term_months IS NULL OR repaid_at<=created_at+make_interval(months=>term_months))) AS ontime,
    count(*) FILTER(WHERE status='active' AND term_months IS NOT NULL AND repaid_crs<coalesce((SELECT max(round(amount_crs*n/term_months,2)) FROM generate_series(1,term_months) AS x(n) WHERE created_at+make_interval(months=>n)<=now()),0)) AS overdue
  FROM phonix_private.v2_loans WHERE owner_id=p_actor
 ), age AS (
  SELECT greatest(0,extract(epoch FROM (now()-created_at))/86400) AS days FROM phonix_private.v2_accounts WHERE auth_user_id=p_actor
 ), score AS (
  SELECT greatest(1,least(99,floor(least(25,25*stats.peer_days/60.0)+least(25,25*ln(1+vol.qualifying)/ln(500000001.0))+
    least(20,20*stats.active_days/30.0)+CASE WHEN loans.total=0 THEN 10 ELSE greatest(0,20*loans.ontime::numeric/loans.total-5*loans.overdue) END+
    least(10,10*age.days/90.0))))::int AS value
  FROM stats,vol,loans,age
 ), limits AS (SELECT round(500000000.0*power((score.value-1)/98.0,2),2) AS max_amount FROM score)
 SELECT jsonb_build_object('credit_score',score.value,'volume_30d_crs',vol.qualifying::text,'daily_volume_crs',stats.daily::text,
 'transactions_30d',stats.tx30,'transactions_24h',stats.tx24,'active_days',stats.active_days,'outstanding_crs',loans.outstanding::text,
 'max_loan_crs',limits.max_amount::text,'eligible_loan_crs',round(greatest(0,least(limits.max_amount,3*vol.qualifying)-loans.outstanding),2)::text)
 FROM vol,stats,loans,score,limits
$$;
REVOKE ALL ON FUNCTION phonix_private.v2_credit_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION phonix_private.v2_issue_term_loan(p_request uuid,p_amount numeric,p_term integer,p_legacy_call boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); snap jsonb; lid uuid; prior jsonb; payload jsonb;
BEGIN
 payload:=jsonb_build_object('amount',p_amount);
 IF NOT p_legacy_call THEN payload:=payload||jsonb_build_object('term_months',p_term); END IF;
 prior:=phonix_private.v2_operation_begin(p_request,'loan_request',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_term IS NULL OR p_term NOT IN (3,6,12,24,36) THEN RAISE EXCEPTION 'Select a supported repayment period'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM phonix_private.v2_require_member();
 snap:=phonix_private.v2_credit_snapshot(actor);
 IF snap IS NULL OR p_amount>500000000 OR p_amount>(snap->>'eligible_loan_crs')::numeric THEN RAISE EXCEPTION 'Amount exceeds your current eligible loan limit'; END IF;
 INSERT INTO phonix_private.v2_loans(owner_id,amount_crs,credit_score_at_issue,term_months) VALUES(actor,p_amount,(snap->>'credit_score')::int,p_term) RETURNING id INTO lid;
 PERFORM phonix_private.v2_record_event(p_request,'loan','PhonixPay loan disbursement',NULL,'received');
 UPDATE phonix_private.v2_accounts SET balance=balance+p_amount WHERE auth_user_id=actor;
 RETURN phonix_private.v2_operation_finish(p_request,'loan_request',payload,jsonb_build_object('loan_id',lid,'amount_crs',p_amount::text,'credit_score',snap->'credit_score','term_months',p_term));
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_issue_term_loan(uuid,numeric,integer,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.phonix_loan_request(p_request uuid,p_amount numeric)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT phonix_private.v2_issue_term_loan(p_request,p_amount,12,true)
$$;
CREATE OR REPLACE FUNCTION public.phonix_loan_request_term(p_request uuid,p_amount numeric,p_term_months integer)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT phonix_private.v2_issue_term_loan(p_request,p_amount,p_term_months,false)
$$;
CREATE OR REPLACE FUNCTION public.phonix_my_loans()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('snapshot',phonix_private.v2_credit_snapshot(actor),'loans',coalesce((SELECT jsonb_agg(jsonb_build_object(
 'id',l.id,'amount_crs',l.amount_crs::text,'repaid_crs',l.repaid_crs::text,'status',l.status,'credit_score_at_issue',l.credit_score_at_issue,
 'created_at',l.created_at,'repaid_at',l.repaid_at,'term_months',l.term_months,
 'due_at',CASE WHEN l.term_months IS NOT NULL THEN l.created_at+make_interval(months=>l.term_months) END,
 'monthly_crs',CASE WHEN l.term_months IS NOT NULL THEN (ceil(l.amount_crs*100/l.term_months)/100)::text END,
 'next_due_at',schedule.next_due_at,'overdue_crs',CASE WHEN l.term_months IS NOT NULL THEN greatest(0,coalesce(schedule.due_amount,0)-l.repaid_crs)::text END)
 ORDER BY l.created_at DESC,l.id) FROM phonix_private.v2_loans l
 LEFT JOIN LATERAL (SELECT min(l.created_at+make_interval(months=>n)) FILTER(WHERE round(l.amount_crs*n/l.term_months,2)>l.repaid_crs) AS next_due_at,
 max(round(l.amount_crs*n/l.term_months,2)) FILTER(WHERE l.created_at+make_interval(months=>n)<=now()) AS due_amount FROM generate_series(1,l.term_months) AS x(n)) schedule ON true
 WHERE l.owner_id=actor),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.phonix_loan_request(uuid,numeric),public.phonix_loan_request_term(uuid,numeric,integer),public.phonix_my_loans() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_loan_request(uuid,numeric),public.phonix_loan_request_term(uuid,numeric,integer),public.phonix_my_loans() TO authenticated;

-- Opening issuance is an internal CRS economy statistic, not a balance credit.
-- Actual payouts and reserves still use the existing audited ledger.
CREATE TABLE IF NOT EXISTS phonix_private.v2_economy_policy (
 id smallint PRIMARY KEY CHECK(id=1), opening_issued_crs numeric(24,2) NOT NULL CHECK(opening_issued_crs>=0),
 effective_at timestamptz NOT NULL DEFAULT now(), daily_target numeric(24,2) NOT NULL DEFAULT 375000 CHECK(daily_target BETWEEN 250000 AND 500000)
);
ALTER TABLE phonix_private.v2_economy_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE phonix_private.v2_economy_policy FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO phonix_private.v2_economy_policy(id,opening_issued_crs) VALUES(1,56500000000) ON CONFLICT(id) DO NOTHING;
CREATE OR REPLACE FUNCTION public.phonix_crs_economy()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_manager(); result jsonb;
BEGIN
 WITH policy AS (SELECT * FROM phonix_private.v2_economy_policy WHERE id=1), days AS (
  SELECT d::date AS day FROM generate_series((now() AT TIME ZONE 'UTC')::date-13,(now() AT TIME ZONE 'UTC')::date,'1 day'::interval) AS x(d)
 ), issuance AS (
  SELECT (created_at AT TIME ZONE 'UTC')::date AS day,sum(amount_crs) AS amount FROM phonix_private.v2_treasury_operations,policy
   WHERE kind='fund' AND created_at>=effective_at AND created_at>=((now() AT TIME ZONE 'UTC')::date-13)::timestamp AT TIME ZONE 'UTC' GROUP BY 1
 ), circulation AS (
  SELECT (o.created_at AT TIME ZONE 'UTC')::date AS day,sum(q.amount_crs) AS amount FROM phonix_private.v2_transfer_quotes q
  JOIN phonix_private.v2_operations o ON o.actor_id=q.sender_id AND o.request_id=q.completed_request AND o.kind='transfer'
  WHERE o.created_at>=((now() AT TIME ZONE 'UTC')::date-13)::timestamp AT TIME ZONE 'UTC' GROUP BY 1
 ), series AS (
  SELECT d.day,coalesce(i.amount,0) AS printed,coalesce(c.amount,0) AS transferred
  FROM days d LEFT JOIN issuance i USING(day) LEFT JOIN circulation c USING(day)
 ), metrics AS (
  SELECT coalesce(sum(printed),0) AS printed_14d,coalesce(sum(transferred),0) AS transfer_14d,
    coalesce(max(printed) FILTER(WHERE day=(now() AT TIME ZONE 'UTC')::date),0) AS today,
    coalesce(max(transferred) FILTER(WHERE day=(now() AT TIME ZONE 'UTC')::date),0) AS volume_today FROM series
 ) SELECT jsonb_build_object('total_issued_crs',(p.opening_issued_crs+coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind='fund' AND created_at>=p.effective_at),0))::text,
 'daily_target_crs',p.daily_target::text,'minimum_crs','250000','maximum_crs','500000','printed_today_crs',m.today::text,
 'printing_remaining_crs',greatest(0,500000-m.today)::text,'volume_today_crs',m.volume_today::text,
 'pressure_usd',round(least(99.99,greatest(0,(m.transfer_14d-m.printed_14d)/greatest(p.daily_target,1)/14)*0.01),2)::text,
 'health_score',greatest(0,least(100,round(100-30*greatest(0,m.transfer_14d-m.printed_14d)/greatest(1,m.transfer_14d,p.daily_target)-10*greatest(0,250000-m.today)/250000)))::int,
 'history',(SELECT jsonb_agg(jsonb_build_object('day',day,'printed_crs',printed::text,'transferred_crs',transferred::text) ORDER BY day) FROM series)) INTO result
 FROM policy p,metrics m;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.phonix_crs_economy() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_crs_economy() TO authenticated;

-- Preserve original manager authorization, locks, payout limits and idempotency.
CREATE OR REPLACE FUNCTION public.phonix_crs_operate(p_request uuid,p_action text,p_amount numeric,p_username text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_manager(); target uuid; treasury numeric; used numeric; prior jsonb; printed_today numeric;
 payload jsonb:=jsonb_build_object('action',p_action,'amount',p_amount,'username',p_username,'reason',p_reason);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'crs_operation',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_action IS NULL OR p_action NOT IN ('fund','distribute') THEN RAISE EXCEPTION 'Invalid treasury action'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 240 THEN RAISE EXCEPTION 'Enter a reason (3–240 characters)'; END IF;
 IF p_action='distribute' THEN
  SELECT auth_user_id INTO target FROM phonix_private.v2_accounts WHERE lower(username)=lower(ltrim(btrim(p_username),'@'));
  IF target IS NULL OR target=actor THEN RAISE EXCEPTION 'Choose another registered account'; END IF;
 END IF;
 -- The manager's account row serializes the rolling funding window. Acquire all
 -- account rows in UUID order before manager/treasury rows to match transfers.
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,target) ORDER BY auth_user_id FOR UPDATE;
 PERFORM phonix_private.v2_require_manager();
 IF NOT phonix_private.v2_is_admin() THEN
  PERFORM 1 FROM phonix_private.v2_managers WHERE owner_id=actor AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Manager access revoked' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT available_crs INTO treasury FROM phonix_private.v2_treasury WHERE id=1 FOR UPDATE;
 IF p_action='fund' THEN
  SELECT coalesce(sum(o.amount_crs),0) INTO printed_today FROM phonix_private.v2_treasury_operations o,phonix_private.v2_economy_policy p WHERE o.kind='fund' AND o.created_at>=p.effective_at AND (o.created_at AT TIME ZONE 'UTC')::date=(now() AT TIME ZONE 'UTC')::date;
  IF printed_today+p_amount>500000 THEN RAISE EXCEPTION 'Daily CRS printing limit is 500,000 CRS'; END IF;
  UPDATE phonix_private.v2_treasury SET available_crs=available_crs+p_amount,updated_at=now() WHERE id=1;
 ELSE
  IF NOT phonix_private.v2_account_available(target) THEN RAISE EXCEPTION 'Recipient unavailable'; END IF;
  SELECT coalesce(sum(amount_crs),0) INTO used FROM phonix_private.v2_treasury_operations WHERE actor_id=actor AND kind='distribute' AND created_at>=now()-interval '3 hours';
  IF used+p_amount>10000000 THEN RAISE EXCEPTION 'Three-hour funding limit exceeded'; END IF;
  IF treasury<p_amount THEN RAISE EXCEPTION 'Insufficient treasury funds'; END IF;
  UPDATE phonix_private.v2_treasury SET available_crs=available_crs-p_amount,updated_at=now() WHERE id=1;
  PERFORM phonix_private.v2_record_event(p_request,'treasury_funding','PhonixPay Payouts Sent it',NULL,'received');
  UPDATE phonix_private.v2_accounts SET balance=balance+p_amount WHERE auth_user_id=target;
 END IF;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES(actor,target,p_request,p_action,p_amount,btrim(p_reason));
 RETURN phonix_private.v2_operation_finish(p_request,'crs_operation',payload,jsonb_build_object('amount_crs',p_amount::text,'treasury_crs',CASE WHEN p_action='fund' THEN (treasury+p_amount)::text ELSE (treasury-p_amount)::text END));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_activity()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); result jsonb;
BEGIN
 WITH activity AS (
  SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'account'::text AS source
   FROM phonix_private.v2_account_journal j WHERE j.owner_id=actor
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'card'::text
   FROM phonix_private.v2_card_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('card_deposit','card_withdraw','card_move')
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'bank'::text
   FROM phonix_private.v2_bank_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('bank_deposit','bank_withdraw')
 ), recent AS (SELECT * FROM activity ORDER BY created_at DESC,event_id DESC LIMIT 100)
 SELECT jsonb_build_object(
  'credits_crs',coalesce((SELECT sum(delta_crs) FROM activity WHERE delta_crs>0 AND created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
   AND kind NOT IN ('card_deposit','card_withdraw','bank_deposit','bank_withdraw','card_move')),0)::text,
  'debits_crs',coalesce((SELECT sum(-delta_crs) FROM activity WHERE delta_crs<0 AND created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
   AND kind NOT IN ('card_deposit','card_withdraw','bank_deposit','bank_withdraw','card_move')),0)::text,
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'public_reference',phonix_private.v2_reference_text(coalesce(j.request_id,j.event_id)),'kind',j.kind,'delta_crs',j.delta_crs::text,
   'balance_crs',j.after_crs::text,'created_at',j.created_at,'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),
   'counterparty',CASE WHEN j.kind='treasury_funding' THEN 'PhonixPay Payouts' ELSE a.username END,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
   ORDER BY j.created_at DESC,j.event_id DESC) FROM recent j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_transaction_lookup(p_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); lookup uuid; result jsonb;
BEGIN
 IF btrim(p_id)~*'^PP_[0-9]{1,18}$' THEN
  SELECT operation_id INTO lookup FROM phonix_private.v2_transaction_refs WHERE reference_no=substring(btrim(p_id) from 4)::bigint;
 ELSIF btrim(p_id)~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN lookup:=btrim(p_id)::uuid;
 ELSE RAISE EXCEPTION 'Enter a PP_ reference or full transaction ID'; END IF;
 IF lookup IS NULL THEN RETURN jsonb_build_object('items','[]'::jsonb); END IF;
 WITH activity AS (
  SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'account'::text AS source
   FROM phonix_private.v2_account_journal j WHERE j.owner_id=actor AND (j.event_id=lookup OR j.request_id=lookup)
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'card'::text
   FROM phonix_private.v2_card_journal j WHERE j.owner_id=actor AND (j.event_id=lookup OR j.request_id=lookup) AND j.kind NOT IN ('card_deposit','card_withdraw','card_move')
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'bank'::text
   FROM phonix_private.v2_bank_journal j WHERE j.owner_id=actor AND (j.event_id=lookup OR j.request_id=lookup) AND j.kind NOT IN ('bank_deposit','bank_withdraw')
 ) SELECT jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'public_reference',phonix_private.v2_reference_text(coalesce(j.request_id,j.event_id)),'kind',j.kind,
  'delta_crs',j.delta_crs::text,'balance_crs',j.after_crs::text,'created_at',j.created_at,'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),
  'counterparty',CASE WHEN j.kind='treasury_funding' THEN 'PhonixPay Payouts' ELSE a.username END,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
  ORDER BY j.created_at DESC,j.event_id DESC),'[]'::jsonb)) INTO result
 FROM activity j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_transaction_reference(p_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.phonix_transaction_lookup(p_id::text)->'items'->0->>'public_reference'
$$;
REVOKE ALL ON FUNCTION public.phonix_transaction_reference(uuid),public.phonix_my_activity(),public.phonix_transaction_lookup(text),public.phonix_crs_operate(uuid,text,numeric,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_transaction_reference(uuid),public.phonix_my_activity(),public.phonix_transaction_lookup(text),public.phonix_crs_operate(uuid,text,numeric,text,text) TO authenticated;

-- Fail if new grants or historical reference coverage are incomplete.
DO $$ BEGIN
 IF has_function_privilege('anon','public.phonix_transfer_validate(text,numeric)','EXECUTE') OR has_function_privilege('anon','public.phonix_loan_request_term(uuid,numeric,integer)','EXECUTE') OR has_function_privilege('anon','public.phonix_crs_economy()','EXECUTE') OR has_function_privilege('anon','public.phonix_transaction_reference(uuid)','EXECUTE') OR has_table_privilege('authenticated','phonix_private.v2_transaction_refs','SELECT') THEN RAISE EXCEPTION 'Unexpected public privilege'; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_account_journal j LEFT JOIN phonix_private.v2_transaction_refs r ON r.operation_id=coalesce(j.request_id,j.event_id) WHERE r.operation_id IS NULL) THEN RAISE EXCEPTION 'Missing transaction reference'; END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
