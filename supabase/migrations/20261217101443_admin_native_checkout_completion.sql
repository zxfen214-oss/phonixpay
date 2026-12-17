-- PhonixPay admin and native card checkout completion.
-- Project: fmodxlwlybwqnptaizkg. Apply this file once, before its frontend.
-- This is a delta against the installed community + checkout/tax release.
-- Do not replay historical migrations or execute test fixtures on the hosted project.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';
SELECT pg_advisory_xact_lock(hashtextextended('phonixpay:admin-native-checkout:20261217101443',0));
DO $preflight$
DECLARE required text;
BEGIN
 FOREACH required IN ARRAY ARRAY[
  'phonix_private.v2_accounts','phonix_private.v2_cards',
  'phonix_private.v2_card_products','phonix_private.v2_operations',
  'phonix_private.v2_treasury','phonix_private.v2_treasury_operations',
  'phonix_private.v2_economy_policy','phonix_private.v2_admin_audit',
  'phonix_private.v2_checkouts','phonix_private.v2_checkout_payments',
  'phonix_private.v2_api_payment_sessions','phonix_private.v2_tax_destination',
  'storage.objects','storage.buckets'
 ] LOOP
  IF to_regclass(required) IS NULL THEN
   RAISE EXCEPTION 'Required installed release object is missing: %',required;
  END IF;
 END LOOP;
 IF to_regclass('phonix_private.v2_native_checkout_requests') IS NOT NULL THEN
  RAISE EXCEPTION 'Native checkout is already installed. Inspect the release state instead of replaying this migration';
 END IF;
END $preflight$;

-- Admin configuration, payouts, card artwork and treasury issuance.
-- Apply as one transaction before publishing the matching frontend.
-- Historical accounts, journal entries and region rows are retained.
ALTER TABLE phonix_private.v2_accounts
  ADD COLUMN IF NOT EXISTS credit_score_override smallint
  CHECK (credit_score_override BETWEEN 1 AND 99);
ALTER TABLE phonix_private.v2_card_products
  ADD COLUMN IF NOT EXISTS artwork_url text;
UPDATE phonix_private.v2_regions SET enabled=false
 WHERE code IN ('CR','BCC','CV','NMC');
UPDATE phonix_private.v2_card_products SET is_active=false,updated_at=now()
 WHERE region IN ('CR','BCC','CV','NMC') AND is_active;

CREATE OR REPLACE FUNCTION phonix_private.v2_credit_snapshot(p_actor uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
 ), calculated AS (
  SELECT greatest(1,least(99,floor(least(25,25*stats.peer_days/60.0)+least(25,25*ln(1+vol.qualifying)/ln(500000001.0))+
    least(20,20*stats.active_days/30.0)+CASE WHEN loans.total=0 THEN 10 ELSE greatest(0,20*loans.ontime::numeric/loans.total-5*loans.overdue) END+
    least(10,10*age.days/90.0))))::int AS value
  FROM stats,vol,loans,age
 ), score AS (
  SELECT coalesce(a.credit_score_override,c.value)::int AS value,c.value AS calculated_value,
    a.credit_score_override AS override_value
  FROM calculated c JOIN phonix_private.v2_accounts a ON a.auth_user_id=p_actor
 ), limits AS (SELECT round(500000000.0*power((score.value-1)/98.0,2),2) AS max_amount FROM score)
 SELECT jsonb_build_object('credit_score',score.value,'calculated_credit_score',score.calculated_value,'credit_score_override',score.override_value,'volume_30d_crs',vol.qualifying::text,'daily_volume_crs',stats.daily::text,
 'transactions_30d',stats.tx30,'transactions_24h',stats.tx24,'active_days',stats.active_days,'outstanding_crs',loans.outstanding::text,
 'max_loan_crs',limits.max_amount::text,'eligible_loan_crs',round(greatest(0,least(limits.max_amount,3*vol.qualifying)-loans.outstanding),2)::text)
 FROM vol,stats,loans,score,limits
$function$;

