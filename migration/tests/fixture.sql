-- Disposable CI database only.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.profiles(id uuid PRIMARY KEY,username text UNIQUE,club_name text NOT NULL,balance numeric(30,2) NOT NULL,preferred_currency text NOT NULL DEFAULT 'AUTO',account_type text NOT NULL DEFAULT 'checking',password text,passcode text,api_key text);
CREATE TABLE public.card_products(id text PRIMARY KEY,name text,region text,cashback_percent numeric,discount_percent numeric);
CREATE TABLE public.cards(id uuid PRIMARY KEY,profile_id uuid REFERENCES public.profiles(id),type text,nickname text,cardholder_name text,card_number text,cvv text,balance numeric(30,2),is_active boolean,color text,created_at timestamptz DEFAULT now(),product_id text REFERENCES public.card_products(id));
CREATE TABLE public.transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),profile_id uuid REFERENCES public.profiles(id),type text,amount numeric(30,2),amount_crs numeric,recipient_username text,sender_username text,transaction_id text,created_at timestamptz DEFAULT now(),source text);
CREATE TABLE public.checkouts(id uuid PRIMARY KEY,profile_id uuid REFERENCES public.profiles(id),product_name text,store_name text,price numeric,currency text,is_active boolean,created_at timestamptz DEFAULT now());
CREATE TABLE public.loans(id uuid PRIMARY KEY,profile_id uuid REFERENCES public.profiles(id),amount_crs numeric,repaid_crs numeric,status text,created_at timestamptz DEFAULT now());
CREATE TABLE public.stocks(id uuid PRIMARY KEY,company_name text,ticker text);
CREATE TABLE public.user_stocks(profile_id uuid REFERENCES public.profiles(id),stock_id uuid REFERENCES public.stocks(id),shares int,avg_buy_price numeric);
CREATE TABLE public.club_tariffs(from_club text,to_club text,rate numeric);
CREATE FUNCTION public.card_currency_rate(club text) RETURNS numeric LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE lower(btrim(club)) WHEN 'iq city' THEN 277.8 WHEN 'mlc city' THEN 270 ELSE 1 END $$;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',r.tablename);
 END LOOP;
END $$;
INSERT INTO public.profiles(id,username,club_name,balance,password,passcode,api_key) VALUES
 ('10000000-0000-0000-0000-000000000001','FixtureAlice','IQ City',100000,'fake-legacy','0000','fake-key'),
 ('10000000-0000-0000-0000-000000000002','FixtureBob','IQ City',0,'fake-legacy','0000','fake-key'),
 ('10000000-0000-0000-0000-000000000003','PhonixPayTax','IQ City',0,NULL,NULL,NULL);
INSERT INTO auth.users VALUES
 ('20000000-0000-0000-0000-000000000001','alice@fixture.invalid',now()),
 ('20000000-0000-0000-0000-000000000002','bob@fixture.invalid',now());
INSERT INTO public.card_products VALUES ('fixture','Fixture regional card','IQ',1,2);
INSERT INTO public.cards(id,profile_id,type,cardholder_name,card_number,cvv,balance,is_active,color,product_id) VALUES
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','debit_visa','FixtureAlice','0000000000001234','000',25,true,'blue','fixture'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','debit_visa','FixtureBob','0000000000005678','000',50,true,'blue','fixture');
REVOKE ALL ON SCHEMA public FROM PUBLIC,anon,authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC,anon,authenticated;
