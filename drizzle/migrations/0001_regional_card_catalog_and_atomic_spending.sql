CREATE TABLE public.card_products (
 id text PRIMARY KEY, region text NOT NULL, name text NOT NULL, price_usd numeric NOT NULL DEFAULT 10 CHECK (price_usd >= 0), network text NOT NULL DEFAULT 'mastercard' CHECK (network IN ('visa','mastercard')), cashback_percent numeric NOT NULL DEFAULT 0 CHECK (cashback_percent BETWEEN 0 AND 25), discount_percent numeric NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 50), benefits text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true
);
GRANT SELECT ON public.card_products TO anon, authenticated;
GRANT ALL ON public.card_products TO service_role;
ALTER TABLE public.card_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public card catalog" ON public.card_products FOR SELECT USING (true);
ALTER TABLE public.cards ADD COLUMN product_id text REFERENCES public.card_products(id), ADD COLUMN spent_crs numeric NOT NULL DEFAULT 0, ADD COLUMN cashback_crs numeric NOT NULL DEFAULT 0, ADD COLUMN discounted_crs numeric NOT NULL DEFAULT 0, ADD COLUMN payments_count integer NOT NULL DEFAULT 0, ADD COLUMN last_spent_at timestamptz;
CREATE FUNCTION public.card_currency_rate(club text) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path=public AS $$ SELECT CASE lower(trim(regexp_replace(coalesce(club,''), '\s*city\s*$', '', 'i'))) WHEN 'iq' THEN 277.8 WHEN 'cc' THEN 0.0002778/0.00000094 WHEN 'sus' THEN 0.0002778/0.00000084 WHEN 'rlc' THEN 0.0002778/0.00000071 WHEN 'rsc' THEN 0.0002778/0.00000071 WHEN 'mlc' THEN 0.0002778/0.00000064 WHEN 'adb' THEN 0.0002778/0.00000028 WHEN 'huz' THEN 0.0002778/0.00000022 WHEN 'qi' THEN 3.45 ELSE 1 END $$;
CREATE FUNCTION public.purchase_regional_card(p_profile_id uuid, p_password text, p_product_id text) RETURNS public.cards LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE buyer public.profiles; product public.card_products; issued public.cards; cost numeric; number text;
BEGIN
 SELECT * INTO buyer FROM public.profiles WHERE id=p_profile_id FOR UPDATE;
 IF buyer.id IS NULL OR buyer.password IS NULL OR buyer.password <> p_password THEN RAISE EXCEPTION 'Incorrect account password'; END IF;
 SELECT * INTO product FROM public.card_products WHERE id=p_product_id AND is_active;
 IF product.id IS NULL THEN RAISE EXCEPTION 'This card is unavailable'; END IF;
 cost:=round(product.price_usd/0.0002778*public.card_currency_rate(buyer.club_name),2);
 IF buyer.balance<cost THEN RAISE EXCEPTION 'Insufficient account balance to purchase this card'; END IF;
 number:=(CASE WHEN product.network='visa' THEN '4' ELSE '5' END)||lpad((floor(random()*1000000000000000)::bigint)::text,15,'0');
 INSERT INTO public.cards(profile_id,type,card_number,expiry_month,expiry_year,cvv,cardholder_name,color,nickname,balance,product_id) VALUES(buyer.id,'debit_'||product.network,number,to_char(now(),'MM'),to_char(now()+interval '4 years','YY'),lpad((floor(random()*900)+100)::text,3,'0'),upper(buyer.username),'from-primary to-primary-glow',product.name,0,product.id) RETURNING * INTO issued;
 UPDATE public.profiles SET balance=balance-cost WHERE id=buyer.id;
 INSERT INTO public.transactions(profile_id,type,amount,recipient_username,sender_username,transaction_id,source) VALUES(buyer.id,'sent',cost,product.name||' (Card purchase)',buyer.username,'CARD-'||gen_random_uuid()::text,'card_purchase');
 RETURN issued;
