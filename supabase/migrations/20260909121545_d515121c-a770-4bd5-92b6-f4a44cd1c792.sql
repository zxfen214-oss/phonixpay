ALTER TABLE public.profiles ALTER COLUMN balance TYPE numeric(30,2);
ALTER TABLE public.cards ALTER COLUMN balance TYPE numeric(30,2);
ALTER TABLE public.transactions ALTER COLUMN amount TYPE numeric(30,2);