-- Run on independent project after 01 and 02; safe to rerun.
-- All checks must succeed before enabling the Data API.
DO $$
DECLARE bad integer;
BEGIN
  SELECT count(*) INTO bad FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    CROSS JOIN (VALUES ('anon'),('authenticated')) r(role_name)
  WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
    AND (has_table_privilege(r.role_name,c.oid,'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
      OR has_any_column_privilege(r.role_name,c.oid,'SELECT, INSERT, UPDATE, REFERENCES'));
  IF bad<>0 THEN RAISE EXCEPTION 'Unexpected browser table or column grants: %',bad; END IF;
  SELECT count(*) INTO bad FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity;
  IF bad<>0 THEN RAISE EXCEPTION 'Tables missing RLS: %',bad; END IF;
  SELECT count(*) INTO bad FROM pg_policies WHERE schemaname IN ('public','phonix_private');
  IF bad<>0 THEN RAISE EXCEPTION 'Unexpected restored policies: %',bad; END IF;
  SELECT count(*) INTO bad FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND (has_function_privilege('anon',p.oid,'EXECUTE')
    OR (has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND p.oid <> 'public.migration_my_dashboard()'::regprocedure
      AND p.oid IS DISTINCT FROM to_regprocedure('public.migration_claim_account(text)')
      AND p.oid IS DISTINCT FROM to_regprocedure('public.migration_request_recovery(text)')
      AND p.oid IS DISTINCT FROM to_regprocedure('public.migration_recovery_status()')));
  IF bad<>0 THEN RAISE EXCEPTION 'Unexpected executable public routines: %',bad; END IF;
  IF has_schema_privilege('anon','public','USAGE') OR
     has_schema_privilege('authenticated','phonix_private','USAGE') OR
     has_schema_privilege('anon','phonix_private','USAGE') THEN
    RAISE EXCEPTION 'Unexpected schema grants';
  END IF;
  IF to_regprocedure('public.migration_claim_account(text)') IS NOT NULL THEN
    IF NOT has_function_privilege('authenticated','public.migration_claim_account(text)','EXECUTE')
      OR has_function_privilege('anon','public.migration_claim_account(text)','EXECUTE')
      OR has_function_privilege('authenticated','phonix_private.issue_recovery_code(text,text)','EXECUTE')
      OR has_function_privilege('anon','phonix_private.issue_recovery_code(text,text)','EXECUTE') THEN
      RAISE EXCEPTION 'Recovery privilege check failed';
    END IF;
  END IF;
  IF NOT has_schema_privilege('authenticated','public','USAGE') OR
     NOT has_function_privilege('authenticated','public.migration_my_dashboard()','EXECUTE') OR
     NOT has_function_privilege('service_role','public.migration_login_email(text)','EXECUTE') OR
     NOT has_function_privilege('service_role','public.migration_login_allowed(text)','EXECUTE') THEN
    RAISE EXCEPTION 'Required preview grants missing';
  END IF;
END $$;
SELECT 'Permission audit passed; runtime tests still required' AS result;
