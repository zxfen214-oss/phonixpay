BEGIN;
CREATE OR REPLACE FUNCTION public.phonix_my_products() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=phonix_private.v2_require_member();
BEGIN
 RETURN jsonb_build_object('stocks',coalesce((SELECT jsonb_agg(jsonb_build_object(
 'id',s.stock_id,'ticker',s.ticker,'name',s.company_name,'price_crs',s.price_crs::text,'shares',coalesce(h.shares,0),
 'avg_price_crs',h.avg_price_crs::text,'logo_url',old.logo_url,'description',old.description)
 ORDER BY s.company_name) FROM phonix_private.v2_stock_catalog s
 LEFT JOIN phonix_private.v2_stock_holdings h ON h.stock_id=s.stock_id AND h.owner_id=actor
 LEFT JOIN public.stocks old ON old.id=s.stock_id WHERE s.active),'[]'::jsonb),
 'cards',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.card_id,'balance_crs',c.balance_crs::text,'active',c.active) ORDER BY c.card_id) FROM phonix_private.v2_cards c WHERE c.owner_id=actor),'[]'::jsonb),
 'stock_history',coalesce((SELECT jsonb_agg(jsonb_build_object('id',o.request_id,'stock_id',o.payload->>'target','type',substring(o.kind from 7),'shares',(o.payload->>'shares')::int,'price_per_share',o.payload->>'expected_price','total_amount',o.result->>'amount_crs','created_at',o.created_at) ORDER BY o.created_at DESC)
 FROM (SELECT * FROM phonix_private.v2_operations WHERE actor_id=actor AND kind IN ('stock_buy','stock_sell') ORDER BY created_at DESC LIMIT 50) o),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.phonix_my_products() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_my_products() TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
