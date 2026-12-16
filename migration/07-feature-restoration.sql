-- PhonixPay feature restoration. Draft input for the CLI-created release migration.
-- All money is stored as numeric and returned as decimal strings. No legacy
-- password or browser-provided profile ID is used for authorization.

CREATE TABLE IF NOT EXISTS phonix_private.v2_regions (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{2,12}$'),
  name text NOT NULL, enabled boolean NOT NULL DEFAULT true,
  credit_debit_enabled boolean NOT NULL DEFAULT true,
  bank_transfer_enabled boolean NOT NULL DEFAULT true,
  citizen_id_min integer NOT NULL DEFAULT 1000,
  citizen_id_max integer NOT NULL DEFAULT 9999,
  CHECK (citizen_id_min >= 0 AND citizen_id_max >= citizen_id_min)
);

CREATE OR REPLACE FUNCTION phonix_private.v2_region(p_region text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE upper(regexp_replace(btrim(p_region), '\s+city\s*$', '', 'i'))
 WHEN 'RSC' THEN 'RCC' WHEN 'RLC' THEN 'RCC'
 ELSE upper(regexp_replace(btrim(p_region), '\s+city\s*$', '', 'i')) END
$$;

INSERT INTO phonix_private.v2_regions(code,name,credit_debit_enabled,bank_transfer_enabled,citizen_id_min,citizen_id_max)
SELECT DISTINCT ON (phonix_private.v2_region(name)) phonix_private.v2_region(name),
 phonix_private.v2_region(name)||' City',credit_debit_enabled,bank_transfer_enabled,citizen_id_min,citizen_id_max
FROM public.regions ORDER BY phonix_private.v2_region(name),created_at
ON CONFLICT(code) DO NOTHING;
INSERT INTO phonix_private.v2_regions(code,name)
SELECT code,code||' City' FROM unnest(ARRAY['CC','ADB','IQ','QI','BCC','HUZ','CV','MLC','NMC','NEX','CR','SUS','RCC']) code
ON CONFLICT(code) DO NOTHING;

ALTER TABLE phonix_private.v2_accounts DROP CONSTRAINT IF EXISTS v2_accounts_region_check;
UPDATE phonix_private.v2_accounts SET region=phonix_private.v2_region(region);
ALTER TABLE phonix_private.v2_accounts
 ADD COLUMN IF NOT EXISTS account_type text NOT NULL DEFAULT 'checking' CHECK (account_type IN ('checking','business')),
 ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
 ADD COLUMN IF NOT EXISTS avatar_url text,
 ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE phonix_private.v2_accounts ADD CONSTRAINT v2_accounts_region_fkey FOREIGN KEY(region) REFERENCES phonix_private.v2_regions(code);

CREATE TABLE IF NOT EXISTS phonix_private.v2_card_products (
 id text PRIMARY KEY, region text NOT NULL REFERENCES phonix_private.v2_regions(code),
 name text NOT NULL, price_crs numeric(24,2) NOT NULL CHECK (price_crs >= 0),
 network text NOT NULL CHECK (network IN ('visa','mastercard')),
 cashback_percent numeric(8,4) NOT NULL DEFAULT 0 CHECK (cashback_percent BETWEEN 0 AND 25),
 discount_percent numeric(8,4) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 50),
 benefits text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now()
);
-- price_usd was renamed semantically to CRS in the original 0002 migration.
-- Preserve the original stable product IDs (including rsc for its artwork).
INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits,is_active)
SELECT id,phonix_private.v2_region(region),regexp_replace(name,'\m(RSC|RLC)\M','RCC','gi'),price_usd,
 network,cashback_percent,discount_percent,benefits,is_active FROM public.card_products
ON CONFLICT(id) DO NOTHING;
UPDATE public.regions SET name='RCC City' WHERE phonix_private.v2_region(name)='RCC' AND name<>'RCC City';
UPDATE public.card_products SET region='RCC City',name=regexp_replace(name,'\m(RSC|RLC)\M','RCC','gi') WHERE phonix_private.v2_region(region)='RCC';

CREATE OR REPLACE FUNCTION phonix_private.v2_card_number(p_type text)
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE digits text := ''; bytes bytea := extensions.gen_random_bytes(15); i int;
BEGIN
 FOR i IN 0..14 LOOP digits := digits || (get_byte(bytes,i)%10)::text; END LOOP;
 RETURN (CASE WHEN p_type LIKE '%mastercard' THEN '5' WHEN p_type='amex' THEN '3' ELSE '4' END)||digits;
END $$;

-- Earlier avatar policies allowed any visitor to overwrite another user's
-- image. Remove only those known policies; unrelated bucket rules and public
-- image reads are preserved. Restrictive guards also cover any other broad
-- permissive write rule, without changing its behavior for other buckets.
DROP POLICY IF EXISTS "Anyone can upload avatars" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can update avatars" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can delete avatars" ON storage.objects;
DROP POLICY IF EXISTS phonix_avatar_write_insert_guard ON storage.objects;
DROP POLICY IF EXISTS phonix_avatar_write_update_guard ON storage.objects;
DROP POLICY IF EXISTS phonix_avatar_write_delete_guard ON storage.objects;
CREATE POLICY phonix_avatar_write_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO PUBLIC
 WITH CHECK(bucket_id<>'avatars' OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1]=auth.uid()::text));
CREATE POLICY phonix_avatar_write_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO PUBLIC
 USING(bucket_id<>'avatars' OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1]=auth.uid()::text))
 WITH CHECK(bucket_id<>'avatars' OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1]=auth.uid()::text));
CREATE POLICY phonix_avatar_write_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO PUBLIC
 USING(bucket_id<>'avatars' OR (auth.uid() IS NOT NULL AND (storage.foldername(name))[1]=auth.uid()::text));