END $$;
REVOKE ALL ON FUNCTION public.purchase_regional_card(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purchase_regional_card(uuid,text,text) TO anon,authenticated,service_role;
CREATE FUNCTION public.update_card_product(p_profile_id uuid,p_password text,p_id text,p_cashback numeric,p_discount numeric,p_benefits text,p_active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id OR r.user_id=p.user_id WHERE p.id=p_profile_id AND p.password=p_password AND p.password IS NOT NULL AND r.role='admin') THEN RAISE EXCEPTION 'Admin password verification failed'; END IF;
 IF p_cashback NOT BETWEEN 0 AND 25 OR p_discount NOT BETWEEN 0 AND 50 OR length(p_benefits)>2000 THEN RAISE EXCEPTION 'Invalid benefit settings'; END IF;
 UPDATE public.card_products SET cashback_percent=p_cashback,discount_percent=p_discount,benefits=p_benefits,is_active=p_active WHERE id=p_id;
END $$;
REVOKE ALL ON FUNCTION public.update_card_product(uuid,text,text,numeric,numeric,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_card_product(uuid,text,text,numeric,numeric,text,boolean) TO anon,authenticated,service_role;
CREATE FUNCTION public.charge_card_atomic(p_card_number text,p_month text,p_year text,p_cvv text,p_amount_crs numeric,p_merchant_id uuid,p_description text,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE card public.cards; owner public.profiles; merchant public.profiles; product public.card_products; discounted numeric; cashback numeric; cost numeric; credit numeric; discount numeric:=0; cashback_rate numeric:=0; tx text;
BEGIN
 IF p_amount_crs IS NULL OR p_amount_crs<=0 OR p_amount_crs>1000000000 THEN RAISE EXCEPTION 'Invalid payment amount'; END IF;
 -- Lock profiles in a stable order to serialize merchant credits and card debits.
 SELECT * INTO card FROM public.cards WHERE regexp_replace(card_number,'\D','','g')=regexp_replace(p_card_number,'\D','','g') LIMIT 1;
 IF card.id IS NULL THEN RAISE EXCEPTION 'This card is not a PhonixPay card'; END IF;
 PERFORM id FROM public.profiles WHERE id IN (card.profile_id,p_merchant_id) ORDER BY id FOR UPDATE;
 SELECT * INTO owner FROM public.profiles WHERE id=card.profile_id;
 SELECT * INTO merchant FROM public.profiles WHERE id=p_merchant_id;
 SELECT * INTO card FROM public.cards WHERE id=card.id FOR UPDATE;
 IF merchant.id IS NULL OR owner.id IS NULL THEN RAISE EXCEPTION 'Account not found'; END IF;
 IF NOT card.is_active THEN RAISE EXCEPTION 'This card is frozen'; END IF;
 IF lpad(p_month,2,'0')<>lpad(card.expiry_month,2,'0') OR right(p_year,2)<>right(card.expiry_year,2) OR p_cvv<>card.cvv THEN RAISE EXCEPTION 'Card details do not match'; END IF;
 IF to_date('20'||right(card.expiry_year,2)||lpad(card.expiry_month,2,'0'),'YYYYMM')+interval '1 month' <= now() THEN RAISE EXCEPTION 'This card has expired'; END IF;
 IF EXISTS(SELECT 1 FROM public.transactions WHERE transaction_id=p_reference AND source='checkout' AND profile_id=card.profile_id) THEN RETURN jsonb_build_object('ok',true,'cardType',card.type,'owner_id',owner.id,'idempotent',true); END IF;
 SELECT * INTO product FROM public.card_products WHERE id=card.product_id;
 IF product.id IS NOT NULL THEN discount:=product.discount_percent; cashback_rate:=product.cashback_percent; END IF;
 discounted:=round(p_amount_crs*(1-discount/100),8);
 cashback:=round(discounted*cashback_rate/100,8);
 cost:=round(discounted*public.card_currency_rate(owner.club_name),2);
 IF card.balance<cost THEN RAISE EXCEPTION 'Insufficient card funds'; END IF;
 credit:=round((discounted-cashback)*public.card_currency_rate(merchant.club_name),2);
 IF merchant.account_type='business' AND merchant.balance+credit>1000000*public.card_currency_rate(merchant.club_name) THEN RAISE EXCEPTION 'Merchant business balance limit reached'; END IF;
 UPDATE public.cards SET balance=balance-cost+round(cashback*public.card_currency_rate(owner.club_name),2),spent_crs=spent_crs+discounted,cashback_crs=cashback_crs+cashback,discounted_crs=discounted_crs+(p_amount_crs-discounted),payments_count=payments_count+1,last_spent_at=now() WHERE id=card.id;
 UPDATE public.profiles SET balance=balance+credit WHERE id=merchant.id;
 tx:=coalesce(p_reference,'CARDPAY-'||gen_random_uuid()::text);
 INSERT INTO public.transactions(profile_id,type,amount,recipient_username,sender_username,transaction_id,source) VALUES(owner.id,'sent',cost,merchant.username||' — '||p_description||' (Card •••• '||right(card.card_number,4)||')',owner.username,tx,'checkout'),(merchant.id,'received',credit,merchant.username,owner.username||' (Card •••• '||right(card.card_number,4)||')',tx,'checkout');
 IF cashback>0 THEN INSERT INTO public.transactions(profile_id,type,amount,recipient_username,sender_username,transaction_id,source) VALUES(owner.id,'received',round(cashback*public.card_currency_rate(owner.club_name),2),owner.username,product.name||' cashback',tx||'-CB','card_cashback'); END IF;
 RETURN jsonb_build_object('ok',true,'cardType',card.type,'owner_id',owner.id,'charged_crs',discounted,'cashback_crs',cashback,'discount_crs',p_amount_crs-discounted);
END $$;
REVOKE ALL ON FUNCTION public.charge_card_atomic(text,text,text,text,numeric,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.charge_card_atomic(text,text,text,text,numeric,uuid,text,text) TO service_role;
CREATE FUNCTION public.protect_card_product_stats() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF current_user IN ('anon','authenticated') THEN
 IF TG_OP='INSERT' AND (NEW.product_id IS NOT NULL OR NEW.spent_crs<>0 OR NEW.cashback_crs<>0 OR NEW.discounted_crs<>0 OR NEW.payments_count<>0) THEN RAISE EXCEPTION 'Regional cards must be purchased'; END IF;
 IF TG_OP='UPDATE' AND (NEW.product_id IS DISTINCT FROM OLD.product_id OR NEW.spent_crs<>OLD.spent_crs OR NEW.cashback_crs<>OLD.cashback_crs OR NEW.discounted_crs<>OLD.discounted_crs OR NEW.payments_count<>OLD.payments_count OR NEW.last_spent_at IS DISTINCT FROM OLD.last_spent_at) THEN RAISE EXCEPTION 'Card statistics are managed by payments'; END IF;
 END IF; RETURN NEW; END $$;
CREATE TRIGGER protect_regional_card_fields BEFORE INSERT OR UPDATE ON public.cards FOR EACH ROW EXECUTE FUNCTION public.protect_card_product_stats();