-- Fictional CRS core features; preview policy is zero transfer fees and fixed catalog prices.
BEGIN;
CREATE FUNCTION phonix_private.v2_require_member() RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id WHERE a.auth_user_id=actor AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN actor;
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_require_member() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.phonix_transfer_crs(p_request uuid,p_username text,p_amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); target uuid;
BEGIN
 SELECT a.auth_user_id INTO target FROM phonix_private.v2_accounts a JOIN auth.users u ON u.id=a.auth_user_id
 WHERE lower(a.username)=lower(ltrim(btrim(p_username),'@')) AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now());
 IF target IS NULL THEN RAISE EXCEPTION 'Recipient not found'; END IF;
 RETURN phonix_private.v2_settle(p_request,'transfer',target,p_amount);
END $$;
CREATE FUNCTION public.phonix_stock_trade(p_request uuid,p_stock uuid,p_side text,p_shares integer,p_price numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM phonix_private.v2_require_member();
 IF p_side IS NULL OR p_side NOT IN ('buy','sell') THEN RAISE EXCEPTION 'Invalid trade'; END IF;
 RETURN phonix_private.v2_settle(p_request,'stock_'||p_side,p_stock,NULL,p_shares,p_price);
END $$;
CREATE FUNCTION public.phonix_card_create(p_request uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member(); prior phonix_private.v2_operations; cid uuid; result jsonb;
BEGIN
 IF p_request IS NULL THEN RAISE EXCEPTION 'Missing request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN IF prior.kind<>'card_create' THEN RAISE EXCEPTION 'Request already used'; END IF; RETURN prior.result; END IF;
 PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 IF (SELECT count(*) FROM phonix_private.v2_cards WHERE owner_id=actor)>=10 THEN RAISE EXCEPTION 'Maximum 10 virtual wallets'; END IF;
 INSERT INTO phonix_private.v2_cards(owner_id) VALUES(actor) RETURNING card_id INTO cid;
 result:=jsonb_build_object('card_id',cid,'request_id',p_request);
 INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result) VALUES(actor,p_request,'card_create','{}'::jsonb,result);
 RETURN result;
END $$;
CREATE FUNCTION public.phonix_card_funds(p_request uuid,p_card uuid,p_mode text,p_amount numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM phonix_private.v2_require_member();
 IF p_mode IS NULL OR p_mode NOT IN ('deposit','withdraw') THEN RAISE EXCEPTION 'Invalid card action'; END IF;
 RETURN phonix_private.v2_settle(p_request,'card_'||p_mode,p_card,p_amount);
END $$;
CREATE FUNCTION public.phonix_my_products() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('stocks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.stock_id,'ticker',s.ticker,'name',s.company_name,'price_crs',s.price_crs::text,'shares',coalesce(h.shares,0)) ORDER BY s.company_name) FROM phonix_private.v2_stock_catalog s LEFT JOIN phonix_private.v2_stock_holdings h ON h.stock_id=s.stock_id AND h.owner_id=actor WHERE s.active),'[]'::jsonb),
 'cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.card_id,'balance_crs',c.balance_crs::text,'active',c.active) ORDER BY c.card_id) FROM phonix_private.v2_cards c WHERE c.owner_id=actor),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.phonix_transfer_crs(uuid,text,numeric),public.phonix_stock_trade(uuid,uuid,text,integer,numeric),public.phonix_card_create(uuid),public.phonix_card_funds(uuid,uuid,text,numeric),public.phonix_my_products() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_transfer_crs(uuid,text,numeric),public.phonix_stock_trade(uuid,uuid,text,integer,numeric),public.phonix_card_create(uuid),public.phonix_card_funds(uuid,uuid,text,numeric),public.phonix_my_products() TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