ALTER TABLE phonix_private.v2_cards
 ADD COLUMN IF NOT EXISTS product_id text REFERENCES phonix_private.v2_card_products(id),
 ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'debit_visa',
 ADD COLUMN IF NOT EXISTS nickname text NOT NULL DEFAULT 'PhonixPay Card',
 ADD COLUMN IF NOT EXISTS color text NOT NULL DEFAULT 'from-primary to-primary-glow',
 ADD COLUMN IF NOT EXISTS card_number text,
 ADD COLUMN IF NOT EXISTS cvv text,
 ADD COLUMN IF NOT EXISTS expiry_month text NOT NULL DEFAULT to_char(now(),'MM'),
 ADD COLUMN IF NOT EXISTS expiry_year text NOT NULL DEFAULT to_char(now()+interval '4 years','YY'),
 ADD COLUMN IF NOT EXISTS cardholder_name text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
 ADD COLUMN IF NOT EXISTS spent_crs numeric(24,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS cashback_crs numeric(24,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS discounted_crs numeric(24,2) NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS payments_count integer NOT NULL DEFAULT 0,
 ADD COLUMN IF NOT EXISTS last_spent_at timestamptz;
UPDATE phonix_private.v2_cards c SET card_number=phonix_private.v2_card_number(c.type),
 cvv=lpad((get_byte(extensions.gen_random_bytes(1),0)%10)::text,1,'0')||lpad((get_byte(extensions.gen_random_bytes(1),0)%100)::text,2,'0'),
 cardholder_name=upper(a.username)
FROM phonix_private.v2_accounts a WHERE a.auth_user_id=c.owner_id AND c.card_number IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS v2_card_number_idx ON phonix_private.v2_cards(card_number);
CREATE INDEX IF NOT EXISTS v2_cards_owner_idx ON phonix_private.v2_cards(owner_id);

CREATE TABLE IF NOT EXISTS phonix_private.v2_banks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 bank_name text NOT NULL, account_type text NOT NULL CHECK (account_type IN ('checking','savings')),
 balance_crs numeric(24,2) NOT NULL DEFAULT 0 CHECK (balance_crs >= 0),
 active boolean NOT NULL DEFAULT true, deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_banks_owner_idx ON phonix_private.v2_banks(owner_id);

CREATE TABLE IF NOT EXISTS phonix_private.v2_loans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 amount_crs numeric(24,2) NOT NULL CHECK (amount_crs > 0),
 repaid_crs numeric(24,2) NOT NULL DEFAULT 0 CHECK (repaid_crs >= 0 AND repaid_crs <= amount_crs),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','repaid')),
 credit_score_at_issue integer NOT NULL CHECK (credit_score_at_issue BETWEEN 0 AND 99),
 created_at timestamptz NOT NULL DEFAULT now(), repaid_at timestamptz
);
CREATE INDEX IF NOT EXISTS v2_loans_owner_idx ON phonix_private.v2_loans(owner_id,created_at DESC);

CREATE TABLE IF NOT EXISTS phonix_private.v2_admin_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL,
 target_id uuid, request_id uuid NOT NULL, action text NOT NULL, reason text NOT NULL,
 before_data jsonb, after_data jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_admin_audit_date_idx ON phonix_private.v2_admin_audit(created_at DESC);
CREATE TABLE IF NOT EXISTS phonix_private.v2_treasury (
 id smallint PRIMARY KEY DEFAULT 1 CHECK (id=1), available_crs numeric(24,2) NOT NULL DEFAULT 0 CHECK (available_crs >= 0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO phonix_private.v2_treasury(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS phonix_private.v2_managers (
 owner_id uuid PRIMARY KEY REFERENCES phonix_private.v2_accounts(auth_user_id),
 active boolean NOT NULL DEFAULT true, assigned_by uuid NOT NULL, assigned_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS phonix_private.v2_treasury_operations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL, target_id uuid,
 request_id uuid NOT NULL, kind text NOT NULL, amount_crs numeric(24,2) NOT NULL,
 reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_treasury_window_idx ON phonix_private.v2_treasury_operations(actor_id,created_at DESC);

CREATE TABLE IF NOT EXISTS phonix_private.v2_bills (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 request_id uuid NOT NULL, category text NOT NULL, reference text NOT NULL,
 amount_crs numeric(24,2) NOT NULL CHECK (amount_crs>0), card_id uuid REFERENCES phonix_private.v2_cards(card_id),
 region text NOT NULL REFERENCES phonix_private.v2_regions(code), status text NOT NULL DEFAULT 'completed',
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner_id,request_id)
);
CREATE INDEX IF NOT EXISTS v2_bills_owner_idx ON phonix_private.v2_bills(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS phonix_private.v2_legacy_card_claims (
 legacy_card_id uuid PRIMARY KEY REFERENCES phonix_private.v2_legacy_card_funds(legacy_card_id),
 owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id), card_id uuid NOT NULL REFERENCES phonix_private.v2_cards(card_id),
 amount_crs numeric(24,2) NOT NULL, request_id uuid NOT NULL, claimed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE phonix_private.v2_account_journal
 ADD COLUMN IF NOT EXISTS description text,
 ADD COLUMN IF NOT EXISTS counterparty_id uuid,
 ADD COLUMN IF NOT EXISTS entry_type text;
CREATE TABLE IF NOT EXISTS phonix_private.v2_card_journal (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), card_id uuid NOT NULL REFERENCES phonix_private.v2_cards(card_id),
 owner_id uuid NOT NULL, actor_id uuid, request_id uuid, kind text NOT NULL,
 before_crs numeric(24,2) NOT NULL, after_crs numeric(24,2) NOT NULL,
 delta_crs numeric(25,2) GENERATED ALWAYS AS (after_crs-before_crs) STORED,
 description text, counterparty_id uuid, entry_type text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_card_journal_owner_idx ON phonix_private.v2_card_journal(owner_id,created_at DESC);

CREATE OR REPLACE FUNCTION phonix_private.v2_account_available(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT EXISTS(SELECT 1 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE a.auth_user_id=p_id AND a.status='active' AND u.deleted_at IS NULL AND NOT u.is_anonymous
 AND (u.banned_until IS NULL OR u.banned_until <= now()))
$$;
CREATE OR REPLACE FUNCTION phonix_private.v2_require_member()
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT phonix_private.v2_account_available(auth.uid())
 THEN RAISE EXCEPTION 'Not authorized or account suspended' USING ERRCODE='42501'; END IF;
 RETURN auth.uid();
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_require_admin()
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
 PERFORM phonix_private.v2_require_member();
 IF NOT phonix_private.v2_is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE='42501'; END IF;
 RETURN auth.uid();
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_check_amount(p_amount numeric)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
 IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_amount>=1e22
 THEN RAISE EXCEPTION 'Enter a positive CRS amount with at most two decimal places'; END IF;
END $$;
-- `enabled` controls signup/region selection. Existing members use the separate
-- card/bank service switches. Taking a share lock prevents a region switch
-- racing an accepted operation; caller locks the affected account(s) first.
CREATE OR REPLACE FUNCTION phonix_private.v2_require_region_feature(p_owner uuid,p_feature text,p_product text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE region phonix_private.v2_regions;
BEGIN
 IF p_feature IS NULL OR p_feature NOT IN ('cards','banks') THEN RAISE EXCEPTION 'Unknown region service'; END IF;
 SELECT r.* INTO region FROM phonix_private.v2_accounts a
 JOIN phonix_private.v2_regions r ON r.code=a.region WHERE a.auth_user_id=p_owner FOR SHARE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account region unavailable'; END IF;
 IF p_feature='cards' AND NOT region.credit_debit_enabled THEN RAISE EXCEPTION 'Card services are paused in this account region'; END IF;
 IF p_feature='banks' AND NOT region.bank_transfer_enabled THEN RAISE EXCEPTION 'Bank services are paused in this account region'; END IF;
 IF p_product IS NOT NULL THEN
  SELECT r.* INTO region FROM phonix_private.v2_card_products p
  JOIN phonix_private.v2_regions r ON r.code=p.region WHERE p.id=p_product FOR SHARE OF r;
  IF NOT FOUND OR NOT region.credit_debit_enabled THEN RAISE EXCEPTION 'Card services are paused in this card region'; END IF;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_verify_password(p_password text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE actor uuid := phonix_private.v2_require_member(); hash text;
BEGIN
 SELECT encrypted_password INTO hash FROM auth.users WHERE id=actor;
 IF p_password IS NULL OR length(p_password) NOT BETWEEN 1 AND 1024 OR hash IS NULL OR hash='' OR extensions.crypt(p_password,hash) IS DISTINCT FROM hash
 THEN RAISE EXCEPTION 'Confirm your current account password' USING ERRCODE='P0001'; END IF;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_operation_begin(p_request uuid,p_kind text,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE actor uuid := phonix_private.v2_require_member(); prior phonix_private.v2_operations;
BEGIN
 IF p_request IS NULL OR p_kind IS NULL OR p_payload IS NULL THEN RAISE EXCEPTION 'Missing operation request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN
  IF prior.kind IS DISTINCT FROM p_kind OR prior.payload IS DISTINCT FROM p_payload THEN RAISE EXCEPTION 'Request ID already used for different operation'; END IF;
  RETURN prior.result;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_operation_finish(p_request uuid,p_kind text,p_payload jsonb,p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE result jsonb := coalesce(p_result,'{}'::jsonb)||jsonb_build_object('request_id',p_request,'kind',p_kind,'created_at',now());
BEGIN
 INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result) VALUES(auth.uid(),p_request,p_kind,p_payload,result);
 PERFORM set_config('phonix.operation_id','',true); PERFORM set_config('phonix.operation_kind','',true);
 PERFORM set_config('phonix.operation_description','',true); PERFORM set_config('phonix.counterparty_id','',true);
 PERFORM set_config('phonix.entry_type','',true);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_cards()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object(
 'cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.card_id,'balance_crs',c.balance_crs::text,'active',c.active,
 'is_imported',EXISTS(SELECT 1 FROM phonix_private.v2_legacy_card_claims x WHERE x.card_id=c.card_id),'product_id',c.product_id,'type',c.type,'nickname',c.nickname,'color',c.color,'card_number',c.card_number,'cvv',c.cvv,
 'expiry_month',c.expiry_month,'expiry_year',c.expiry_year,'cardholder_name',c.cardholder_name,'created_at',c.created_at,
 'spent_crs',c.spent_crs::text,'cashback_crs',c.cashback_crs::text,'discounted_crs',c.discounted_crs::text,
 'payments_count',c.payments_count,'last_spent_at',c.last_spent_at) ORDER BY c.created_at,c.card_id)
 FROM phonix_private.v2_cards c WHERE c.owner_id=actor AND c.deleted_at IS NULL),'[]'::jsonb),
 'catalog',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'region',p.region,'price_crs',p.price_crs::text,
 'price_usd',p.price_crs::text,'network',p.network,'cashback_percent',p.cashback_percent::text,'discount_percent',p.discount_percent::text,
 'benefits',p.benefits,'is_active',p.is_active,'active',p.is_active) ORDER BY p.price_crs,p.name) FROM phonix_private.v2_card_products p),'[]'::jsonb),
 'banks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'bank_name',b.bank_name,'account_type',b.account_type,
 'balance_crs',b.balance_crs::text,'active',b.active,'created_at',b.created_at) ORDER BY b.created_at)
 FROM phonix_private.v2_banks b WHERE b.owner_id=actor AND b.deleted_at IS NULL),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION phonix_private.v2_issue_card(p_actor uuid,p_type text,p_nickname text,p_color text,p_product text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE cid uuid; uname text; tries int:=0;
BEGIN
 IF p_type IS NULL OR p_type NOT IN ('debit_visa','credit_visa','debit_mastercard','credit_mastercard','amex') THEN RAISE EXCEPTION 'Invalid card type'; END IF;
 IF p_nickname IS NOT NULL AND length(btrim(p_nickname))>80 THEN RAISE EXCEPTION 'Card name is too long'; END IF;
 IF p_color IS NOT NULL AND (length(p_color)>120 OR p_color!~'^[A-Za-z0-9_ #.,()%-]*$') THEN RAISE EXCEPTION 'Invalid card color'; END IF;
 SELECT username INTO uname FROM phonix_private.v2_accounts WHERE auth_user_id=p_actor FOR UPDATE;
 IF (SELECT count(*) FROM phonix_private.v2_cards WHERE owner_id=p_actor AND deleted_at IS NULL)>=10 THEN RAISE EXCEPTION 'Maximum 10 cards'; END IF;
 LOOP
  BEGIN
   INSERT INTO phonix_private.v2_cards(owner_id,type,nickname,color,product_id,card_number,cvv,cardholder_name)
   VALUES(p_actor,p_type,coalesce(nullif(btrim(p_nickname),''),'PhonixPay Card'),coalesce(nullif(p_color,''),'from-primary to-primary-glow'),p_product,
   phonix_private.v2_card_number(p_type),lpad((get_byte(extensions.gen_random_bytes(1),0)%10)::text,1,'0')||lpad((get_byte(extensions.gen_random_bytes(1),0)%100)::text,2,'0'),upper(uname))
   RETURNING card_id INTO cid;
   RETURN cid;
  EXCEPTION WHEN unique_violation THEN tries:=tries+1; IF tries>=5 THEN RAISE; END IF;
  END;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_card_issue(p_request uuid,p_type text,p_nickname text,p_color text,p_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); cid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('type',p_type,'nickname',p_nickname,'color',p_color);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'card_issue',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 IF p_type NOT IN ('debit_visa','credit_visa','debit_mastercard','credit_mastercard') THEN RAISE EXCEPTION 'Choose a supported card'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM phonix_private.v2_require_region_feature(actor,'cards');
 cid:=phonix_private.v2_issue_card(actor,p_type,p_nickname,p_color);
 RETURN phonix_private.v2_operation_finish(p_request,'card_issue',payload,jsonb_build_object('card_id',cid));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_card_purchase(p_request uuid,p_product text,p_nickname text,p_password text,p_expected_price numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); a phonix_private.v2_accounts; product phonix_private.v2_card_products; cid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('product',p_product,'nickname',p_nickname,'expected_price',p_expected_price);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'card_purchase',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO product FROM phonix_private.v2_card_products WHERE id=p_product AND is_active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card product unavailable'; END IF;
 PERFORM phonix_private.v2_require_region_feature(actor,'cards',product.id);
 IF p_expected_price IS DISTINCT FROM product.price_crs THEN RAISE EXCEPTION 'Card price changed. Review the current price before buying'; END IF;
 IF a.balance<product.price_crs THEN RAISE EXCEPTION 'Insufficient CRS to purchase this card'; END IF;
 cid:=phonix_private.v2_issue_card(actor,'debit_'||product.network,coalesce(nullif(btrim(p_nickname),''),product.name),'from-primary to-primary-glow',product.id);
 PERFORM phonix_private.v2_record_event(p_request,'card_purchase','Purchased '||product.name,NULL,'sent');
 UPDATE phonix_private.v2_accounts SET balance=balance-product.price_crs WHERE auth_user_id=actor;
 UPDATE phonix_private.v2_treasury SET available_crs=available_crs+product.price_crs,updated_at=now() WHERE id=1;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,request_id,kind,amount_crs,reason) VALUES(actor,p_request,'card_purchase',product.price_crs,product.name);
 RETURN phonix_private.v2_operation_finish(p_request,'card_purchase',payload,jsonb_build_object('card_id',cid,'amount_crs',product.price_crs::text,'balance_crs',(a.balance-product.price_crs)::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_card_create(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior phonix_private.v2_operations;
BEGIN
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND AND prior.kind='card_create' THEN RETURN prior.result; END IF;
 RAISE EXCEPTION 'Refresh the app to choose a card and confirm your password';
END $$;

CREATE OR REPLACE FUNCTION public.phonix_card_manage(p_request uuid,p_card uuid,p_action text,p_value text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); card phonix_private.v2_cards; prior jsonb;
 payload jsonb:=jsonb_build_object('card',p_card,'action',p_action,'value',p_value);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'card_manage',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 IF p_action IN ('freeze_all','unfreeze_all') THEN
  UPDATE phonix_private.v2_cards SET active=(p_action='unfreeze_all') WHERE owner_id=actor AND deleted_at IS NULL;
 ELSE
  SELECT * INTO card FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=actor AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Card not found'; END IF;
  IF p_action='rename' THEN
   IF p_value IS NULL OR length(btrim(p_value)) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Enter a card name up to 80 characters'; END IF;
   UPDATE phonix_private.v2_cards SET nickname=btrim(p_value) WHERE card_id=p_card;
  ELSIF p_action='color' THEN
   IF p_value IS NULL OR length(p_value) NOT BETWEEN 1 AND 120 OR p_value!~'^[A-Za-z0-9_ #.,()%-]*$' THEN RAISE EXCEPTION 'Invalid color'; END IF;
   UPDATE phonix_private.v2_cards SET color=p_value WHERE card_id=p_card;
  ELSIF p_action IN ('freeze','unfreeze') THEN
   UPDATE phonix_private.v2_cards SET active=(p_action='unfreeze') WHERE card_id=p_card;
  ELSIF p_action='delete' THEN
   IF card.balance_crs<>0 THEN RAISE EXCEPTION 'Withdraw the card balance before deleting'; END IF;
   UPDATE phonix_private.v2_cards SET active=false,deleted_at=now() WHERE card_id=p_card;
  ELSE RAISE EXCEPTION 'Unknown card action'; END IF;
 END IF;
 RETURN phonix_private.v2_operation_finish(p_request,'card_manage',payload,jsonb_build_object('card_id',p_card,'action',p_action));
END $$;

-- Direct settlement is SECURITY DEFINER so normal users never need EXECUTE on
-- the old private v2_settle helper. Preserve its payload shape and operation
-- kind so a retry of an already-completed pre-restoration request replays once.
CREATE OR REPLACE FUNCTION public.phonix_card_funds(p_request uuid,p_card uuid,p_mode text,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); account phonix_private.v2_accounts;
 card phonix_private.v2_cards; prior jsonb; operation_kind text; payload jsonb;
 next_account numeric(24,2); next_card numeric(24,2);
BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('deposit','withdraw') OR p_card IS NULL THEN RAISE EXCEPTION 'Choose a card and fund action'; END IF;
 operation_kind:='card_'||p_mode;
 payload:=jsonb_build_object('kind',operation_kind,'target',p_card,'amount',p_amount,'shares',NULL,'expected_price',NULL);
 prior:=phonix_private.v2_operation_begin(p_request,operation_kind,payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO card FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=actor AND active AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
 IF p_mode='deposit' THEN
  PERFORM phonix_private.v2_require_region_feature(actor,'cards',card.product_id);
  IF account.balance<p_amount THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
  next_account:=account.balance-p_amount; next_card:=card.balance_crs+p_amount;
 ELSE
  -- Returning funds remains available when the region pauses new card use.
  IF card.balance_crs<p_amount THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
  next_account:=account.balance+p_amount; next_card:=card.balance_crs-p_amount;
 END IF;
 PERFORM phonix_private.v2_record_event(p_request,operation_kind,
  CASE WHEN p_mode='deposit' THEN 'Added funds to ' ELSE 'Withdrew funds from ' END||card.nickname);
 UPDATE phonix_private.v2_accounts SET balance=next_account WHERE auth_user_id=actor;
 UPDATE phonix_private.v2_cards SET balance_crs=next_card WHERE card_id=p_card;
 RETURN phonix_private.v2_operation_finish(p_request,operation_kind,payload,
  jsonb_build_object('card_id',p_card,'amount_crs',p_amount::text,'balance_crs',next_account::text,'card_crs',next_card::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_card_move(p_request uuid,p_from uuid,p_to uuid,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); source phonix_private.v2_cards; target phonix_private.v2_cards; prior jsonb;
 payload jsonb:=jsonb_build_object('from',p_from,'to',p_to,'amount',p_amount);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'card_move',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_from IS NULL OR p_to IS NULL OR p_from=p_to THEN RAISE EXCEPTION 'Choose two different cards'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM 1 FROM phonix_private.v2_cards WHERE card_id IN (p_from,p_to) AND owner_id=actor ORDER BY card_id FOR UPDATE;
 SELECT * INTO source FROM phonix_private.v2_cards WHERE card_id=p_from AND owner_id=actor AND active AND deleted_at IS NULL;
 SELECT * INTO target FROM phonix_private.v2_cards WHERE card_id=p_to AND owner_id=actor AND active AND deleted_at IS NULL;
 IF source.card_id IS NULL OR target.card_id IS NULL THEN RAISE EXCEPTION 'Card unavailable'; END IF;
 PERFORM phonix_private.v2_require_region_feature(actor,'cards',source.product_id);
 PERFORM phonix_private.v2_require_region_feature(actor,'cards',target.product_id);
 IF source.balance_crs<p_amount THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'card_move','Moved funds between cards');
 UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-p_amount WHERE card_id=p_from;
 UPDATE phonix_private.v2_cards SET balance_crs=balance_crs+p_amount WHERE card_id=p_to;
 RETURN phonix_private.v2_operation_finish(p_request,'card_move',payload,jsonb_build_object('amount_crs',p_amount::text,'from_crs',(source.balance_crs-p_amount)::text,'to_crs',(target.balance_crs+p_amount)::text));
END $$;

-- Internal settlement routine used by every authenticated checkout card path.
-- It cannot be called through the Data API. Merchant account credits happen here.
CREATE OR REPLACE FUNCTION phonix_private.v2_charge_card(p_owner uuid,p_card uuid,p_amount numeric,p_merchant uuid,p_request uuid,p_description text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE card phonix_private.v2_cards; product phonix_private.v2_card_products; discounted numeric(24,2); cashback numeric(24,2); credit numeric(24,2); discount numeric(8,4):=0; rate numeric(8,4):=0;
BEGIN
 IF p_owner IS DISTINCT FROM phonix_private.v2_require_member() OR p_owner=p_merchant THEN RAISE EXCEPTION 'Invalid card payer'; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (p_owner,p_merchant) ORDER BY auth_user_id FOR UPDATE;
 IF NOT phonix_private.v2_account_available(p_merchant) THEN RAISE EXCEPTION 'Merchant unavailable'; END IF;
 SELECT * INTO card FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=p_owner AND active AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
 PERFORM phonix_private.v2_require_region_feature(p_owner,'cards',card.product_id);
 PERFORM phonix_private.v2_require_region_feature(p_merchant,'cards');
 IF to_date('20'||card.expiry_year||card.expiry_month,'YYYYMM')+interval '1 month' <= now() THEN RAISE EXCEPTION 'Card expired'; END IF;
 SELECT * INTO product FROM phonix_private.v2_card_products WHERE id=card.product_id FOR SHARE;
 IF FOUND THEN discount:=product.discount_percent; rate:=product.cashback_percent; END IF;
 discounted:=round(p_amount*(1-discount/100),2); cashback:=round(discounted*rate/100,2); credit:=discounted-cashback;
 IF discounted<=0 OR credit<=0 THEN RAISE EXCEPTION 'Payment is too small after benefits'; END IF;
 IF card.balance_crs<discounted THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'checkout_payment',p_description,p_merchant,'sent');
 UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-discounted+cashback,spent_crs=spent_crs+discounted,
 cashback_crs=cashback_crs+cashback,discounted_crs=discounted_crs+(p_amount-discounted),payments_count=payments_count+1,last_spent_at=now() WHERE card_id=p_card;
 PERFORM phonix_private.v2_record_event(p_request,'checkout_sale',p_description,p_owner,'sale');
 UPDATE phonix_private.v2_accounts SET balance=balance+credit WHERE auth_user_id=p_merchant;
 RETURN jsonb_build_object('amount_crs',discounted::text,'cashback_crs',cashback::text,'discount_crs',(p_amount-discounted)::text,
 'merchant_crs',credit::text,'card_balance_crs',(card.balance_crs-discounted+cashback)::text);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_bank_create(p_request uuid,p_name text,p_account_type text DEFAULT 'checking')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); bid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('name',p_name,'account_type',p_account_type);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'bank_create',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80 OR p_account_type IS NULL OR p_account_type NOT IN ('checking','savings') THEN RAISE EXCEPTION 'Enter a bank name and account type'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM phonix_private.v2_require_region_feature(actor,'banks');
 IF (SELECT count(*) FROM phonix_private.v2_banks WHERE owner_id=actor AND deleted_at IS NULL)>=10 THEN RAISE EXCEPTION 'Maximum 10 bank accounts'; END IF;
 INSERT INTO phonix_private.v2_banks(owner_id,bank_name,account_type) VALUES(actor,btrim(p_name),p_account_type) RETURNING id INTO bid;
 RETURN phonix_private.v2_operation_finish(p_request,'bank_create',payload,jsonb_build_object('bank_id',bid));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_bank_manage(p_request uuid,p_bank uuid,p_action text,p_value text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); bank phonix_private.v2_banks; prior jsonb; payload jsonb:=jsonb_build_object('bank',p_bank,'action',p_action,'value',p_value);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'bank_manage',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO bank FROM phonix_private.v2_banks WHERE id=p_bank AND owner_id=actor AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank account not found'; END IF;
 IF p_action='rename' THEN
  IF p_value IS NULL OR length(btrim(p_value)) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Enter a bank name up to 80 characters'; END IF;
  UPDATE phonix_private.v2_banks SET bank_name=btrim(p_value) WHERE id=p_bank;
 ELSIF p_action='delete' THEN
  IF bank.balance_crs<>0 THEN RAISE EXCEPTION 'Withdraw the balance before deleting'; END IF;
  UPDATE phonix_private.v2_banks SET active=false,deleted_at=now() WHERE id=p_bank;
 ELSE RAISE EXCEPTION 'Unknown bank action'; END IF;
 RETURN phonix_private.v2_operation_finish(p_request,'bank_manage',payload,jsonb_build_object('bank_id',p_bank));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_bank_funds(p_request uuid,p_bank uuid,p_mode text,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); bank phonix_private.v2_banks; account phonix_private.v2_accounts; prior jsonb;
 payload jsonb:=jsonb_build_object('bank',p_bank,'mode',p_mode,'amount',p_amount);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'bank_funds',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_mode IS NULL OR p_mode NOT IN ('deposit','withdraw') THEN RAISE EXCEPTION 'Invalid bank action'; END IF;
 SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO bank FROM phonix_private.v2_banks WHERE id=p_bank AND owner_id=actor AND active AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank account not found'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'bank_'||p_mode,initcap(p_mode)||' — '||bank.bank_name);
 IF p_mode='deposit' THEN
  PERFORM phonix_private.v2_require_region_feature(actor,'banks');
  IF account.balance<p_amount THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
  UPDATE phonix_private.v2_accounts SET balance=balance-p_amount WHERE auth_user_id=actor;
  UPDATE phonix_private.v2_banks SET balance_crs=balance_crs+p_amount WHERE id=p_bank;
 ELSE
  IF bank.balance_crs<p_amount THEN RAISE EXCEPTION 'Insufficient bank balance'; END IF;
  UPDATE phonix_private.v2_banks SET balance_crs=balance_crs-p_amount WHERE id=p_bank;
  UPDATE phonix_private.v2_accounts SET balance=balance+p_amount WHERE auth_user_id=actor;
 END IF;
 RETURN phonix_private.v2_operation_finish(p_request,'bank_funds',payload,jsonb_build_object('amount_crs',p_amount::text,'bank_id',p_bank));
END $$;

CREATE OR REPLACE FUNCTION phonix_private.v2_credit_snapshot(p_actor uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
 WITH vol AS (
 SELECT coalesce(sum(abs(delta_crs)) FILTER(WHERE created_at>now()-interval '24 hours'),0) AS daily,
 coalesce(sum(abs(delta_crs)),0) AS total,count(*) AS tx30,count(*) FILTER(WHERE created_at>now()-interval '24 hours') AS tx24
 FROM phonix_private.v2_account_journal WHERE owner_id=p_actor AND created_at>now()-interval '30 days'
 AND kind IN ('transfer','checkout_sale','checkout_payment','payroll','payroll_sent','payroll_received')
 ), score AS (SELECT least(99,floor(least(70,7*log(1+total))+least(29,tx30/5.0)))::int AS value FROM vol),
 outstanding AS (SELECT coalesce(sum(amount_crs-repaid_crs),0) AS amount FROM phonix_private.v2_loans WHERE owner_id=p_actor AND status='active')
 SELECT jsonb_build_object('credit_score',score.value,'volume_30d_crs',vol.total::text,'daily_volume_crs',vol.daily::text,
 'transactions_30d',vol.tx30,'transactions_24h',vol.tx24,'outstanding_crs',outstanding.amount::text,
 'max_loan_crs',round(50000000.0*score.value/100.0,2)::text,'eligible_loan_crs',round(greatest(0,least(50000000.0*score.value/100.0,vol.daily)-outstanding.amount),2)::text)
 FROM vol,score,outstanding
$$;
CREATE OR REPLACE FUNCTION public.phonix_my_loans()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('snapshot',phonix_private.v2_credit_snapshot(actor),'loans',coalesce((SELECT jsonb_agg(jsonb_build_object(
 'id',id,'amount_crs',amount_crs::text,'repaid_crs',repaid_crs::text,'status',status,'credit_score_at_issue',credit_score_at_issue,
 'created_at',created_at,'repaid_at',repaid_at) ORDER BY created_at DESC) FROM phonix_private.v2_loans WHERE owner_id=actor),'[]'::jsonb));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_loan_request(p_request uuid,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); snap jsonb; lid uuid; prior jsonb; payload jsonb:=jsonb_build_object('amount',p_amount);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'loan_request',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 snap:=phonix_private.v2_credit_snapshot(actor);
 IF p_amount>(snap->>'eligible_loan_crs')::numeric THEN RAISE EXCEPTION 'Amount exceeds your current eligible loan limit'; END IF;
 INSERT INTO phonix_private.v2_loans(owner_id,amount_crs,credit_score_at_issue) VALUES(actor,p_amount,(snap->>'credit_score')::int) RETURNING id INTO lid;
 PERFORM phonix_private.v2_record_event(p_request,'loan','PhonixPay loan disbursement',NULL,'received');
 UPDATE phonix_private.v2_accounts SET balance=balance+p_amount WHERE auth_user_id=actor;
 RETURN phonix_private.v2_operation_finish(p_request,'loan_request',payload,jsonb_build_object('loan_id',lid,'amount_crs',p_amount::text,'credit_score',snap->'credit_score'));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_loan_repay(p_request uuid,p_loan uuid,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); loan phonix_private.v2_loans; account phonix_private.v2_accounts; prior jsonb;
 payload jsonb:=jsonb_build_object('loan',p_loan,'amount',p_amount);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'loan_repay',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO loan FROM phonix_private.v2_loans WHERE id=p_loan AND owner_id=actor AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active loan not found'; END IF;
 IF p_amount>loan.amount_crs-loan.repaid_crs THEN RAISE EXCEPTION 'Repayment exceeds the outstanding loan'; END IF;
 IF account.balance<p_amount THEN RAISE EXCEPTION 'Insufficient CRS to repay'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'loan_repayment','PhonixPay loan repayment',NULL,'sent');
 UPDATE phonix_private.v2_accounts SET balance=balance-p_amount WHERE auth_user_id=actor;
 UPDATE phonix_private.v2_loans SET repaid_crs=repaid_crs+p_amount,
 status=CASE WHEN repaid_crs+p_amount=amount_crs THEN 'repaid' ELSE 'active' END,
 repaid_at=CASE WHEN repaid_crs+p_amount=amount_crs THEN now() ELSE NULL END WHERE id=p_loan;
 RETURN phonix_private.v2_operation_finish(p_request,'loan_repay',payload,jsonb_build_object('paid_crs',p_amount::text,'remaining_crs',(loan.amount_crs-loan.repaid_crs-p_amount)::text,'loan_id',p_loan));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_legacy_wallets()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.legacy_card_id,'name',coalesce(c.nickname,'Original card'),
 'type',c.type,'product_id',c.product_id,'active',c.is_active,'balance_crs',s.balance_crs::text,'claimed',x.legacy_card_id IS NOT NULL) ORDER BY c.created_at)
 FROM phonix_private.v2_balance_restorations r JOIN phonix_private.v2_legacy_card_funds s ON s.legacy_profile_id=r.legacy_profile_id
 JOIN public.cards c ON c.id=s.legacy_card_id LEFT JOIN phonix_private.v2_legacy_card_claims x ON x.legacy_card_id=s.legacy_card_id
 WHERE r.target_auth_id=actor AND s.balance_crs>=0 AND s.balance_crs<1e22),'[]'::jsonb),'banks','[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.phonix_legacy_card_claim(p_request uuid,p_legacy uuid,p_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); snapshot phonix_private.v2_legacy_card_funds; oldcard public.cards; cid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('legacy',p_legacy);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'legacy_card_claim',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT s.* INTO snapshot FROM phonix_private.v2_legacy_card_funds s JOIN phonix_private.v2_balance_restorations r ON r.legacy_profile_id=s.legacy_profile_id
 WHERE s.legacy_card_id=p_legacy AND r.target_auth_id=actor FOR UPDATE OF s;
 IF NOT FOUND THEN RAISE EXCEPTION 'No approved original card is linked to your account'; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_legacy_card_claims WHERE legacy_card_id=p_legacy) THEN RAISE EXCEPTION 'Original card already restored'; END IF;
 IF snapshot.balance_crs IS NULL OR snapshot.balance_crs<0 OR snapshot.balance_crs>=1e22 THEN RAISE EXCEPTION 'Card balance needs administrator review'; END IF;
 SELECT * INTO oldcard FROM public.cards WHERE id=p_legacy;
 cid:=phonix_private.v2_issue_card(actor,CASE WHEN oldcard.type IN ('debit_visa','credit_visa','debit_mastercard','credit_mastercard','amex') THEN oldcard.type ELSE 'debit_visa' END,
 coalesce(nullif(oldcard.nickname,''),'Restored card'),coalesce(oldcard.color,'from-primary to-primary-glow'),oldcard.product_id);
 PERFORM phonix_private.v2_record_event(p_request,'card_restoration','Original card balance restored',NULL,'received');
 UPDATE phonix_private.v2_cards SET balance_crs=round(snapshot.balance_crs,2),active=oldcard.is_active WHERE card_id=cid;
 INSERT INTO phonix_private.v2_legacy_card_claims(legacy_card_id,owner_id,card_id,amount_crs,request_id) VALUES(p_legacy,actor,cid,round(snapshot.balance_crs,2),p_request);
 RETURN phonix_private.v2_operation_finish(p_request,'legacy_card_claim',payload,jsonb_build_object('card_id',cid,'amount_crs',round(snapshot.balance_crs,2)::text));
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_record_event(p_request uuid,p_kind text,p_description text,p_counterparty uuid DEFAULT NULL,p_type text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 PERFORM set_config('phonix.operation_id',coalesce(p_request::text,''),true);
 PERFORM set_config('phonix.operation_kind',coalesce(p_kind,''),true);
 PERFORM set_config('phonix.operation_description',coalesce(p_description,''),true);
 PERFORM set_config('phonix.counterparty_id',coalesce(p_counterparty::text,''),true);
 PERFORM set_config('phonix.entry_type',coalesce(p_type,''),true);
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_journal_balance()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF OLD.balance IS DISTINCT FROM NEW.balance THEN
 INSERT INTO phonix_private.v2_account_journal(owner_id,actor_id,request_id,kind,before_crs,after_crs,description,counterparty_id,entry_type)
 VALUES(NEW.auth_user_id,auth.uid(),nullif(current_setting('phonix.operation_id',true),'')::uuid,
 coalesce(nullif(current_setting('phonix.operation_kind',true),''),'balance_adjustment'),OLD.balance,NEW.balance,
 nullif(current_setting('phonix.operation_description',true),''),nullif(current_setting('phonix.counterparty_id',true),'')::uuid,
 coalesce(nullif(current_setting('phonix.entry_type',true),''),CASE WHEN NEW.balance>OLD.balance THEN 'received' ELSE 'sent' END));
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION phonix_private.v2_journal_card()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF OLD.balance_crs IS DISTINCT FROM NEW.balance_crs THEN
 INSERT INTO phonix_private.v2_card_journal(card_id,owner_id,actor_id,request_id,kind,before_crs,after_crs,description,counterparty_id,entry_type)
 VALUES(NEW.card_id,NEW.owner_id,auth.uid(),nullif(current_setting('phonix.operation_id',true),'')::uuid,
 coalesce(nullif(current_setting('phonix.operation_kind',true),''),'card_adjustment'),OLD.balance_crs,NEW.balance_crs,
 nullif(current_setting('phonix.operation_description',true),''),nullif(current_setting('phonix.counterparty_id',true),'')::uuid,
 coalesce(nullif(current_setting('phonix.entry_type',true),''),CASE WHEN NEW.balance_crs>OLD.balance_crs THEN 'received' ELSE 'sent' END));
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS v2_card_balance_journal ON phonix_private.v2_cards;
CREATE TRIGGER v2_card_balance_journal AFTER UPDATE OF balance_crs ON phonix_private.v2_cards FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_journal_card();

CREATE OR REPLACE FUNCTION public.phonix_regions()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'enabled',enabled) ORDER BY name),'[]'::jsonb)
 FROM phonix_private.v2_regions WHERE enabled
