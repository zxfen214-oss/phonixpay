
-- Add store_name column to checkouts table
ALTER TABLE public.checkouts ADD COLUMN store_name TEXT NOT NULL DEFAULT 'My Store';
