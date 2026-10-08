CREATE OR REPLACE FUNCTION public.purchase_regional_card(p_profile_id uuid, p_password text, p_product_id text) RETURNS public.cards LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE buyer public.profiles; product public.card_products; issued public.cards; cost numeric; number text;
BEGIN
 SELECT * INTO buyer FROM public.profiles WHERE id=p_profile_id FOR UPDATE;
 IF buyer.id IS NULL OR buyer.password IS NULL OR buyer.password <> p_password THEN RAISE EXCEPTION 'Incorrect account password'; END IF;
 SELECT * INTO product FROM public.card_products WHERE id=p_product_id AND is_active;
 IF product.id IS NULL THEN RAISE EXCEPTION 'This card is unavailable'; END IF;
 cost:=round(product.price_usd*public.card_currency_rate(buyer.club_name),2);
 IF buyer.balance<cost THEN RAISE EXCEPTION 'Insufficient account balance to purchase this card'; END IF;
 number:=(CASE WHEN product.network='visa' THEN '4' ELSE '5' END)||lpad((floor(random()*1000000000000000)::bigint)::text,15,'0');
 INSERT INTO public.cards(profile_id,type,card_number,expiry_month,expiry_year,cvv,cardholder_name,color,nickname,balance,product_id) VALUES(buyer.id,'debit_'||product.network,number,to_char(now(),'MM'),to_char(now()+interval '4 years','YY'),lpad((floor(random()*900)+100)::text,3,'0'),upper(buyer.username),'from-primary to-primary-glow',product.name,0,product.id) RETURNING * INTO issued;
 UPDATE public.profiles SET balance=balance-cost WHERE id=buyer.id;
 INSERT INTO public.transactions(profile_id,type,amount,recipient_username,sender_username,transaction_id,source) VALUES(buyer.id,'sent',cost,product.name||' (Card purchase)',buyer.username,'CARD-'||gen_random_uuid()::text,'card_purchase');
 RETURN issued;
END $$;
COMMENT ON COLUMN public.card_products.price_usd IS 'Card price in CRS (column name kept for compatibility)';