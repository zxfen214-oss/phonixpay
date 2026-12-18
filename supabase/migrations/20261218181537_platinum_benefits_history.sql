-- Reconcile the already approved Platinum/Business benefits with release source,
-- and provide complete, account-scoped history snapshots and honest holdings.
-- Applies after 20261218181312_financial_recovery_reversals.sql.
BEGIN;
SET LOCAL lock_timeout='10s';
SET LOCAL statement_timeout='120s';
SELECT pg_advisory_xact_lock(hashtextextended('phonixpay:platinum-history:20261218181537',0));

ALTER TABLE phonix_private.v2_card_products DROP CONSTRAINT IF EXISTS v2_card_products_cashback_percent_check;
ALTER TABLE phonix_private.v2_card_products ADD CONSTRAINT v2_card_products_cashback_percent_check
 CHECK(cashback_percent>=0 AND cashback_percent<=CASE WHEN id='msb-platinum' THEN 35 ELSE 25 END);

DO $benefits$
DECLARE body text; before_text text; after_text text;
BEGIN
 body:=pg_get_functiondef('public.phonix_admin_product_save(uuid,text,jsonb,text)'::regprocedure);
 before_text:='cashback NOT BETWEEN 0 AND 25';
 after_text:='cashback NOT BETWEEN 0 AND (CASE WHEN p_product = ''msb-platinum'' THEN 35 ELSE 25 END)';
 IF position(after_text IN body)=0 THEN
  IF position(before_text IN body)=0 THEN RAISE EXCEPTION 'Product validation changed; compare the current validation before applying benefits'; END IF;
  EXECUTE replace(body,before_text,after_text);
 END IF;
 -- Accept the reviewed MSB release or the benefits already applied live. Never
 -- silently overwrite a later administrator policy change when rerunning SQL.
 IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_card_products WHERE id='msb-platinum'
  AND (cashback_percent,discount_percent) IN ((5,2.5),(35,50))) THEN
  RAISE EXCEPTION 'MSB Platinum benefits changed or product missing; review the current policy';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_card_products WHERE id='msb-business'
  AND (cashback_percent,discount_percent) IN ((5,2.5),(3,22.5),(10,25))) THEN
  RAISE EXCEPTION 'MSB Business benefits changed or product missing; review the current policy';
 END IF;
 UPDATE phonix_private.v2_card_products SET cashback_percent=35,discount_percent=50,
  benefits='35% cashback and 50% payment discount. Merchant receives full listed price; PhonixPay funds benefits.',updated_at=now()
  WHERE id='msb-platinum' AND (cashback_percent<>35 OR discount_percent<>50 OR benefits IS DISTINCT FROM
   '35% cashback and 50% payment discount. Merchant receives full listed price; PhonixPay funds benefits.');
 UPDATE phonix_private.v2_card_products SET cashback_percent=10,discount_percent=25,
  benefits='10% cashback and 25% payment discount.',updated_at=now()
  WHERE id='msb-business' AND (cashback_percent<>10 OR discount_percent<>25 OR benefits IS DISTINCT FROM '10% cashback and 25% payment discount.');
END $benefits$;

-- A retry must never issue the same subsidy twice. Existing public checkout
-- wrappers own the request lock; this index is an additional accounting barrier.
CREATE UNIQUE INDEX IF NOT EXISTS v2_card_benefit_once_idx ON phonix_private.v2_treasury_operations(actor_id,request_id)
 WHERE kind='card_benefit_issuance';

