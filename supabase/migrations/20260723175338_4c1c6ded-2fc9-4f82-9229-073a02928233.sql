
CREATE TABLE public.checking_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  account_name text NOT NULL,
  account_number text NOT NULL UNIQUE,
  routing_number text NOT NULL,
  iban text NOT NULL UNIQUE,
  swift_code text NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.checking_accounts TO authenticated, anon;
GRANT ALL ON public.checking_accounts TO service_role;

ALTER TABLE public.checking_accounts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view checking accounts (for external transfers)"
  ON public.checking_accounts FOR SELECT USING (true);

CREATE POLICY "Anyone can create checking accounts"
  ON public.checking_accounts FOR INSERT WITH CHECK (true);

CREATE POLICY "Anyone can update checking accounts"
  ON public.checking_accounts FOR UPDATE USING (true);

CREATE POLICY "Anyone can delete checking accounts"
  ON public.checking_accounts FOR DELETE USING (true);

CREATE TRIGGER update_checking_accounts_updated_at
  BEFORE UPDATE ON public.checking_accounts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX idx_checking_accounts_profile ON public.checking_accounts(profile_id);
CREATE INDEX idx_checking_accounts_account_number ON public.checking_accounts(account_number);
CREATE INDEX idx_checking_accounts_iban ON public.checking_accounts(iban);
