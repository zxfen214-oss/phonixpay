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
