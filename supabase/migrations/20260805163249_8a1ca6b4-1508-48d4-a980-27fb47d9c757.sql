ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'checking';

ALTER TABLE public.cards
  ADD COLUMN IF NOT EXISTS balance numeric NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.business_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  employee_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  employee_username text NOT NULL,
  role_title text,
  amount numeric NOT NULL DEFAULT 0,
  frequency text NOT NULL DEFAULT 'monthly',
  is_active boolean NOT NULL DEFAULT true,
  last_paid_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (business_profile_id, employee_profile_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_employees TO anon, authenticated;
GRANT ALL ON public.business_employees TO service_role;

ALTER TABLE public.business_employees ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view employees"
  ON public.business_employees FOR SELECT USING (true);

CREATE POLICY "Anyone can add employees"
  ON public.business_employees FOR INSERT WITH CHECK (true);

CREATE POLICY "Anyone can update employees"
  ON public.business_employees FOR UPDATE USING (true);

CREATE POLICY "Anyone can delete employees"
  ON public.business_employees FOR DELETE USING (true);

CREATE TRIGGER update_business_employees_updated_at
  BEFORE UPDATE ON public.business_employees
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();