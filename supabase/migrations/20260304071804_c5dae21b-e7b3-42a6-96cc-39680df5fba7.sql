
-- Stocks table: admin uploads stocks
CREATE TABLE public.stocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name text NOT NULL,
  ticker text NOT NULL,
  current_price numeric NOT NULL DEFAULT 0,
  logo_url text,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  price_range_min numeric NOT NULL DEFAULT 0,
  price_range_max numeric NOT NULL DEFAULT 0,
  scheduled_price numeric,
  scheduled_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.stocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on stocks" ON public.stocks FOR SELECT USING (true);
CREATE POLICY "Allow public insert on stocks" ON public.stocks FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on stocks" ON public.stocks FOR UPDATE USING (true);
CREATE POLICY "Allow public delete on stocks" ON public.stocks FOR DELETE USING (true);

-- User stock holdings
CREATE TABLE public.user_stocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stock_id uuid NOT NULL REFERENCES public.stocks(id) ON DELETE CASCADE,
  shares integer NOT NULL DEFAULT 0,
  avg_buy_price numeric NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE(profile_id, stock_id)
);

ALTER TABLE public.user_stocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on user_stocks" ON public.user_stocks FOR SELECT USING (true);
CREATE POLICY "Allow public insert on user_stocks" ON public.user_stocks FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on user_stocks" ON public.user_stocks FOR UPDATE USING (true);
CREATE POLICY "Allow public delete on user_stocks" ON public.user_stocks FOR DELETE USING (true);

-- Stock transactions log
CREATE TABLE public.stock_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  stock_id uuid NOT NULL REFERENCES public.stocks(id) ON DELETE CASCADE,
  type text NOT NULL, -- 'buy' or 'sell'
  shares integer NOT NULL,
  price_per_share numeric NOT NULL,
  total_amount numeric NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.stock_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on stock_transactions" ON public.stock_transactions FOR SELECT USING (true);
CREATE POLICY "Allow public insert on stock_transactions" ON public.stock_transactions FOR INSERT WITH CHECK (true);
