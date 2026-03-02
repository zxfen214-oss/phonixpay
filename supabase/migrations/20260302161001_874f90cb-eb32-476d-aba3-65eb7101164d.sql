
-- Drop the restrictive SELECT policy and recreate as permissive
DROP POLICY IF EXISTS "Allow public read on profiles" ON public.profiles;
CREATE POLICY "Allow public read on profiles"
  ON public.profiles
  FOR SELECT
  USING (true);

-- Also fix transactions so they can be read
DROP POLICY IF EXISTS "Allow public read on transactions" ON public.transactions;
CREATE POLICY "Allow public read on transactions"
  ON public.transactions
  FOR SELECT
  USING (true);

-- Fix insert policies too
DROP POLICY IF EXISTS "Allow public insert on profiles" ON public.profiles;
CREATE POLICY "Allow public insert on profiles"
  ON public.profiles
  FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public update on profiles" ON public.profiles;
CREATE POLICY "Allow public update on profiles"
  ON public.profiles
  FOR UPDATE
  USING (true);

DROP POLICY IF EXISTS "Allow public insert on transactions" ON public.transactions;
CREATE POLICY "Allow public insert on transactions"
  ON public.transactions
  FOR INSERT
  WITH CHECK (true);
