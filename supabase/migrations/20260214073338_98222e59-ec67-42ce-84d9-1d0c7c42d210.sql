
-- Add customization columns to checkouts table
ALTER TABLE public.checkouts ADD COLUMN store_logo_url TEXT DEFAULT NULL;
ALTER TABLE public.checkouts ADD COLUMN bg_color TEXT NOT NULL DEFAULT '#f5f5f5';
ALTER TABLE public.checkouts ADD COLUMN button_color TEXT NOT NULL DEFAULT '#22c55e';
ALTER TABLE public.checkouts ADD COLUMN button_text_color TEXT NOT NULL DEFAULT '#ffffff';
