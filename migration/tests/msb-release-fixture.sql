-- Synthetic fixtures only. The runner owns a disposable database.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',true);
INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits)
 VALUES('mlc','MLC','MLC Debit Mastercard',10,'mastercard',5,2.5,'Original MLC benefits') ON CONFLICT(id) DO NOTHING;
UPDATE phonix_private.v2_regions SET credit_debit_enabled=true WHERE code IN ('MLC','IQ','CC','ADB','RCC','HUZ','NEX','QI','SUS');
CREATE TEMP TABLE msb_before_products AS SELECT id,to_jsonb(p) AS data FROM phonix_private.v2_card_products p;
CREATE TEMP TABLE msb_before_cards AS SELECT card_id,to_jsonb(c) AS data FROM phonix_private.v2_cards c;
CREATE TEMP TABLE msb_before_accounts AS SELECT auth_user_id,to_jsonb(a) AS data FROM phonix_private.v2_accounts a;
CREATE TEMP TABLE msb_before_routines AS
 SELECT oid,prosrc FROM pg_proc WHERE oid IN (
  'public.phonix_legacy_card_claim(uuid,uuid,text)'::regprocedure,
  'public.phonix_card_issue(uuid,text,text,text,text)'::regprocedure,
  'public.phonix_admin_product_save(uuid,text,jsonb,text)'::regprocedure,
  'public.phonix_card_funds(uuid,uuid,text,numeric)'::regprocedure,
  'phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'::regprocedure);

INSERT INTO auth.users(id,email,aud,role,encrypted_password,is_anonymous)
SELECT ('ca660000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
 'msb-fixture-'||n||'@example.invalid','authenticated','authenticated',
 extensions.crypt('MSB-fixture-password',extensions.gen_salt('bf')),false
FROM generate_series(1,16) n;
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,account_type,status)
SELECT ('ca660000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'MSBFixture'||n,
 CASE n WHEN 1 THEN 'MLC' WHEN 2 THEN 'IQ' WHEN 3 THEN 'CC' WHEN 4 THEN 'ADB'
 WHEN 5 THEN 'RCC' WHEN 6 THEN 'HUZ' WHEN 7 THEN 'NEX' WHEN 8 THEN 'QI' WHEN 9 THEN 'SUS' ELSE 'MLC' END,
 CASE n WHEN 10 THEN 4999999.99 WHEN 11 THEN 999999999.99 WHEN 12 THEN 99.99 ELSE 2000000000 END,
 'checking',CASE WHEN n=13 THEN 'suspended' ELSE 'active' END FROM generate_series(1,16) n;
