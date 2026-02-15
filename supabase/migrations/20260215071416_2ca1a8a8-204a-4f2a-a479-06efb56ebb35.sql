
ALTER TABLE public.checkouts ADD COLUMN stripe_checkout_url text DEFAULT NULL;
ALTER TABLE public.checkouts ADD COLUMN gpay_checkout_url text DEFAULT NULL;