CREATE OR REPLACE FUNCTION public.phonix_admin_account_update(p_request uuid, p_target uuid, p_changes jsonb, p_reason text, p_expected_balance numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_admin(); before_row phonix_private.v2_accounts; after_row phonix_private.v2_accounts;
 desired numeric; score_override numeric; salary numeric; frequency text; next_salary timestamptz; rg text; prior jsonb; payload jsonb:=jsonb_build_object('target',p_target,'changes',p_changes,'reason',p_reason,'expected_balance',p_expected_balance);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_account_update',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_changes IS NULL OR jsonb_typeof(p_changes)<>'object' OR p_changes='{}'::jsonb OR
 EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN ('username','region','balance','account_type','status','salary_crs','salary_frequency','credit_score_override')) THEN RAISE EXCEPTION 'Invalid account changes'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter an audit reason (3–500 characters)'; END IF;
 SELECT * INTO before_row FROM phonix_private.v2_accounts WHERE auth_user_id=p_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 IF p_changes?'username' AND (p_changes->>'username' IS NULL OR btrim(p_changes->>'username')!~'^[A-Za-z0-9_.-]{3,32}$') THEN RAISE EXCEPTION 'Invalid username'; END IF;
 IF p_changes?'region' THEN
  rg:=phonix_private.v2_region(p_changes->>'region');
  IF rg IN ('CR','BCC','CV','NMC') OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg) THEN RAISE EXCEPTION 'Choose an available region'; END IF;
 ELSE rg:=before_row.region; END IF;
 IF p_changes?'account_type' AND (p_changes->>'account_type' IS NULL OR p_changes->>'account_type' NOT IN ('checking','business')) THEN RAISE EXCEPTION 'Invalid account type'; END IF;
 IF p_changes?'status' AND (p_changes->>'status' IS NULL OR p_changes->>'status' NOT IN ('active','suspended')) THEN RAISE EXCEPTION 'Invalid account status'; END IF;
 IF p_target=actor AND p_changes->>'status'='suspended' THEN RAISE EXCEPTION 'You cannot suspend your own administrator account'; END IF;
 score_override:=before_row.credit_score_override;
 IF p_changes?'credit_score_override' THEN
  IF p_changes->'credit_score_override'='null'::jsonb THEN score_override:=NULL;
  ELSE
   IF jsonb_typeof(p_changes->'credit_score_override') NOT IN ('number','string') OR
      coalesce(p_changes->>'credit_score_override','')!~'^[0-9]{1,2}$' THEN
    RAISE EXCEPTION 'Credit score must be an integer from 1 to 99, or null for automatic';
   END IF;
   score_override:=(p_changes->>'credit_score_override')::numeric;
   IF score_override NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'Credit score must be an integer from 1 to 99, or null for automatic';
   END IF;
  END IF;
 END IF;
 desired:=before_row.balance;
 IF p_changes?'balance' THEN
  desired:=(p_changes->>'balance')::numeric;
  IF desired IS NULL OR desired::text IN ('NaN','Infinity','-Infinity') OR desired<0 OR desired>=1e22 OR desired<>round(desired,2) THEN RAISE EXCEPTION 'Invalid balance'; END IF;
  IF p_expected_balance IS DISTINCT FROM before_row.balance THEN RAISE EXCEPTION 'Balance changed since you opened this account. Refresh and review it again'; END IF;
 END IF;
 salary:=CASE WHEN p_changes?'salary_crs' THEN (p_changes->>'salary_crs')::numeric ELSE before_row.salary_crs END;
 frequency:=CASE WHEN p_changes?'salary_frequency' THEN p_changes->>'salary_frequency' ELSE before_row.salary_frequency END;
 IF salary IS NULL OR salary::text IN ('NaN','Infinity','-Infinity') OR salary<0 OR salary>=1e22 OR salary<>round(salary,2) THEN RAISE EXCEPTION 'Invalid salary amount'; END IF;
 IF frequency IS NULL OR phonix_private.v2_salary_interval(frequency) IS NULL THEN RAISE EXCEPTION 'Invalid salary frequency'; END IF;
 next_salary:=CASE WHEN salary=0 THEN NULL WHEN salary IS DISTINCT FROM before_row.salary_crs OR frequency IS DISTINCT FROM before_row.salary_frequency OR before_row.salary_next_at IS NULL
 THEN now()+phonix_private.v2_salary_interval(frequency) ELSE before_row.salary_next_at END;
 PERFORM phonix_private.v2_record_event(p_request,'admin_adjustment','Administrator adjustment: '||btrim(p_reason),actor);
 UPDATE phonix_private.v2_accounts SET username=coalesce(btrim(p_changes->>'username'),username),region=rg,balance=desired,
 account_type=coalesce(p_changes->>'account_type',account_type),status=coalesce(p_changes->>'status',status),
 salary_crs=salary,salary_frequency=frequency,salary_next_at=next_salary,credit_score_override=score_override::smallint,updated_at=now()
 WHERE auth_user_id=p_target RETURNING * INTO after_row;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,target_id,request_id,action,reason,before_data,after_data)
 VALUES(actor,p_target,p_request,'account_update',btrim(p_reason),to_jsonb(before_row)||jsonb_build_object('balance',before_row.balance::text,'salary_crs',before_row.salary_crs::text),to_jsonb(after_row)||jsonb_build_object('balance',after_row.balance::text,'salary_crs',after_row.salary_crs::text));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_account_update',payload,jsonb_build_object('target',p_target,'balance_crs',after_row.balance::text,'credit_score_override',after_row.credit_score_override,'credit_score',(phonix_private.v2_credit_snapshot(p_target)->>'credit_score')::int));
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_admin_snapshot(p_query text DEFAULT ''::text, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_admin(); term text:=btrim(coalesce(p_query,'')); result jsonb; checkouts jsonb:='[]'::jsonb;
BEGIN
 IF length(term)>120 OR p_limit NOT BETWEEN 1 AND 100 OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Invalid search window'; END IF;
 IF to_regclass('phonix_private.v2_checkouts') IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'product_name',c.product_name,'username',a.username,'price_crs',c.price::text,
  'active',c.is_active,'code',c.checkout_code,'payment_count',(SELECT count(*) FROM phonix_private.v2_checkout_payments p WHERE p.checkout_id=c.id),'created_at',c.created_at) ORDER BY c.created_at DESC),'[]'::jsonb)
  INTO checkouts FROM (SELECT * FROM phonix_private.v2_checkouts WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 250)c JOIN phonix_private.v2_accounts a ON a.auth_user_id=c.owner_id;
 END IF;
 SELECT jsonb_build_object('stats',jsonb_build_object('user_count',(SELECT count(*) FROM phonix_private.v2_accounts),
 'total_balance_crs',coalesce((SELECT sum(balance) FROM phonix_private.v2_accounts),0)::text,
 'card_count',(SELECT count(*) FROM phonix_private.v2_cards WHERE deleted_at IS NULL),
 'loan_outstanding_crs',coalesce((SELECT sum(amount_crs-repaid_crs) FROM phonix_private.v2_loans WHERE status='active'),0)::text,
 'transaction_count',(SELECT count(*) FROM phonix_private.v2_account_journal)),
 'users',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.auth_user_id,'username',a.username,'email',u.email,'region',a.region,'balance',a.balance::text,
 'role',CASE WHEN EXISTS(SELECT 1 FROM phonix_private.v2_admins x WHERE x.auth_user_id=a.auth_user_id) AND lower(u.email)='mahmedkhan1@icloud.com' THEN 'admin' ELSE 'user' END,
 'credit_score_override',a.credit_score_override,'credit_score',(phonix_private.v2_credit_snapshot(a.auth_user_id)->>'credit_score')::int,
 'account_type',a.account_type,'status',a.status,'avatar_url',a.avatar_url,'created_at',a.created_at,
 'salary_crs',a.salary_crs::text,'salary_frequency',a.salary_frequency,'salary_next_at',a.salary_next_at,'salary_last_at',a.salary_last_at,
 'card_count',(SELECT count(*) FROM phonix_private.v2_cards c WHERE c.owner_id=a.auth_user_id AND c.deleted_at IS NULL),
 'loan_outstanding',coalesce((SELECT sum(l.amount_crs-l.repaid_crs) FROM phonix_private.v2_loans l WHERE l.owner_id=a.auth_user_id AND l.status='active'),0)::text) ORDER BY lower(a.username),a.auth_user_id)
 FROM (SELECT a.* FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id WHERE term='' OR a.username ILIKE '%'||term||'%' OR u.email ILIKE '%'||term||'%' OR a.region ILIKE '%'||term||'%'
 ORDER BY lower(a.username),a.auth_user_id LIMIT p_limit OFFSET p_offset)a JOIN auth.users u ON u.id=a.auth_user_id),'[]'::jsonb),
 'regions',coalesce((SELECT jsonb_agg(to_jsonb(r)||jsonb_build_object('id',r.code) ORDER BY r.name) FROM phonix_private.v2_regions r WHERE r.code NOT IN ('CR','BCC','CV','NMC')),'[]'::jsonb),
 'card_products',coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('price_crs',p.price_crs::text,'cashback_percent',p.cashback_percent::text,'discount_percent',p.discount_percent::text,'active',p.is_active) ORDER BY p.name) FROM phonix_private.v2_card_products p WHERE p.region NOT IN ('CR','BCC','CV','NMC')),'[]'::jsonb),
 'stocks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.stock_id,'ticker',s.ticker,'name',s.company_name,
 'price_crs',(CASE WHEN s.scheduled_at<=now() THEN s.scheduled_price_crs ELSE s.price_crs END)::text,'active',s.active,'description',s.description,'logo_url',s.logo_url,
 'scheduled_price_crs',s.scheduled_price_crs::text,'scheduled_at',s.scheduled_at) ORDER BY s.company_name) FROM phonix_private.v2_stock_catalog s),'[]'::jsonb),
 'promotions',coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('bonus_crs',p.bonus_crs::text) ORDER BY p.created_at DESC) FROM phonix_private.v2_promotions p),'[]'::jsonb),
 'treasury',jsonb_build_object('balance_crs',(SELECT available_crs::text FROM phonix_private.v2_treasury WHERE id=1)),
 'managers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.owner_id,'user_id',m.owner_id,'username',a.username,'assigned_at',m.assigned_at) ORDER BY a.username)
 FROM phonix_private.v2_managers m JOIN phonix_private.v2_accounts a ON a.auth_user_id=m.owner_id WHERE m.active),'[]'::jsonb),
 'audit',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'actor_username',a.username,'target_username',t.username,'action',x.action,'reason',x.reason,
 'before',x.before_data,'after',x.after_data,'created_at',x.created_at) ORDER BY x.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_admin_audit ORDER BY created_at DESC LIMIT 250)x JOIN phonix_private.v2_accounts a ON a.auth_user_id=x.actor_id LEFT JOIN phonix_private.v2_accounts t ON t.auth_user_id=x.target_id),'[]'::jsonb),
 'loans',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'username',a.username,'principal_crs',l.amount_crs::text,'outstanding_crs',(l.amount_crs-l.repaid_crs)::text,
 'status',l.status,'created_at',l.created_at,'repaid_at',l.repaid_at) ORDER BY l.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_loans ORDER BY created_at DESC LIMIT 250)l JOIN phonix_private.v2_accounts a ON a.auth_user_id=l.owner_id),'[]'::jsonb),
 'banks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'name',b.bank_name,'bank_name',b.bank_name,'username',a.username,'balance_crs',b.balance_crs::text,
 'active',b.active,'account_type',b.account_type,'created_at',b.created_at) ORDER BY b.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_banks WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 250)b JOIN phonix_private.v2_accounts a ON a.auth_user_id=b.owner_id),'[]'::jsonb),
 'checkouts',checkouts,
 'transactions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'username',a.username,'kind',j.kind,
 'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),'delta_crs',j.delta_crs::text,'balance_crs',j.after_crs::text,'created_at',j.created_at) ORDER BY j.created_at DESC)
 FROM (SELECT event_id,owner_id,request_id,kind,description,delta_crs,after_crs,created_at FROM phonix_private.v2_account_journal
 UNION ALL SELECT event_id,owner_id,request_id,kind,description,delta_crs,after_crs,created_at FROM phonix_private.v2_card_journal WHERE kind NOT IN ('card_deposit','card_withdraw','card_move')
 UNION ALL SELECT event_id,owner_id,request_id,kind,description,delta_crs,after_crs,created_at FROM phonix_private.v2_bank_journal WHERE kind NOT IN ('bank_deposit','bank_withdraw') ORDER BY created_at DESC LIMIT 250)j
 JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.owner_id),'[]'::jsonb),
 'tariffs',coalesce((SELECT jsonb_agg(jsonb_build_object('from_club',t.from_region,'to_club',t.to_region,'rate',t.rate::text) ORDER BY t.from_region,t.to_region) FROM phonix_private.v2_tariffs t WHERE t.from_region NOT IN ('CR','BCC','CV','NMC') AND t.to_region NOT IN ('CR','BCC','CV','NMC')),'[]'::jsonb)
 ) INTO result;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_admin_region_save(p_request uuid, p_region text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_admin(); rg text:=phonix_private.v2_region(p_region); oldrow phonix_private.v2_regions; newrow phonix_private.v2_regions;
 d jsonb; prior jsonb; payload jsonb:=jsonb_build_object('region',rg,'data',p_data);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_region_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF rg IN ('CR','BCC','CV','NMC') THEN RAISE EXCEPTION 'This region has been retired'; END IF;
 IF rg IS NULL OR rg!~'^[A-Z0-9]{2,12}$' OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid region'; END IF;
 SELECT * INTO oldrow FROM phonix_private.v2_regions WHERE code=rg FOR UPDATE;
 d:=coalesce(to_jsonb(oldrow),'{}'::jsonb)||p_data;
 IF length(btrim(coalesce(d->>'name',''))) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Enter a region name'; END IF;
 INSERT INTO phonix_private.v2_regions(code,name,enabled,credit_debit_enabled,bank_transfer_enabled,citizen_id_min,citizen_id_max)
 VALUES(rg,CASE WHEN rg='RCC' THEN regexp_replace(btrim(d->>'name'),'\m(RSC|RLC)\M','RCC','gi') ELSE btrim(d->>'name') END,
 coalesce((d->>'enabled')::boolean,true),coalesce((d->>'credit_debit_enabled')::boolean,true),coalesce((d->>'bank_transfer_enabled')::boolean,true),
 coalesce((d->>'citizen_id_min')::int,1000),coalesce((d->>'citizen_id_max')::int,9999))
 ON CONFLICT(code) DO UPDATE SET name=excluded.name,enabled=excluded.enabled,credit_debit_enabled=excluded.credit_debit_enabled,
 bank_transfer_enabled=excluded.bank_transfer_enabled,citizen_id_min=excluded.citizen_id_min,citizen_id_max=excluded.citizen_id_max RETURNING * INTO newrow;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'region_save','Region '||rg,to_jsonb(oldrow),to_jsonb(newrow));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_region_save',payload,jsonb_build_object('region',rg));
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_regions()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'enabled',enabled) ORDER BY name),'[]'::jsonb)
 FROM phonix_private.v2_regions WHERE enabled AND code NOT IN ('CR','BCC','CV','NMC')
