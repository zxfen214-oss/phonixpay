-- Read-only: all 6 checks should return true.
WITH expected(sig,body_hash) AS (VALUES
('phonix_private.v2_issue_card(uuid,text,text,text,text)','9d7ea457a3e37558efc59b14ad910841'),
('phonix_private.v2_card_purchase_eligibility(uuid,text)','2a1e338c20dcf62cff54149bede998c2'),
('public.phonix_card_purchase(uuid,text,text,text,numeric)','1fbbd010b732c96ea8e7a3daffbf40bb')
), checks AS (
 SELECT e.sig AS check_name,coalesce(md5(replace(p.prosrc,chr(13),''))=e.body_hash,false) AS ready
 FROM expected e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig)
 UNION ALL SELECT 'Purchase restricted to authenticated accounts',NOT has_function_privilege('anon','public.phonix_card_purchase(uuid,text,text,text,numeric)','EXECUTE') AND has_function_privilege('authenticated','public.phonix_card_purchase(uuid,text,text,text,numeric)','EXECUTE')
 UNION ALL SELECT 'Private issuer not directly callable by clients',NOT has_function_privilege('authenticated','phonix_private.v2_issue_card(uuid,text,text,text,text)','EXECUTE') AND NOT has_function_privilege('anon','phonix_private.v2_issue_card(uuid,text,text,text,text)','EXECUTE')
 UNION ALL SELECT 'Session check and original price/eligibility guards retained',coalesce((SELECT position('auth.sessions' IN prosrc)>0 AND position('s.user_id=actor' IN prosrc)>0 AND position('s.not_after>now()' IN prosrc)>0 AND position('v2_card_purchase_eligibility' IN prosrc)>position('FOR SHARE' IN prosrc) AND position('balance=balance-product.price_crs' IN prosrc)>position('v2_card_purchase_eligibility' IN prosrc) AND position('p_expected_price IS DISTINCT FROM product.price_crs' IN prosrc)>0 FROM pg_proc WHERE oid='public.phonix_card_purchase(uuid,text,text,text,numeric)'::regprocedure),false)
) SELECT check_name,ready FROM checks ORDER BY check_name;
