
-- Add category column to checkouts table
ALTER TABLE public.checkouts ADD COLUMN category text NOT NULL DEFAULT 'Digital Products';

-- Create promotion_redemptions table
CREATE TABLE public.promotion_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  checkout_id uuid REFERENCES public.checkouts(id) ON DELETE SET NULL,
  promo_code text NOT NULL,
  bonus_amount numeric NOT NULL,
  redeemed_at timestamp with time zone NOT NULL DEFAULT now(),
  redeemer_name text
);

ALTER TABLE public.promotion_redemptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on promotion_redemptions"
  ON public.promotion_redemptions FOR SELECT USING (true);

CREATE POLICY "Allow public insert on promotion_redemptions"
  ON public.promotion_redemptions FOR INSERT WITH CHECK (true);