$function$;

CREATE OR REPLACE FUNCTION public.phonix_register_profile(p_username text, p_region text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE uid uuid:=auth.uid(); uname text:=btrim(p_username); rg text:=phonix_private.v2_region(p_region);
BEGIN
 IF rg IN ('CR','BCC','CV','NMC') THEN RETURN false; END IF;
 IF uid IS NULL OR uname IS NULL OR uname!~'^[A-Za-z0-9_.-]{3,32}$' OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg AND enabled) THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=uid AND email IS NOT NULL AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until<=now())) THEN RETURN false; END IF;
 INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region) VALUES(uid,uname,rg) ON CONFLICT(auth_user_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM phonix_private.v2_accounts WHERE auth_user_id=uid);
EXCEPTION WHEN unique_violation THEN RETURN false;
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_admin_tariff_save(p_request uuid, p_from text, p_to text, p_rate numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_admin(); source text:=phonix_private.v2_region(p_from); target text:=phonix_private.v2_region(p_to); before_row jsonb; prior jsonb;
 payload jsonb:=jsonb_build_object('from',source,'to',target,'rate',p_rate);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_tariff_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF source IN ('CR','BCC','CV','NMC') OR target IN ('CR','BCC','CV','NMC') THEN RAISE EXCEPTION 'Choose available regions'; END IF;
 IF source=target OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=source) OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=target)
 OR p_rate IS NULL OR p_rate::text IN ('NaN','Infinity','-Infinity') OR p_rate NOT BETWEEN 0 AND 10 OR p_rate<>round(p_rate,8) THEN RAISE EXCEPTION 'Choose different regions and a tariff from 0 to 1000 percent (stored as 0 to 10)'; END IF;
 SELECT to_jsonb(t) INTO before_row FROM phonix_private.v2_tariffs t WHERE from_region=source AND to_region=target FOR UPDATE;
 INSERT INTO phonix_private.v2_tariffs(from_region,to_region,rate) VALUES(source,target,p_rate)
 ON CONFLICT(from_region,to_region) DO UPDATE SET rate=excluded.rate,updated_at=now();
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'tariff_save',source||' charges '||target,before_row,payload);
 RETURN phonix_private.v2_operation_finish(p_request,'admin_tariff_save',payload,'{}'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_card_art_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $function$
 SELECT auth.uid() IS NOT NULL AND phonix_private.v2_is_admin()
  AND phonix_private.v2_account_available(auth.uid())
$function$;

REVOKE ALL ON FUNCTION public.phonix_card_art_admin() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_card_art_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.phonix_card_art_can_delete(p_name text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
 IF NOT public.phonix_card_art_admin() THEN RETURN false; END IF;
 -- Product saves acquire the same lock before linking the object. A fresh
 -- snapshot after the lock prevents deleting art attached by a concurrent save.
 PERFORM pg_advisory_xact_lock(hashtextextended('phonix-card-art:'||p_name,0));
 RETURN NOT EXISTS (
  SELECT 1 FROM phonix_private.v2_card_products
  WHERE artwork_url='https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/'||p_name
 );
END
$function$;

REVOKE ALL ON FUNCTION public.phonix_card_art_can_delete(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_card_art_can_delete(text) TO authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('phonix-card-art','phonix-card-art',true,1048576,ARRAY['image/webp','image/png','image/jpeg'])
ON CONFLICT(id) DO UPDATE SET public=true,file_size_limit=excluded.file_size_limit,
allowed_mime_types=excluded.allowed_mime_types;

DROP POLICY IF EXISTS phonix_card_art_select ON storage.objects;
CREATE POLICY phonix_card_art_select ON storage.objects FOR SELECT TO authenticated
 USING (bucket_id='phonix-card-art' AND (SELECT public.phonix_card_art_admin()));
DROP POLICY IF EXISTS phonix_card_art_insert ON storage.objects;
CREATE POLICY phonix_card_art_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (bucket_id='phonix-card-art' AND (SELECT public.phonix_card_art_admin())
 AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|png|jpe?g)$');
DROP POLICY IF EXISTS phonix_card_art_delete ON storage.objects;
CREATE POLICY phonix_card_art_delete ON storage.objects FOR DELETE TO authenticated
 USING (bucket_id='phonix-card-art' AND public.phonix_card_art_can_delete(name));
-- These guards keep the bucket protected if other permissive policies are added.
DROP POLICY IF EXISTS phonix_card_art_insert_guard ON storage.objects;
CREATE POLICY phonix_card_art_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO public
 WITH CHECK (bucket_id<>'phonix-card-art' OR ((SELECT public.phonix_card_art_admin())
 AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|png|jpe?g)$'));
DROP POLICY IF EXISTS phonix_card_art_immutable ON storage.objects;
CREATE POLICY phonix_card_art_immutable ON storage.objects AS RESTRICTIVE FOR UPDATE TO public
 USING (bucket_id<>'phonix-card-art') WITH CHECK (bucket_id<>'phonix-card-art');
DROP POLICY IF EXISTS phonix_card_art_delete_guard ON storage.objects;
CREATE POLICY phonix_card_art_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO public
 USING (bucket_id<>'phonix-card-art' OR public.phonix_card_art_can_delete(name));

CREATE OR REPLACE FUNCTION public.phonix_admin_product_save(p_request uuid, p_product text, p_data jsonb, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_admin(); oldrow phonix_private.v2_card_products; newrow phonix_private.v2_card_products;
 d jsonb; rg text; artwork text; price numeric; cashback numeric; discount numeric; prior jsonb; payload jsonb:=jsonb_build_object('product',p_product,'data',p_data);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_product_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 IF p_product IS NULL OR p_product!~'^[a-z0-9_-]{2,64}$' OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid product details'; END IF;
 SELECT * INTO oldrow FROM phonix_private.v2_card_products WHERE id=p_product FOR UPDATE;
 d:=coalesce(to_jsonb(oldrow),'{}'::jsonb)||p_data;
 rg:=phonix_private.v2_region(d->>'region'); price:=(d->>'price_crs')::numeric;
 cashback:=coalesce((d->>'cashback_percent')::numeric,0); discount:=coalesce((d->>'discount_percent')::numeric,0);
 IF price IS NULL OR price::text IN ('NaN','Infinity','-Infinity') OR price<0 OR price>=1e22 OR price<>round(price,2) THEN RAISE EXCEPTION 'Invalid card price'; END IF;
 IF rg IN ('CR','BCC','CV','NMC') THEN RAISE EXCEPTION 'Choose an available card region'; END IF;
 IF length(btrim(coalesce(d->>'name',''))) NOT BETWEEN 1 AND 120 OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg) OR coalesce(lower(d->>'network'),'') NOT IN ('visa','mastercard') THEN RAISE EXCEPTION 'Enter product name, region and network'; END IF;
 IF cashback::text IN ('NaN','Infinity','-Infinity') OR cashback NOT BETWEEN 0 AND 25 OR discount::text IN ('NaN','Infinity','-Infinity') OR discount NOT BETWEEN 0 AND 50 OR length(coalesce(d->>'benefits',''))>2000 THEN RAISE EXCEPTION 'Invalid card benefits'; END IF;
 artwork:=nullif(btrim(d->>'artwork_url'),'');
 IF artwork IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('phonix-card-art:'||substr(artwork,length('https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/')+1),0));
  IF NOT EXISTS(
   SELECT 1 FROM storage.objects o WHERE o.bucket_id='phonix-card-art'
    AND o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](webp|png|jpe?g)$'
    AND artwork='https://fmodxlwlybwqnptaizkg.supabase.co/storage/v1/object/public/phonix-card-art/'||o.name
  ) THEN RAISE EXCEPTION 'Upload card artwork to PhonixPay before saving'; END IF;
 END IF;
 INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits,is_active,artwork_url)
 VALUES(p_product,rg,btrim(d->>'name'),price,lower(d->>'network'),cashback,discount,coalesce(d->>'benefits',''),coalesce((d->>'is_active')::boolean,(d->>'active')::boolean,true),artwork)
 ON CONFLICT(id) DO UPDATE SET region=excluded.region,name=excluded.name,price_crs=excluded.price_crs,network=excluded.network,
 cashback_percent=excluded.cashback_percent,discount_percent=excluded.discount_percent,benefits=excluded.benefits,is_active=excluded.is_active,artwork_url=excluded.artwork_url,updated_at=now() RETURNING * INTO newrow;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'product_save','Card product '||p_product,to_jsonb(oldrow),to_jsonb(newrow));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_product_save',payload,jsonb_build_object('product_id',p_product));
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_my_cards()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object(
 'cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.card_id,'balance_crs',c.balance_crs::text,'active',c.active,
 'artwork_url',(SELECT p.artwork_url FROM phonix_private.v2_card_products p WHERE p.id=c.product_id),
 'is_imported',EXISTS(SELECT 1 FROM phonix_private.v2_legacy_card_claims x WHERE x.card_id=c.card_id),'product_id',c.product_id,'type',c.type,'nickname',c.nickname,'color',c.color,'card_number',c.card_number,'cvv',c.cvv,
 'expiry_month',c.expiry_month,'expiry_year',c.expiry_year,'cardholder_name',c.cardholder_name,'created_at',c.created_at,
 'spent_crs',c.spent_crs::text,'cashback_crs',c.cashback_crs::text,'discounted_crs',c.discounted_crs::text,
 'payments_count',c.payments_count,'last_spent_at',c.last_spent_at) ORDER BY c.created_at DESC,c.card_id DESC)
 FROM phonix_private.v2_cards c WHERE c.owner_id=actor AND c.deleted_at IS NULL),'[]'::jsonb),
 'catalog',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'region',p.region,'price_crs',p.price_crs::text,
 'price_usd',p.price_crs::text,'network',p.network,'cashback_percent',p.cashback_percent::text,'discount_percent',p.discount_percent::text,
 'artwork_url',p.artwork_url,'benefits',p.benefits,'is_active',p.is_active,'active',p.is_active) ORDER BY p.price_crs,p.name) FROM phonix_private.v2_card_products p WHERE p.region NOT IN ('CR','BCC','CV','NMC')),'[]'::jsonb),
 'banks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'bank_name',b.bank_name,'account_type',b.account_type,
 'balance_crs',b.balance_crs::text,'active',b.active,'created_at',b.created_at) ORDER BY b.created_at)
 FROM phonix_private.v2_banks b WHERE b.owner_id=actor AND b.deleted_at IS NULL),'[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_crs_operate(p_request uuid, p_action text, p_amount numeric, p_username text, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_manager(); target uuid; treasury numeric; used numeric; prior jsonb;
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
  IF treasury+p_amount>=1e22 THEN RAISE EXCEPTION 'Treasury balance exceeds supported amount precision'; END IF;
  UPDATE phonix_private.v2_treasury SET available_crs=available_crs+p_amount,updated_at=now() WHERE id=1;
 ELSE
  IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=target)+p_amount>=1e22 THEN RAISE EXCEPTION 'Recipient balance exceeds supported amount precision'; END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_admin_payout(p_request uuid,p_username text,p_amount numeric,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_admin(); target uuid; before_balance numeric;
 after_balance numeric; target_name text; prior jsonb;
 uname text:=ltrim(btrim(p_username),'@'); reason text:=btrim(p_reason);
 payload jsonb:=jsonb_build_object('username',ltrim(btrim(p_username),'@'),'amount',p_amount,'reason',btrim(p_reason));
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_payout',payload);
 IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF reason IS NULL OR length(reason) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter a payout reason (3–500 characters)'; END IF;
 IF uname IS NULL OR uname!~'^[A-Za-z0-9_.-]{3,32}$' THEN RAISE EXCEPTION 'Enter a registered recipient username'; END IF;
 SELECT auth_user_id INTO target FROM phonix_private.v2_accounts WHERE lower(username)=lower(uname);
 IF target IS NULL THEN RAISE EXCEPTION 'Recipient account not found'; END IF;
 -- Consistent account lock order serializes changes, even for a payout to self.
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN(actor,target) ORDER BY auth_user_id FOR UPDATE;
 PERFORM phonix_private.v2_require_admin();
 IF NOT phonix_private.v2_account_available(target) THEN RAISE EXCEPTION 'Recipient unavailable'; END IF;
 SELECT balance,username INTO before_balance,target_name FROM phonix_private.v2_accounts WHERE auth_user_id=target;
 IF lower(target_name) IS DISTINCT FROM lower(uname) THEN RAISE EXCEPTION 'Recipient username changed. Review the recipient and retry'; END IF;
 after_balance:=before_balance+p_amount;
 IF after_balance>=1e22 THEN RAISE EXCEPTION 'Recipient balance exceeds supported amount precision'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'admin_payout',reason,NULL,'received');
 UPDATE phonix_private.v2_accounts SET balance=after_balance,updated_at=now() WHERE auth_user_id=target;
 -- Direct issuance is recorded once; it does not consume existing treasury funds.
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason)
 VALUES(actor,target,p_request,'admin_payout',p_amount,reason);
 INSERT INTO phonix_private.v2_admin_audit(actor_id,target_id,request_id,action,reason,before_data,after_data)
 VALUES(actor,target,p_request,'payout',reason,jsonb_build_object('balance_crs',before_balance::text),
  jsonb_build_object('balance_crs',after_balance::text,'issued_crs',p_amount::text,'source','PhonixPay Payout'));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_payout',payload,
  jsonb_build_object('target_id',target,'username',target_name,'amount_crs',p_amount::text,'balance_crs',after_balance::text,'reason',reason));
