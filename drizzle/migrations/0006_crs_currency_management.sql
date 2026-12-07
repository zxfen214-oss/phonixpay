CREATE TABLE public.crs_currency_managers (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_by uuid NOT NULL REFERENCES public.profiles(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crs_currency_managers TO service_role;
ALTER TABLE public.crs_currency_managers ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.crs_currency_treasury (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  available_crs numeric(30,8) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id)
);
GRANT ALL ON public.crs_currency_treasury TO service_role;
ALTER TABLE public.crs_currency_treasury ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.crs_currency_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manager_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  target_profile_id uuid REFERENCES public.profiles(id),
  operation_type text NOT NULL CHECK (operation_type IN ('money_printed', 'account_funded', 'manager_assigned', 'manager_revoked')),
  amount_crs numeric(30,8) NOT NULL DEFAULT 0,
  amount_local numeric(30,2) NOT NULL DEFAULT 0,
  reason text NOT NULL,
  transaction_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.crs_currency_operations TO service_role;
ALTER TABLE public.crs_currency_operations ENABLE ROW LEVEL SECURITY;

INSERT INTO public.crs_currency_treasury (id, available_crs) VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX crs_currency_operations_manager_created_idx
  ON public.crs_currency_operations (manager_profile_id, created_at DESC);
CREATE INDEX crs_currency_operations_funding_window_idx
  ON public.crs_currency_operations (manager_profile_id, created_at)
  WHERE operation_type = 'account_funded';

CREATE OR REPLACE FUNCTION public.crs_currency_manager_access(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.crs_currency_managers m
    WHERE m.profile_id = p_profile_id AND m.is_active
  );
$function$;

CREATE OR REPLACE FUNCTION public.crs_admin_list_managers(p_admin_profile_id uuid, p_password text)
RETURNS TABLE(profile_id uuid, username text, club_name text, assigned_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_admin_profile_id
      AND lower(p.username) = 'a3ro'
      AND p.password IS NOT NULL
      AND p.password = p_password
      AND EXISTS (
        SELECT 1 FROM public.user_roles r
        WHERE r.role = 'admin' AND r.user_id IN (p.id, p.user_id)
      )
  ) THEN
    RAISE EXCEPTION 'CRS manager assignment is restricted to the designated admin';
  END IF;

  RETURN QUERY
    SELECT m.profile_id, p.username, p.club_name, m.assigned_at
    FROM public.crs_currency_managers m
    JOIN public.profiles p ON p.id = m.profile_id
    WHERE m.is_active
    ORDER BY m.assigned_at DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.crs_set_manager(
  p_admin_profile_id uuid,
  p_password text,
  p_target_profile_id uuid,
  p_active boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  target_row public.profiles;
  admin_row public.profiles;
BEGIN
  SELECT * INTO admin_row FROM public.profiles p
  WHERE p.id = p_admin_profile_id
    AND lower(p.username) = 'a3ro'
    AND p.password IS NOT NULL
    AND p.password = p_password
    AND EXISTS (
      SELECT 1 FROM public.user_roles r
      WHERE r.role = 'admin' AND r.user_id IN (p.id, p.user_id)
    );
  IF admin_row.id IS NULL THEN
    RAISE EXCEPTION 'CRS manager assignment is restricted to the designated admin';
  END IF;

  SELECT * INTO target_row FROM public.profiles WHERE id = p_target_profile_id;
  IF target_row.id IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;

  IF p_active THEN
    INSERT INTO public.crs_currency_managers (profile_id, assigned_by, is_active, assigned_at, updated_at)
    VALUES (target_row.id, admin_row.id, true, now(), now())
    ON CONFLICT (profile_id) DO UPDATE
      SET assigned_by = EXCLUDED.assigned_by,
          is_active = true,
          assigned_at = now(),
          updated_at = now();
    INSERT INTO public.crs_currency_operations (manager_profile_id, target_profile_id, operation_type, reason)
    VALUES (admin_row.id, target_row.id, 'manager_assigned', 'CRS manager access assigned');
  ELSE
    UPDATE public.crs_currency_managers
      SET is_active = false, updated_at = now()
      WHERE profile_id = target_row.id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'This account is not an active CRS manager'; END IF;
    INSERT INTO public.crs_currency_operations (manager_profile_id, target_profile_id, operation_type, reason)
    VALUES (admin_row.id, target_row.id, 'manager_revoked', 'CRS manager access revoked');
  END IF;

  RETURN jsonb_build_object('ok', true, 'profile_id', target_row.id, 'is_active', p_active);
END;
$function$;

CREATE OR REPLACE FUNCTION public.crs_manager_dashboard(p_profile_id uuid, p_password text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  manager_row public.profiles;
  treasury_balance numeric;
  printed_total numeric;
  funded_total numeric;
  funded_recent numeric;
  operations jsonb;
BEGIN
  SELECT * INTO manager_row FROM public.profiles p
  WHERE p.id = p_profile_id
    AND p.password IS NOT NULL
    AND p.password = p_password
    AND EXISTS (
      SELECT 1 FROM public.crs_currency_managers m
      WHERE m.profile_id = p.id AND m.is_active
    );
  IF manager_row.id IS NULL THEN RAISE EXCEPTION 'Manager verification failed'; END IF;

  SELECT t.available_crs INTO treasury_balance
  FROM public.crs_currency_treasury t WHERE t.id = 1;
  SELECT COALESCE(sum(o.amount_crs) FILTER (WHERE o.operation_type = 'money_printed'), 0),
         COALESCE(sum(o.amount_crs) FILTER (WHERE o.operation_type = 'account_funded'), 0),
         COALESCE(sum(o.amount_crs) FILTER (
           WHERE o.operation_type = 'account_funded' AND o.created_at >= now() - interval '3 hours'
         ), 0)
    INTO printed_total, funded_total, funded_recent
    FROM public.crs_currency_operations o;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', recent.id,
    'operation_type', recent.operation_type,
    'amount_crs', recent.amount_crs,
    'amount_local', recent.amount_local,
    'reason', recent.reason,
    'transaction_id', recent.transaction_id,
    'target_username', recent.target_username,
    'created_at', recent.created_at
  ) ORDER BY recent.created_at DESC), '[]'::jsonb)
  INTO operations
  FROM (
    SELECT o.id, o.operation_type, o.amount_crs, o.amount_local, o.reason, o.transaction_id,
           p.username AS target_username, o.created_at
    FROM public.crs_currency_operations o
    LEFT JOIN public.profiles p ON p.id = o.target_profile_id
    WHERE o.manager_profile_id = manager_row.id
       OR o.target_profile_id = manager_row.id
    ORDER BY o.created_at DESC
    LIMIT 30
  ) recent;

  RETURN jsonb_build_object(
    'current_usd_rate', 0.0002778,
    'treasury_available_crs', COALESCE(treasury_balance, 0),
    'total_printed_crs', COALESCE(printed_total, 0),
    'total_funded_crs', COALESCE(funded_total, 0),
    'funded_last_3h_crs', COALESCE(funded_recent, 0),
    'funding_limit_crs', 10000000,
    'funding_remaining_crs', GREATEST(0, 10000000 - COALESCE(funded_recent, 0)),
    'operations', operations
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.crs_print_money(
  p_profile_id uuid,
  p_password text,
  p_amount_crs numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  manager_row public.profiles;
  manager_assignment public.crs_currency_managers;
  new_treasury_balance numeric;
  operation_id uuid;
BEGIN
  SELECT * INTO manager_assignment FROM public.crs_currency_managers
  WHERE profile_id = p_profile_id AND is_active FOR UPDATE;
  IF manager_assignment.profile_id IS NULL THEN RAISE EXCEPTION 'Manager access is not active'; END IF;

  SELECT * INTO manager_row FROM public.profiles
  WHERE id = p_profile_id AND password IS NOT NULL AND password = p_password;
  IF manager_row.id IS NULL THEN RAISE EXCEPTION 'Manager verification failed'; END IF;
  IF p_amount_crs IS NULL OR p_amount_crs <= 0 OR p_amount_crs > 1000000000000000 THEN
    RAISE EXCEPTION 'Enter a CRS amount greater than zero';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 OR length(btrim(p_reason)) > 240 THEN
    RAISE EXCEPTION 'Enter a reason up to 240 characters';
  END IF;

  UPDATE public.crs_currency_treasury
    SET available_crs = available_crs + round(p_amount_crs, 8), updated_at = now(), updated_by = manager_row.id
    WHERE id = 1
    RETURNING available_crs INTO new_treasury_balance;
  INSERT INTO public.crs_currency_operations (manager_profile_id, operation_type, amount_crs, reason)
    VALUES (manager_row.id, 'money_printed', round(p_amount_crs, 8), btrim(p_reason))
    RETURNING id INTO operation_id;

  RETURN jsonb_build_object('ok', true, 'operation_id', operation_id,
                            'amount_crs', round(p_amount_crs, 8),
                            'treasury_available_crs', new_treasury_balance);
END;
$function$;

CREATE OR REPLACE FUNCTION public.crs_fund_account(
  p_profile_id uuid,
  p_password text,
  p_recipient_username text,
  p_amount_crs numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  manager_row public.profiles;
  manager_assignment public.crs_currency_managers;
  recipient_row public.profiles;
  treasury_balance numeric;
  used_in_window numeric;
  remaining_limit numeric;
  local_amount numeric;
  transaction_ref text;
  operation_id uuid;
BEGIN
  SELECT * INTO manager_assignment FROM public.crs_currency_managers
  WHERE profile_id = p_profile_id AND is_active FOR UPDATE;
  IF manager_assignment.profile_id IS NULL THEN RAISE EXCEPTION 'Manager access is not active'; END IF;

  SELECT * INTO manager_row FROM public.profiles
  WHERE id = p_profile_id AND password IS NOT NULL AND password = p_password;
  IF manager_row.id IS NULL THEN RAISE EXCEPTION 'Manager verification failed'; END IF;

  IF p_amount_crs IS NULL OR p_amount_crs <= 0 THEN
    RAISE EXCEPTION 'Enter a CRS amount greater than zero';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason)) = 0 OR length(btrim(p_reason)) > 240 THEN
    RAISE EXCEPTION 'Enter a reason up to 240 characters';
  END IF;
  IF p_recipient_username IS NULL OR length(btrim(p_recipient_username)) = 0 THEN
    RAISE EXCEPTION 'Enter a recipient username';
  END IF;

  SELECT * INTO recipient_row FROM public.profiles
  WHERE lower(username) = lower(btrim(p_recipient_username))
  FOR UPDATE;
  IF recipient_row.id IS NULL THEN RAISE EXCEPTION 'Recipient account not found'; END IF;
  IF recipient_row.id = manager_row.id THEN RAISE EXCEPTION 'Choose another account'; END IF;

  SELECT COALESCE(sum(o.amount_crs), 0) INTO used_in_window
  FROM public.crs_currency_operations o
  WHERE o.manager_profile_id = manager_row.id
    AND o.operation_type = 'account_funded'
    AND o.created_at >= now() - interval '3 hours';
  remaining_limit := GREATEST(0, 10000000 - used_in_window);
  IF used_in_window + p_amount_crs > 10000000 THEN
    RAISE EXCEPTION 'Three-hour CRS funding limit exceeded. Remaining: % CRS', round(remaining_limit, 2);
  END IF;

  SELECT t.available_crs INTO treasury_balance
  FROM public.crs_currency_treasury t WHERE t.id = 1 FOR UPDATE;
  IF COALESCE(treasury_balance, 0) < p_amount_crs THEN
    RAISE EXCEPTION 'Treasury funds are insufficient. Print CRS before allocating it.';
  END IF;

  local_amount := round(p_amount_crs * public.card_currency_rate(recipient_row.club_name), 2);
  IF local_amount <= 0 THEN RAISE EXCEPTION 'Amount is too small to credit in the recipient currency'; END IF;
  transaction_ref := 'CRS-GRANT-' || upper(substring(gen_random_uuid()::text, 1, 12));

  UPDATE public.crs_currency_treasury
    SET available_crs = available_crs - round(p_amount_crs, 8), updated_at = now(), updated_by = manager_row.id
    WHERE id = 1;
  UPDATE public.profiles SET balance = balance + local_amount WHERE id = recipient_row.id;
  INSERT INTO public.transactions (profile_id, type, amount, amount_crs, recipient_username, sender_username, transaction_id, source)
  VALUES (recipient_row.id, 'received', local_amount, round(p_amount_crs, 8),
          'PhonixPay CRS Allocation: ' || btrim(p_reason), 'CRS Treasury', transaction_ref, 'crs_currency_manager');
  INSERT INTO public.crs_currency_operations (manager_profile_id, target_profile_id, operation_type, amount_crs, amount_local, reason, transaction_id)
  VALUES (manager_row.id, recipient_row.id, 'account_funded', round(p_amount_crs, 8), local_amount, btrim(p_reason), transaction_ref)
  RETURNING id INTO operation_id;

  RETURN jsonb_build_object('ok', true, 'operation_id', operation_id, 'transaction_id', transaction_ref,
                            'amount_crs', round(p_amount_crs, 8), 'amount_local', local_amount,
                            'recipient_username', recipient_row.username,
                            'treasury_available_crs', treasury_balance - round(p_amount_crs, 8),
                            'funding_remaining_crs', GREATEST(0, 10000000 - used_in_window - p_amount_crs));
END;
$function$;

REVOKE ALL ON FUNCTION public.crs_currency_manager_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crs_admin_list_managers(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crs_set_manager(uuid, text, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crs_manager_dashboard(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crs_print_money(uuid, text, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crs_fund_account(uuid, text, text, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crs_currency_manager_access(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crs_admin_list_managers(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crs_set_manager(uuid, text, uuid, boolean) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crs_manager_dashboard(uuid, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crs_print_money(uuid, text, numeric, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crs_fund_account(uuid, text, text, numeric, text) TO anon, authenticated, service_role;