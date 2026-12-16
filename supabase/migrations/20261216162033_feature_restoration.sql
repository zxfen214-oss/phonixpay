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

-- Apply after 07-feature-restoration.sql, before 08-merchant-restoration.sql.
-- Administrator edits retain before/after values and the exact request identity.

CREATE TABLE IF NOT EXISTS phonix_private.v2_promotions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
 bonus_crs numeric(24,2) NOT NULL CHECK (bonus_crs>0), active boolean NOT NULL DEFAULT true,
 max_redemptions integer NOT NULL CHECK (max_redemptions BETWEEN 1 AND 1000000),
 redemptions integer NOT NULL DEFAULT 0 CHECK (redemptions>=0 AND redemptions<=max_redemptions),
 expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS phonix_private.v2_promo_redemptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), promotion_id uuid NOT NULL REFERENCES phonix_private.v2_promotions(id),
 owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id), request_id uuid NOT NULL,
 amount_crs numeric(24,2) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(promotion_id,owner_id)
);
CREATE TABLE IF NOT EXISTS phonix_private.v2_tariffs (
 from_region text NOT NULL REFERENCES phonix_private.v2_regions(code), to_region text NOT NULL REFERENCES phonix_private.v2_regions(code),
 rate numeric(12,8) NOT NULL CHECK (rate BETWEEN 0 AND 10), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(from_region,to_region),CHECK(from_region<>to_region)
);
INSERT INTO phonix_private.v2_tariffs(from_region,to_region,rate)
 SELECT DISTINCT ON (phonix_private.v2_region(from_club),phonix_private.v2_region(to_club))
 phonix_private.v2_region(from_club),phonix_private.v2_region(to_club),rate
 FROM public.club_tariffs WHERE rate BETWEEN 0 AND 10
 AND phonix_private.v2_region(from_club)<>phonix_private.v2_region(to_club)
 AND EXISTS(SELECT 1 FROM phonix_private.v2_regions r WHERE r.code=phonix_private.v2_region(from_club))
 AND EXISTS(SELECT 1 FROM phonix_private.v2_regions r WHERE r.code=phonix_private.v2_region(to_club))
 ORDER BY phonix_private.v2_region(from_club),phonix_private.v2_region(to_club),updated_at DESC
 ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS phonix_private.v2_transfer_quotes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 recipient_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id), amount_crs numeric(24,2) NOT NULL,
 terms jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '2 minutes',
 completed_request uuid,CHECK(sender_id<>recipient_id)
);
CREATE INDEX IF NOT EXISTS v2_transfer_quotes_owner_idx ON phonix_private.v2_transfer_quotes(sender_id,created_at DESC);
ALTER TABLE phonix_private.v2_stock_catalog
 ADD COLUMN IF NOT EXISTS description text,
 ADD COLUMN IF NOT EXISTS logo_url text,
 ADD COLUMN IF NOT EXISTS scheduled_price_crs numeric(24,2),
 ADD COLUMN IF NOT EXISTS scheduled_at timestamptz;
UPDATE phonix_private.v2_stock_catalog c SET description=s.description,logo_url=s.logo_url FROM public.stocks s
 WHERE s.id=c.stock_id AND c.description IS NULL;

-- Account salaries are funded by the treasury, processed explicitly by an admin.
ALTER TABLE phonix_private.v2_accounts
 ADD COLUMN IF NOT EXISTS salary_crs numeric(24,2) NOT NULL DEFAULT 0 CHECK (salary_crs>=0 AND salary_crs<1e22),
 ADD COLUMN IF NOT EXISTS salary_frequency text NOT NULL DEFAULT 'monthly' CHECK (salary_frequency IN ('daily','weekly','bi-weekly','monthly','yearly')),
 ADD COLUMN IF NOT EXISTS salary_next_at timestamptz,
 ADD COLUMN IF NOT EXISTS salary_last_at timestamptz;
CREATE TABLE IF NOT EXISTS phonix_private.v2_salary_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 request_id uuid NOT NULL, amount_crs numeric(24,2) NOT NULL CHECK(amount_crs>0),
 due_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(owner_id,due_at)
);
CREATE INDEX IF NOT EXISTS v2_salary_due_idx ON phonix_private.v2_accounts(salary_next_at) WHERE salary_crs>0 AND status='active';
CREATE OR REPLACE FUNCTION phonix_private.v2_salary_interval(p_frequency text)
RETURNS interval LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE p_frequency WHEN 'daily' THEN interval '1 day' WHEN 'weekly' THEN interval '1 week'
 WHEN 'bi-weekly' THEN interval '2 weeks' WHEN 'monthly' THEN interval '1 month' WHEN 'yearly' THEN interval '1 year' END
$$;

