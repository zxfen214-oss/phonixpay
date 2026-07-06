
CREATE TABLE public.connections (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_name TEXT NOT NULL,
  app_url TEXT,
  connection_token TEXT NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['read_balance','charge','credit'],
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_connections_profile ON public.connections(profile_id);
CREATE INDEX idx_connections_token ON public.connections(connection_token);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.connections TO anon, authenticated;
GRANT ALL ON public.connections TO service_role;
ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow public read on connections" ON public.connections FOR SELECT USING (true);
CREATE POLICY "Allow public insert on connections" ON public.connections FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update on connections" ON public.connections FOR UPDATE USING (true);
CREATE POLICY "Allow public delete on connections" ON public.connections FOR DELETE USING (true);
