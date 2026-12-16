-- Run on the independent project ONLY, after 01-private-auth.sql.
-- Keep the Data API disabled until the permission audit passes.
BEGIN;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

CREATE TABLE phonix_private.login_limits (
  bucket text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts > 0)
);
ALTER TABLE phonix_private.login_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.login_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.migration_login_allowed(p_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  t timestamptz := clock_timestamp();
  n integer;
  k text;
BEGIN
  IF p_username IS NULL OR length(p_username) NOT BETWEEN 1 AND 100 THEN RETURN false; END IF;
  -- Serialize the global counter first; bound anonymous bucket creation.
  INSERT INTO phonix_private.login_limits AS l(bucket,window_start,attempts)
  VALUES ('global',t,1)
  ON CONFLICT(bucket) DO UPDATE SET
    attempts=CASE WHEN l.window_start <= t-interval '5 minutes' THEN 1 ELSE LEAST(l.attempts+1,301) END,
    window_start=CASE WHEN l.window_start <= t-interval '5 minutes' THEN t ELSE l.window_start END
  RETURNING attempts INTO n;
  IF n>300 THEN RETURN false; END IF;
  DELETE FROM phonix_private.login_limits WHERE bucket <> 'global' AND window_start < t-interval '1 day';
  k := 'user:' || lower(btrim(p_username));
  INSERT INTO phonix_private.login_limits AS l(bucket,window_start,attempts)
  VALUES (k,t,1)
  ON CONFLICT(bucket) DO UPDATE SET
    attempts=CASE WHEN l.window_start <= t-interval '5 minutes' THEN 1 ELSE LEAST(l.attempts+1,11) END,
    window_start=CASE WHEN l.window_start <= t-interval '5 minutes' THEN t ELSE l.window_start END
  RETURNING attempts INTO n;
  RETURN n<=10;
END;
$$;
REVOKE ALL ON FUNCTION public.migration_login_allowed(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migration_login_allowed(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.migration_login_email(text) TO service_role;

CREATE FUNCTION public.migration_my_dashboard() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'profile', jsonb_build_object('id',p.id,'username',p.username,'club_name',p.club_name,
      'balance',p.balance::text,'preferred_currency',p.preferred_currency,'account_type',p.account_type),
    'cards', COALESCE((SELECT jsonb_agg(q ORDER BY q.created_at DESC) FROM (
      SELECT c.id,c.type,c.nickname,c.cardholder_name,right(c.card_number,4) AS last_four,
        c.balance::text AS balance,c.is_active,c.color,c.created_at,
        cp.name AS product_name,cp.region,cp.cashback_percent,cp.discount_percent
      FROM public.cards c LEFT JOIN public.card_products cp ON cp.id=c.product_id
      WHERE c.profile_id=p.id ORDER BY c.created_at DESC LIMIT 100
    ) q),'[]'::jsonb),
    'transactions', COALESCE((SELECT jsonb_agg(q ORDER BY q.created_at DESC) FROM (
      SELECT t.id,t.type,t.amount::text AS amount,t.amount_crs::text AS amount_crs,
        t.recipient_username,t.sender_username,t.transaction_id,t.created_at,t.source
      FROM public.transactions t WHERE t.profile_id=p.id ORDER BY t.created_at DESC,t.id LIMIT 100
    ) q),'[]'::jsonb),
    'checkouts', COALESCE((SELECT jsonb_agg(q ORDER BY q.created_at DESC) FROM (
      SELECT c.id,c.product_name,c.store_name,c.price::text AS price,c.currency,c.is_active,c.created_at
      FROM public.checkouts c WHERE c.profile_id=p.id ORDER BY c.created_at DESC LIMIT 100
    ) q),'[]'::jsonb),
    'loans', COALESCE((SELECT jsonb_agg(q ORDER BY q.created_at DESC) FROM (
      SELECT l.id,l.amount_crs::text AS amount_crs,l.repaid_crs::text AS repaid_crs,l.status,l.created_at
      FROM public.loans l WHERE l.profile_id=p.id ORDER BY l.created_at DESC LIMIT 100
    ) q),'[]'::jsonb),
    'holdings', COALESCE((SELECT jsonb_agg(q) FROM (
      SELECT s.company_name,s.ticker,h.shares,h.avg_buy_price::text AS avg_buy_price
      FROM public.user_stocks h JOIN public.stocks s ON s.id=h.stock_id WHERE h.profile_id=p.id LIMIT 100
    ) q),'[]'::jsonb)
  )
  FROM phonix_private.account_identity i
  JOIN public.profiles p ON p.id=i.profile_id
  WHERE i.auth_user_id=auth.uid();
$$;
REVOKE ALL ON FUNCTION public.migration_my_dashboard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.migration_my_dashboard() TO authenticated;
COMMIT;