CREATE TABLE IF NOT EXISTS phonix_private.v2_bank_journal (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bank_id uuid NOT NULL REFERENCES phonix_private.v2_banks(id),
 owner_id uuid NOT NULL, actor_id uuid, request_id uuid, kind text NOT NULL,
 before_crs numeric(24,2) NOT NULL, after_crs numeric(24,2) NOT NULL,
 delta_crs numeric(25,2) GENERATED ALWAYS AS (after_crs-before_crs) STORED,
 description text, counterparty_id uuid, entry_type text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_bank_journal_owner_idx ON phonix_private.v2_bank_journal(owner_id,created_at DESC);
CREATE OR REPLACE FUNCTION phonix_private.v2_journal_bank()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.balance_crs IS DISTINCT FROM NEW.balance_crs THEN
  INSERT INTO phonix_private.v2_bank_journal(bank_id,owner_id,actor_id,request_id,kind,before_crs,after_crs,description,counterparty_id,entry_type)
  VALUES(NEW.id,NEW.owner_id,auth.uid(),nullif(current_setting('phonix.operation_id',true),'')::uuid,
  coalesce(nullif(current_setting('phonix.operation_kind',true),''),'bank_adjustment'),OLD.balance_crs,NEW.balance_crs,
  nullif(current_setting('phonix.operation_description',true),''),nullif(current_setting('phonix.counterparty_id',true),'')::uuid,
  coalesce(nullif(current_setting('phonix.entry_type',true),''),CASE WHEN NEW.balance_crs>OLD.balance_crs THEN 'received' ELSE 'sent' END));
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS v2_bank_balance_journal ON phonix_private.v2_banks;
CREATE TRIGGER v2_bank_balance_journal AFTER UPDATE OF balance_crs ON phonix_private.v2_banks FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_journal_bank();

CREATE OR REPLACE FUNCTION public.phonix_admin_account_update(p_request uuid,p_target uuid,p_changes jsonb,p_reason text,p_expected_balance numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); before_row phonix_private.v2_accounts; after_row phonix_private.v2_accounts;
 desired numeric; salary numeric; frequency text; next_salary timestamptz; rg text; prior jsonb; payload jsonb:=jsonb_build_object('target',p_target,'changes',p_changes,'reason',p_reason,'expected_balance',p_expected_balance);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_account_update',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_changes IS NULL OR jsonb_typeof(p_changes)<>'object' OR p_changes='{}'::jsonb OR
 EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN ('username','region','balance','account_type','status','salary_crs','salary_frequency')) THEN RAISE EXCEPTION 'Invalid account changes'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter an audit reason (3–500 characters)'; END IF;
 SELECT * INTO before_row FROM phonix_private.v2_accounts WHERE auth_user_id=p_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 IF p_changes?'username' AND (p_changes->>'username' IS NULL OR btrim(p_changes->>'username')!~'^[A-Za-z0-9_.-]{3,32}$') THEN RAISE EXCEPTION 'Invalid username'; END IF;
 IF p_changes?'region' THEN
  rg:=phonix_private.v2_region(p_changes->>'region');
  IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg) THEN RAISE EXCEPTION 'Unknown region'; END IF;
 ELSE rg:=before_row.region; END IF;
 IF p_changes?'account_type' AND (p_changes->>'account_type' IS NULL OR p_changes->>'account_type' NOT IN ('checking','business')) THEN RAISE EXCEPTION 'Invalid account type'; END IF;
 IF p_changes?'status' AND (p_changes->>'status' IS NULL OR p_changes->>'status' NOT IN ('active','suspended')) THEN RAISE EXCEPTION 'Invalid account status'; END IF;
 IF p_target=actor AND p_changes->>'status'='suspended' THEN RAISE EXCEPTION 'You cannot suspend your own administrator account'; END IF;
 desired:=before_row.balance;
 IF p_changes?'balance' THEN
  desired:=(p_changes->>'balance')::numeric;
  IF desired IS NULL OR desired::text IN ('NaN','Infinity','-Infinity') OR desired<0 OR desired>=1e22 OR desired<>round(desired,2) THEN RAISE EXCEPTION 'Invalid balance'; END IF;
  IF p_expected_balance IS DISTINCT FROM before_row.balance THEN RAISE EXCEPTION 'Balance changed since you opened this account. Refresh and review it again'; END IF;
 END IF;
 salary:=CASE WHEN p_changes?'salary_crs' THEN (p_changes->>'salary_crs')::numeric ELSE before_row.salary_crs END;
 frequency:=CASE WHEN p_changes?'salary_frequency' THEN p_changes->>'salary_frequency' ELSE before_row.salary_frequency END;
 IF salary IS NULL OR salary::text IN ('NaN','Infinity','-Infinity') OR salary<0 OR salary>=1e22 OR salary<>round(salary,2) THEN RAISE EXCEPTION 'Invalid salary amount'; END IF;
 IF frequency IS NULL OR phonix_private.v2_salary_interval(frequency) IS NULL THEN RAISE EXCEPTION 'Invalid salary frequency'; END IF;
 next_salary:=CASE WHEN salary=0 THEN NULL WHEN salary IS DISTINCT FROM before_row.salary_crs OR frequency IS DISTINCT FROM before_row.salary_frequency OR before_row.salary_next_at IS NULL
 THEN now()+phonix_private.v2_salary_interval(frequency) ELSE before_row.salary_next_at END;
 PERFORM phonix_private.v2_record_event(p_request,'admin_adjustment','Administrator adjustment: '||btrim(p_reason),actor);
 UPDATE phonix_private.v2_accounts SET username=coalesce(btrim(p_changes->>'username'),username),region=rg,balance=desired,
 account_type=coalesce(p_changes->>'account_type',account_type),status=coalesce(p_changes->>'status',status),
 salary_crs=salary,salary_frequency=frequency,salary_next_at=next_salary,updated_at=now()
 WHERE auth_user_id=p_target RETURNING * INTO after_row;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,target_id,request_id,action,reason,before_data,after_data)
 VALUES(actor,p_target,p_request,'account_update',btrim(p_reason),to_jsonb(before_row)||jsonb_build_object('balance',before_row.balance::text,'salary_crs',before_row.salary_crs::text),to_jsonb(after_row)||jsonb_build_object('balance',after_row.balance::text,'salary_crs',after_row.salary_crs::text));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_account_update',payload,jsonb_build_object('target',p_target,'balance_crs',after_row.balance::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_product_save(p_request uuid,p_product text,p_data jsonb,p_password text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); oldrow phonix_private.v2_card_products; newrow phonix_private.v2_card_products;
 d jsonb; rg text; price numeric; cashback numeric; discount numeric; prior jsonb; payload jsonb:=jsonb_build_object('product',p_product,'data',p_data);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_product_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_verify_password(p_password);
 IF p_product IS NULL OR p_product!~'^[a-z0-9_-]{2,64}$' OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid product details'; END IF;
 SELECT * INTO oldrow FROM phonix_private.v2_card_products WHERE id=p_product FOR UPDATE;
 d:=coalesce(to_jsonb(oldrow),'{}'::jsonb)||p_data;
 rg:=phonix_private.v2_region(d->>'region'); price:=(d->>'price_crs')::numeric;
 cashback:=coalesce((d->>'cashback_percent')::numeric,0); discount:=coalesce((d->>'discount_percent')::numeric,0);
 IF price IS NULL OR price::text IN ('NaN','Infinity','-Infinity') OR price<0 OR price>=1e22 OR price<>round(price,2) THEN RAISE EXCEPTION 'Invalid card price'; END IF;
 IF length(btrim(coalesce(d->>'name',''))) NOT BETWEEN 1 AND 120 OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=rg) OR lower(d->>'network') NOT IN ('visa','mastercard') THEN RAISE EXCEPTION 'Enter product name, region and network'; END IF;
 IF cashback::text IN ('NaN','Infinity','-Infinity') OR cashback NOT BETWEEN 0 AND 25 OR discount::text IN ('NaN','Infinity','-Infinity') OR discount NOT BETWEEN 0 AND 50 OR length(coalesce(d->>'benefits',''))>2000 THEN RAISE EXCEPTION 'Invalid card benefits'; END IF;
 INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits,is_active)
 VALUES(p_product,rg,btrim(d->>'name'),price,lower(d->>'network'),cashback,discount,coalesce(d->>'benefits',''),coalesce((d->>'is_active')::boolean,(d->>'active')::boolean,true))
 ON CONFLICT(id) DO UPDATE SET region=excluded.region,name=excluded.name,price_crs=excluded.price_crs,network=excluded.network,
 cashback_percent=excluded.cashback_percent,discount_percent=excluded.discount_percent,benefits=excluded.benefits,is_active=excluded.is_active,updated_at=now() RETURNING * INTO newrow;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'product_save','Card product '||p_product,to_jsonb(oldrow),to_jsonb(newrow));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_product_save',payload,jsonb_build_object('product_id',p_product));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_stock_save(p_request uuid,p_stock uuid,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); sid uuid:=coalesce(p_stock,gen_random_uuid()); oldrow phonix_private.v2_stock_catalog; newrow phonix_private.v2_stock_catalog;
 d jsonb; price numeric; scheduled numeric; scheduled_time timestamptz; prior jsonb; payload jsonb:=jsonb_build_object('stock',p_stock,'data',p_data);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_stock_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid stock details'; END IF;
 SELECT * INTO oldrow FROM phonix_private.v2_stock_catalog WHERE stock_id=sid FOR UPDATE;
 IF p_stock IS NOT NULL AND NOT FOUND THEN RAISE EXCEPTION 'Stock not found'; END IF;
 d:=coalesce(to_jsonb(oldrow),'{}'::jsonb)||p_data;
 price:=(d->>'price_crs')::numeric; PERFORM phonix_private.v2_check_amount(price);
 scheduled:=nullif(d->>'scheduled_price_crs','')::numeric; scheduled_time:=nullif(d->>'scheduled_at','')::timestamptz;
 IF (scheduled IS NULL)<>(scheduled_time IS NULL) THEN RAISE EXCEPTION 'Set both scheduled price and date'; END IF;
 IF scheduled IS NOT NULL THEN PERFORM phonix_private.v2_check_amount(scheduled); END IF;
 IF upper(coalesce(d->>'ticker',''))!~'^[A-Z0-9.-]{1,12}$' OR length(btrim(coalesce(d->>'name',d->>'company_name',''))) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Enter a ticker and company name'; END IF;
 IF length(coalesce(d->>'description',''))>5000 OR (nullif(d->>'logo_url','') IS NOT NULL AND (length(d->>'logo_url')>2048 OR d->>'logo_url'!~'^https://')) THEN RAISE EXCEPTION 'Invalid description or logo URL'; END IF;
 INSERT INTO phonix_private.v2_stock_catalog(stock_id,ticker,company_name,price_crs,active,description,logo_url,scheduled_price_crs,scheduled_at)
 VALUES(sid,upper(d->>'ticker'),btrim(coalesce(d->>'name',d->>'company_name')),price,coalesce((d->>'active')::boolean,true),coalesce(d->>'description',''),nullif(d->>'logo_url',''),scheduled,scheduled_time)
 ON CONFLICT(stock_id) DO UPDATE SET ticker=excluded.ticker,company_name=excluded.company_name,price_crs=excluded.price_crs,active=excluded.active,
 description=excluded.description,logo_url=excluded.logo_url,scheduled_price_crs=excluded.scheduled_price_crs,scheduled_at=excluded.scheduled_at RETURNING * INTO newrow;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'stock_save','Stock '||newrow.ticker,to_jsonb(oldrow),to_jsonb(newrow));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_stock_save',payload,jsonb_build_object('stock_id',sid));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_region_save(p_request uuid,p_region text,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); rg text:=phonix_private.v2_region(p_region); oldrow phonix_private.v2_regions; newrow phonix_private.v2_regions;
 d jsonb; prior jsonb; payload jsonb:=jsonb_build_object('region',rg,'data',p_data);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_region_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF rg IS NULL OR rg!~'^[A-Z0-9]{2,12}$' OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid region'; END IF;
 SELECT * INTO oldrow FROM phonix_private.v2_regions WHERE code=rg FOR UPDATE;
 d:=coalesce(to_jsonb(oldrow),'{}'::jsonb)||p_data;
 IF length(btrim(coalesce(d->>'name',''))) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Enter a region name'; END IF;
 INSERT INTO phonix_private.v2_regions(code,name,enabled,credit_debit_enabled,bank_transfer_enabled,citizen_id_min,citizen_id_max)
 VALUES(rg,CASE WHEN rg='RCC' THEN regexp_replace(btrim(d->>'name'),'\m(RSC|RLC)\M','RCC','gi') ELSE btrim(d->>'name') END,
 coalesce((d->>'enabled')::boolean,true),coalesce((d->>'credit_debit_enabled')::boolean,true),coalesce((d->>'bank_transfer_enabled')::boolean,true),
 coalesce((d->>'citizen_id_min')::int,1000),coalesce((d->>'citizen_id_max')::int,9999))
 ON CONFLICT(code) DO UPDATE SET name=excluded.name,enabled=excluded.enabled,credit_debit_enabled=excluded.credit_debit_enabled,
 bank_transfer_enabled=excluded.bank_transfer_enabled,citizen_id_min=excluded.citizen_id_min,citizen_id_max=excluded.citizen_id_max RETURNING * INTO newrow;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'region_save','Region '||rg,to_jsonb(oldrow),to_jsonb(newrow));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_region_save',payload,jsonb_build_object('region',rg));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_promotion_save(p_request uuid,p_promotion uuid,p_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); pid uuid:=coalesce(p_promotion,gen_random_uuid()); oldrow phonix_private.v2_promotions; newrow phonix_private.v2_promotions;
 d jsonb; bonus numeric; prior jsonb; payload jsonb:=jsonb_build_object('promotion',p_promotion,'data',p_data);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_promotion_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid promotion details'; END IF;
 SELECT * INTO oldrow FROM phonix_private.v2_promotions WHERE id=pid FOR UPDATE;
 IF p_promotion IS NOT NULL AND NOT FOUND THEN RAISE EXCEPTION 'Promotion not found'; END IF;
 d:=coalesce(to_jsonb(oldrow),'{}'::jsonb)||p_data; bonus:=(d->>'bonus_crs')::numeric;
 PERFORM phonix_private.v2_check_amount(bonus);
 IF upper(btrim(coalesce(d->>'code','')))!~'^[A-Z0-9_-]{3,32}$' THEN RAISE EXCEPTION 'Use a 3–32 character promotion code'; END IF;
 INSERT INTO phonix_private.v2_promotions(id,code,bonus_crs,active,max_redemptions,expires_at)
 VALUES(pid,upper(btrim(d->>'code')),bonus,coalesce((d->>'active')::boolean,true),coalesce((d->>'max_redemptions')::int,100),nullif(d->>'expires_at','')::timestamptz)
 ON CONFLICT(id) DO UPDATE SET code=excluded.code,bonus_crs=excluded.bonus_crs,active=excluded.active,max_redemptions=excluded.max_redemptions,expires_at=excluded.expires_at RETURNING * INTO newrow;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'promotion_save','Promotion '||newrow.code,to_jsonb(oldrow),to_jsonb(newrow));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_promotion_save',payload,jsonb_build_object('promotion_id',pid));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_promo_redeem(p_request uuid,p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); promo phonix_private.v2_promotions; treasury numeric; prior jsonb;
 payload jsonb:=jsonb_build_object('code',upper(btrim(p_code)));
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'promo_redeem',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 SELECT * INTO promo FROM phonix_private.v2_promotions WHERE code=upper(btrim(p_code)) AND active FOR UPDATE;
 IF NOT FOUND OR (promo.expires_at IS NOT NULL AND promo.expires_at<=now()) OR promo.redemptions>=promo.max_redemptions THEN RAISE EXCEPTION 'Promotion unavailable or expired'; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_promo_redemptions WHERE promotion_id=promo.id AND owner_id=actor) THEN RAISE EXCEPTION 'You have already redeemed this promotion'; END IF;
 SELECT available_crs INTO treasury FROM phonix_private.v2_treasury WHERE id=1 FOR UPDATE;
 IF treasury<promo.bonus_crs THEN RAISE EXCEPTION 'This promotion needs treasury funding'; END IF;
 UPDATE phonix_private.v2_treasury SET available_crs=available_crs-promo.bonus_crs,updated_at=now() WHERE id=1;
 PERFORM phonix_private.v2_record_event(p_request,'promotion','Promotion '||promo.code,NULL,'received');
 UPDATE phonix_private.v2_accounts SET balance=balance+promo.bonus_crs WHERE auth_user_id=actor;
 UPDATE phonix_private.v2_promotions SET redemptions=redemptions+1 WHERE id=promo.id;
 INSERT INTO phonix_private.v2_promo_redemptions(promotion_id,owner_id,request_id,amount_crs) VALUES(promo.id,actor,p_request,promo.bonus_crs);
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES(actor,actor,p_request,'promotion',-promo.bonus_crs,promo.code);
 RETURN phonix_private.v2_operation_finish(p_request,'promo_redeem',payload,jsonb_build_object('amount_crs',promo.bonus_crs::text,'code',promo.code));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_tariff_save(p_request uuid,p_from text,p_to text,p_rate numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); source text:=phonix_private.v2_region(p_from); target text:=phonix_private.v2_region(p_to); before_row jsonb; prior jsonb;
 payload jsonb:=jsonb_build_object('from',source,'to',target,'rate',p_rate);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_tariff_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF source=target OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=source) OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_regions WHERE code=target)
 OR p_rate IS NULL OR p_rate::text IN ('NaN','Infinity','-Infinity') OR p_rate NOT BETWEEN 0 AND 10 OR p_rate<>round(p_rate,8) THEN RAISE EXCEPTION 'Choose different regions and a rate between 0 and 10'; END IF;
 SELECT to_jsonb(t) INTO before_row FROM phonix_private.v2_tariffs t WHERE from_region=source AND to_region=target FOR UPDATE;
 INSERT INTO phonix_private.v2_tariffs(from_region,to_region,rate) VALUES(source,target,p_rate)
 ON CONFLICT(from_region,to_region) DO UPDATE SET rate=excluded.rate,updated_at=now();
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data) VALUES(actor,p_request,'tariff_save',source||' charges '||target,before_row,payload);
 RETURN phonix_private.v2_operation_finish(p_request,'admin_tariff_save',payload,'{}'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION phonix_private.v2_transfer_terms(p_sender uuid,p_recipient uuid,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE sender phonix_private.v2_accounts; recipient phonix_private.v2_accounts; tax numeric(24,2); tariff numeric(24,2); rate numeric:=0;
BEGIN
 PERFORM phonix_private.v2_check_amount(p_amount);
 p_amount:=round(p_amount,2);
 SELECT * INTO sender FROM phonix_private.v2_accounts WHERE auth_user_id=p_sender;
 SELECT * INTO recipient FROM phonix_private.v2_accounts WHERE auth_user_id=p_recipient;
 IF sender.auth_user_id IS NULL OR recipient.auth_user_id IS NULL OR p_sender=p_recipient OR NOT phonix_private.v2_account_available(p_recipient) THEN RAISE EXCEPTION 'Recipient unavailable'; END IF;
 tax:=round(p_amount*0.0085,2);
 IF sender.region<>recipient.region THEN
  tax:=tax+round(p_amount*0.01,2);
  SELECT coalesce((SELECT t.rate FROM phonix_private.v2_tariffs t WHERE t.from_region=recipient.region AND t.to_region=sender.region),0) INTO rate;
 END IF;
 IF p_amount>50000 THEN tax:=tax+round(p_amount*0.015,2); END IF;
 tariff:=round(p_amount*rate,2);
 IF p_amount-tax<=0 OR p_amount+tariff>=1e22 THEN RAISE EXCEPTION 'Amount is outside supported settlement precision'; END IF;
 RETURN jsonb_build_object('username',recipient.username,'recipient',recipient.username,'sender_region',sender.region,'recipient_region',recipient.region,
 'amount_crs',p_amount::text,'tax_crs',tax::text,'tariff_crs',tariff::text,'tariff_rate',rate::text,'net_crs',(p_amount-tax)::text,'total_crs',(p_amount+tariff)::text);
END $$;
CREATE OR REPLACE FUNCTION public.phonix_transfer_quote(p_username text,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); recipient uuid; terms jsonb; q phonix_private.v2_transfer_quotes;
BEGIN
 SELECT auth_user_id INTO recipient FROM phonix_private.v2_accounts WHERE lower(username)=lower(ltrim(btrim(p_username),'@'));
 IF recipient IS NULL THEN RAISE EXCEPTION 'Recipient not found'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 IF (SELECT count(*) FROM phonix_private.v2_transfer_quotes WHERE sender_id=actor AND created_at>now()-interval '1 minute')>=30 THEN RAISE EXCEPTION 'Please wait before creating another quote'; END IF;
 terms:=phonix_private.v2_transfer_terms(actor,recipient,p_amount);
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=actor)<(terms->>'total_crs')::numeric THEN RAISE EXCEPTION 'Insufficient CRS including transfer fees'; END IF;
 INSERT INTO phonix_private.v2_transfer_quotes(sender_id,recipient_id,amount_crs,terms) VALUES(actor,recipient,p_amount,terms) RETURNING * INTO q;
 RETURN terms||jsonb_build_object('id',q.id,'quote_id',q.id,'expires_at',q.expires_at);
END $$;
CREATE OR REPLACE FUNCTION public.phonix_transfer_confirm(p_request uuid,p_quote uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); q phonix_private.v2_transfer_quotes; terms jsonb; prior jsonb; balance numeric;
 debit numeric; credit numeric; fees numeric; payload jsonb:=jsonb_build_object('quote',p_quote);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'transfer',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 SELECT * INTO q FROM phonix_private.v2_transfer_quotes WHERE id=p_quote AND sender_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quote not found'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,q.recipient_id) ORDER BY auth_user_id FOR UPDATE;
 SELECT * INTO q FROM phonix_private.v2_transfer_quotes WHERE id=p_quote AND sender_id=actor FOR UPDATE;
 IF q.completed_request IS NOT NULL THEN RAISE EXCEPTION 'This quote has already been paid'; END IF;
 IF q.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Quote expired. Review a fresh quote'; END IF;
 terms:=phonix_private.v2_transfer_terms(actor,q.recipient_id,q.amount_crs);
 IF terms IS DISTINCT FROM q.terms THEN RAISE EXCEPTION 'Transfer terms changed. Review a fresh quote'; END IF;
 debit:=(terms->>'total_crs')::numeric; credit:=(terms->>'net_crs')::numeric; fees:=debit-credit;
 SELECT a.balance INTO balance FROM phonix_private.v2_accounts a WHERE a.auth_user_id=actor;
 IF balance<debit THEN RAISE EXCEPTION 'Insufficient CRS including transfer fees'; END IF;
 PERFORM phonix_private.v2_record_event(p_request,'transfer','Sent to @'||(terms->>'recipient'),q.recipient_id,'sent');
 UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance-debit WHERE auth_user_id=actor;
 PERFORM phonix_private.v2_record_event(p_request,'transfer','Received from @'||(SELECT username FROM phonix_private.v2_accounts WHERE auth_user_id=actor),actor,'received');
 UPDATE phonix_private.v2_accounts SET balance=phonix_private.v2_accounts.balance+credit WHERE auth_user_id=q.recipient_id;
 UPDATE phonix_private.v2_treasury SET available_crs=available_crs+fees,updated_at=now() WHERE id=1;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES(actor,q.recipient_id,p_request,'transfer_fees',fees,'Transfer fees and regional tariff');
 UPDATE phonix_private.v2_transfer_quotes SET completed_request=p_request WHERE id=p_quote;
 RETURN phonix_private.v2_operation_finish(p_request,'transfer',payload,terms||jsonb_build_object('balance_crs',(balance-debit)::text));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_transfer_crs(p_request uuid,p_username text,p_amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior phonix_private.v2_operations; recipient uuid;
BEGIN
 SELECT auth_user_id INTO recipient FROM phonix_private.v2_accounts WHERE lower(username)=lower(ltrim(btrim(p_username),'@'));
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request AND kind='transfer';
 IF FOUND AND prior.payload->>'target'=recipient::text AND (prior.payload->>'amount')::numeric=p_amount THEN RETURN prior.result; END IF;
 RAISE EXCEPTION 'Refresh the app to review a transfer quote';
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_manager_set(p_request uuid,p_target uuid,p_active boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); prior jsonb; oldrow jsonb;
 payload jsonb:=jsonb_build_object('target',p_target,'active',p_active);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_manager_set',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_active IS NULL OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_accounts WHERE auth_user_id=p_target) THEN RAISE EXCEPTION 'Select a registered account'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=p_target FOR UPDATE;
 SELECT to_jsonb(m) INTO oldrow FROM phonix_private.v2_managers m WHERE owner_id=p_target FOR UPDATE;
 INSERT INTO phonix_private.v2_managers(owner_id,active,assigned_by) VALUES(p_target,p_active,actor)
 ON CONFLICT(owner_id) DO UPDATE SET active=excluded.active,assigned_by=excluded.assigned_by,assigned_at=now();
 INSERT INTO phonix_private.v2_admin_audit(actor_id,target_id,request_id,action,reason,before_data,after_data)
 VALUES(actor,p_target,p_request,'manager_assignment',CASE WHEN p_active THEN 'Assigned CRS manager' ELSE 'Revoked CRS manager' END,oldrow,payload);
 RETURN phonix_private.v2_operation_finish(p_request,'admin_manager_set',payload,jsonb_build_object('target',p_target,'active',p_active));
END $$;

CREATE OR REPLACE FUNCTION phonix_private.v2_require_manager()
RETURNS uuid LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 IF NOT phonix_private.v2_is_admin() AND NOT EXISTS(SELECT 1 FROM phonix_private.v2_managers WHERE owner_id=actor AND active)
 THEN RAISE EXCEPTION 'Assigned CRS manager access required' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
CREATE OR REPLACE FUNCTION public.phonix_crs_snapshot()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_manager(); used numeric;
BEGIN
 SELECT coalesce(sum(amount_crs),0) INTO used FROM phonix_private.v2_treasury_operations WHERE actor_id=actor AND kind='distribute' AND created_at>=now()-interval '3 hours';
 RETURN jsonb_build_object('treasury',jsonb_build_object(
  'balance_crs',(SELECT available_crs::text FROM phonix_private.v2_treasury WHERE id=1),
  'issued_crs',coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind='fund'),0)::text,
  'distributed_crs',coalesce((SELECT sum(amount_crs) FROM phonix_private.v2_treasury_operations WHERE kind='distribute'),0)::text),
 'limits',jsonb_build_object('used_crs',used::text,'limit_crs','10000000.00','remaining_crs',greatest(0,10000000-used)::text),
 'operations',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.id,'request_id',o.request_id,'action',o.kind,'amount_crs',o.amount_crs::text,
 'reason',o.reason,'created_at',o.created_at,'target_username',a.username) ORDER BY o.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_treasury_operations WHERE kind IN ('fund','distribute') AND (actor_id=actor OR phonix_private.v2_is_admin()) ORDER BY created_at DESC LIMIT 100)o
 LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=o.target_id),'[]'::jsonb));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_crs_operate(p_request uuid,p_action text,p_amount numeric,p_username text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_manager(); target uuid; treasury numeric; used numeric; prior jsonb;
 payload jsonb:=jsonb_build_object('action',p_action,'amount',p_amount,'username',p_username,'reason',p_reason);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'crs_operation',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_action IS NULL OR p_action NOT IN ('fund','distribute') THEN RAISE EXCEPTION 'Invalid treasury action'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 240 THEN RAISE EXCEPTION 'Enter a reason (3–240 characters)'; END IF;
 IF p_action='distribute' THEN
  SELECT auth_user_id INTO target FROM phonix_private.v2_accounts WHERE lower(username)=lower(ltrim(btrim(p_username),'@'));
  IF target IS NULL OR target=actor THEN RAISE EXCEPTION 'Choose another registered account'; END IF;
 END IF;
 -- The manager's account row serializes the rolling funding window. Acquire all
 -- account rows in UUID order before manager/treasury rows to match transfers.
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,target) ORDER BY auth_user_id FOR UPDATE;
 PERFORM phonix_private.v2_require_manager();
 IF NOT phonix_private.v2_is_admin() THEN
  PERFORM 1 FROM phonix_private.v2_managers WHERE owner_id=actor AND active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Manager access revoked' USING ERRCODE='42501'; END IF;
 END IF;
 SELECT available_crs INTO treasury FROM phonix_private.v2_treasury WHERE id=1 FOR UPDATE;
 IF p_action='fund' THEN
  IF p_amount>1000000000000000 THEN RAISE EXCEPTION 'Maximum issuance per request is 1,000,000,000,000,000 CRS'; END IF;
  UPDATE phonix_private.v2_treasury SET available_crs=available_crs+p_amount,updated_at=now() WHERE id=1;
 ELSE
  IF NOT phonix_private.v2_account_available(target) THEN RAISE EXCEPTION 'Recipient unavailable'; END IF;
  SELECT coalesce(sum(amount_crs),0) INTO used FROM phonix_private.v2_treasury_operations WHERE actor_id=actor AND kind='distribute' AND created_at>=now()-interval '3 hours';
  IF used+p_amount>10000000 THEN RAISE EXCEPTION 'Three-hour funding limit exceeded'; END IF;
  IF treasury<p_amount THEN RAISE EXCEPTION 'Insufficient treasury funds'; END IF;
  UPDATE phonix_private.v2_treasury SET available_crs=available_crs-p_amount,updated_at=now() WHERE id=1;
  PERFORM phonix_private.v2_record_event(p_request,'treasury_funding','CRS treasury funding: '||btrim(p_reason),actor,'received');
  UPDATE phonix_private.v2_accounts SET balance=balance+p_amount WHERE auth_user_id=target;
 END IF;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason) VALUES(actor,target,p_request,p_action,p_amount,btrim(p_reason));
 RETURN phonix_private.v2_operation_finish(p_request,'crs_operation',payload,jsonb_build_object('amount_crs',p_amount::text,'treasury_crs',CASE WHEN p_action='fund' THEN (treasury+p_amount)::text ELSE (treasury-p_amount)::text END));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_bill_pay(p_request uuid,p_category text,p_reference text,p_amount numeric,p_card uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); account phonix_private.v2_accounts; card phonix_private.v2_cards; bid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('category',p_category,'reference',p_reference,'amount',p_amount,'card',p_card);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'bill_payment',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM phonix_private.v2_check_amount(p_amount);
 IF p_category IS NULL OR p_category NOT IN ('electricity','gas','water','internet','phone','cable','vehicle','property','municipal') THEN RAISE EXCEPTION 'Choose a bill category'; END IF;
 IF p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 160 THEN RAISE EXCEPTION 'Enter a bill reference (up to 160 characters)'; END IF;
 SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM phonix_private.v2_record_event(p_request,'bill_payment',initcap(p_category)||' bill — '||btrim(p_reference),NULL,'sent');
 IF p_card IS NULL THEN
  IF account.balance<p_amount THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
  UPDATE phonix_private.v2_accounts SET balance=balance-p_amount WHERE auth_user_id=actor;
 ELSE
  SELECT * INTO card FROM phonix_private.v2_cards WHERE card_id=p_card AND owner_id=actor AND active AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
  PERFORM phonix_private.v2_require_region_feature(actor,'cards',card.product_id);
  IF to_date('20'||card.expiry_year||card.expiry_month,'YYYYMM')+interval '1 month'<=now() THEN RAISE EXCEPTION 'Card expired'; END IF;
  IF card.balance_crs<p_amount THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
  UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-p_amount,spent_crs=spent_crs+p_amount,payments_count=payments_count+1,last_spent_at=now() WHERE card_id=p_card;
 END IF;
 UPDATE phonix_private.v2_treasury SET available_crs=available_crs+p_amount,updated_at=now() WHERE id=1;
 INSERT INTO phonix_private.v2_bills(owner_id,request_id,category,reference,amount_crs,card_id,region) VALUES(actor,p_request,p_category,btrim(p_reference),p_amount,p_card,account.region) RETURNING id INTO bid;
 INSERT INTO phonix_private.v2_treasury_operations(actor_id,request_id,kind,amount_crs,reason) VALUES(actor,p_request,'bill_payment',p_amount,p_category||': '||btrim(p_reference));
 RETURN phonix_private.v2_operation_finish(p_request,'bill_payment',payload,jsonb_build_object('payment_id',bid,'amount_crs',p_amount::text,'reference',btrim(p_reference),'category',p_category,'region',account.region,'status','completed'));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_my_bills()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('payments',coalesce((SELECT jsonb_agg(to_jsonb(b)||jsonb_build_object('amount_crs',b.amount_crs::text) ORDER BY b.created_at DESC)
 FROM (SELECT id,request_id,category,reference,amount_crs,region,status,created_at FROM phonix_private.v2_bills WHERE owner_id=actor ORDER BY created_at DESC LIMIT 100)b),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_snapshot(p_query text DEFAULT '',p_limit integer DEFAULT 100,p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); term text:=btrim(coalesce(p_query,'')); result jsonb; checkouts jsonb:='[]'::jsonb;
BEGIN
 IF length(term)>120 OR p_limit NOT BETWEEN 1 AND 100 OR p_offset NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Invalid search window'; END IF;
 IF to_regclass('phonix_private.v2_checkouts') IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'product_name',c.product_name,'username',a.username,'price_crs',c.price::text,
  'active',c.is_active,'code',c.checkout_code,'payment_count',(SELECT count(*) FROM phonix_private.v2_checkout_payments p WHERE p.checkout_id=c.id),'created_at',c.created_at) ORDER BY c.created_at DESC),'[]'::jsonb)
  INTO checkouts FROM (SELECT * FROM phonix_private.v2_checkouts WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 250)c JOIN phonix_private.v2_accounts a ON a.auth_user_id=c.owner_id;
 END IF;
 SELECT jsonb_build_object('stats',jsonb_build_object('user_count',(SELECT count(*) FROM phonix_private.v2_accounts),
 'total_balance_crs',coalesce((SELECT sum(balance) FROM phonix_private.v2_accounts),0)::text,
 'card_count',(SELECT count(*) FROM phonix_private.v2_cards WHERE deleted_at IS NULL),
 'loan_outstanding_crs',coalesce((SELECT sum(amount_crs-repaid_crs) FROM phonix_private.v2_loans WHERE status='active'),0)::text,
 'transaction_count',(SELECT count(*) FROM phonix_private.v2_account_journal)),
 'users',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.auth_user_id,'username',a.username,'email',u.email,'region',a.region,'balance',a.balance::text,
 'role',CASE WHEN EXISTS(SELECT 1 FROM phonix_private.v2_admins x WHERE x.auth_user_id=a.auth_user_id) AND lower(u.email)='mahmedkhan1@icloud.com' THEN 'admin' ELSE 'user' END,
 'account_type',a.account_type,'status',a.status,'avatar_url',a.avatar_url,'created_at',a.created_at,
 'salary_crs',a.salary_crs::text,'salary_frequency',a.salary_frequency,'salary_next_at',a.salary_next_at,'salary_last_at',a.salary_last_at,
 'card_count',(SELECT count(*) FROM phonix_private.v2_cards c WHERE c.owner_id=a.auth_user_id AND c.deleted_at IS NULL),
 'loan_outstanding',coalesce((SELECT sum(l.amount_crs-l.repaid_crs) FROM phonix_private.v2_loans l WHERE l.owner_id=a.auth_user_id AND l.status='active'),0)::text) ORDER BY lower(a.username),a.auth_user_id)
 FROM (SELECT a.* FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id WHERE term='' OR a.username ILIKE '%'||term||'%' OR u.email ILIKE '%'||term||'%' OR a.region ILIKE '%'||term||'%'
 ORDER BY lower(a.username),a.auth_user_id LIMIT p_limit OFFSET p_offset)a JOIN auth.users u ON u.id=a.auth_user_id),'[]'::jsonb),
 'regions',coalesce((SELECT jsonb_agg(to_jsonb(r)||jsonb_build_object('id',r.code) ORDER BY r.name) FROM phonix_private.v2_regions r),'[]'::jsonb),
 'card_products',coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('price_crs',p.price_crs::text,'cashback_percent',p.cashback_percent::text,'discount_percent',p.discount_percent::text,'active',p.is_active) ORDER BY p.name) FROM phonix_private.v2_card_products p),'[]'::jsonb),
 'stocks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.stock_id,'ticker',s.ticker,'name',s.company_name,
 'price_crs',(CASE WHEN s.scheduled_at<=now() THEN s.scheduled_price_crs ELSE s.price_crs END)::text,'active',s.active,'description',s.description,'logo_url',s.logo_url,
 'scheduled_price_crs',s.scheduled_price_crs::text,'scheduled_at',s.scheduled_at) ORDER BY s.company_name) FROM phonix_private.v2_stock_catalog s),'[]'::jsonb),
 'promotions',coalesce((SELECT jsonb_agg(to_jsonb(p)||jsonb_build_object('bonus_crs',p.bonus_crs::text) ORDER BY p.created_at DESC) FROM phonix_private.v2_promotions p),'[]'::jsonb),
 'treasury',jsonb_build_object('balance_crs',(SELECT available_crs::text FROM phonix_private.v2_treasury WHERE id=1)),
 'managers',coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.owner_id,'user_id',m.owner_id,'username',a.username,'assigned_at',m.assigned_at) ORDER BY a.username)
 FROM phonix_private.v2_managers m JOIN phonix_private.v2_accounts a ON a.auth_user_id=m.owner_id WHERE m.active),'[]'::jsonb),
 'audit',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'actor_username',a.username,'target_username',t.username,'action',x.action,'reason',x.reason,
 'before',x.before_data,'after',x.after_data,'created_at',x.created_at) ORDER BY x.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_admin_audit ORDER BY created_at DESC LIMIT 250)x JOIN phonix_private.v2_accounts a ON a.auth_user_id=x.actor_id LEFT JOIN phonix_private.v2_accounts t ON t.auth_user_id=x.target_id),'[]'::jsonb),
 'loans',coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'username',a.username,'principal_crs',l.amount_crs::text,'outstanding_crs',(l.amount_crs-l.repaid_crs)::text,
 'status',l.status,'created_at',l.created_at,'repaid_at',l.repaid_at) ORDER BY l.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_loans ORDER BY created_at DESC LIMIT 250)l JOIN phonix_private.v2_accounts a ON a.auth_user_id=l.owner_id),'[]'::jsonb),
 'banks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'name',b.bank_name,'bank_name',b.bank_name,'username',a.username,'balance_crs',b.balance_crs::text,
 'active',b.active,'account_type',b.account_type,'created_at',b.created_at) ORDER BY b.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_banks WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 250)b JOIN phonix_private.v2_accounts a ON a.auth_user_id=b.owner_id),'[]'::jsonb),
 'checkouts',checkouts,
 'transactions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'username',a.username,'kind',j.kind,
 'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),'delta_crs',j.delta_crs::text,'balance_crs',j.after_crs::text,'created_at',j.created_at) ORDER BY j.created_at DESC)
 FROM (SELECT event_id,owner_id,request_id,kind,description,delta_crs,after_crs,created_at FROM phonix_private.v2_account_journal
 UNION ALL SELECT event_id,owner_id,request_id,kind,description,delta_crs,after_crs,created_at FROM phonix_private.v2_card_journal WHERE kind NOT IN ('card_deposit','card_withdraw','card_move')
 UNION ALL SELECT event_id,owner_id,request_id,kind,description,delta_crs,after_crs,created_at FROM phonix_private.v2_bank_journal WHERE kind NOT IN ('bank_deposit','bank_withdraw') ORDER BY created_at DESC LIMIT 250)j
 JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.owner_id),'[]'::jsonb),
 'tariffs',coalesce((SELECT jsonb_agg(jsonb_build_object('from_club',t.from_region,'to_club',t.to_region,'rate',t.rate::text) ORDER BY t.from_region,t.to_region) FROM phonix_private.v2_tariffs t),'[]'::jsonb)
 ) INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_products()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('stocks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.stock_id,'ticker',s.ticker,'name',s.company_name,
 'price_crs',(CASE WHEN s.scheduled_at<=now() THEN s.scheduled_price_crs ELSE s.price_crs END)::text,'shares',coalesce(h.shares,0),
 'avg_price_crs',h.avg_price_crs::text,'logo_url',s.logo_url,'description',s.description,'active',s.active) ORDER BY s.company_name)
 FROM phonix_private.v2_stock_catalog s LEFT JOIN phonix_private.v2_stock_holdings h ON h.stock_id=s.stock_id AND h.owner_id=actor WHERE s.active OR coalesce(h.shares,0)>0),'[]'::jsonb),
 'cards',(public.phonix_my_cards())->'cards',
 'stock_history',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.request_id,'stock_id',o.payload->>'target','type',substring(o.kind from 7),
 'shares',(o.payload->>'shares')::int,'price_per_share',o.payload->>'expected_price','total_amount',o.result->>'amount_crs','created_at',o.created_at) ORDER BY o.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_operations WHERE actor_id=actor AND kind IN ('stock_buy','stock_sell') ORDER BY created_at DESC LIMIT 100)o),'[]'::jsonb));
