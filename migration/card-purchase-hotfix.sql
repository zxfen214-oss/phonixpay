-- Registered wallet card hotfix. No guest checkout or settlement changes.
BEGIN;
SET LOCAL statement_timeout='60s';
SELECT pg_advisory_xact_lock(hashtextextended('phonixpay:wallet-capacity-hotfix',0));
DO $wallet_hotfix$
DECLARE item record; routine_oid oid; source_text text; current_hash text; definition text;
BEGIN
 PERFORM set_config('lock_timeout','5s',true);
 FOR item IN SELECT * FROM (VALUES
('phonix_private.v2_issue_card(uuid,text,text,text,text)','f6b320261aed1e881f7f4fb029ff7e87','9d7ea457a3e37558efc59b14ad910841',E' IF (SELECT count(*) FROM phonix_private.v2_cards WHERE owner_id=p_actor AND deleted_at IS NULL)>=10 THEN RAISE EXCEPTION ''Maximum 10 cards''; END IF;\n','','',''),
('phonix_private.v2_card_purchase_eligibility(uuid,text)','1f660de821c7b1bf53fcfe4441d76717','2a1e338c20dcf62cff54149bede998c2',E' ELSIF (SELECT count(*) FROM phonix_private.v2_cards c WHERE c.owner_id=p_actor AND c.deleted_at IS NULL)>=10 THEN\n  code:=''unavailable''; reason:=''Maximum 10 cards'';\n','','',''),
('public.phonix_card_purchase(uuid,text,text,text,numeric)','d0d238c237dc0216fffb806afeb4fa85','1fbbd010b732c96ea8e7a3daffbf40bb',' PERFORM phonix_private.v2_verify_password(p_password);',E' -- Older clients may still supply a password; never persist it or accept an empty string as a session grant.\n IF p_password IS NOT NULL THEN PERFORM phonix_private.v2_verify_password(p_password); END IF;',E' PERFORM phonix_private.v2_require_member();\n IF phonix_private.v2_tax_owner()',E' PERFORM phonix_private.v2_require_member();\n -- Session-only card purchase requires a live Supabase session belonging to this member.\n IF p_password IS NULL AND NOT EXISTS (\n  SELECT 1 FROM auth.sessions s WHERE s.user_id=actor AND s.id::text=auth.jwt()->>''session_id''\n  AND (s.not_after IS NULL OR s.not_after>now())\n ) THEN RAISE EXCEPTION ''Your session has expired. Sign in again.'' USING ERRCODE=''42501''; END IF;\n IF phonix_private.v2_tax_owner()')
 ) AS v(sig,old_hash,new_hash,a,b,c,d) LOOP
  routine_oid:=to_regprocedure(item.sig);
  SELECT replace(prosrc,chr(13),'') INTO STRICT source_text FROM pg_proc WHERE oid=routine_oid;
  current_hash:=md5(source_text);
  IF current_hash=item.new_hash THEN CONTINUE; END IF;
  IF current_hash<>item.old_hash THEN RAISE EXCEPTION 'Routine changed since review: %',item.sig; END IF;
  definition:=replace(pg_get_functiondef(routine_oid),chr(13),'');
  IF strpos(source_text,item.a)=0 OR (item.c<>'' AND strpos(source_text,item.c)=0) THEN
   RAISE EXCEPTION 'Patch text not found in reviewed routine: %',item.sig;
  END IF;
  definition:=replace(definition,item.a,item.b);
  IF item.c<>'' THEN definition:=replace(definition,item.c,item.d); END IF;
  EXECUTE definition;
  IF (SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=routine_oid)<>item.new_hash THEN
   RAISE EXCEPTION 'Routine patch verification failed: % (expected %, actual %)',item.sig,item.new_hash,(SELECT md5(replace(prosrc,chr(13),'')) FROM pg_proc WHERE oid=routine_oid);
  END IF;
 END LOOP;
 IF has_function_privilege('anon','public.phonix_card_purchase(uuid,text,text,text,numeric)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.phonix_card_purchase(uuid,text,text,text,numeric)','EXECUTE')
 OR has_function_privilege('authenticated','phonix_private.v2_issue_card(uuid,text,text,text,text)','EXECUTE') THEN
  RAISE EXCEPTION 'Unexpected card purchase or private issuance privileges';
 END IF;
END $wallet_hotfix$;
COMMIT;
