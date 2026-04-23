
-- Create regions table for admin-managed club regions with payment method support
CREATE TABLE public.regions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  credit_debit_enabled boolean NOT NULL DEFAULT true,
  amex_enabled boolean NOT NULL DEFAULT false,
  stripe_enabled boolean NOT NULL DEFAULT false,
  bank_transfer_enabled boolean NOT NULL DEFAULT true,
  citizen_id_min integer NOT NULL DEFAULT 1000,
  citizen_id_max integer NOT NULL DEFAULT 1999,
  balance_min numeric NOT NULL DEFAULT 1000,
  balance_max numeric NOT NULL DEFAULT 1000,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.regions ENABLE ROW LEVEL SECURITY;

-- Everyone can read regions
CREATE POLICY "Anyone can read regions" ON public.regions FOR SELECT USING (true);

-- Only admins can insert
CREATE POLICY "Admins can insert regions" ON public.regions FOR INSERT
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Only admins can update
CREATE POLICY "Admins can update regions" ON public.regions FOR UPDATE
  USING (public.has_role(auth.uid(), 'admin'));

-- Only admins can delete
CREATE POLICY "Admins can delete regions" ON public.regions FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));

-- Seed existing regions
INSERT INTO public.regions (name, credit_debit_enabled, amex_enabled, stripe_enabled, bank_transfer_enabled, citizen_id_min, citizen_id_max, balance_min, balance_max) VALUES
  ('CC City',  true, false, false, true,  5030, 5070, 1200000000000, 1300000000000),
  ('ADB City', true, false, false, true,  2030, 2090, 1900000000000, 1970000000000),
  ('IQ City',  true, false, false, true,  5600, 5900, 650000000000,  680000000000),
  ('QI City',  true, false, false, true,  7030, 7090, 120000000000,  120000000000),
  ('BCC City', true, false, false, true,  1230, 1240, 80000000000,   80000000000),
  ('Huz City', true, true,  true,  true,  8950, 9050, 10000000,      20000000),
  ('CV City',  true, false, false, true,  4590, 5230, 750000000000,  780000000000),
  ('MLC City', true, true,  true,  true,  9760, 9807, 40000000,      45000000),
  ('NMC City', true, true,  true,  true,  6100, 6200, 30000000,      50000000);