END $$;
CREATE OR REPLACE FUNCTION public.phonix_stock_trade(p_request uuid,p_stock uuid,p_side text,p_shares integer,p_price numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 IF p_side IS NULL OR p_side NOT IN ('buy','sell') THEN RAISE EXCEPTION 'Invalid trade action'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 UPDATE phonix_private.v2_stock_catalog SET price_crs=scheduled_price_crs,scheduled_price_crs=NULL,scheduled_at=NULL WHERE stock_id=p_stock AND scheduled_at<=now();
 RETURN phonix_private.v2_settle(p_request,'stock_'||p_side,p_stock,NULL,p_shares,p_price);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_salary_run(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); prior jsonb; ids uuid[]; recipient phonix_private.v2_accounts;
 treasury numeric; start_treasury numeric; total numeric:=0; paid integer:=0; skipped integer:=0; payload jsonb:='{}'::jsonb;
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_salary_run',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('phonixpay:due-salaries',0));
 -- Lock eligible accounts before the treasury to match ordinary payout lock order.
 SELECT array_agg(auth_user_id) INTO ids FROM (
  SELECT a.auth_user_id FROM phonix_private.v2_accounts a
  WHERE a.salary_crs>0 AND a.salary_next_at<=now() AND phonix_private.v2_account_available(a.auth_user_id)
  ORDER BY a.auth_user_id LIMIT 250 FOR UPDATE OF a SKIP LOCKED
 ) due;
 SELECT available_crs INTO treasury FROM phonix_private.v2_treasury WHERE id=1 FOR UPDATE;
 start_treasury:=treasury;
 FOR recipient IN SELECT * FROM phonix_private.v2_accounts WHERE auth_user_id=ANY(coalesce(ids,'{}'::uuid[])) ORDER BY salary_next_at,auth_user_id LOOP
  IF treasury<recipient.salary_crs OR recipient.balance+recipient.salary_crs>=1e22 THEN skipped:=skipped+1; CONTINUE; END IF;
  INSERT INTO phonix_private.v2_salary_payments(owner_id,request_id,amount_crs,due_at)
   VALUES(recipient.auth_user_id,p_request,recipient.salary_crs,recipient.salary_next_at);
  PERFORM phonix_private.v2_record_event(p_request,'salary_received','Regional salary ('||recipient.salary_frequency||')',NULL,'received');
  UPDATE phonix_private.v2_accounts SET balance=balance+recipient.salary_crs,
   salary_next_at=recipient.salary_next_at+phonix_private.v2_salary_interval(recipient.salary_frequency),salary_last_at=now(),updated_at=now()
   WHERE auth_user_id=recipient.auth_user_id;
  treasury:=treasury-recipient.salary_crs; total:=total+recipient.salary_crs; paid:=paid+1;
  INSERT INTO phonix_private.v2_treasury_operations(actor_id,target_id,request_id,kind,amount_crs,reason)
   VALUES(actor,recipient.auth_user_id,p_request,'salary',recipient.salary_crs,'Salary due '||recipient.salary_next_at::text);
 END LOOP;
 UPDATE phonix_private.v2_treasury SET available_crs=treasury,updated_at=now() WHERE id=1;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,request_id,action,reason,before_data,after_data)
  VALUES(actor,p_request,'salary_run','Process due account salaries',jsonb_build_object('treasury_crs',start_treasury::text),
  jsonb_build_object('treasury_crs',treasury::text,'paid_count',paid,'skipped_count',skipped,'paid_crs',total::text));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_salary_run',payload,
  jsonb_build_object('paid_count',paid,'skipped_count',skipped,'paid_crs',total::text,'treasury_crs',treasury::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_bank_update(p_request uuid,p_bank uuid,p_changes jsonb,p_reason text,p_expected_balance numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_admin(); before_row phonix_private.v2_banks; after_row phonix_private.v2_banks;
 desired numeric; bank_owner uuid; prior jsonb; payload jsonb:=jsonb_build_object('bank',p_bank,'changes',p_changes,'reason',p_reason,'expected_balance',p_expected_balance);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'admin_bank_update',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object' OR p_changes='{}'::jsonb OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN ('bank_name','active','balance_crs')) THEN RAISE EXCEPTION 'Invalid bank changes'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'Enter an audit reason (3–500 characters)'; END IF;
 SELECT owner_id INTO bank_owner FROM phonix_private.v2_banks WHERE id=p_bank AND deleted_at IS NULL;
 IF bank_owner IS NULL THEN RAISE EXCEPTION 'Bank account not found'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=bank_owner FOR UPDATE;
 SELECT * INTO before_row FROM phonix_private.v2_banks WHERE id=p_bank AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Bank account not found'; END IF;
 IF p_changes?'bank_name' AND (p_changes->>'bank_name' IS NULL OR length(btrim(p_changes->>'bank_name')) NOT BETWEEN 1 AND 80) THEN RAISE EXCEPTION 'Enter a bank name (1–80 characters)'; END IF;
 IF p_changes?'active' AND jsonb_typeof(p_changes->'active') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid bank status'; END IF;
 desired:=before_row.balance_crs;
 IF p_changes?'balance_crs' THEN
  desired:=(p_changes->>'balance_crs')::numeric;
  IF desired IS NULL OR desired::text IN ('NaN','Infinity','-Infinity') OR desired<0 OR desired>=1e22 OR desired<>round(desired,2) THEN RAISE EXCEPTION 'Invalid bank balance'; END IF;
  IF p_expected_balance IS DISTINCT FROM before_row.balance_crs THEN RAISE EXCEPTION 'Bank balance changed. Refresh and review it again'; END IF;
 END IF;
 PERFORM phonix_private.v2_record_event(p_request,'bank_adjustment','Administrator bank adjustment: '||btrim(p_reason),actor);
 UPDATE phonix_private.v2_banks SET bank_name=coalesce(btrim(p_changes->>'bank_name'),bank_name),active=coalesce((p_changes->>'active')::boolean,active),balance_crs=desired
 WHERE id=p_bank RETURNING * INTO after_row;
 INSERT INTO phonix_private.v2_admin_audit(actor_id,target_id,request_id,action,reason,before_data,after_data)
 VALUES(actor,bank_owner,p_request,'bank_update',btrim(p_reason),to_jsonb(before_row)||jsonb_build_object('balance_crs',before_row.balance_crs::text),to_jsonb(after_row)||jsonb_build_object('balance_crs',after_row.balance_crs::text));
 RETURN phonix_private.v2_operation_finish(p_request,'admin_bank_update',payload,jsonb_build_object('bank_id',p_bank,'balance_crs',after_row.balance_crs::text));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_activity()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); result jsonb;
BEGIN
 WITH activity AS (
  SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'account'::text AS source
   FROM phonix_private.v2_account_journal j WHERE j.owner_id=actor
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'card'::text
   FROM phonix_private.v2_card_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('card_deposit','card_withdraw','card_move')
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'bank'::text
   FROM phonix_private.v2_bank_journal j WHERE j.owner_id=actor AND j.kind NOT IN ('bank_deposit','bank_withdraw')
 ), recent AS (SELECT * FROM activity ORDER BY created_at DESC,event_id DESC LIMIT 100)
 SELECT jsonb_build_object(
  'credits_crs',coalesce((SELECT sum(delta_crs) FROM activity WHERE delta_crs>0 AND created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
   AND kind NOT IN ('card_deposit','card_withdraw','bank_deposit','bank_withdraw','card_move')),0)::text,
  'debits_crs',coalesce((SELECT sum(-delta_crs) FROM activity WHERE delta_crs<0 AND created_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
   AND kind NOT IN ('card_deposit','card_withdraw','bank_deposit','bank_withdraw','card_move')),0)::text,
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'kind',j.kind,'delta_crs',j.delta_crs::text,
   'balance_crs',j.after_crs::text,'created_at',j.created_at,'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),
   'counterparty',a.username,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
   ORDER BY j.created_at DESC,j.event_id DESC) FROM recent j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_transaction_lookup(p_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); lookup uuid; result jsonb;
BEGIN
 IF p_id IS NULL OR btrim(p_id)!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Enter a complete transaction or request ID'; END IF;
 lookup:=btrim(p_id)::uuid;
 WITH activity AS (
  SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'account'::text AS source
   FROM phonix_private.v2_account_journal j WHERE j.owner_id=actor AND (j.event_id=lookup OR j.request_id=lookup)
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'card'::text
   FROM phonix_private.v2_card_journal j WHERE j.owner_id=actor AND (j.event_id=lookup OR j.request_id=lookup) AND j.kind NOT IN ('card_deposit','card_withdraw','card_move')
  UNION ALL SELECT j.event_id,j.request_id,j.kind,j.delta_crs,j.after_crs,j.created_at,j.description,j.counterparty_id,j.entry_type,'bank'::text
   FROM phonix_private.v2_bank_journal j WHERE j.owner_id=actor AND (j.event_id=lookup OR j.request_id=lookup) AND j.kind NOT IN ('bank_deposit','bank_withdraw')
 ) SELECT jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object('id',j.event_id,'request_id',j.request_id,'kind',j.kind,
  'delta_crs',j.delta_crs::text,'balance_crs',j.after_crs::text,'created_at',j.created_at,'description',coalesce(j.description,initcap(replace(j.kind,'_',' '))),
  'counterparty',a.username,'type',coalesce(j.entry_type,CASE WHEN j.delta_crs>0 THEN 'received' ELSE 'sent' END),'source',j.source)
  ORDER BY j.created_at DESC,j.event_id DESC),'[]'::jsonb)) INTO result
 FROM activity j LEFT JOIN phonix_private.v2_accounts a ON a.auth_user_id=j.counterparty_id;
 RETURN result;