$$;
CREATE OR REPLACE FUNCTION public.phonix_register_profile(p_username text,p_region text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid uuid:=auth.uid(); uname text:=btrim(p_username); rg text:=phonix_private.v2_region(p_region);
BEGIN
 IF uid IS NULL OR uname IS NULL OR uname!~'^[A-Za-z0-9_.-]{3,32}$' OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg AND enabled) THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=uid AND email IS NOT NULL AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until<=now())) THEN RETURN false; END IF;
 INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region) VALUES(uid,uname,rg) ON CONFLICT(auth_user_id) DO NOTHING;
 RETURN EXISTS(SELECT 1 FROM phonix_private.v2_accounts WHERE auth_user_id=uid);
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
CREATE OR REPLACE FUNCTION public.phonix_my_account()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT jsonb_build_object('id',a.auth_user_id,'username',a.username,'email',u.email,'region',a.region,'balance',a.balance::text,
 'role',CASE WHEN phonix_private.v2_is_admin() THEN 'admin' ELSE 'user' END,'account_type',a.account_type,'status',a.status,
 'avatar_url',a.avatar_url,'created_at',a.created_at,'is_crs_manager',phonix_private.v2_is_admin() OR EXISTS(SELECT 1 FROM phonix_private.v2_managers m WHERE m.owner_id=a.auth_user_id AND m.active))
 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE a.auth_user_id=auth.uid() AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