DO $settlement$
DECLARE body text; anchor text; issuance text;
BEGIN
 body:=pg_get_functiondef('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure);
 IF position('IF product.id = ''msb-platinum'' THEN credit := p_amount; END IF;' IN body)=0 THEN
  anchor:='credit := discounted - cashback;';
  IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Atomic benefit calculation changed; compare settlement before applying'; END IF;
  body:=replace(body,anchor,anchor||E'\n  IF product.id = ''msb-platinum'' THEN credit := p_amount; END IF;');
 END IF;
 IF position('''card_benefit_issuance''' IN body)=0 THEN
  anchor:='UPDATE phonix_private.v2_accounts SET balance = balance + credit WHERE auth_user_id = p_merchant;';
  IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Merchant settlement changed; compare settlement before applying'; END IF;
  issuance:=E'\n  IF product.id = ''msb-platinum'' AND credit > discounted - cashback THEN\n'
   ||E'    INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason)\n'
   ||E'    VALUES(p_owner,p_merchant,p_request,''card_benefit_issuance'',credit-discounted+cashback,''MSB Platinum discount and cashback subsidy'');\n'
   ||E'  END IF;';
  body:=replace(body,anchor,anchor||issuance);
 END IF;
 IF position('''net_debit_crs''' IN body)=0 THEN
  anchor:='''amount_crs'', discounted::text, ''cashback_crs'', cashback::text,';
  IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Card receipt format changed; review before applying'; END IF;
  body:=replace(body,anchor,anchor||E'\n    ''listed_crs'', p_amount::text, ''net_debit_crs'', (discounted-cashback)::text,\n'
   ||'    ''benefit_issuance_crs'', (credit-discounted+cashback)::text,');
 END IF;
 EXECUTE body;
END $settlement$;
REVOKE ALL ON FUNCTION phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text) FROM PUBLIC,anon,authenticated;

-- Public checkout wrappers construct their own durable receipts. Preserve the
-- server-calculated breakdown there too; changing the atomic helper alone does
-- not forward its additional fields. Previously stored receipts remain intact.
DO $receipts$
DECLARE signature text; body text; anchor text:='''merchant_crs'',settled::text,';
BEGIN
 FOREACH signature IN ARRAY ARRAY[
  'phonix_private.v2_checkout_pay(uuid,text,uuid,numeric,jsonb)',
  'phonix_private.v2_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)',
  'public.phonix_guest_checkout_pay(text,text,text,text,text,text,numeric,jsonb)'
 ] LOOP
  body:=pg_get_functiondef(signature::regprocedure);
  IF position('''net_debit_crs''' IN body)>0 THEN CONTINUE; END IF;
  IF position(anchor IN body)=0 THEN RAISE EXCEPTION 'Checkout receipt builder changed: %',signature; END IF;
  body:=replace(body,anchor,anchor||E'\n ''listed_crs'',c.price::text,''net_debit_crs'',(paid-cashback)::text,\n'
   ||'''benefit_issuance_crs'',(settled-paid+cashback)::text,');
  EXECUTE body;
 END LOOP;
END $receipts$;

-- Target only issuance kinds, preserving the reversal-aware circulation CTE
-- introduced by the preceding migration and any unrelated reporting policy.
DO $reporting$
DECLARE signature text; body text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['public.phonix_crs_snapshot()','public.phonix_crs_economy()'] LOOP
  body:=pg_get_functiondef(signature::regprocedure);
  body:=replace(body,'''fund'',''admin_payout'')','''fund'',''admin_payout'',''card_benefit_issuance'')');
  body:=replace(body,'''distribute'',''admin_payout'')','''distribute'',''admin_payout'',''card_benefit_issuance'')');
  body:=replace(body,'''fund'',''distribute'',''admin_payout'')','''fund'',''distribute'',''admin_payout'',''card_benefit_issuance'')');
  body:=replace(body,'''card_benefit_issuance'',''card_benefit_issuance''','''card_benefit_issuance''');
  IF position('''card_benefit_issuance''' IN body)=0 THEN RAISE EXCEPTION 'Issuance report changed: %',signature; END IF;
  EXECUTE body;
 END LOOP;
END $reporting$;

CREATE OR REPLACE FUNCTION public.phonix_holdings()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); wallet numeric; cards numeric; banks numeric; loans numeric;
BEGIN
 SELECT balance INTO wallet FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 -- Frozen pockets still belong to their owner. Deleted pockets must be empty.
 SELECT coalesce(sum(balance_crs),0) INTO cards FROM phonix_private.v2_cards WHERE owner_id=actor AND deleted_at IS NULL;
 SELECT coalesce(sum(balance_crs),0) INTO banks FROM phonix_private.v2_banks WHERE owner_id=actor AND deleted_at IS NULL;
 SELECT coalesce(sum(greatest(0,amount_crs-repaid_crs)),0) INTO loans FROM phonix_private.v2_loans WHERE owner_id=actor AND status='active';
 RETURN jsonb_build_object('wallet_balance',wallet::text,'card_balance',cards::text,'bank_balance',banks::text,
  'total_holdings',(wallet+cards+banks)::text,'outstanding_loans',loans::text,'as_of',statement_timestamp());