END $$;

-- Avatars and checkout product artwork are public images. Writes are confined
-- to the signed-in user's folder; SVG and HTML are not accepted.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('avatars','avatars',true,5242880,ARRAY['image/jpeg','image/png','image/webp','image/gif']) ON CONFLICT(id) DO UPDATE SET file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
CREATE POLICY phonix_own_image_select ON storage.objects FOR SELECT TO authenticated USING(bucket_id='avatars' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE POLICY phonix_own_image_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='avatars' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE POLICY phonix_own_image_update ON storage.objects FOR UPDATE TO authenticated USING(bucket_id='avatars' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text) WITH CHECK(bucket_id='avatars' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE POLICY phonix_own_image_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='avatars' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);

-- Definitions captured by read-only pg_get_functiondef on the restoration
-- project. The only behavioral change is the new membership/suspension gate.
CREATE OR REPLACE FUNCTION public.phonix_admin_restore_balance(p_target uuid, p_legacy uuid, p_basis text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a phonix_private.v2_accounts; s phonix_private.v2_legacy_balance_snapshot; amount numeric(24,2);
BEGIN
 PERFORM phonix_private.v2_require_admin();
 IF NOT phonix_private.v2_is_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_basis IS NULL OR p_basis NOT IN ('effective','club') THEN RAISE EXCEPTION 'Choose conversion basis'; END IF;
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=p_target FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 SELECT * INTO s FROM phonix_private.v2_legacy_balance_snapshot WHERE legacy_profile_id=p_legacy FOR UPDATE;
 IF NOT FOUND OR lower(btrim(s.username))<>lower(a.username) THEN RAISE EXCEPTION 'Username mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations WHERE target_auth_id=p_target OR legacy_profile_id=p_legacy) THEN
  RAISE EXCEPTION 'Balance already restored'; END IF;
 amount := CASE p_basis WHEN 'effective' THEN s.effective_crs ELSE s.club_crs END;
 IF amount IS NULL OR amount::text IN ('NaN','Infinity','-Infinity') OR amount<0 OR amount>=1e22 OR a.balance+amount>=1e22 THEN RAISE EXCEPTION 'Balance requires manual reconciliation'; END IF;
 INSERT INTO phonix_private.v2_balance_restorations(legacy_profile_id,target_auth_id,approved_by,conversion_basis,amount_crs,previous_balance)
 VALUES(p_legacy,p_target,auth.uid(),p_basis,amount,a.balance);
 UPDATE phonix_private.v2_accounts SET balance=balance+amount WHERE auth_user_id=p_target;
 RETURN jsonb_build_object('restored_crs',amount::text,'balance_crs',(a.balance+amount)::text);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_admin_restore_candidates()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM phonix_private.v2_require_admin();
 IF NOT phonix_private.v2_is_admin() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object(
 'target_id',a.auth_user_id,'username',a.username,'region',a.region,'current_crs',a.balance::text,
 'legacy_id',s.legacy_profile_id,'old_username',s.username,'old_region',s.club_name,
 'original_amount',s.original_amount::text,'effective_currency',s.effective_currency,'club_currency',s.club_currency,
 'effective_crs',s.effective_crs::text,'club_crs',s.club_crs::text,
 'needs_review',s.effective_currency<>s.club_currency AND s.effective_crs IS DISTINCT FROM s.club_crs,
 'duplicate_match',(SELECT count(*) FROM phonix_private.v2_legacy_balance_snapshot d WHERE lower(btrim(d.username))=lower(a.username))>1,
 'restored',EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations r WHERE r.target_auth_id=a.auth_user_id OR r.legacy_profile_id=s.legacy_profile_id)
 ) ORDER BY a.username,s.username,s.legacy_profile_id)
 FROM phonix_private.v2_accounts a JOIN phonix_private.v2_legacy_balance_snapshot s ON lower(btrim(s.username))=lower(a.username)), '[]'::jsonb);