$$;
CREATE OR REPLACE FUNCTION public.phonix_update_settings(p_request uuid,p_region text,p_account_type text,p_avatar_url text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); rg text:=phonix_private.v2_region(p_region); payload jsonb:=jsonb_build_object('region',rg,'account_type',p_account_type,'avatar_url',p_avatar_url); prior jsonb;
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'settings_update',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg AND enabled) THEN RAISE EXCEPTION 'Select an available region'; END IF;
 IF p_account_type IS NULL OR p_account_type NOT IN ('checking','business') THEN RAISE EXCEPTION 'Invalid account type'; END IF;
 IF p_avatar_url IS NOT NULL AND (length(p_avatar_url)>2048 OR p_avatar_url!~'^https://') THEN RAISE EXCEPTION 'Use an HTTPS image URL'; END IF;
 UPDATE phonix_private.v2_accounts SET region=rg,account_type=p_account_type,avatar_url=p_avatar_url,updated_at=now() WHERE auth_user_id=actor;
 RETURN phonix_private.v2_operation_finish(p_request,'settings_update',payload,jsonb_build_object('account',public.phonix_my_account()));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_activity()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); result jsonb;
BEGIN
 WITH activity AS (
  SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'account'::text AS source
  FROM phonix_private.v2_account_journal j WHERE j.owner_id=actor
  UNION ALL
  SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'card'::text
  FROM phonix_private.v2_card_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('card_deposit','card_withdraw','card_move')
 ), recent AS (SELECT * FROM activity ORDER BY created_at DESC,event_id DESC LIMIT 100)
 SELECT jsonb_build_object(
  'credits_crs',coalesce((SELECT sum(delta_crs) FROM activity WHERE delta_crs>0 AND created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::text,
  'debits_crs',coalesce((SELECT sum(-delta_crs) FROM activity WHERE delta_crs<0 AND created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0)::text,
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'kind',j.kind,'delta_crs',j.delta_crs::text,
   'balance_crs',j.after_crs::text,'created_at',j.created_at,'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),
   'counterparty',a.username,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
   ORDER BY j.created_at DESC,j.event_id DESC) FROM recent j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
