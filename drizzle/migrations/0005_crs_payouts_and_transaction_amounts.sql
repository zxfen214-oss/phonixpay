ALTER TABLE public.transactions ADD COLUMN amount_crs numeric;

CREATE TABLE public.admin_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id),
  admin_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  amount_crs numeric NOT NULL CHECK (amount_crs > 0),
  amount_local numeric NOT NULL,
  reason text NOT NULL,
  transaction_id text NOT NULL UNIQUE,
  refunded_at timestamptz,
  refund_transaction_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.admin_payouts TO service_role;
ALTER TABLE public.admin_payouts ENABLE ROW LEVEL SECURITY;

CREATE INDEX admin_payouts_created_at_idx ON public.admin_payouts (created_at DESC);

CREATE OR REPLACE FUNCTION public.card_currency_rate(club text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  SELECT CASE lower(trim(regexp_replace(coalesce(club,''), '\s*city\s*$', '', 'i')))
    WHEN 'iq' THEN 277.8
    WHEN 'cc' THEN 0.0002778/0.00000094
    WHEN 'sus' THEN 0.0002778/0.00000084
    WHEN 'rlc' THEN 782
    WHEN 'rsc' THEN 782
    WHEN 'mlc' THEN 270
    WHEN 'adb' THEN 0.0002778/0.00000028
    WHEN 'huz' THEN 0.0002778/0.00000022
    WHEN 'qi' THEN 456
    ELSE 1
  END
$function$;

CREATE OR REPLACE FUNCTION public.admin_issue_payout(
  p_admin_profile_id uuid,
  p_password text,
  p_profile_id uuid,
  p_amount_crs numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  admin_row public.profiles;
  recipient public.profiles;
  payout_id uuid;
  local_amount numeric;
  tx_id text;
BEGIN
  SELECT * INTO admin_row FROM public.profiles WHERE id = p_admin_profile_id;
  IF admin_row.id IS NULL OR admin_row.password IS NULL OR admin_row.password <> p_password
     OR NOT EXISTS (
       SELECT 1 FROM public.user_roles r
       WHERE r.role = 'admin'
         AND (r.user_id = admin_row.id OR r.user_id = admin_row.user_id)
     ) THEN
    RAISE EXCEPTION 'Admin password verification failed';
  END IF;
  IF p_amount_crs IS NULL OR p_amount_crs <= 0 OR p_amount_crs > 1000000000000000 THEN
    RAISE EXCEPTION 'Enter a valid CRS payout amount';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 OR length(btrim(p_reason)) > 240 THEN
    RAISE EXCEPTION 'Enter a reason up to 240 characters';
  END IF;

  SELECT * INTO recipient FROM public.profiles WHERE id = p_profile_id FOR UPDATE;
  IF recipient.id IS NULL THEN RAISE EXCEPTION 'Recipient account not found'; END IF;

  local_amount := round(p_amount_crs * public.card_currency_rate(recipient.club_name), 2);
  tx_id := 'PAYOUT-' || upper(substring(gen_random_uuid()::text, 1, 12));

  UPDATE public.profiles SET balance = balance + local_amount WHERE id = recipient.id;
  INSERT INTO public.admin_payouts(profile_id, admin_profile_id, amount_crs, amount_local, reason, transaction_id)
  VALUES (recipient.id, admin_row.id, p_amount_crs, local_amount, btrim(p_reason), tx_id)
  RETURNING id INTO payout_id;

  INSERT INTO public.transactions(profile_id, type, amount, amount_crs, recipient_username, sender_username, transaction_id, source)
  VALUES (recipient.id, 'received', local_amount, p_amount_crs,
          'PhonixPay Payout: ' || btrim(p_reason), 'PhonixPay', tx_id, 'admin_payout');

  RETURN jsonb_build_object('ok', true, 'payout_id', payout_id, 'transaction_id', tx_id,
                            'amount_crs', p_amount_crs, 'amount_local', local_amount);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_refund_payout(
  p_admin_profile_id uuid,
  p_password text,
  p_payout_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  admin_row public.profiles;
  payout public.admin_payouts;
  recipient public.profiles;
  tx_id text;
BEGIN
  SELECT * INTO admin_row FROM public.profiles WHERE id = p_admin_profile_id;
  IF admin_row.id IS NULL OR admin_row.password IS NULL OR admin_row.password <> p_password
     OR NOT EXISTS (
       SELECT 1 FROM public.user_roles r
       WHERE r.role = 'admin'
         AND (r.user_id = admin_row.id OR r.user_id = admin_row.user_id)
     ) THEN
    RAISE EXCEPTION 'Admin password verification failed';
  END IF;

  SELECT * INTO payout FROM public.admin_payouts WHERE id = p_payout_id FOR UPDATE;
  IF payout.id IS NULL THEN RAISE EXCEPTION 'Payout not found'; END IF;
  IF payout.refunded_at IS NOT NULL THEN RAISE EXCEPTION 'This payout has already been refunded'; END IF;

  SELECT * INTO recipient FROM public.profiles WHERE id = payout.profile_id FOR UPDATE;
  IF recipient.id IS NULL THEN RAISE EXCEPTION 'Recipient account not found'; END IF;
  tx_id := payout.transaction_id || '-REFUND';

  -- Refunds intentionally reverse the full amount even when this makes balance negative.
  UPDATE public.profiles SET balance = balance - payout.amount_local WHERE id = recipient.id;
  INSERT INTO public.transactions(profile_id, type, amount, amount_crs, recipient_username, sender_username, transaction_id, source)
  VALUES (recipient.id, 'sent', payout.amount_local, payout.amount_crs,
          'PhonixPay Payout Refund', recipient.username, tx_id, 'admin_payout_refund');
  UPDATE public.admin_payouts
    SET refunded_at = now(), refund_transaction_id = tx_id
    WHERE id = payout.id;

  RETURN jsonb_build_object('ok', true, 'payout_id', payout.id, 'transaction_id', tx_id,
                            'amount_crs', payout.amount_crs, 'amount_local', payout.amount_local);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_payouts(
  p_admin_profile_id uuid,
  p_password text
)
RETURNS SETOF public.admin_payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id = p.id OR r.user_id = p.user_id
    WHERE p.id = p_admin_profile_id AND p.password IS NOT NULL AND p.password = p_password AND r.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Admin password verification failed';
  END IF;
  RETURN QUERY SELECT ap.* FROM public.admin_payouts ap ORDER BY ap.created_at DESC LIMIT 500;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_issue_payout(uuid, text, uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_refund_payout(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_list_payouts(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_issue_payout(uuid, text, uuid, numeric, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_refund_payout(uuid, text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_payouts(uuid, text) TO anon, authenticated;
