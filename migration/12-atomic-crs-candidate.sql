-- Private candidate settlement engine. No browser execution grants.
-- Transfer pricing here is gross=net (no fees); confirm CRS-only fee/tariff
-- policy before exposing it. Stock catalog prices are archived CRS prices.
BEGIN;
CREATE TABLE phonix_private.v2_stock_catalog (
 stock_id uuid PRIMARY KEY, ticker text NOT NULL, company_name text NOT NULL,
 price_crs numeric(24,2) NOT NULL CHECK(price_crs>0), active boolean NOT NULL
);
INSERT INTO phonix_private.v2_stock_catalog(stock_id,ticker,company_name,price_crs,active)
SELECT id,ticker,company_name,round(current_price,2),coalesce(is_active,false)
FROM public.stocks WHERE current_price>0 AND round(current_price,2)>0;
CREATE TABLE phonix_private.v2_stock_holdings (
 owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 stock_id uuid NOT NULL REFERENCES phonix_private.v2_stock_catalog(stock_id),
 shares integer NOT NULL CHECK(shares BETWEEN 1 AND 500),
 avg_price_crs numeric(30,8) NOT NULL CHECK(avg_price_crs>0),
 PRIMARY KEY(owner_id,stock_id)
);
CREATE TABLE phonix_private.v2_cards (
 card_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES phonix_private.v2_accounts(auth_user_id),
 balance_crs numeric(24,2) NOT NULL DEFAULT 0 CHECK(balance_crs>=0),
 active boolean NOT NULL DEFAULT true
);
CREATE TABLE phonix_private.v2_operations (
 actor_id uuid NOT NULL, request_id uuid NOT NULL, kind text NOT NULL,
 payload jsonb NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_id,request_id)
);
CREATE TABLE phonix_private.v2_account_journal (
 event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL,
 actor_id uuid, request_id uuid, kind text NOT NULL, before_crs numeric(24,2) NOT NULL,
 after_crs numeric(24,2) NOT NULL, delta_crs numeric(25,2) GENERATED ALWAYS AS (after_crs-before_crs) STORED,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE phonix_private.v2_stock_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_stock_holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE phonix_private.v2_account_journal ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phonix_private.v2_stock_catalog,phonix_private.v2_stock_holdings,phonix_private.v2_cards,phonix_private.v2_operations,phonix_private.v2_account_journal FROM PUBLIC,anon,authenticated,service_role;

-- Authoritative journal captures any account balance mutation, including admin restore.
CREATE FUNCTION phonix_private.v2_journal_balance() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.balance IS DISTINCT FROM NEW.balance THEN
 INSERT INTO phonix_private.v2_account_journal(owner_id,actor_id,request_id,kind,before_crs,after_crs)
 VALUES(NEW.auth_user_id,auth.uid(),nullif(current_setting('phonix.operation_id',true),'')::uuid,
 coalesce(nullif(current_setting('phonix.operation_kind',true),''),'balance_adjustment'),OLD.balance,NEW.balance);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_journal_balance() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER v2_account_balance_journal AFTER UPDATE OF balance ON phonix_private.v2_accounts
FOR EACH ROW EXECUTE FUNCTION phonix_private.v2_journal_balance();

-- Private engine: actor derived from the authenticated identity; no caller-supplied owner.
CREATE FUNCTION phonix_private.v2_settle(p_request uuid,p_kind text,p_target uuid,p_amount numeric,p_shares integer DEFAULT NULL,p_expected_price numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); a phonix_private.v2_accounts; b phonix_private.v2_accounts;
 c phonix_private.v2_cards; stock phonix_private.v2_stock_catalog; holding phonix_private.v2_stock_holdings;
 payload jsonb; prior phonix_private.v2_operations; res jsonb; total numeric(24,2);
 next_shares integer; next_avg numeric(30,8); old_shares integer; old_avg numeric(30,8);
BEGIN
 IF actor IS NULL OR p_request IS NULL OR p_target IS NULL OR p_kind IS NULL OR
 p_kind NOT IN ('transfer','stock_buy','stock_sell','card_deposit','card_withdraw') THEN RAISE EXCEPTION 'Invalid operation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=actor AND deleted_at IS NULL AND NOT is_anonymous AND (banned_until IS NULL OR banned_until<=now())) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 payload:=jsonb_build_object('kind',p_kind,'target',p_target,'amount',p_amount,'shares',p_shares,'expected_price',p_expected_price);
 PERFORM pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request::text,0));
 SELECT * INTO prior FROM phonix_private.v2_operations WHERE actor_id=actor AND request_id=p_request;
 IF FOUND THEN
  IF prior.payload<>payload THEN RAISE EXCEPTION 'Request ID already used for different operation'; END IF;
  RETURN prior.result;
 END IF;
 IF p_kind='transfer' THEN
   IF actor=p_target THEN RAISE EXCEPTION 'Cannot transfer to yourself'; END IF;
   -- Stable lock order prevents opposite-direction transfers deadlocking.
   PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id IN (actor,p_target) ORDER BY auth_user_id FOR UPDATE;
   SELECT * INTO b FROM phonix_private.v2_accounts WHERE auth_user_id=p_target;
   IF NOT FOUND THEN RAISE EXCEPTION 'Recipient not found'; END IF;
 ELSE
   PERFORM 1 FROM phonix_private.v2_accounts WHERE auth_user_id=actor FOR UPDATE;
 END IF;
 SELECT * INTO a FROM phonix_private.v2_accounts WHERE auth_user_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
 PERFORM set_config('phonix.operation_id',p_request::text,true);
 PERFORM set_config('phonix.operation_kind',p_kind,true);
 IF p_kind IN ('transfer','card_deposit','card_withdraw') THEN
   IF p_amount IS NULL OR p_amount::text IN ('NaN','Infinity','-Infinity') OR p_amount<=0 OR p_amount<>round(p_amount,2) OR p_amount>=1e22 THEN RAISE EXCEPTION 'Invalid CRS amount'; END IF;
   total:=p_amount;
 END IF;
 IF p_kind='transfer' THEN
   IF a.balance<total THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
   UPDATE phonix_private.v2_accounts SET balance=balance-total WHERE auth_user_id=actor;
   UPDATE phonix_private.v2_accounts SET balance=balance+total WHERE auth_user_id=p_target;
   res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'amount_crs',total::text,'balance_crs',(a.balance-total)::text);
 ELSIF p_kind IN ('stock_buy','stock_sell') THEN
   IF p_shares IS NULL OR p_shares NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Invalid shares'; END IF;
   SELECT * INTO stock FROM phonix_private.v2_stock_catalog WHERE stock_id=p_target AND active FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable'; END IF;
   IF p_expected_price IS DISTINCT FROM stock.price_crs THEN RAISE EXCEPTION 'Price changed; refresh quote'; END IF;
   total:=stock.price_crs*p_shares;
   SELECT * INTO holding FROM phonix_private.v2_stock_holdings WHERE owner_id=actor AND stock_id=p_target;
   old_shares:=coalesce(holding.shares,0);old_avg:=coalesce(holding.avg_price_crs,0);
   IF p_kind='stock_buy' THEN
     IF a.balance<total THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
     next_shares:=old_shares+p_shares;
     IF next_shares>500 THEN RAISE EXCEPTION 'Maximum 500 shares'; END IF;
     next_avg:=(old_avg*old_shares+total)/next_shares;
     INSERT INTO phonix_private.v2_stock_holdings(owner_id,stock_id,shares,avg_price_crs) VALUES(actor,p_target,next_shares,next_avg)
     ON CONFLICT(owner_id,stock_id) DO UPDATE SET shares=excluded.shares,avg_price_crs=excluded.avg_price_crs;
     UPDATE phonix_private.v2_accounts SET balance=balance-total WHERE auth_user_id=actor;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'shares',next_shares,'amount_crs',total::text,'balance_crs',(a.balance-total)::text);
   ELSE
     IF old_shares<p_shares THEN RAISE EXCEPTION 'Insufficient shares'; END IF;
     next_shares:=old_shares-p_shares;
     IF next_shares=0 THEN DELETE FROM phonix_private.v2_stock_holdings WHERE owner_id=actor AND stock_id=p_target;
     ELSE UPDATE phonix_private.v2_stock_holdings SET shares=next_shares WHERE owner_id=actor AND stock_id=p_target; END IF;
     UPDATE phonix_private.v2_accounts SET balance=balance+total WHERE auth_user_id=actor;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'shares',next_shares,'amount_crs',total::text,'balance_crs',(a.balance+total)::text);
   END IF;
 ELSE
   SELECT * INTO c FROM phonix_private.v2_cards WHERE card_id=p_target AND owner_id=actor AND active FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Card unavailable'; END IF;
   IF p_kind='card_deposit' THEN
     IF a.balance<total THEN RAISE EXCEPTION 'Insufficient CRS'; END IF;
     UPDATE phonix_private.v2_accounts SET balance=balance-total WHERE auth_user_id=actor;
     UPDATE phonix_private.v2_cards SET balance_crs=balance_crs+total WHERE card_id=p_target;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'amount_crs',total::text,'balance_crs',(a.balance-total)::text,'card_crs',(c.balance_crs+total)::text);
   ELSE
     IF c.balance_crs<total THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
     UPDATE phonix_private.v2_cards SET balance_crs=balance_crs-total WHERE card_id=p_target;
     UPDATE phonix_private.v2_accounts SET balance=balance+total WHERE auth_user_id=actor;
     res:=jsonb_build_object('request_id',p_request,'kind',p_kind,'amount_crs',total::text,'balance_crs',(a.balance+total)::text,'card_crs',(c.balance_crs-total)::text);
   END IF;
 END IF;
 INSERT INTO phonix_private.v2_operations(actor_id,request_id,kind,payload,result) VALUES(actor,p_request,p_kind,payload,res);
 PERFORM set_config('phonix.operation_id','',true);
 PERFORM set_config('phonix.operation_kind','',true);
 RETURN res;
END $$;
REVOKE ALL ON FUNCTION phonix_private.v2_settle(uuid,text,uuid,numeric,integer,numeric) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
