-- Read-only installation check. Run after the single new release migration.
-- Every row must report ready=true before publishing the matching frontend.
WITH checks(check_name,ready) AS (
 VALUES
 ('native checkout RPC available to anonymous callers',
   coalesce(has_function_privilege('anon',to_regprocedure('public.phonix_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)'),'EXECUTE'),false)
   AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('public.phonix_native_checkout_pay(uuid,text,text,text,text,text,text,numeric,jsonb)'),'EXECUTE'),true)),
 ('atomic settlement is not directly callable by clients',
   to_regprocedure('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)') IS NOT NULL
   AND NOT coalesce(has_function_privilege('anon',to_regprocedure('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'),'EXECUTE'),true)
   AND NOT coalesce(has_function_privilege('authenticated',to_regprocedure('phonix_private.v2_charge_card_atomic(uuid,uuid,numeric,uuid,uuid,text)'),'EXECUTE'),true)),
 ('administrator payout RPC installed',
   coalesce(has_function_privilege('authenticated',to_regprocedure('public.phonix_admin_payout(uuid,text,numeric,text)'),'EXECUTE'),false)
   AND NOT coalesce(has_function_privilege('anon',to_regprocedure('public.phonix_admin_payout(uuid,text,numeric,text)'),'EXECUTE'),true)),
 ('credit score override column installed',EXISTS(
   SELECT 1 FROM information_schema.columns WHERE table_schema='phonix_private' AND table_name='v2_accounts' AND column_name='credit_score_override' AND data_type='smallint' AND is_nullable='YES')),
 ('card artwork column installed',EXISTS(
   SELECT 1 FROM information_schema.columns WHERE table_schema='phonix_private' AND table_name='v2_card_products' AND column_name='artwork_url' AND data_type='text')),
 ('native request tables protected by RLS',(
   SELECT count(*)=2 AND coalesce(bool_and(c.relrowsecurity),false) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='phonix_private' AND c.relname IN ('v2_native_checkout_auth','v2_native_checkout_requests'))),
 ('first-use card reference lock is deferred',EXISTS(
   SELECT 1 FROM pg_constraint WHERE conname='v2_native_checkout_auth_card_fk' AND conrelid=to_regclass('phonix_private.v2_native_checkout_auth') AND condeferrable AND condeferred)),
 ('artwork bucket accepts bounded raster images',EXISTS(
   SELECT 1 FROM storage.buckets WHERE id='phonix-card-art' AND public AND file_size_limit=1048576 AND allowed_mime_types=ARRAY['image/webp','image/png','image/jpeg'])),
 ('artwork upload and deletion policies installed',(
   SELECT count(*)=6 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname IN
    ('phonix_card_art_select','phonix_card_art_insert','phonix_card_art_delete','phonix_card_art_insert_guard','phonix_card_art_immutable','phonix_card_art_delete_guard'))),
 ('retired regions unavailable',NOT EXISTS(
   SELECT 1 FROM phonix_private.v2_regions WHERE code IN ('CR','BCC','CV','NMC') AND enabled)),
 ('retired card products unavailable',NOT EXISTS(
   SELECT 1 FROM phonix_private.v2_card_products WHERE region IN ('CR','BCC','CV','NMC') AND is_active))
)
SELECT check_name,coalesce(ready,false) AS ready FROM checks ORDER BY check_name;
