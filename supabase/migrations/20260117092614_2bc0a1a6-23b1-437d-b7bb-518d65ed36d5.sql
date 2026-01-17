-- Create cards table to sync cards to the cloud
CREATE TABLE public.cards (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('debit', 'credit', 'amex')),
  card_number TEXT NOT NULL,
  expiry_month TEXT NOT NULL,
  expiry_year TEXT NOT NULL,
  cvv TEXT NOT NULL,
  cardholder_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  color TEXT NOT NULL,
  nickname TEXT,
  is_imported BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create checkouts table for checkout pages
CREATE TABLE public.checkouts (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  product_image_url TEXT,
  price NUMERIC NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  checkout_code TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create checkout payments table to track payments
CREATE TABLE public.checkout_payments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  checkout_id UUID NOT NULL REFERENCES public.checkouts(id) ON DELETE CASCADE,
  card_last_four TEXT NOT NULL,
  card_type TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  payer_name TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS on cards
ALTER TABLE public.cards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on cards" ON public.cards FOR SELECT USING (true);
CREATE POLICY "Allow public insert on cards" ON public.cards FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on cards" ON public.cards FOR UPDATE USING (true);
CREATE POLICY "Allow public delete on cards" ON public.cards FOR DELETE USING (true);

-- Enable RLS on checkouts
ALTER TABLE public.checkouts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on checkouts" ON public.checkouts FOR SELECT USING (true);
CREATE POLICY "Allow public insert on checkouts" ON public.checkouts FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on checkouts" ON public.checkouts FOR UPDATE USING (true);
CREATE POLICY "Allow public delete on checkouts" ON public.checkouts FOR DELETE USING (true);

-- Enable RLS on checkout_payments
ALTER TABLE public.checkout_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on checkout_payments" ON public.checkout_payments FOR SELECT USING (true);
CREATE POLICY "Allow public insert on checkout_payments" ON public.checkout_payments FOR INSERT WITH CHECK (true);