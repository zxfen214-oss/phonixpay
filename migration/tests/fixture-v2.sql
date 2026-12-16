-- Isolated, schema-only baseline for restoration validation. Never execute on a hosted project.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA auth; CREATE SCHEMA storage; CREATE SCHEMA phonix_private;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, aud text, role text, encrypted_password text,
 email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean NOT NULL DEFAULT false,
 raw_app_meta_data jsonb NOT NULL DEFAULT '{}',raw_user_meta_data jsonb NOT NULL DEFAULT '{}',created_at timestamptz DEFAULT now(),last_sign_in_at timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
GRANT USAGE ON SCHEMA auth,extensions,public TO anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.jwt() TO anon,authenticated,service_role;
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean DEFAULT false,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text REFERENCES storage.buckets(id),name text,owner uuid,owner_id text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name,'/') $$;
GRANT USAGE ON SCHEMA storage TO anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON storage.objects TO anon,authenticated,service_role;


CREATE TABLE phonix_private.v2_account_journal (
 "event_id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "owner_id" uuid NOT NULL,
 "actor_id" uuid,
 "request_id" uuid,
 "kind" text NOT NULL,
 "before_crs" numeric(24,2) NOT NULL,
 "after_crs" numeric(24,2) NOT NULL,
 "delta_crs" numeric(25,2) GENERATED ALWAYS AS (after_crs-before_crs) STORED,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_accounts (
 "auth_user_id" uuid NOT NULL,
 "username" text NOT NULL,
 "region" text NOT NULL,
 "balance" numeric(24,2) DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_admins (
 "auth_user_id" uuid NOT NULL,
 "granted_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_balance_restorations (
 "legacy_profile_id" uuid NOT NULL,
 "target_auth_id" uuid NOT NULL,
 "approved_by" uuid NOT NULL,
 "conversion_basis" text NOT NULL,
 "amount_crs" numeric(24,2) NOT NULL,
 "previous_balance" numeric(24,2) NOT NULL,
 "restored_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_cards (
 "card_id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "owner_id" uuid NOT NULL,
 "balance_crs" numeric(24,2) DEFAULT 0 NOT NULL,
 "active" boolean DEFAULT true NOT NULL
);

CREATE TABLE phonix_private.v2_legacy_balance_snapshot (
 "legacy_profile_id" uuid NOT NULL,
 "username" text NOT NULL,
 "club_name" text NOT NULL,
 "original_amount" numeric NOT NULL,
 "preferred_currency" text NOT NULL,
 "club_currency" text NOT NULL,
 "effective_currency" text NOT NULL,
 "effective_crs" numeric(24,2),
 "club_crs" numeric(24,2),
 "captured_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_legacy_card_funds (
 "legacy_card_id" uuid NOT NULL,
 "legacy_profile_id" uuid NOT NULL,
 "original_amount" numeric NOT NULL,
 "original_currency" text NOT NULL,
 "balance_crs" numeric(24,2),
 "captured_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_operations (
 "actor_id" uuid NOT NULL,
 "request_id" uuid NOT NULL,
 "kind" text NOT NULL,
 "payload" jsonb NOT NULL,
 "result" jsonb NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE phonix_private.v2_stock_catalog (
 "stock_id" uuid NOT NULL,
 "ticker" text NOT NULL,
 "company_name" text NOT NULL,
 "price_crs" numeric(24,2) NOT NULL,
 "active" boolean NOT NULL
);

CREATE TABLE phonix_private.v2_stock_holdings (
 "owner_id" uuid NOT NULL,
 "stock_id" uuid NOT NULL,
 "shares" integer NOT NULL,
 "avg_price_crs" numeric(30,8) NOT NULL
);

CREATE TABLE public.banks (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "profile_id" uuid NOT NULL,
 "bank_name" text NOT NULL,
 "api_key" text NOT NULL,
 "secret_key" text,
 "expiry_date" text,
 "cvv" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "is_imported" boolean DEFAULT false NOT NULL,
 "imported_balance" numeric DEFAULT 0 NOT NULL,
 "daily_income" numeric DEFAULT 0 NOT NULL
);

CREATE TABLE public.business_employees (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "business_profile_id" uuid NOT NULL,
 "employee_profile_id" uuid NOT NULL,
 "employee_username" text NOT NULL,
 "role_title" text,
 "amount" numeric DEFAULT 0 NOT NULL,
 "frequency" text DEFAULT 'monthly'::text NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "last_paid_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.card_products (
 "id" text NOT NULL,
 "region" text NOT NULL,
 "name" text NOT NULL,
 "price_usd" numeric DEFAULT 10 NOT NULL,
 "network" text DEFAULT 'mastercard'::text NOT NULL,
 "cashback_percent" numeric DEFAULT 0 NOT NULL,
 "discount_percent" numeric DEFAULT 0 NOT NULL,
 "benefits" text DEFAULT ''::text NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL
);

CREATE TABLE public.checkouts (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "profile_id" uuid NOT NULL,
 "product_name" text NOT NULL,
 "product_image_url" text,
 "price" numeric NOT NULL,
 "currency" text DEFAULT 'USD'::text NOT NULL,
 "checkout_code" text NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "payment_methods" jsonb DEFAULT '{}'::jsonb NOT NULL,
 "store_name" text DEFAULT 'My Store'::text NOT NULL,
 "store_logo_url" text,
 "bg_color" text DEFAULT '#f5f5f5'::text NOT NULL,
 "button_color" text DEFAULT '#22c55e'::text NOT NULL,
 "button_text_color" text DEFAULT '#ffffff'::text NOT NULL,
 "redirect_url" text,
 "stripe_checkout_url" text,
 "gpay_checkout_url" text,
 "category" text DEFAULT 'Digital Products'::text NOT NULL,
 "webhook_url" text,
 "button_text" text DEFAULT 'Pay now'::text NOT NULL,
 "custom_css" text DEFAULT ''::text,
 "custom_html" text DEFAULT ''::text,
 "billing_frequency" text
);

CREATE TABLE public.club_tariffs (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "from_club" text NOT NULL,
 "to_club" text NOT NULL,
 "rate" numeric(6,4) DEFAULT 0 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.crs_currency_managers (
 "profile_id" uuid NOT NULL,
 "assigned_by" uuid NOT NULL,
 "assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
 "is_active" boolean DEFAULT true NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.crs_currency_treasury (
 "id" smallint DEFAULT 1 NOT NULL,
 "available_crs" numeric(30,8) DEFAULT 0 NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_by" uuid
);

CREATE TABLE public.regions (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "name" text NOT NULL,
 "credit_debit_enabled" boolean DEFAULT true NOT NULL,
 "amex_enabled" boolean DEFAULT false NOT NULL,
 "stripe_enabled" boolean DEFAULT false NOT NULL,
 "bank_transfer_enabled" boolean DEFAULT true NOT NULL,
 "citizen_id_min" integer DEFAULT 1000 NOT NULL,
 "citizen_id_max" integer DEFAULT 1999 NOT NULL,
 "balance_min" numeric DEFAULT 1000 NOT NULL,
 "balance_max" numeric DEFAULT 1000 NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.stocks (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "company_name" text NOT NULL,
 "ticker" text NOT NULL,
 "current_price" numeric DEFAULT 0 NOT NULL,
 "logo_url" text,
 "description" text,
 "is_active" boolean DEFAULT true NOT NULL,
 "price_range_min" numeric DEFAULT 0 NOT NULL,
 "price_range_max" numeric DEFAULT 0 NOT NULL,
 "scheduled_price" numeric,
 "scheduled_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE phonix_private.v2_account_journal ADD CONSTRAINT "v2_account_journal_pkey" PRIMARY KEY (event_id);

ALTER TABLE phonix_private.v2_accounts ADD CONSTRAINT "v2_accounts_balance_check" CHECK ((balance >= (0)::numeric));

ALTER TABLE phonix_private.v2_accounts ADD CONSTRAINT "v2_accounts_pkey" PRIMARY KEY (auth_user_id);

ALTER TABLE phonix_private.v2_accounts ADD CONSTRAINT "v2_accounts_region_check" CHECK ((region = ANY (ARRAY['CC'::text, 'ADB'::text, 'IQ'::text, 'QI'::text, 'NEX'::text, 'MLC'::text, 'HUZ'::text, 'SUS'::text])));

ALTER TABLE phonix_private.v2_accounts ADD CONSTRAINT "v2_accounts_username_check" CHECK ((username ~ '^[A-Za-z0-9_.-]{3,32}$'::text));

ALTER TABLE phonix_private.v2_admins ADD CONSTRAINT "v2_admins_pkey" PRIMARY KEY (auth_user_id);

ALTER TABLE phonix_private.v2_balance_restorations ADD CONSTRAINT "v2_balance_restorations_amount_crs_check" CHECK ((amount_crs >= (0)::numeric));

ALTER TABLE phonix_private.v2_balance_restorations ADD CONSTRAINT "v2_balance_restorations_conversion_basis_check" CHECK ((conversion_basis = ANY (ARRAY['effective'::text, 'club'::text])));

ALTER TABLE phonix_private.v2_balance_restorations ADD CONSTRAINT "v2_balance_restorations_pkey" PRIMARY KEY (legacy_profile_id);

ALTER TABLE phonix_private.v2_balance_restorations ADD CONSTRAINT "v2_balance_restorations_target_auth_id_key" UNIQUE (target_auth_id);

ALTER TABLE phonix_private.v2_cards ADD CONSTRAINT "v2_cards_balance_crs_check" CHECK ((balance_crs >= (0)::numeric));

ALTER TABLE phonix_private.v2_cards ADD CONSTRAINT "v2_cards_pkey" PRIMARY KEY (card_id);

ALTER TABLE phonix_private.v2_legacy_balance_snapshot ADD CONSTRAINT "v2_legacy_balance_snapshot_pkey" PRIMARY KEY (legacy_profile_id);

ALTER TABLE phonix_private.v2_legacy_card_funds ADD CONSTRAINT "v2_legacy_card_funds_pkey" PRIMARY KEY (legacy_card_id);

ALTER TABLE phonix_private.v2_operations ADD CONSTRAINT "v2_operations_pkey" PRIMARY KEY (actor_id, request_id);

ALTER TABLE phonix_private.v2_stock_catalog ADD CONSTRAINT "v2_stock_catalog_pkey" PRIMARY KEY (stock_id);

ALTER TABLE phonix_private.v2_stock_catalog ADD CONSTRAINT "v2_stock_catalog_price_crs_check" CHECK ((price_crs > (0)::numeric));

ALTER TABLE phonix_private.v2_stock_holdings ADD CONSTRAINT "v2_stock_holdings_avg_price_crs_check" CHECK ((avg_price_crs > (0)::numeric));

ALTER TABLE phonix_private.v2_stock_holdings ADD CONSTRAINT "v2_stock_holdings_pkey" PRIMARY KEY (owner_id, stock_id);

ALTER TABLE phonix_private.v2_stock_holdings ADD CONSTRAINT "v2_stock_holdings_shares_check" CHECK (((shares >= 1) AND (shares <= 500)));

ALTER TABLE phonix_private.v2_accounts ADD CONSTRAINT "v2_accounts_auth_user_id_fkey" FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE phonix_private.v2_admins ADD CONSTRAINT "v2_admins_auth_user_id_fkey" FOREIGN KEY (auth_user_id) REFERENCES phonix_private.v2_accounts(auth_user_id) ON DELETE CASCADE;

ALTER TABLE phonix_private.v2_balance_restorations ADD CONSTRAINT "v2_balance_restorations_legacy_profile_id_fkey" FOREIGN KEY (legacy_profile_id) REFERENCES phonix_private.v2_legacy_balance_snapshot(legacy_profile_id);

ALTER TABLE phonix_private.v2_cards ADD CONSTRAINT "v2_cards_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES phonix_private.v2_accounts(auth_user_id);

ALTER TABLE phonix_private.v2_stock_holdings ADD CONSTRAINT "v2_stock_holdings_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES phonix_private.v2_accounts(auth_user_id);

ALTER TABLE phonix_private.v2_stock_holdings ADD CONSTRAINT "v2_stock_holdings_stock_id_fkey" FOREIGN KEY (stock_id) REFERENCES phonix_private.v2_stock_catalog(stock_id);

ALTER TABLE public.checkouts ADD PRIMARY KEY (id);

ALTER TABLE public.regions ADD PRIMARY KEY (id);

ALTER TABLE public.card_products ADD PRIMARY KEY (id);

ALTER TABLE public.stocks ADD PRIMARY KEY (id);

ALTER TABLE public.banks ADD PRIMARY KEY (id);

CREATE TABLE public.profiles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid UNIQUE, username text NOT NULL UNIQUE, club_name text NOT NULL, balance numeric(30,2) NOT NULL DEFAULT 0, passcode text, verification_method text DEFAULT 'faceid', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.checkouts ADD FOREIGN KEY (profile_id) REFERENCES public.profiles(id);

CREATE TABLE public.cards (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('debit', 'credit', 'amex')),
  card_number TEXT NOT NULL,
  expiry_month TEXT NOT NULL,
  expiry_year TEXT NOT NULL,
  cvv TEXT NOT NULL,
  cardholder_name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  color TEXT NOT NULL,
  nickname TEXT,
  is_imported BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE TABLE public.checkout_payments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  checkout_id UUID NOT NULL REFERENCES public.checkouts(id) ON DELETE CASCADE,
  card_last_four TEXT NOT NULL,
  card_type TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  payer_name TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.cards ADD COLUMN product_id text, ADD COLUMN balance numeric(30,2) DEFAULT 0;

CREATE TABLE public.connections (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  app_name TEXT NOT NULL,
  app_url TEXT,
  connection_token TEXT NOT NULL UNIQUE,
  scopes TEXT[] NOT NULL DEFAULT ARRAY['read_balance','charge','credit'],
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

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

CREATE OR REPLACE FUNCTION phonix_private.v2_is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS(SELECT 1 FROM phonix_private.v2_admins a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE a.auth_user_id=auth.uid() AND lower(u.email)='mahmedkhan1@icloud.com' AND u.deleted_at IS NULL
 AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now()))
$function$
;

CREATE OR REPLACE FUNCTION phonix_private.v2_journal_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 IF OLD.balance IS DISTINCT FROM NEW.balance THEN
 INSERT INTO phonix_private.v2_account_journal(owner_id,actor_id,request_id,kind,before_crs,after_crs)
 VALUES(NEW.auth_user_id,auth.uid(),nullif(current_setting('phonix.operation_id',true),'')::uuid,
 coalesce(nullif(current_setting('phonix.operation_kind',true),''),'balance_adjustment'),OLD.balance,NEW.balance);
 END IF;
 RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION phonix_private.v2_require_member()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id WHERE a.auth_user_id=actor AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $function$
;

CREATE OR REPLACE FUNCTION phonix_private.v2_settle(p_request uuid, p_kind text, p_target uuid, p_amount numeric, p_shares integer DEFAULT NULL::integer, p_expected_price numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE actor uuid:=auth.uid(); a phonix_private.v2_accounts; b phonix_private.v2_accounts;
 c phonix_private.v2_cards; stock phonix_private.v2_stock_catalog; holding phonix_private.v2_stock_holdings;
 payload jsonb; prior phonix_private.v2_operations; res jsonb; total numeric(24,2);
 next_shares integer; next_avg numeric(30,8); old_shares integer; old_avg numeric(30,8);
BEGIN
 IF actor IS NULL OR p_request IS NULL OR p_target IS NULL OR p_kind IS NULL OR
 p_kind NOT IN ('transfer','stock_buy','stock_sell','card_deposit','card_withdraw') THEN RAISE EXCEPTION 'Invalid operation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=actor AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until<=now())) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 payload:=jsonb_build_object('kind',p_kind,'target',p_target,'amount',p_amount,'shares',p_shares,'expected_price',p_expected_price);
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN
  IF prior.payload<>payload THEN RAISE EXCEPTION 'Request ID already used for different operation'; END IF;
  RETURN prior.result;
 END IF;
 IF p_kind='transfer' THEN
   IF actor=p_target THEN RAISE EXCEPTION 'Cannot transfer to yourself'; END IF;
   -- Stable lock order prevents opposite-direction transfers deadlocking.
   PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,p_target) ORDER BY auth_user_id FOR UPDATE;
   SELECT * INTO b FROM phonix_private.v2_accounts WHERE auth_user_id=p_target;
   IF NOT FOUND THEN RAISE EXCEPTION 'Recipient not found'; END IF;
 ELSE
   PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 END IF;
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 PERFORM set_config('phonix.operation_id',p_request::text,true);
 PERFORM set_config('phonix.operation_kind',p_kind,true);
 IF p_kind IN ('transfer','card_deposit','card_withdraw') THEN
   IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_amount>=1e22 THEN RAISE EXCEPTION 'Invalid CRS amount'; END IF;
   total:=p_amount;
 END IF;
 IF p_kind='transfer' THEN
   IF a.balance<total THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
   UPDATE phonix_private.v2_accounts SET balance=balance-total WHERE auth_user_id=actor;
   UPDATE phonix_private.v2_accounts SET balance=balance+total WHERE auth_user_id=p_target;
   res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'amount_crs',total::text,'balance_crs',(a.balance-total)::text);
 ELSIF p_kind IN ('stock_buy','stock_sell') THEN
   IF p_shares IS NULL OR p_shares NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid shares'; END IF;
   SELECT * INTO stock FROM phonix_private.v2_stock_catalog WHERE stock_id=p_target AND active FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable'; END IF;
   IF p_expected_price IS DISTINCT FROM stock.price_crs THEN RAISE EXCEPTION 'Price changed; refresh quote'; END IF;
   total:=stock.price_crs*p_shares;
   SELECT * INTO holding FROM phonix_private.v2_stock_holdings WHERE owner_id=actor AND stock_id=p_target;
   old_shares:=coalesce(holding.shares,0);old_avg:=coalesce(holding.avg_price_crs,0);
   IF p_kind='stock_buy' THEN
     IF a.balance<total THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
     next_shares:=old_shares+p_shares;
     IF next_shares>500 THEN RAISE EXCEPTION 'Maximum 500 shares'; END IF;
     next_avg:=(old_avg*old_shares+total)/next_shares;
     INSERT INTO phonix_private.v2_stock_holdings(owner_id,stock_id,shares,avg_price_crs) VALUES(actor,p_target,next_shares,next_avg)
     ON CONFLICT(owner_id,stock_id) DO UPDATE SET shares=excluded.shares,avg_price_crs=excluded.avg_price_crs;
     UPDATE phonix_private.v2_accounts SET balance=balance-total WHERE auth_user_id=actor;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'shares',next_shares,'amount_crs',total::text,'balance_crs',(a.balance-total)::text);
   ELSE
     IF old_shares<p_shares THEN RAISE EXCEPTION 'Insufficient shares'; END IF;
     next_shares:=old_shares-p_shares;
     IF next_shares=0 THEN DELETE FROM phonix_private.v2_stock_holdings WHERE owner_id=actor AND stock_id=p_target;
     ELSE UPDATE phonix_private.v2_stock_holdings SET shares=next_shares WHERE owner_id=actor AND stock_id=p_target; END IF;
     UPDATE phonix_private.v2_accounts SET balance=balance+total WHERE auth_user_id=actor;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'shares',next_shares,'amount_crs',total::text,'balance_crs',(a.balance+total)::text);
   END IF;
 ELSE
   SELECT * INTO c FROM phonix_private.v2_cards WHERE card_id=p_target AND owner_id=actor AND active FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
   IF p_kind='card_deposit' THEN
     IF a.balance<total THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
     UPDATE phonix_private.v2_accounts SET balance=balance-total WHERE auth_user_id=actor;
     UPDATE phonix_private.v2_cards SET balance_crs=balance_crs+total WHERE card_id=p_target;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'amount_crs',total::text,'balance_crs',(a.balance-total)::text,'card_crs',(c.balance_crs+total)::text);
   ELSE
     IF c.balance_crs<total THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
     UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-total WHERE card_id=p_target;
     UPDATE phonix_private.v2_accounts SET balance=balance+total WHERE auth_user_id=actor;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'amount_crs',total::text,'balance_crs',(a.balance+total)::text,'card_crs',(c.balance_crs-total)::text);
   END IF;
 END IF;
 INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result) VALUES(actor,p_request,p_kind,payload,res);
 PERFORM set_config('phonix.operation_id','',true);
 PERFORM set_config('phonix.operation_kind','',true);
 RETURN res;
END $function$
;

CREATE TRIGGER v2_account_balance_journal AFTER UPDATE OF balance ON phonix_private.v2_accounts FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_journal_balance();

CREATE UNIQUE INDEX v2_accounts_username_ci ON phonix_private.v2_accounts(lower(username));

REVOKE ALL ON ALL TABLES IN SCHEMA phonix_private FROM PUBLIC,anon,authenticated;

GRANT USAGE ON SCHEMA phonix_private TO service_role;