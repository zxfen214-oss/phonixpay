-- Restored account integrations. Apply after feature/merchant restoration.
-- Legacy tokens are only listed for revocation; they never authorize v2 balances.
-- Roblox linking requires a trusted game server; connected apps are read-only.

CREATE TABLE IF NOT EXISTS phonix_private.v2_roblox_links (
  owner_id uuid PRIMARY KEY REFERENCES phonix_private.v2_accounts(auth_user_id),
  roblox_user_id bigint NOT NULL UNIQUE CHECK (roblox_user_id > 0),
  roblox_username text NOT NULL CHECK (length(roblox_username) BETWEEN 1 AND 100),
  linked_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS phonix_private.v2_roblox_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
  code_hash bytea NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '15 minutes',
  consumed_at timestamptz, consumed_roblox_id bigint
);
CREATE INDEX IF NOT EXISTS v2_roblox_codes_owner_idx ON phonix_private.v2_roblox_codes(owner_id,created_at DESC);

CREATE TABLE IF NOT EXISTS phonix_private.v2_connected_apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
  app_name text NOT NULL, app_url text NOT NULL, redirect_uri text NOT NULL,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_connected_apps_owner_idx ON phonix_private.v2_connected_apps(owner_id);
CREATE TABLE IF NOT EXISTS phonix_private.v2_connection_authorizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash bytea NOT NULL UNIQUE,
  owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
  app_id uuid NOT NULL REFERENCES phonix_private.v2_connected_apps(id),
  redirect_uri text NOT NULL, scopes text[] NOT NULL, code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
  consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS v2_connection_auth_app_idx ON phonix_private.v2_connection_authorizations(app_id);
