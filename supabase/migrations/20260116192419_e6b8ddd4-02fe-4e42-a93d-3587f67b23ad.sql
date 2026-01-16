-- Add password column to profiles for cross-device authentication
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS password TEXT;

-- Create banks table for user-created banks
CREATE TABLE public.banks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bank_name TEXT NOT NULL,
  api_key TEXT NOT NULL,
  secret_key TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  cvv TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  is_active BOOLEAN NOT NULL DEFAULT true
);

-- Enable Row Level Security on banks
ALTER TABLE public.banks ENABLE ROW LEVEL SECURITY;

-- Create policies for banks
CREATE POLICY "Allow public insert on banks" 
ON public.banks 
FOR INSERT 
WITH CHECK (true);

CREATE POLICY "Allow public read on banks" 
ON public.banks 
FOR SELECT 
USING (true);

CREATE POLICY "Allow public update on banks" 
ON public.banks 
FOR UPDATE 
USING (true);

CREATE POLICY "Allow public delete on banks" 
ON public.banks 
FOR DELETE 
USING (true);