END
$function$;

REVOKE ALL ON FUNCTION public.phonix_admin_payout(uuid,text,numeric,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_admin_payout(uuid,text,numeric,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.phonix_crs_economy()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_manager(); result jsonb;
BEGIN
 WITH policy AS (SELECT * FROM phonix_private.v2_economy_policy WHERE id=1), days AS (
  SELECT d::date AS day FROM generate_series((now() AT TIME ZONE 'UTC')::date-13,(now() AT TIME ZONE 'UTC')::date,'1 day'::interval) AS x(d)
 ), issuance AS (
  SELECT (created_at AT TIME ZONE 'UTC')::date AS day,sum(amount_crs) AS amount FROM phonix_private.v2_treasury_operations,policy
   WHERE kind IN ('fund','admin_payout') AND created_at>=effective_at AND created_at>=((now() AT TIME ZONE 'UTC')::date-13)::timestamp AT TIME ZONE 'UTC' GROUP BY 1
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
 ) SELECT jsonb_build_object('total_issued_crs',(p.opening_issued_crs+coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind IN ('fund','admin_payout') AND created_at>=p.effective_at),0))::text,
 'daily_target_crs',p.daily_target::text,'minimum_crs','250000','maximum_crs',NULL,'printing_unlimited',true,'printed_today_crs',m.today::text,
 'printing_remaining_crs',NULL,'volume_today_crs',m.volume_today::text,
 'pressure_usd',round(least(99.99,greatest(0,(m.transfer_14d-m.printed_14d)/greatest(p.daily_target,1)/14)*0.01),2)::text,
 'health_score',greatest(0,least(100,round(100-30*greatest(0,m.transfer_14d-m.printed_14d)/greatest(1,m.transfer_14d,p.daily_target)-10*greatest(0,250000-m.today)/250000)))::int,
 'history',(SELECT jsonb_agg(jsonb_build_object('day',day,'printed_crs',printed::text,'transferred_crs',transferred::text) ORDER BY day) FROM series)) INTO result
 FROM policy p,metrics m;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_crs_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=phonix_private.v2_require_manager(); used numeric;
