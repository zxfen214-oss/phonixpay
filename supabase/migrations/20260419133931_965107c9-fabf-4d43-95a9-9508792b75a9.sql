-- Add Roblox link fields to profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS roblox_user_id BIGINT UNIQUE,
  ADD COLUMN IF NOT EXISTS roblox_username TEXT;

-- Add source column to transactions for Roblox vs Web tagging
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'web';

-- Pending link codes table
CREATE TABLE IF NOT EXISTS public.roblox_link_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL,
  code TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (now() + interval '15 minutes'),
  claimed BOOLEAN NOT NULL DEFAULT false,
  claimed_roblox_user_id BIGINT,
  claimed_roblox_username TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.roblox_link_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on roblox_link_requests"
  ON public.roblox_link_requests FOR SELECT USING (true);

CREATE POLICY "Allow public insert on roblox_link_requests"
  ON public.roblox_link_requests FOR INSERT WITH CHECK (true);

CREATE POLICY "Allow public update on roblox_link_requests"
  ON public.roblox_link_requests FOR UPDATE USING (true);

CREATE POLICY "Allow public delete on roblox_link_requests"
  ON public.roblox_link_requests FOR DELETE USING (true);

CREATE INDEX IF NOT EXISTS idx_roblox_link_requests_code ON public.roblox_link_requests(code);
CREATE INDEX IF NOT EXISTS idx_profiles_roblox_user_id ON public.profiles(roblox_user_id);

-- Enable realtime for live sync
ALTER TABLE public.transactions REPLICA IDENTITY FULL;
ALTER TABLE public.profiles REPLICA IDENTITY FULL;

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;