END $$;
REVOKE ALL ON FUNCTION public.phonix_holdings() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_holdings() TO authenticated;

-- Store immutable filtered rows for each browsing/export snapshot. An as_of
-- timestamp alone can miss a transaction which began earlier but committed
-- between pages. Storing the rows also pins reversal labels across an export.
CREATE TABLE IF NOT EXISTS phonix_private.v2_activity_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id) ON DELETE CASCADE,
 filters jsonb NOT NULL, items jsonb NOT NULL CHECK(jsonb_typeof(items)='array'),
 as_of timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '30 minutes'
);
ALTER TABLE phonix_private.v2_activity_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE phonix_private.v2_activity_snapshots FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS v2_activity_snapshots_owner_idx ON phonix_private.v2_activity_snapshots(owner_id,as_of DESC);
CREATE INDEX IF NOT EXISTS v2_activity_snapshots_expiry_idx ON phonix_private.v2_activity_snapshots(expires_at);

CREATE OR REPLACE FUNCTION public.phonix_activity_page(p_query text DEFAULT '',p_kind text DEFAULT 'all',
 p_from timestamptz DEFAULT NULL,p_to timestamptz DEFAULT NULL,p_cursor jsonb DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); snapshot phonix_private.v2_activity_snapshots;
 filters jsonb; query text:=lower(btrim(coalesce(p_query,''))); items jsonb; page jsonb; next_cursor jsonb;
 skip integer:=0; total integer; last_item jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_kind IS NULL OR p_kind NOT IN ('all','sent','received','sale','internal','reversal')
  OR length(query)>160 OR (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>=p_to) THEN RAISE EXCEPTION 'Choose a valid history filter and date range'; END IF;
 filters:=jsonb_build_object('query',query,'kind',p_kind,'from',p_from,'to',p_to);
 IF p_cursor IS NULL THEN
  -- Serialize snapshot creation per account, bound storage, and retain up to
  -- twenty active browsing/export snapshots for simultaneous tabs.
  PERFORM pg_advisory_xact_lock(hashtextextended('phonix-history:'||actor::text,0));
  DELETE FROM phonix_private.v2_activity_snapshots WHERE expires_at<=clock_timestamp();
  DELETE FROM phonix_private.v2_activity_snapshots WHERE owner_id=actor AND id IN
   (SELECT id FROM phonix_private.v2_activity_snapshots WHERE owner_id=actor ORDER BY as_of DESC OFFSET 19);
  WITH activity AS (
   SELECT j.event_id,j.actor_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'account'::text AS source
    FROM phonix_private.v2_account_journal j WHERE j.owner_id=actor
   UNION ALL SELECT j.event_id,j.actor_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'card'::text
    FROM phonix_private.v2_card_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('card_deposit','card_withdraw')
     AND (j.kind<>'card_move' OR j.delta_crs<0)
   UNION ALL SELECT j.event_id,j.actor_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'bank'::text
    FROM phonix_private.v2_bank_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('bank_deposit','bank_withdraw')
  ), enriched AS (
   SELECT j.*,a.username,
    coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END) AS direction,
    phonix_private.v2_reference_text(coalesce(j.request_id,j.event_id)) AS public_reference,
    coalesce(original.original_request_id,reversal.original_request_id) AS reversed_request_id,
    coalesce(original.reversal_request_id,reversal.reversal_request_id) AS reversal_request_id,
    CASE WHEN original.original_request_id IS NOT NULL THEN 'reversed' WHEN reversal.original_request_id IS NOT NULL THEN 'reversal' ELSE NULL END AS reversal_status
   FROM activity j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id
   LEFT JOIN phonix_private.v2_transfer_reversals original ON original.original_actor_id=j.actor_id AND original.original_request_id=j.request_id
   LEFT JOIN phonix_private.v2_transfer_reversals reversal ON reversal.reversal_request_id=j.request_id
    AND (reversal.reversal_actor_id=j.actor_id OR reversal.legacy_link)
  ), filtered AS (
   SELECT * FROM enriched j WHERE (p_from IS NULL OR j.created_at>=p_from) AND (p_to IS NULL OR j.created_at<p_to)
    AND (p_kind='all' OR (p_kind IN ('sent','received','sale') AND j.direction=p_kind)
     OR (p_kind='internal' AND j.kind IN ('card_deposit','card_withdraw','card_move','bank_deposit','bank_withdraw'))
     OR (p_kind='reversal' AND (j.reversal_status IS NOT NULL OR j.kind='transfer_reversal')))
    AND (query='' OR position(query IN lower(concat_ws(' ',j.description,j.kind,j.username,j.public_reference,j.request_id::text,j.event_id::text,
      j.reversed_request_id::text,j.reversal_request_id::text,phonix_private.v2_reference_text(j.reversed_request_id),phonix_private.v2_reference_text(j.reversal_request_id))))>0)
  ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'public_reference',j.public_reference,
    'kind',j.kind,'delta_crs',j.delta_crs::text,'balance_crs',j.after_crs::text,'created_at',j.created_at,
    'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),
    'counterparty',CASE WHEN j.kind IN ('admin_payout','treasury_funding') THEN 'PhonixPay Payout' ELSE j.username END,
    'type',j.direction,'source',j.source,'reversal_status',j.reversal_status,'reversed_request_id',j.reversed_request_id,
    'reversal_reference',phonix_private.v2_reference_text(j.reversal_request_id)) ORDER BY j.created_at DESC,j.event_id DESC),'[]'::jsonb) INTO items FROM filtered j;
  INSERT INTO phonix_private.v2_activity_snapshots(owner_id,filters,items) VALUES(actor,filters,items) RETURNING * INTO snapshot;
 ELSE
  IF jsonb_typeof(p_cursor)<>'object' OR p_cursor->>'snapshot_id' IS NULL OR p_cursor->>'offset' IS NULL THEN RAISE EXCEPTION 'Invalid history cursor. Refresh the history'; END IF;
  SELECT * INTO snapshot FROM phonix_private.v2_activity_snapshots WHERE id=(p_cursor->>'snapshot_id')::uuid AND owner_id=actor;
  IF NOT FOUND OR snapshot.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'History snapshot expired. Refresh or restart the export'; END IF;
  IF snapshot.filters IS DISTINCT FROM filters OR snapshot.as_of IS DISTINCT FROM (p_cursor->>'as_of')::timestamptz THEN RAISE EXCEPTION 'History filter changed. Start from the first page'; END IF;
  skip:=(p_cursor->>'offset')::integer;
  IF skip<1 OR skip>jsonb_array_length(snapshot.items) OR snapshot.items->(skip-1)->>'id' IS DISTINCT FROM p_cursor->>'id'
   OR (snapshot.items->(skip-1)->>'created_at')::timestamptz IS DISTINCT FROM (p_cursor->>'created_at')::timestamptz THEN
   RAISE EXCEPTION 'Invalid history cursor. Refresh the history';
  END IF;
 END IF;
 total:=jsonb_array_length(snapshot.items);
 SELECT coalesce(jsonb_agg(x.item ORDER BY x.ordinality),'[]'::jsonb) INTO page
  FROM jsonb_array_elements(snapshot.items) WITH ORDINALITY AS x(item,ordinality) WHERE x.ordinality>skip AND x.ordinality<=skip+p_limit;
 IF skip+jsonb_array_length(page)<total THEN
  last_item:=page->(jsonb_array_length(page)-1);
  next_cursor:=jsonb_build_object('snapshot_id',snapshot.id,'offset',skip+jsonb_array_length(page),
   'created_at',last_item->>'created_at','id',last_item->>'id','as_of',snapshot.as_of);
 END IF;
 RETURN jsonb_build_object('items',page,'next_cursor',next_cursor,'total_count',total,'as_of',snapshot.as_of,'snapshot_expires_at',snapshot.expires_at);
END $$;
REVOKE ALL ON FUNCTION public.phonix_activity_page(text,text,timestamptz,timestamptz,jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_activity_page(text,text,timestamptz,timestamptz,jsonb,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
