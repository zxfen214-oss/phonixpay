-- CANDIDATE: synthetic test database only. Not part of the read-only recovery release.
-- Legacy preferred_currency handling is ambiguous. Reject non-AUTO and unknown regions.
-- CRS input only; retain the source application's tax, service fee and tariff formulas.
BEGIN;
CREATE TABLE phonix_private.transfer_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id),
  recipient_id uuid NOT NULL REFERENCES public.profiles(id),
  treasury_id uuid NOT NULL REFERENCES public.profiles(id),
  amount_crs numeric NOT NULL,
  terms jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now()+interval '2 minutes'),
  completed_at timestamptz,
  CHECK(sender_id<>recipient_id AND sender_id<>treasury_id AND recipient_id<>treasury_id)
);
ALTER TABLE phonix_private.transfer_quotes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.transfer_quotes FROM PUBLIC, anon, authenticated, service_role;
CREATE INDEX ON phonix_private.transfer_quotes(sender_id,created_at);

CREATE FUNCTION phonix_private.transfer_terms(sid uuid,rid uuid,tid uuid,amount numeric) RETURNS jsonb
LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE s public.profiles; r public.profiles; t public.profiles;
  sr numeric; rr numeric; tr numeric; tax numeric; tariff numeric; fee_rate numeric;
  debit numeric; credit numeric; treasury_credit numeric; net numeric;
BEGIN
  SELECT * INTO STRICT s FROM public.profiles WHERE id=sid;
  SELECT * INTO STRICT r FROM public.profiles WHERE id=rid;
  SELECT * INTO STRICT t FROM public.profiles WHERE id=tid;
  IF s.preferred_currency<>'AUTO' OR r.preferred_currency<>'AUTO' OR t.preferred_currency<>'AUTO'
    OR lower(btrim(s.club_name)) NOT IN ('iq city','cc city','sus city','mlc city','adb city','huz city','qi city')
    OR lower(btrim(r.club_name)) NOT IN ('iq city','cc city','sus city','mlc city','adb city','huz city','qi city')
    OR lower(btrim(t.club_name)) NOT IN ('iq city','cc city','sus city','mlc city','adb city','huz city','qi city')
  THEN RAISE EXCEPTION 'Stored currency needs verification before transfer'; END IF;
  IF lower(t.username)<>'phonixpaytax' THEN RAISE EXCEPTION 'Treasury configuration changed'; END IF;
  sr := public.card_currency_rate(s.club_name);
  rr := public.card_currency_rate(r.club_name);
  tr := public.card_currency_rate(t.club_name);
  IF sr<=0 OR rr<=0 OR tr<=0 THEN RAISE EXCEPTION 'Invalid currency rate'; END IF;
  tax := round(amount*0.0085,2);
  fee_rate := 0;
  IF lower(btrim(s.club_name))<>lower(btrim(r.club_name)) THEN
    tax := tax+round(amount*0.01,2);
    SELECT coalesce(max(rate),0) INTO fee_rate FROM public.club_tariffs
    WHERE lower(btrim(from_club))=lower(btrim(r.club_name)) AND lower(btrim(to_club))=lower(btrim(s.club_name));
    IF (SELECT count(*) FROM public.club_tariffs
        WHERE lower(btrim(from_club))=lower(btrim(r.club_name)) AND lower(btrim(to_club))=lower(btrim(s.club_name)))>1
    THEN RAISE EXCEPTION 'Ambiguous tariff'; END IF;
  END IF;
  IF fee_rate<0 OR fee_rate>1 THEN RAISE EXCEPTION 'Invalid tariff'; END IF;
  IF amount>50000 THEN tax:=tax+round(amount*0.015,2); END IF;
  tariff := round(amount*fee_rate,2);
  net := amount-tax;
  debit := round((amount+tariff)*sr,2);
  credit := round(net*rr,2);
  treasury_credit := round((tax+tariff)*tr,2);
  IF net<=0 OR debit<=0 OR credit<=0 THEN RAISE EXCEPTION 'Invalid rounded amount'; END IF;
  RETURN jsonb_build_object('sender',s.username,'recipient',r.username,'sender_club',s.club_name,
    'recipient_club',r.club_name,'treasury_club',t.club_name,'amount_crs',amount::text,
    'tax_crs',tax::text,'tariff_crs',tariff::text,'net_crs',net::text,
    'debit_local',debit::text,'credit_local',credit::text,'treasury_credit_local',treasury_credit::text);
