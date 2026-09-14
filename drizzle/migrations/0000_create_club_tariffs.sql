CREATE TABLE public.club_tariffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_club text NOT NULL,
  to_club text NOT NULL,
  rate numeric(6,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (from_club, to_club)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_tariffs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.club_tariffs TO anon;
GRANT ALL ON public.club_tariffs TO service_role;

ALTER TABLE public.club_tariffs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read club tariffs" ON public.club_tariffs FOR SELECT USING (true);
CREATE POLICY "Anyone can insert club tariffs" ON public.club_tariffs FOR INSERT WITH CHECK (true);
CREATE POLICY "Anyone can update club tariffs" ON public.club_tariffs FOR UPDATE USING (true);
CREATE POLICY "Anyone can delete club tariffs" ON public.club_tariffs FOR DELETE USING (true);

CREATE TRIGGER update_club_tariffs_updated_at
BEFORE UPDATE ON public.club_tariffs
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
