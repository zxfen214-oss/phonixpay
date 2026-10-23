-- Preferred currency preference (AUTO = club currency, or CRS/club code)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferred_currency text NOT NULL DEFAULT 'AUTO';

-- Loans (amounts tracked in CRS, disbursed/repaid in the account's currency)
CREATE TABLE IF NOT EXISTS public.loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount_crs numeric NOT NULL,
  amount_local numeric NOT NULL,
  repaid_crs numeric NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  credit_score_at_issue integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  repaid_at timestamptz
);

GRANT SELECT, INSERT, UPDATE ON public.loans TO authenticated;
GRANT ALL ON public.loans TO service_role;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own loans" ON public.loans FOR SELECT TO authenticated USING (profile_id = auth.uid());

-- Credit score + loan eligibility snapshot.
-- Score (0-99): volume of sent/received over 30 days (up to 70 pts, log scale)
-- plus frequency (up to 29 pts). 100 is intentionally unreachable.
-- Eligible loan = least(50M x score/100, CRS value sent+received in last 24h) minus outstanding.
CREATE OR REPLACE FUNCTION public.credit_snapshot(p_profile_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  WITH me AS (
    SELECT club_name FROM public.profiles WHERE id = p_profile_id
  ),
  vol AS (
    SELECT
      COALESCE(SUM(CASE WHEN t.created_at > now() - interval '24 hours'
        THEN t.amount / NULLIF(public.card_currency_rate(me.club_name), 0) ELSE 0 END), 0) AS daily_crs,
      COALESCE(SUM(t.amount / NULLIF(public.card_currency_rate(me.club_name), 0)), 0) AS total30_crs,
      COUNT(*) FILTER (WHERE t.created_at > now() - interval '30 days') AS tx30,
      COUNT(*) FILTER (WHERE t.created_at > now() - interval '24 hours') AS tx24
    FROM public.transactions t, me
    WHERE t.profile_id = p_profile_id
      AND t.created_at > now() - interval '30 days'
      AND t.type IN ('sent', 'received')
      AND t.source NOT IN ('loan', 'loan_repayment')
  ),
  score AS (
    SELECT LEAST(99, FLOOR(LEAST(70, 7 * LOG(1 + total30_crs)) + LEAST(29, tx30 / 5.0)))::int AS s
    FROM vol
  ),
  outstanding AS (
    SELECT COALESCE(SUM(amount_crs - repaid_crs), 0) AS out_crs
    FROM public.loans
    WHERE profile_id = p_profile_id AND status = 'active'
  )
  SELECT jsonb_build_object(
    'credit_score', score.s,
    'volume_30d_crs', vol.total30_crs,
    'daily_volume_crs', vol.daily_crs,
    'transactions_30d', vol.tx30,
    'transactions_24h', vol.tx24,
    'outstanding_crs', outstanding.out_crs,
    'max_loan_crs', 50000000.0 * score.s / 100.0,
    'eligible_loan_crs', GREATEST(0, LEAST(50000000.0 * score.s / 100.0, vol.daily_crs) - outstanding.out_crs)
  )
  FROM vol, score, outstanding;
$fn$;

-- Request a loan (server-side eligibility check, no interest).
CREATE OR REPLACE FUNCTION public.request_loan(p_profile_id uuid, p_amount_crs numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  me public.profiles;
  snap jsonb;
  eligible numeric;
  local_amount numeric;
  rate numeric;
  loan_id uuid;
  tx_id text;
  score_at_issue int;
BEGIN
  IF p_amount_crs IS NULL OR p_amount_crs <= 0 THEN
    RAISE EXCEPTION 'Enter a loan amount greater than 0';
  END IF;

  SELECT * INTO me FROM public.profiles WHERE id = p_profile_id;
  IF me.id IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;

  snap := public.credit_snapshot(p_profile_id);
  score_at_issue := (snap->>'credit_score')::int;
  eligible := (snap->>'eligible_loan_crs')::numeric;

  IF p_amount_crs > eligible + 0.01 THEN
    RAISE EXCEPTION 'Loan too large. Your credit limit right now is % CRS', round(eligible);
  END IF;

  rate := public.card_currency_rate(me.club_name);
  local_amount := round(p_amount_crs * rate, 2);

  UPDATE public.profiles
  SET balance = balance + local_amount
  WHERE id = me.id;

  INSERT INTO public.loans (profile_id, amount_crs, amount_local, credit_score_at_issue)
  VALUES (me.id, round(p_amount_crs, 2), local_amount, score_at_issue)
  RETURNING id INTO loan_id;

  tx_id := 'LOAN-' || upper(substring(gen_random_uuid()::text, 1, 8));
  INSERT INTO public.transactions (profile_id, type, amount, recipient_username, sender_username, transaction_id, source)
  VALUES (me.id, 'received', local_amount, me.username, 'PhonixPay Loans', tx_id, 'loan');

  RETURN jsonb_build_object(
    'ok', true,
    'loan_id', loan_id,
    'amount_crs', round(p_amount_crs, 2),
    'amount_local', local_amount,
    'credit_score', score_at_issue,
    'transaction_id', tx_id
  );
END;
$fn$;

-- Repay part or all of an active loan.
CREATE OR REPLACE FUNCTION public.repay_loan(p_profile_id uuid, p_loan_id uuid, p_amount_crs numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  me public.profiles;
  ln public.loans;
  remaining numeric;
  pay_crs numeric;
  pay_local numeric;
  tx_id text;
BEGIN
  IF p_amount_crs IS NULL OR p_amount_crs <= 0 THEN
    RAISE EXCEPTION 'Enter a repayment amount greater than 0';
  END IF;

  SELECT * INTO me FROM public.profiles WHERE id = p_profile_id;
  SELECT * INTO ln FROM public.loans WHERE id = p_loan_id AND profile_id = p_profile_id;
  IF me.id IS NULL OR ln.id IS NULL THEN RAISE EXCEPTION 'Loan not found'; END IF;
  IF ln.status <> 'active' THEN RAISE EXCEPTION 'This loan is already fully repaid'; END IF;

  remaining := ln.amount_crs - ln.repaid_crs;
  pay_crs := LEAST(p_amount_crs, remaining);
  pay_local := round(pay_crs * public.card_currency_rate(me.club_name), 2);

  IF me.balance < pay_local THEN
    RAISE EXCEPTION 'Insufficient balance to repay % CRS', round(pay_crs);
  END IF;

  UPDATE public.profiles SET balance = balance - pay_local WHERE id = me.id;

  UPDATE public.loans
  SET repaid_crs = repaid_crs + pay_crs,
      status = CASE WHEN repaid_crs + pay_crs >= amount_crs THEN 'repaid' ELSE 'active' END,
      repaid_at = CASE WHEN repaid_crs + pay_crs >= amount_crs THEN now() ELSE repaid_at END
  WHERE id = ln.id;

  tx_id := 'LOANREP-' || upper(substring(gen_random_uuid()::text, 1, 8));
  INSERT INTO public.transactions (profile_id, type, amount, recipient_username, sender_username, transaction_id, source)
  VALUES (me.id, 'sent', pay_local, 'PhonixPay Loans', me.username, tx_id, 'loan_repayment');

  RETURN jsonb_build_object(
    'ok', true,
    'paid_crs', pay_crs,
    'paid_local', pay_local,
    'remaining_crs', GREATEST(0, remaining - pay_crs),
    'transaction_id', tx_id
  );
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.credit_snapshot(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_loan(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.repay_loan(uuid, uuid, numeric) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.credit_snapshot(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.request_loan(uuid, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.repay_loan(uuid, uuid, numeric) FROM anon;

-- Business accounts are no longer balance-capped: drop the merchant cap check
-- from the atomic card charging routine.
CREATE OR REPLACE FUNCTION public.charge_card_atomic(p_card_number text, p_month text, p_year text, p_cvv text, p_amount_crs numeric, p_merchant_id uuid, p_description text, p_reference text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE card public.cards; owner public.profiles; merchant public.profiles; product public.card_products; discounted numeric; cashback numeric; cost numeric; credit numeric; discount numeric:=0; cashback_rate numeric:=0; tx text;
BEGIN
 IF p_amount_crs IS NULL OR p_amount_crs<=0 OR p_amount_crs>1000000000 THEN RAISE EXCEPTION 'Invalid payment amount'; END IF;
 -- Lock profiles in a stable order to serialize merchant credits and card debits.
 SELECT * INTO card FROM public.cards WHERE regexp_replace(card_number,'\D','','g')=regexp_replace(p_card_number,'\D','','g') LIMIT 1;
 IF card.id IS NULL THEN RAISE EXCEPTION 'This card is not a PhonixPay card'; END IF;
 PERFORM id FROM public.profiles WHERE id IN (card.profile_id,p_merchant_id) ORDER BY id FOR UPDATE;
 SELECT * INTO owner FROM public.profiles WHERE id=card.profile_id;
 SELECT * INTO merchant FROM public.profiles WHERE id=p_merchant_id;
 SELECT * INTO card FROM public.cards WHERE id=card.id FOR UPDATE;
 IF merchant.id IS NULL OR owner.id IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;
 IF NOT card.is_active THEN RAISE EXCEPTION 'This card is frozen'; END IF;
 IF lpad(p_month,2,'0')<>lpad(card.expiry_month,2,'0') OR right(p_year,2)<>right(card.expiry_year,2) OR p_cvv<>card.cvv THEN RAISE EXCEPTION 'Card details do not match'; END IF;
 IF to_date('20'||right(card.expiry_year,2)||lpad(card.expiry_month,2,'0'),'YYYYMM')+interval '1 month' <= now() THEN RAISE EXCEPTION 'This card has expired'; END IF;
 IF EXISTS(SELECT 1 FROM public.transactions WHERE transaction_id=p_reference AND source='checkout' AND profile_id=card.profile_id) THEN RETURN jsonb_build_object('ok',true,'cardType',card.type,'owner_id',owner.id,'idempotent',true); END IF;
 SELECT * INTO product FROM public.card_products WHERE id=card.product_id;
 IF product.id IS NOT NULL THEN discount:=product.discount_percent; cashback_rate:=product.cashback_percent; END IF;
 discounted:=round(p_amount_crs*(1-discount/100),8);
 cashback:=round(discounted*cashback_rate/100,8);
 cost:=round(discounted*public.card_currency_rate(owner.club_name),2);
 IF card.balance<cost THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
 credit:=round((discounted-cashback)*public.card_currency_rate(merchant.club_name),2);
 UPDATE public.cards SET balance=balance-cost+round(cashback*public.card_currency_rate(owner.club_name),2),spent_crs=spent_crs+discounted,cashback_crs=cashback_crs+cashback,discounted_crs=discounted_crs+(p_amount_crs-discounted),payments_count=payments_count+1,last_spent_at=now() WHERE id=card.id;
 UPDATE public.profiles SET balance=balance+credit WHERE id=merchant.id;
 tx:=coalesce(p_reference,'CARDPAY-'||gen_random_uuid()::text);
 INSERT INTO public.transactions(profile_id,type,amount,recipient_username,sender_username,transaction_id,source) VALUES(owner.id,'sent',cost,merchant.username||' — '||p_description||' (Card •••• '||right(card.card_number,4)||')',owner.username,tx,'checkout'),(merchant.id,'received',credit,merchant.username,owner.username||' (Card •••• '||right(card.card_number,4)||')',tx,'checkout');
 IF cashback>0 THEN INSERT INTO public.transactions(profile_id,type,amount,recipient_username,sender_username,transaction_id,source) VALUES(owner.id,'received',round(cashback*public.card_currency_rate(owner.club_name),2),owner.username,product.name||' cashback',tx||'-CB','card_cashback'); END IF;
 RETURN jsonb_build_object('ok',true,'cardType',card.type,'owner_id',owner.id,'charged_crs',discounted,'cashback_crs',cashback,'discount_crs',p_amount_crs-discounted);
END
$fn$;

COMMENT ON COLUMN public.profiles.preferred_currency IS 'Currency preference for sending/receiving: AUTO (club currency, default), or a currency code like CRS/IQL.';
