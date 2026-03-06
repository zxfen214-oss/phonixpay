
-- Add salary columns to profiles table for club-based salary system
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS salary_amount numeric NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS salary_frequency text NOT NULL DEFAULT 'monthly';