CREATE INDEX IF NOT EXISTS v2_connection_auth_owner_idx ON phonix_private.v2_connection_authorizations(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS phonix_private.v2_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
  app_id uuid NOT NULL REFERENCES phonix_private.v2_connected_apps(id),
  token_hash bytea NOT NULL UNIQUE, scopes text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT now()+interval '30 days', revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS v2_connections_owner_idx ON phonix_private.v2_connections(owner_id,created_at DESC);
CREATE INDEX IF NOT EXISTS v2_connections_app_idx ON phonix_private.v2_connections(app_id);

ALTER TABLE phonix_private.v2_roblox_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_roblox_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_connected_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_connection_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_roblox_links,phonix_private.v2_roblox_codes,
  phonix_private.v2_connected_apps,phonix_private.v2_connection_authorizations,phonix_private.v2_connections
  FROM PUBLIC,anon,authenticated;
-- Old broad policies cannot authorize direct table access after migration.
REVOKE ALL ON public.connections,public.roblox_link_requests FROM anon,authenticated;

CREATE OR REPLACE FUNCTION phonix_private.v2_require_service()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
 IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
  RAISE EXCEPTION 'Server authorization required' USING ERRCODE='42501';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION phonix_private.v2_read_scopes(p_scopes text[])
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE result text[];
BEGIN
 IF p_scopes IS NULL OR cardinality(p_scopes) NOT BETWEEN 1 AND 2
 OR array_position(p_scopes,NULL) IS NOT NULL
 OR NOT (p_scopes <@ ARRAY['read_profile','read_balance']) THEN
  RAISE EXCEPTION 'Only read_profile and read_balance permissions are supported';
 END IF;
 SELECT array_agg(scope ORDER BY scope) INTO result FROM (SELECT DISTINCT unnest(p_scopes) scope) scopes;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_integrations()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object(
  'roblox',coalesce((SELECT jsonb_build_object('user_id',roblox_user_id::text,'username',roblox_username,'linked_at',linked_at)
   FROM phonix_private.v2_roblox_links WHERE owner_id=actor),'null'::jsonb),
  'connections',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC) FROM (
   SELECT c.id,a.app_name,a.app_url,c.scopes,c.created_at,c.last_used_at,c.expires_at,false AS legacy
   FROM phonix_private.v2_connections c JOIN phonix_private.v2_connected_apps a ON a.id=c.app_id
   WHERE c.owner_id=actor AND c.revoked_at IS NULL AND c.expires_at>now()
   UNION ALL
   SELECT c.id,c.app_name,c.app_url,c.scopes,c.created_at,c.last_used_at,NULL::timestamptz,true
   FROM public.connections c WHERE c.revoked_at IS NULL
    AND EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations r WHERE r.target_auth_id=actor AND r.legacy_profile_id=c.profile_id)
  ) c),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_roblox_code(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior jsonb; code text; expiry timestamptz:=now()+interval '15 minutes';
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'roblox_code','{}'::jsonb); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_roblox_links WHERE owner_id=actor) THEN RAISE EXCEPTION 'Unlink your existing Roblox account first'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_roblox_codes WHERE owner_id=actor AND created_at>now()-interval '1 hour')>=5 THEN
  RAISE EXCEPTION 'Too many link codes. Please try again later';
 END IF;
 UPDATE phonix_private.v2_roblox_codes SET expires_at=least(expires_at,now()) WHERE owner_id=actor AND consumed_at IS NULL;
 code:=upper(encode(extensions.gen_random_bytes(5),'hex'));
 INSERT INTO phonix_private.v2_roblox_codes(owner_id,code_hash,expires_at) VALUES(actor,extensions.digest(code,'sha256'),expiry);
 RETURN phonix_private.v2_operation_finish(p_request,'roblox_code','{}'::jsonb,jsonb_build_object('code',code,'expires_at',expiry));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_roblox_unlink(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior jsonb;
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'roblox_unlink','{}'::jsonb); IF prior IS NOT NULL THEN RETURN prior; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 DELETE FROM phonix_private.v2_roblox_links WHERE owner_id=actor;
 UPDATE phonix_private.v2_roblox_codes SET expires_at=least(expires_at,now()) WHERE owner_id=actor AND consumed_at IS NULL;
 RETURN phonix_private.v2_operation_finish(p_request,'roblox_unlink','{}'::jsonb,jsonb_build_object('unlinked',true));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_roblox_link_consume(p_code text,p_roblox_id bigint,p_username text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE clean text:=upper(regexp_replace(coalesce(p_code,''),'[\s-]','','g')); owner uuid; link phonix_private.v2_roblox_codes;
BEGIN
 PERFORM phonix_private.v2_require_service();
 IF clean!~'^[0-9A-F]{10}$' OR p_roblox_id IS NULL OR p_roblox_id<=0 OR p_username IS NULL
 OR length(p_username) NOT BETWEEN 1 AND 100 OR p_username~'[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid link request'; END IF;
 SELECT owner_id INTO owner FROM phonix_private.v2_roblox_codes WHERE code_hash=extensions.digest(clean,'sha256');
 IF owner IS NULL OR NOT phonix_private.v2_account_available(owner) THEN RAISE EXCEPTION 'Invalid or expired link code'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=owner FOR UPDATE;
 SELECT * INTO link FROM phonix_private.v2_roblox_codes WHERE code_hash=extensions.digest(clean,'sha256') FOR UPDATE;
 IF link.expires_at<=now() THEN RAISE EXCEPTION 'Invalid or expired link code'; END IF;
 IF link.consumed_at IS NOT NULL THEN
  IF link.consumed_roblox_id=p_roblox_id AND EXISTS(SELECT 1 FROM phonix_private.v2_roblox_links WHERE owner_id=owner AND roblox_user_id=p_roblox_id)
  THEN RETURN jsonb_build_object('linked',true,'roblox_user_id',p_roblox_id::text); END IF;
  RAISE EXCEPTION 'Link code already used';
 END IF;
 IF EXISTS(SELECT 1 FROM phonix_private.v2_roblox_links WHERE owner_id=owner OR roblox_user_id=p_roblox_id) THEN
  RAISE EXCEPTION 'One of these accounts is already linked. Unlink it first';
 END IF;
 INSERT INTO phonix_private.v2_roblox_links(owner_id,roblox_user_id,roblox_username) VALUES(owner,p_roblox_id,p_username);
 UPDATE phonix_private.v2_roblox_codes SET consumed_at=now(),consumed_roblox_id=p_roblox_id WHERE id=link.id;
 RETURN jsonb_build_object('linked',true,'roblox_user_id',p_roblox_id::text);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_roblox_account(p_roblox_id bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM phonix_private.v2_require_service();
 SELECT jsonb_build_object('username',a.username,'balance_crs',a.balance::text,'region',a.region)
 INTO result FROM phonix_private.v2_roblox_links l JOIN phonix_private.v2_accounts a ON a.auth_user_id=l.owner_id
 WHERE l.roblox_user_id=p_roblox_id AND phonix_private.v2_account_available(a.auth_user_id);
 IF result IS NULL THEN RAISE EXCEPTION 'No active linked account'; END IF;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.phonix_my_registered_apps()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('apps',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'app_name',a.app_name,
 'app_url',a.app_url,'redirect_uri',a.redirect_uri,'active',a.active,'created_at',a.created_at,
 'connection_count',(SELECT count(*) FROM phonix_private.v2_connections c WHERE c.app_id=a.id AND c.revoked_at IS NULL AND c.expires_at>now()))
 ORDER BY a.created_at DESC) FROM phonix_private.v2_connected_apps a WHERE a.owner_id=actor),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connected_app_save(p_request uuid,p_name text,p_origin text,p_redirect text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); aid uuid; prior jsonb;
 payload jsonb:=jsonb_build_object('name',p_name,'origin',p_origin,'redirect',p_redirect);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'connected_app_save',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 80 OR p_name~'[[:cntrl:]]' THEN RAISE EXCEPTION 'Enter an app name up to 80 characters'; END IF;
 IF p_origin IS NULL OR length(p_origin)>2048 OR p_origin!~'^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'
 OR p_redirect IS NULL OR length(p_redirect)>2048 OR left(p_redirect,length(p_origin)+1)<>p_origin||'/'
 OR p_redirect~'[[:cntrl:]#\\]' THEN RAISE EXCEPTION 'Use an HTTPS app origin and an exact callback URL on that origin, without a fragment'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 IF (SELECT count(*) FROM phonix_private.v2_connected_apps WHERE owner_id=actor AND active)>=10 THEN RAISE EXCEPTION 'Maximum 10 active registered apps'; END IF;
 INSERT INTO phonix_private.v2_connected_apps(owner_id,app_name,app_url,redirect_uri)
 VALUES(actor,btrim(p_name),p_origin,p_redirect) RETURNING id INTO aid;
 RETURN phonix_private.v2_operation_finish(p_request,'connected_app_save',payload,jsonb_build_object('client_id',aid));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connected_app_status(p_request uuid,p_app uuid,p_active boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior jsonb; payload jsonb:=jsonb_build_object('app',p_app,'active',p_active);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'connected_app_status',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_active IS NULL THEN RAISE EXCEPTION 'Select an app status'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM phonix_private.v2_connected_apps WHERE id=p_app AND owner_id=actor) THEN RAISE EXCEPTION 'App not found'; END IF;
 IF p_active AND (SELECT count(*) FROM phonix_private.v2_connected_apps WHERE owner_id=actor AND active AND id<>p_app)>=10 THEN RAISE EXCEPTION 'Maximum 10 active registered apps'; END IF;
 UPDATE phonix_private.v2_connected_apps SET active=p_active WHERE id=p_app AND owner_id=actor;
 IF NOT p_active THEN
  UPDATE phonix_private.v2_connections SET revoked_at=coalesce(revoked_at,now()) WHERE app_id=p_app;
  UPDATE phonix_private.v2_connection_authorizations SET expires_at=least(expires_at,now()) WHERE app_id=p_app AND consumed_at IS NULL;
 END IF;
 RETURN phonix_private.v2_operation_finish(p_request,'connected_app_status',payload,jsonb_build_object('client_id',p_app,'active',p_active));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connection_info(p_client uuid,p_redirect_uri text,p_scopes text[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); app phonix_private.v2_connected_apps; scopes text[]:=phonix_private.v2_read_scopes(p_scopes);
BEGIN
 SELECT * INTO app FROM phonix_private.v2_connected_apps WHERE id=p_client AND active AND redirect_uri=p_redirect_uri;
 IF NOT FOUND OR NOT phonix_private.v2_account_available(app.owner_id) THEN RAISE EXCEPTION 'App or exact callback URL is not registered'; END IF;
 RETURN jsonb_build_object('id',app.id,'app_name',app.app_name,'app_url',app.app_url,'redirect_uri',app.redirect_uri,'scopes',scopes,'token_days',30);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connection_approve(p_request uuid,p_client uuid,p_redirect_uri text,p_scopes text[],p_challenge text,p_state text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior jsonb; app jsonb; code text;
 scopes text[]:=phonix_private.v2_read_scopes(p_scopes);
 payload jsonb:=jsonb_build_object('client',p_client,'redirect_uri',p_redirect_uri,'scopes',scopes,'challenge',p_challenge,'state',p_state);
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'connection_approve',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 IF p_challenge IS NULL OR p_challenge!~'^[A-Za-z0-9_-]{43}$' OR p_state IS NULL OR length(p_state) NOT BETWEEN 16 AND 512 OR p_state~'[[:cntrl:]]'
 THEN RAISE EXCEPTION 'S256 PKCE and a random state are required'; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 PERFORM 1 FROM phonix_private.v2_connected_apps WHERE id=p_client FOR UPDATE;
 app:=public.phonix_connection_info(p_client,p_redirect_uri,scopes);
 IF (SELECT count(*) FROM phonix_private.v2_connection_authorizations WHERE owner_id=actor AND created_at>now()-interval '1 hour')>=30 THEN RAISE EXCEPTION 'Too many connection requests. Try again later'; END IF;
 code:='pxa_'||encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO phonix_private.v2_connection_authorizations(code_hash,owner_id,app_id,redirect_uri,scopes,code_challenge)
 VALUES(extensions.digest(code,'sha256'),actor,p_client,p_redirect_uri,scopes,p_challenge);
 RETURN phonix_private.v2_operation_finish(p_request,'connection_approve',payload,jsonb_build_object('code',code,'redirect_uri',app->>'redirect_uri','state',p_state,'expires_at',now()+interval '5 minutes'));
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connection_exchange(p_code text,p_client uuid,p_redirect_uri text,p_verifier text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE grant_row phonix_private.v2_connection_authorizations; token text; cid uuid; expiry timestamptz:=now()+interval '30 days';
 challenge text;
BEGIN
 PERFORM phonix_private.v2_require_service();
 IF p_code IS NULL OR p_code!~'^pxa_[0-9a-f]{64}$' OR p_verifier IS NULL OR p_verifier!~'^[A-Za-z0-9._~-]{43,128}$'
 THEN RAISE EXCEPTION 'Invalid authorization code or verifier'; END IF;
 SELECT * INTO grant_row FROM phonix_private.v2_connection_authorizations WHERE code_hash=extensions.digest(p_code,'sha256') FOR UPDATE;
 challenge:=rtrim(translate(encode(extensions.digest(p_verifier,'sha256'),'base64'),'+/','-_'),'=');
 IF NOT FOUND OR grant_row.consumed_at IS NOT NULL OR grant_row.expires_at<=now()
 OR grant_row.app_id IS DISTINCT FROM p_client OR grant_row.redirect_uri IS DISTINCT FROM p_redirect_uri
 OR grant_row.code_challenge IS DISTINCT FROM challenge
 OR NOT phonix_private.v2_account_available(grant_row.owner_id)
 OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_connected_apps WHERE id=p_client AND active AND phonix_private.v2_account_available(owner_id))
 THEN RAISE EXCEPTION 'Invalid or expired authorization code'; END IF;
 token:='pxc_v2_'||encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO phonix_private.v2_connections(owner_id,app_id,token_hash,scopes,expires_at)
 VALUES(grant_row.owner_id,p_client,extensions.digest(token,'sha256'),grant_row.scopes,expiry) RETURNING id INTO cid;
 UPDATE phonix_private.v2_connection_authorizations SET consumed_at=now() WHERE id=grant_row.id;
 RETURN jsonb_build_object('access_token',token,'token_type','Bearer','expires_in',2592000,'scope',array_to_string(grant_row.scopes,' '),'connection_id',cid);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connection_token_action(p_token text,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE connection phonix_private.v2_connections; account phonix_private.v2_accounts; app phonix_private.v2_connected_apps; result jsonb:='{}'::jsonb;
BEGIN
 PERFORM phonix_private.v2_require_service();
 IF p_token IS NULL OR p_token!~'^pxc_v2_[0-9a-f]{64}$' OR p_action IS NULL OR p_action NOT IN ('me','revoke') THEN RAISE EXCEPTION 'Invalid connection token'; END IF;
 SELECT * INTO connection FROM phonix_private.v2_connections WHERE token_hash=extensions.digest(p_token,'sha256') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid connection token'; END IF;
 IF p_action='revoke' THEN
  UPDATE phonix_private.v2_connections SET revoked_at=coalesce(revoked_at,now()) WHERE id=connection.id;
  RETURN jsonb_build_object('revoked',true);
 END IF;
 IF connection.revoked_at IS NOT NULL OR connection.expires_at<=now() OR NOT phonix_private.v2_account_available(connection.owner_id) THEN RAISE EXCEPTION 'Invalid or expired connection token'; END IF;
 SELECT * INTO app FROM phonix_private.v2_connected_apps WHERE id=connection.app_id AND active;
 IF NOT FOUND OR NOT phonix_private.v2_account_available(app.owner_id) THEN RAISE EXCEPTION 'App is no longer active'; END IF;
 SELECT * INTO account FROM phonix_private.v2_accounts WHERE auth_user_id=connection.owner_id;
 IF 'read_profile'=ANY(connection.scopes) THEN result:=result||jsonb_build_object('username',account.username,'region',account.region); END IF;
 IF 'read_balance'=ANY(connection.scopes) THEN result:=result||jsonb_build_object('username',account.username,'balance_crs',account.balance::text); END IF;
 UPDATE phonix_private.v2_connections SET last_used_at=now() WHERE id=connection.id;
 RETURN jsonb_build_object('user',result,'scopes',connection.scopes,'app_name',app.app_name,'expires_at',connection.expires_at);
END $$;

CREATE OR REPLACE FUNCTION public.phonix_connection_revoke(p_request uuid,p_connection uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior jsonb; payload jsonb:=jsonb_build_object('connection',p_connection); changed int;
BEGIN
 prior:=phonix_private.v2_operation_begin(p_request,'connection_revoke',payload); IF prior IS NOT NULL THEN RETURN prior; END IF;
 UPDATE phonix_private.v2_connections SET revoked_at=coalesce(revoked_at,now()) WHERE id=p_connection AND owner_id=actor;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed=0 THEN
  UPDATE public.connections c SET revoked_at=coalesce(c.revoked_at,now()) WHERE c.id=p_connection
   AND EXISTS(SELECT 1 FROM phonix_private.v2_balance_restorations r WHERE r.target_auth_id=actor AND r.legacy_profile_id=c.profile_id);
  GET DIAGNOSTICS changed=ROW_COUNT;
 END IF;
 IF changed=0 THEN RAISE EXCEPTION 'Connection not found'; END IF;
 RETURN phonix_private.v2_operation_finish(p_request,'connection_revoke',payload,jsonb_build_object('revoked',true));
END $$;

REVOKE ALL ON FUNCTION phonix_private.v2_require_service(),phonix_private.v2_read_scopes(text[]) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.phonix_my_integrations(),public.phonix_roblox_code(uuid),public.phonix_roblox_unlink(uuid),
 public.phonix_my_registered_apps(),public.phonix_connected_app_save(uuid,text,text,text),public.phonix_connected_app_status(uuid,uuid,boolean),
 public.phonix_connection_info(uuid,text,text[]),public.phonix_connection_approve(uuid,uuid,text,text[],text,text),public.phonix_connection_revoke(uuid,uuid),
 public.phonix_roblox_link_consume(text,bigint,text),public.phonix_roblox_account(bigint),
 public.phonix_connection_exchange(text,uuid,text,text),public.phonix_connection_token_action(text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.phonix_my_integrations(),public.phonix_roblox_code(uuid),public.phonix_roblox_unlink(uuid),
 public.phonix_my_registered_apps(),public.phonix_connected_app_save(uuid,text,text,text),public.phonix_connected_app_status(uuid,uuid,boolean),
 public.phonix_connection_info(uuid,text,text[]),public.phonix_connection_approve(uuid,uuid,text,text[],text,text),public.phonix_connection_revoke(uuid,uuid)
 TO authenticated;
GRANT EXECUTE ON FUNCTION public.phonix_roblox_link_consume(text,bigint,text),public.phonix_roblox_account(bigint),
 public.phonix_connection_exchange(text,uuid,text,text),public.phonix_connection_token_action(text,text) TO service_role;