BEGIN
 SELECT coalesce(sum(amount_crs),0) INTO used FROM phonix_private.v2_treasury_operations WHERE actor_id=actor AND kind='distribute' AND created_at>=now()-interval '3 hours';
 RETURN jsonb_build_object('treasury',jsonb_build_object(
  'balance_crs',(SELECT available_crs::text FROM phonix_private.v2_treasury WHERE id=1),
  'issued_crs',coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind IN ('fund','admin_payout')),0)::text,
  'distributed_crs',coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind IN ('distribute','admin_payout')),0)::text),
 'limits',jsonb_build_object('used_crs',used::text,'limit_crs','10000000.00','remaining_crs',greatest(0,10000000-used)::text),
 'operations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id,'request_id',o.request_id,'action',o.kind,'amount_crs',o.amount_crs::text,
 'reason',o.reason,'created_at',o.created_at,'target_username',a.username) ORDER BY o.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_treasury_operations WHERE kind IN ('fund','distribute','admin_payout') AND (actor_id=actor OR phonix_private.v2_is_admin()) ORDER BY created_at DESC LIMIT 100)o
 LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=o.target_id),'[]'::jsonb));
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_my_activity()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   'counterparty',CASE WHEN j.kind='admin_payout' THEN 'PhonixPay Payout' WHEN j.kind='treasury_funding' THEN 'PhonixPay Payouts' ELSE a.username END,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
   ORDER BY j.created_at DESC,j.event_id DESC) FROM recent j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id),'[]'::jsonb)) INTO result;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_transaction_lookup(p_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  'counterparty',CASE WHEN j.kind='admin_payout' THEN 'PhonixPay Payout' WHEN j.kind='treasury_funding' THEN 'PhonixPay Payouts' ELSE a.username END,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
  ORDER BY j.created_at DESC,j.event_id DESC),'[]'::jsonb)) INTO result
 FROM activity j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.phonix_admin_restore_candidates()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 PERFORM phonix_private.v2_require_admin();
 IF NOT phonix_private.v2_is_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
 'target_id',a.auth_user_id,'username',a.username,'region',a.region,'current_crs',a.balance::text,
 'legacy_id',s.legacy_profile_id,'old_username',s.username,'old_region',s.club_name,
 'original_amount',s.original_amount::text,'effective_currency',s.effective_currency,'club_currency',s.club_currency,
 'effective_crs',s.effective_crs::text,'club_crs',s.club_crs::text,
 'needs_review',s.effective_currency<>s.club_currency AND s.effective_crs IS DISTINCT FROM s.club_crs,
 'duplicate_match',(SELECT count(*) FROM phonix_private.v2_legacy_balance_snapshot d WHERE lower(btrim(d.username))=lower(a.username))>1,
 'restored',EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations r WHERE r.target_auth_id=a.auth_user_id OR r.legacy_profile_id=s.legacy_profile_id)
 ) ORDER BY EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations r WHERE r.target_auth_id=a.auth_user_id OR r.legacy_profile_id=s.legacy_profile_id),lower(a.username),s.username,s.legacy_profile_id)
 FROM phonix_private.v2_accounts a JOIN phonix_private.v2_legacy_balance_snapshot s ON lower(btrim(s.username))=lower(a.username)), '[]'::jsonb);
