
-- Add API key to profiles for merchant authentication
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS api_key text UNIQUE;

-- Add webhook_url to checkouts for payment notifications
ALTER TABLE public.checkouts ADD COLUMN IF NOT EXISTS webhook_url text;

-- Create API payments table to track payment requests from external sites
CREATE TABLE public.api_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checkout_id uuid NOT NULL REFERENCES public.checkouts(id) ON DELETE CASCADE,
  payment_reference text NOT NULL UNIQUE,
  amount numeric NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'pending',
  payer_name text,
  payer_profile_id uuid,
  metadata jsonb DEFAULT '{}',
  webhook_url text,
  webhook_sent boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  expires_at timestamptz
);

ALTER TABLE public.api_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on api_payments" ON public.api_payments FOR SELECT TO public USING (true);
CREATE POLICY "Allow public insert on api_payments" ON public.api_payments FOR INSERT TO public WITH CHECK (true);
CREATE POLICY "Allow public update on api_payments" ON public.api_payments FOR UPDATE TO public USING (true);
