-- Commit-coupled outbox: never trust browser-supplied trade details.
CREATE TABLE IF NOT EXISTS phonix_private.v2_stock_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL, request_id uuid NOT NULL,
 side text NOT NULL CHECK(side IN ('buy','sell')), username text NOT NULL, company text NOT NULL,
 shares integer NOT NULL CHECK(shares>0), total_crs numeric(24,2) NOT NULL CHECK(total_crs>0),
 created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, lease_until timestamptz, lease_token uuid,
 attempts integer NOT NULL DEFAULT 0, next_attempt timestamptz NOT NULL DEFAULT now(), UNIQUE(actor_id,request_id)
);
ALTER TABLE phonix_private.v2_stock_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_stock_notifications FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION phonix_private.v2_enqueue_stock_notification() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.kind IN ('stock_buy','stock_sell') THEN
  INSERT INTO phonix_private.v2_stock_notifications(actor_id,request_id,side,username,company,shares,total_crs)
  SELECT NEW.actor_id,NEW.request_id,substring(NEW.kind from 7),a.username,s.company_name,(NEW.payload->>'shares')::int,(NEW.result->>'amount_crs')::numeric
  FROM phonix_private.v2_accounts a JOIN phonix_private.v2_stock_catalog s ON s.stock_id=(NEW.payload->>'target')::uuid
  WHERE a.auth_user_id=NEW.actor_id ON CONFLICT(actor_id,request_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_enqueue_stock_notification() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS v2_enqueue_stock_notification ON phonix_private.v2_operations;
CREATE TRIGGER v2_enqueue_stock_notification AFTER INSERT ON phonix_private.v2_operations FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_enqueue_stock_notification();
CREATE OR REPLACE FUNCTION public.phonix_stock_notifications_claim() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE claimed jsonb;
BEGIN
 WITH next AS (SELECT id FROM phonix_private.v2_stock_notifications WHERE sent_at IS NULL AND attempts<10 AND next_attempt<=now() AND (lease_until IS NULL OR lease_until<now()) ORDER BY created_at LIMIT 5 FOR UPDATE SKIP LOCKED),
 changed AS (UPDATE phonix_private.v2_stock_notifications n SET lease_until=now()+interval '2 minutes',lease_token=gen_random_uuid(),attempts=attempts+1 FROM next WHERE n.id=next.id RETURNING n.*)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'lease',lease_token,'side',side,'username',username,'company',company,'shares',shares,'total',total_crs::text)),'[]'::jsonb) INTO claimed FROM changed;
 RETURN claimed;
END $$;
CREATE OR REPLACE FUNCTION public.phonix_stock_notifications_ack(p_id uuid,p_lease uuid,p_sent boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE phonix_private.v2_stock_notifications SET sent_at=CASE WHEN p_sent THEN now() ELSE NULL END,lease_until=NULL,lease_token=NULL,next_attempt=now()+interval '5 minutes' WHERE id=p_id AND lease_token=p_lease AND sent_at IS NULL;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.phonix_stock_notifications_claim(),public.phonix_stock_notifications_ack(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.phonix_stock_notifications_claim(),public.phonix_stock_notifications_ack(uuid,uuid,boolean) TO service_role;