END $$;

-- Private tables remain inaccessible even if a later migration grants schema
-- USAGE for its narrow SECURITY DEFINER routines. No browser can write balances.
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace='phonix_private'::regnamespace AND c.relkind='r' AND c.relname LIKE 'v2_%' LOOP
  EXECUTE format('ALTER TABLE phonix_private.%I ENABLE ROW LEVEL SECURITY',r.relname);
  EXECUTE format('REVOKE ALL ON phonix_private.%I FROM PUBLIC,anon,authenticated',r.relname);
 END LOOP;
 FOR r IN SELECT p.oid::regprocedure AS signature FROM pg_proc p WHERE p.pronamespace='phonix_private'::regnamespace AND p.proname LIKE 'v2_%' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',r.signature);
 END LOOP;
 FOR r IN SELECT p.oid::regprocedure AS signature FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=ANY(ARRAY[
 'phonix_regions','phonix_register_profile','phonix_my_account','phonix_update_settings','phonix_my_activity',
 'phonix_my_cards','phonix_card_issue','phonix_card_purchase','phonix_card_create','phonix_card_manage','phonix_card_move','phonix_card_funds',
 'phonix_bank_create','phonix_bank_manage','phonix_bank_funds','phonix_my_loans','phonix_loan_request','phonix_loan_repay','phonix_legacy_wallets','phonix_legacy_card_claim',
 'phonix_admin_account_update','phonix_admin_product_save','phonix_admin_stock_save','phonix_admin_region_save','phonix_admin_promotion_save','phonix_promo_redeem',
 'phonix_admin_tariff_save','phonix_transfer_quote','phonix_transfer_confirm','phonix_transfer_crs','phonix_admin_manager_set','phonix_crs_snapshot','phonix_crs_operate',
 'phonix_bill_pay','phonix_my_bills','phonix_admin_snapshot','phonix_my_products','phonix_stock_trade',
 'phonix_admin_salary_run','phonix_admin_bank_update','phonix_transaction_lookup','phonix_admin_restore_candidates','phonix_admin_restore_balance']) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',r.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.signature);
 END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.phonix_regions() TO anon;
NOTIFY pgrst, 'reload schema';
