-- Create profiles table to store user data
CREATE TABLE public.profiles (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID UNIQUE,
  username TEXT NOT NULL UNIQUE,
  club_name TEXT NOT NULL,
  balance DECIMAL(15, 2) NOT NULL DEFAULT 0,
  passcode TEXT,
  verification_method TEXT DEFAULT 'faceid' CHECK (verification_method IN ('faceid', 'passcode')),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Create transactions table
CREATE TABLE public.transactions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('sent', 'received')),
  recipient_username TEXT,
  sender_username TEXT,
  amount DECIMAL(15, 2) NOT NULL,
  transaction_id TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

-- For now, allow public read/write since we're not using Supabase Auth
-- This is a demo app - in production you'd use proper auth
CREATE POLICY "Allow public read on profiles"
ON public.profiles FOR SELECT
USING (true);

CREATE POLICY "Allow public insert on profiles"
ON public.profiles FOR INSERT
WITH CHECK (true);

CREATE POLICY "Allow public update on profiles"
ON public.profiles FOR UPDATE
USING (true);

CREATE POLICY "Allow public read on transactions"
ON public.transactions FOR SELECT
USING (true);

CREATE POLICY "Allow public insert on transactions"
ON public.transactions FOR INSERT
WITH CHECK (true);

-- Create function to update timestamps
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Create trigger for automatic timestamp updates
CREATE TRIGGER update_profiles_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();