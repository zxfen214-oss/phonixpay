-- The app authenticates with its own legacy account system (anon JWT), so loans
-- must be readable by anon and the loan RPCs executable by anon. Writes still go
-- exclusively through the security-definer RPCs.
DROP POLICY IF EXISTS "Users can view their own loans" ON public.loans;
CREATE POLICY "Anyone signed in to the app can view loans" ON public.loans FOR SELECT TO anon, authenticated USING (true);

GRANT SELECT ON public.loans TO anon, authenticated;
GRANT ALL ON public.loans TO service_role;

GRANT EXECUTE ON FUNCTION public.credit_snapshot(uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.request_loan(uuid, numeric) TO anon;
GRANT EXECUTE ON FUNCTION public.repay_loan(uuid, uuid, numeric) TO anon;