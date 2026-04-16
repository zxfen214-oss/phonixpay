ALTER TABLE public.checkouts ADD COLUMN IF NOT EXISTS button_text TEXT NOT NULL DEFAULT 'Pay now';
ALTER TABLE public.checkouts ADD COLUMN IF NOT EXISTS custom_css TEXT DEFAULT '';
ALTER TABLE public.checkouts ADD COLUMN IF NOT EXISTS custom_html TEXT DEFAULT '';