END $function$;

NOTIFY pgrst, 'reload schema';

-- Native PhonixPay checkout. Apply after the current v2 merchant schema.
-- No existing account, card credentials, balances or checkout records are rewritten.

-- Fail before making changes if the reviewed settlement or lock ordering changed.
DO $preflight$ BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('phonix_private.v2_charge_card(uuid,uuid,numeric,uuid,uuid,text)'))
       IS DISTINCT FROM '0884969f9657f2d4d65871e091166ea5'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('phonix_private.v2_charge_guest_card(uuid,uuid,numeric,uuid,uuid,text)'))
       IS DISTINCT FROM 'e2aff539aea7c949d098abcd97f2615c'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('phonix_private.v2_checkout_pay(uuid,text,uuid,numeric,jsonb)'))
       IS DISTINCT FROM '1e8caedb13f12d2fb590137c493fe714' THEN
    RAISE EXCEPTION 'Checkout settlement changed since review; compare the current routines before applying native checkout';
  END IF;
END $preflight$;

CREATE TABLE phonix_private.v2_native_checkout_auth (
  card_id uuid PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
  blocked_until timestamptz,
  -- An immediate FK would take a card KEY SHARE lock during first-use INSERT,
  -- before ordered account locks, and invert the saved-card lock order.
  CONSTRAINT v2_native_checkout_auth_card_fk FOREIGN KEY (card_id)
    REFERENCES phonix_private.v2_cards(card_id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE phonix_private.v2_native_checkout_auth ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_native_checkout_auth FROM PUBLIC, anon, authenticated, service_role;

-- Globally retire every terminal guest request ID, including across payers.
-- Rejections are retained too: an older delayed attempt must never charge after
-- the client has safely reset a rejected UUID and started a new request.
-- Store IDs and the sanitized business payload, never payment credentials.
CREATE TABLE phonix_private.v2_native_checkout_requests (
  request_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
  card_id uuid NOT NULL REFERENCES phonix_private.v2_cards(card_id),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  result jsonb NOT NULL CHECK (jsonb_typeof(result) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, request_id) REFERENCES phonix_private.v2_operations(actor_id, request_id)
);
ALTER TABLE phonix_private.v2_native_checkout_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_native_checkout_requests FROM PUBLIC, anon, authenticated, service_role;

-- One internal settlement implementation for saved, native and legacy guest cards.
-- The calling endpoint proves ownership/session credentials before calling this.
CREATE OR REPLACE FUNCTION phonix_private.v2_charge_card_atomic(
  p_owner uuid, p_card uuid, p_amount numeric, p_merchant uuid,
  p_request uuid, p_description text
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $function$
DECLARE
  card phonix_private.v2_cards;
  product phonix_private.v2_card_products;
  discounted numeric(24,2);
  cashback numeric(24,2);
  credit numeric(24,2);
  discount numeric(8,4) := 0;
  rate numeric(8,4) := 0;
BEGIN
  IF p_request IS NULL OR NOT phonix_private.v2_account_available(p_owner)
     OR p_owner = p_merchant THEN
    RAISE EXCEPTION 'Invalid card payer';
  END IF;
  PERFORM phonix_private.v2_check_amount(p_amount);
  PERFORM 1 FROM phonix_private.v2_accounts
    WHERE auth_user_id IN (p_owner, p_merchant) ORDER BY auth_user_id FOR UPDATE;
  IF NOT phonix_private.v2_account_available(p_owner) THEN
    RAISE EXCEPTION 'Card unavailable';
  END IF;
  IF NOT phonix_private.v2_account_available(p_merchant) THEN
    RAISE EXCEPTION 'Merchant unavailable';
  END IF;
  SELECT * INTO card FROM phonix_private.v2_cards
    WHERE card_id = p_card AND owner_id = p_owner AND active AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
  PERFORM phonix_private.v2_require_region_feature(p_owner, 'cards', card.product_id);
  PERFORM phonix_private.v2_require_region_feature(p_merchant, 'cards');
  IF card.expiry_month IS NULL OR card.expiry_year IS NULL
     OR card.expiry_month !~ '^(0[1-9]|1[0-2])$' OR card.expiry_year !~ '^[0-9]{2}$'
     OR to_date('20' || card.expiry_year || card.expiry_month, 'YYYYMM') + interval '1 month' <= now() THEN
    RAISE EXCEPTION 'Card expired';
  END IF;
  SELECT * INTO product FROM phonix_private.v2_card_products WHERE id = card.product_id FOR SHARE;
  IF FOUND THEN discount := product.discount_percent; rate := product.cashback_percent; END IF;
  discounted := round(p_amount * (1 - discount / 100), 2);
  cashback := round(discounted * rate / 100, 2);
  credit := discounted - cashback;
  IF discounted <= 0 OR credit <= 0 THEN RAISE EXCEPTION 'Payment is too small after benefits'; END IF;
  IF card.balance_crs < discounted THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
  PERFORM phonix_private.v2_record_event(p_request, 'checkout_payment', p_description, p_merchant, 'sent');
  UPDATE phonix_private.v2_cards SET
    balance_crs = balance_crs - discounted + cashback,
    spent_crs = spent_crs + discounted,
    cashback_crs = cashback_crs + cashback,
    discounted_crs = discounted_crs + (p_amount - discounted),
    payments_count = payments_count + 1, last_spent_at = now()
    WHERE card_id = p_card;
  PERFORM phonix_private.v2_record_event(p_request, 'checkout_sale', p_description, p_owner, 'sale');
  UPDATE phonix_private.v2_accounts SET balance = balance + credit WHERE auth_user_id = p_merchant;
  RETURN jsonb_build_object(
    'amount_crs', discounted::text, 'cashback_crs', cashback::text,
    'discount_crs', (p_amount - discounted)::text, 'merchant_crs', credit::text,
    'card_balance_crs', (card.balance_crs - discounted + cashback)::text
  );
END $function$;
REVOKE ALL ON FUNCTION phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION phonix_private.v2_charge_card(
  p_owner uuid, p_card uuid, p_amount numeric, p_merchant uuid,
  p_request uuid, p_description text
)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $function$
BEGIN
  IF p_owner IS DISTINCT FROM phonix_private.v2_require_member() THEN
    RAISE EXCEPTION 'Invalid card payer';
  END IF;
  RETURN phonix_private.v2_charge_card_atomic(p_owner,p_card,p_amount,p_merchant,p_request,p_description);
END $function$;
REVOKE ALL ON FUNCTION phonix_private.v2_charge_card(uuid,uuid,numeric,uuid,uuid,text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION phonix_private.v2_charge_guest_card(
  p_owner uuid, p_card uuid, p_amount numeric, p_merchant uuid,
  p_request uuid, p_description text
)
RETURNS jsonb LANGUAGE sql SET search_path = '' AS $function$
  SELECT phonix_private.v2_charge_card_atomic(p_owner,p_card,p_amount,p_merchant,p_request,p_description);
$function$;
REVOKE ALL ON FUNCTION phonix_private.v2_charge_guest_card(uuid,uuid,numeric,uuid,uuid,text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION phonix_private.v2_native_checkout_pay(
  p_request uuid, p_number text, p_month text, p_year text, p_security text,
  p_holder text, p_code text, p_expected_price numeric, p_details jsonb
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  native phonix_private.v2_cards;
  gate phonix_private.v2_native_checkout_auth;
  prior phonix_private.v2_native_checkout_requests;
  old_operation phonix_private.v2_operations;
  c phonix_private.v2_checkouts;
  api_session phonix_private.v2_api_payment_sessions;
  actor uuid;
  number_text text;
  v_checkout_code text;
  payload jsonb;
  details jsonb;
  result jsonb;
  charge jsonb;
  payment uuid;
  settled numeric;
  paid numeric;
  discount numeric;
  cashback numeric;
  authorization_failed jsonb := jsonb_build_object(
    'kind','authorization_failed','request_id',p_request,
    'message','Payment could not be authorized. Check your PhonixPay card details or try again later.'
  );
  conflict jsonb := jsonb_build_object(
    'kind','request_conflict','request_id',p_request,
    'message','This request is already attached to another payment. Retry the original payment details.'
  );
BEGIN
  -- Guest access is deliberately separate from authenticated saved-card payments.
  -- Only an exact card issued in the native ledger can authorize a payment.
  IF auth.uid() IS NOT NULL OR p_request IS NULL OR p_number IS NULL OR length(p_number) > 32
     OR p_month IS NULL OR p_month !~ '^(0[1-9]|1[0-2])$'
     OR p_year IS NULL OR p_year !~ '^[0-9]{2}$'
     OR p_security IS NULL OR p_security !~ '^[0-9]{3}$'
     OR p_holder IS NULL OR length(btrim(p_holder)) NOT BETWEEN 1 AND 100 THEN
    RETURN authorization_failed;
  END IF;
  number_text := regexp_replace(p_number, '[[:space:]]', '', 'g');
  IF number_text !~ '^[0-9]{16}$' THEN RETURN authorization_failed; END IF;

  -- One request cannot charge a different account/card after an uncertain reply.
  PERFORM pg_advisory_xact_lock(hashtextextended('native-checkout:' || p_request::text, 0));
  SELECT * INTO native FROM phonix_private.v2_cards WHERE card_number = number_text;
  IF NOT FOUND THEN RETURN authorization_failed; END IF;
  actor := native.owner_id;
  -- Match the lock used by signed-in operations before consulting their ledger.
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text || ':' || p_request::text, 0));
  INSERT INTO phonix_private.v2_native_checkout_auth(card_id) VALUES(native.card_id)
    ON CONFLICT(card_id) DO NOTHING;
  SELECT * INTO gate FROM phonix_private.v2_native_checkout_auth WHERE card_id = native.card_id FOR UPDATE;
  IF gate.blocked_until > now() THEN RETURN authorization_failed; END IF;
  IF gate.window_started_at <= now() - interval '15 minutes' THEN
    UPDATE phonix_private.v2_native_checkout_auth SET failed_attempts = 0,
      window_started_at = now(), blocked_until = NULL WHERE card_id = native.card_id RETURNING * INTO gate;
  END IF;
  IF native.cvv IS DISTINCT FROM p_security OR native.expiry_month IS DISTINCT FROM p_month
     OR native.expiry_year IS DISTINCT FROM p_year
     OR upper(btrim(native.cardholder_name)) IS DISTINCT FROM upper(btrim(p_holder)) THEN
    UPDATE phonix_private.v2_native_checkout_auth
      SET failed_attempts = least(5, failed_attempts + 1),
          blocked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
      WHERE card_id = native.card_id;
    -- Returning, rather than raising, commits failed-attempt accounting.
    RETURN authorization_failed;
  END IF;

  SELECT * INTO prior FROM phonix_private.v2_native_checkout_requests WHERE request_id = p_request;
  IF FOUND AND (prior.card_id IS DISTINCT FROM native.card_id OR prior.owner_id IS DISTINCT FROM actor) THEN
    RETURN conflict;
  END IF;
  SELECT * INTO old_operation FROM phonix_private.v2_operations WHERE actor_id = actor AND request_id = p_request;
  IF FOUND AND prior.request_id IS NULL THEN RETURN conflict; END IF;
  IF prior.request_id IS NOT NULL AND prior.result->>'kind' = 'payment_rejected' THEN
    RETURN prior.result;
  END IF;

  -- Any deterministic rejection below follows a global prior-payment check.
  -- The exception block rolls back every financial mutation, then durably retires
  -- the UUID before returning retry_safe_to_reset. A delayed original attempt
  -- can therefore never charge after the caller starts a corrected request.
  BEGIN
    IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object' OR octet_length(p_details::text) > 12000 THEN
      IF prior.request_id IS NOT NULL THEN RETURN conflict; END IF;
      RAISE EXCEPTION 'Invalid checkout details';
    END IF;
    IF p_code IS NULL OR length(btrim(p_code)) NOT BETWEEN 1 AND 64 THEN
      IF prior.request_id IS NOT NULL THEN RETURN conflict; END IF;
      RAISE EXCEPTION 'Checkout not found or inactive';
    END IF;
    v_checkout_code := upper(btrim(p_code));
    details := jsonb_strip_nulls(jsonb_build_object(
      'contact',left(p_details->>'contact',200),'first_name',left(p_details->>'first_name',100),
      'last_name',left(p_details->>'last_name',100),'region',phonix_private.v2_region(left(p_details->>'region',20)),
      'address',left(p_details->>'address',300),'apartment',left(p_details->>'apartment',100),
      'city',left(p_details->>'city',100),'postal_code',left(p_details->>'postal_code',30),
      'billing_address',left(p_details->>'billing_address',500),
      'api_payment_id',nullif(btrim(p_details->>'api_payment_id'),'')
    ));
    payload := jsonb_build_object('code',v_checkout_code,'card',native.card_id,
      'expected_price',p_expected_price,'details',details);
    IF prior.request_id IS NOT NULL THEN
      IF prior.payload IS DISTINCT FROM payload THEN RETURN conflict; END IF;
      RETURN prior.result;
    END IF;
    PERFORM phonix_private.v2_check_amount(p_expected_price);
    SELECT * INTO c FROM phonix_private.v2_checkouts WHERE checkout_code = v_checkout_code;
    IF NOT FOUND OR NOT c.is_active OR c.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'Checkout not found or inactive';
    END IF;
    IF c.owner_id = actor THEN RAISE EXCEPTION 'You cannot pay your own checkout'; END IF;
    -- Account -> checkout -> API session -> card matches the saved-card path.
    PERFORM 1 FROM phonix_private.v2_accounts
      WHERE auth_user_id IN (actor,c.owner_id) ORDER BY auth_user_id FOR UPDATE;
    SELECT * INTO c FROM phonix_private.v2_checkouts WHERE id = c.id AND is_active AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Checkout not found or inactive'; END IF;
    IF NOT phonix_private.v2_account_available(actor) THEN RAISE EXCEPTION 'Card unavailable'; END IF;
    IF NOT phonix_private.v2_account_available(c.owner_id) THEN RAISE EXCEPTION 'Merchant unavailable'; END IF;
    IF NOT coalesce((c.payment_methods #>> '{cards,enabled}')::boolean,false) THEN
      RAISE EXCEPTION 'Card payment is not accepted';
    END IF;
    IF nullif(btrim(details->>'contact'),'') IS NULL THEN RAISE EXCEPTION 'Enter your email or mobile phone number'; END IF;
    IF c.category = 'Physical Products' AND
       (nullif(btrim(details->>'last_name'),'') IS NULL OR nullif(btrim(details->>'address'),'') IS NULL
        OR nullif(btrim(details->>'city'),'') IS NULL) THEN
      RAISE EXCEPTION 'Complete the delivery name, address and city';
    END IF;
    IF details->>'api_payment_id' IS NOT NULL THEN
      IF details->>'api_payment_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'Payment session not found';
      END IF;
      SELECT * INTO api_session FROM phonix_private.v2_api_payment_sessions
        WHERE id = (details->>'api_payment_id')::uuid AND checkout_id = c.id AND owner_id = c.owner_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Payment session not found'; END IF;
      IF api_session.status <> 'pending' THEN RAISE EXCEPTION 'This payment has already been completed'; END IF;
      IF api_session.expires_at <= now() THEN RAISE EXCEPTION 'Payment session expired. Request a new payment link'; END IF;
      c.price := api_session.amount_crs;
      c.product_name := api_session.product_name;
      c.store_name := api_session.store_name;
    END IF;
    IF c.price IS DISTINCT FROM p_expected_price THEN
      RAISE EXCEPTION 'Price changed. Refresh the checkout before paying';
    END IF;
    SELECT * INTO native FROM phonix_private.v2_cards
      WHERE card_id = native.card_id AND owner_id = actor FOR UPDATE;
    -- Recheck credentials after the account/card locks in case a credential was
    -- changed while this request was waiting for another wallet operation.
    IF NOT FOUND OR native.card_number IS DISTINCT FROM number_text
       OR native.cvv IS DISTINCT FROM p_security OR native.expiry_month IS DISTINCT FROM p_month
       OR native.expiry_year IS DISTINCT FROM p_year
       OR upper(btrim(native.cardholder_name)) IS DISTINCT FROM upper(btrim(p_holder)) THEN
      UPDATE phonix_private.v2_native_checkout_auth
        SET failed_attempts = least(5, failed_attempts + 1),
            blocked_until = CASE WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
        WHERE card_id = gate.card_id;
      RETURN authorization_failed;
    END IF;
    charge := phonix_private.v2_charge_card_atomic(actor,native.card_id,c.price,c.owner_id,p_request,'Payment for ' || c.product_name);
    settled := (charge->>'merchant_crs')::numeric;
    paid := (charge->>'amount_crs')::numeric;
    discount := (charge->>'discount_crs')::numeric;
    cashback := (charge->>'cashback_crs')::numeric;
    INSERT INTO phonix_private.v2_checkout_payments(
      checkout_id,merchant_id,payer_id,request_id,product_name,store_name,listed_price_crs,
      amount_crs,paid_crs,discount_crs,cashback_crs,payment_method,card_id,source,details,api_payment_id
    ) VALUES(
      c.id,c.owner_id,actor,p_request,c.product_name,c.store_name,c.price,
      settled,paid,discount,cashback,'card',native.card_id,
      CASE WHEN api_session.id IS NULL THEN 'checkout' ELSE 'api' END,details - 'api_payment_id',api_session.id
    ) RETURNING id INTO payment;
    IF api_session.id IS NOT NULL THEN
      UPDATE phonix_private.v2_api_payment_sessions SET status = 'completed',paid_by = actor,
        payment_id = payment,completed_at = now() WHERE id = api_session.id;
    END IF;
    result := jsonb_build_object(
      'payment_id',payment,'checkout_id',c.id,'amount_crs',paid::text,'merchant_crs',settled::text,
      'discount_crs',discount::text,'cashback_crs',cashback::text,'product_name',c.product_name,
      'api_payment_id',api_session.id,'request_id',p_request,'kind','checkout_payment','created_at',now()
    );
    INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result)
      VALUES(actor,p_request,'checkout_payment',payload,result);
    INSERT INTO phonix_private.v2_native_checkout_requests(request_id,owner_id,card_id,payload,result)
      VALUES(p_request,actor,native.card_id,payload,result);
    -- Guest journal triggers have no auth.uid(). Attribute the verified payer
    -- without inventing a session or exposing authentication details.
    UPDATE phonix_private.v2_account_journal SET actor_id = actor
      WHERE request_id = p_request AND actor_id IS NULL AND owner_id IN (actor,c.owner_id);
    UPDATE phonix_private.v2_card_journal SET actor_id = actor
      WHERE request_id = p_request AND actor_id IS NULL AND owner_id = actor;
    UPDATE phonix_private.v2_native_checkout_auth SET failed_attempts = 0,
      window_started_at = now(), blocked_until = NULL WHERE card_id = native.card_id;
    PERFORM set_config('phonix.operation_id','',true);
    PERFORM set_config('phonix.operation_kind','',true);
    PERFORM set_config('phonix.operation_description','',true);
    PERFORM set_config('phonix.counterparty_id','',true);
    PERFORM set_config('phonix.entry_type','',true);
    RETURN result;
  EXCEPTION
    WHEN raise_exception OR numeric_value_out_of_range THEN
      -- A prior successful request must never be described as safe to reset.
      IF prior.request_id IS NOT NULL THEN RETURN conflict; END IF;
      result := jsonb_build_object('kind','payment_rejected','request_id',p_request,
        'message',CASE WHEN SQLSTATE = '22003' THEN 'The amount exceeds wallet capacity.' ELSE left(SQLERRM,200) END,
        'retry_safe_to_reset',true);
      -- The rolled-back subtransaction released its account locks. Reacquire the
      -- payer before request-ledger FKs take account/card reference locks.
      PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id = actor FOR UPDATE;
      INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result)
        VALUES(actor,p_request,'checkout_rejected',coalesce(payload,'{}'::jsonb),result);
      INSERT INTO phonix_private.v2_native_checkout_requests(request_id,owner_id,card_id,payload,result)
        VALUES(p_request,actor,gate.card_id,coalesce(payload,'{}'::jsonb),result);
      RETURN result;
  END;
END $function$;
REVOKE ALL ON FUNCTION phonix_private.v2_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)
  FROM PUBLIC, authenticated, service_role;
GRANT EXECUTE ON FUNCTION phonix_private.v2_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb) TO anon;

CREATE OR REPLACE FUNCTION public.phonix_native_checkout_pay(
  p_request uuid, p_number text, p_month text, p_year text, p_security text,
  p_holder text, p_code text, p_expected_price numeric, p_details jsonb
)
RETURNS jsonb LANGUAGE sql SET search_path = '' AS $function$
  SELECT phonix_private.v2_native_checkout_pay(p_request,p_number,p_month,p_year,p_security,p_holder,p_code,p_expected_price,p_details);
$function$;
REVOKE ALL ON FUNCTION public.phonix_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)
  FROM PUBLIC, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.phonix_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb) TO anon;

NOTIFY pgrst, 'reload schema';

COMMIT;