END $$;
REVOKE ALL ON FUNCTION phonix_private.transfer_terms(uuid,uuid,uuid,numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.migration_quote_transfer(p_recipient text,p_amount_crs numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE sid uuid; rid uuid; tid uuid; q phonix_private.transfer_quotes; terms jsonb;
BEGIN
  IF p_amount_crs IS NULL OR p_amount_crs<=0 OR p_amount_crs>1000000000 OR round(p_amount_crs,2)<>p_amount_crs
    OR p_recipient IS NULL OR length(p_recipient) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid transfer'; END IF;
  SELECT profile_id INTO sid FROM phonix_private.account_identity WHERE auth_user_id=auth.uid();
  IF sid IS NULL THEN RAISE EXCEPTION 'Account not linked'; END IF;
  SELECT p.id INTO rid FROM public.profiles p JOIN phonix_private.account_identity i ON i.profile_id=p.id
    WHERE p.username=btrim(p_recipient);
  SELECT id INTO tid FROM public.profiles WHERE username='PhonixPayTax';
  IF rid IS NULL OR tid IS NULL OR sid=rid OR sid=tid OR rid=tid THEN RAISE EXCEPTION 'Transfer unavailable'; END IF;
  PERFORM id FROM public.profiles WHERE id IN (sid,rid,tid) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM phonix_private.transfer_quotes WHERE sender_id=sid AND created_at>now()-interval '5 minutes')>=10
  THEN RAISE EXCEPTION 'Too many transfer requests'; END IF;
  terms:=phonix_private.transfer_terms(sid,rid,tid,p_amount_crs);
  IF (SELECT balance FROM public.profiles WHERE id=sid)<(terms->>'debit_local')::numeric
    THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
  INSERT INTO phonix_private.transfer_quotes(sender_id,recipient_id,treasury_id,amount_crs,terms)
    VALUES(sid,rid,tid,p_amount_crs,terms) RETURNING * INTO q;
  RETURN terms||jsonb_build_object('quote_id',q.id,'expires_at',q.expires_at);
END $$;
REVOKE ALL ON FUNCTION public.migration_quote_transfer(text,numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.migration_confirm_transfer(p_quote_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE sid uuid; q phonix_private.transfer_quotes; fresh jsonb;
  debit numeric; credit numeric; treasury_credit numeric; tax_crs numeric; tariff_crs numeric; ref text;
BEGIN
  SELECT profile_id INTO sid FROM phonix_private.account_identity WHERE auth_user_id=auth.uid();
  IF sid IS NULL THEN RAISE EXCEPTION 'Account not linked'; END IF;
  SELECT * INTO q FROM phonix_private.transfer_quotes WHERE id=p_quote_id AND sender_id=sid FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Transfer unavailable'; END IF;
  ref:='MIG-'||q.id::text;
  IF q.completed_at IS NOT NULL THEN RETURN q.terms||jsonb_build_object('status','completed','reference',ref); END IF;
  IF q.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Quote expired'; END IF;
  PERFORM id FROM public.profiles WHERE id IN (q.sender_id,q.recipient_id,q.treasury_id) ORDER BY id FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM phonix_private.account_identity WHERE profile_id=q.recipient_id)
  THEN RAISE EXCEPTION 'Recipient unavailable'; END IF;
  fresh:=phonix_private.transfer_terms(q.sender_id,q.recipient_id,q.treasury_id,q.amount_crs);
  IF fresh IS DISTINCT FROM q.terms THEN RAISE EXCEPTION 'Quote changed; request a new quote'; END IF;
  IF q.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Quote expired'; END IF;
  debit:=(fresh->>'debit_local')::numeric; credit:=(fresh->>'credit_local')::numeric;
  treasury_credit:=(fresh->>'treasury_credit_local')::numeric;
  tax_crs:=(fresh->>'tax_crs')::numeric; tariff_crs:=(fresh->>'tariff_crs')::numeric;
  UPDATE public.profiles SET balance=balance-debit WHERE id=q.sender_id AND balance>=debit;
  IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
  UPDATE public.profiles SET balance=balance+credit WHERE id=q.recipient_id;
  UPDATE public.profiles SET balance=balance+treasury_credit WHERE id=q.treasury_id;
  INSERT INTO public.transactions(profile_id,type,amount,amount_crs,recipient_username,sender_username,transaction_id,source)
  VALUES(q.sender_id,'sent',debit,q.amount_crs+tariff_crs,fresh->>'recipient',fresh->>'sender',ref,'migration_transfer'),
    (q.recipient_id,'received',credit,(fresh->>'net_crs')::numeric,fresh->>'recipient',fresh->>'sender',ref,'migration_transfer');
  IF treasury_credit>0 THEN
    INSERT INTO public.transactions(profile_id,type,amount,amount_crs,recipient_username,sender_username,transaction_id,source)
    VALUES(q.treasury_id,'received',treasury_credit,tax_crs+tariff_crs,'PhonixPayTax',fresh->>'sender',ref||'-TAX','migration_transfer');
  END IF;
  UPDATE phonix_private.transfer_quotes SET completed_at=clock_timestamp() WHERE id=q.id;
  RETURN fresh||jsonb_build_object('status','completed','reference',ref);
END $$;
REVOKE ALL ON FUNCTION public.migration_confirm_transfer(uuid) FROM PUBLIC, anon, authenticated, service_role;
-- Intentionally no grants. Review financial rules, concurrency and reauthentication before activation.
COMMIT;
