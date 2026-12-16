-- Run after merchant-restoration.sql in the same isolated transaction.
-- Verify original CRS pages and read-only receipts move only through an
-- administrator-approved identity mapping; no historical money is replayed.
insert into public.profiles(id,username,club_name) values
 ('e8400000-0000-4000-8000-000000000001','MerchantLegacyFixture','RCC City'),
 ('e8400000-0000-4000-8000-000000000002','UnverifiedLegacyFixture','RCC City');
insert into phonix_private.v2_legacy_balance_snapshot
 (legacy_profile_id,username,club_name,original_amount,preferred_currency,club_currency,effective_currency,effective_crs,club_crs)
 values('e8400000-0000-4000-8000-000000000001','MerchantLegacyFixture','RCC City',0,'CRS','CRS','CRS',0,0);
insert into phonix_private.v2_balance_restorations
 (legacy_profile_id,target_auth_id,approved_by,conversion_basis,amount_crs,previous_balance)
 values('e8400000-0000-4000-8000-000000000001','e8100000-0000-4000-8000-000000000001','e8100000-0000-4000-8000-000000000001','effective',0,0);
insert into public.checkouts(id,profile_id,product_name,price,currency,checkout_code,payment_methods) values
 ('e8500000-0000-4000-8000-000000000001','e8400000-0000-4000-8000-000000000001','Verified original CRS page',9.99,'CRS','LEGACY-FIXTURE-CRS','{"visa":{"apiKey":"synthetic-legacy-secret"}}'),
 ('e8500000-0000-4000-8000-000000000002','e8400000-0000-4000-8000-000000000001','Original non-CRS page',9.99,'USD','LEGACY-FIXTURE-USD','{}'),
 ('e8500000-0000-4000-8000-000000000003','e8400000-0000-4000-8000-000000000002','Unverified original page',9.99,'CRS','LEGACY-FIXTURE-UNVERIFIED','{}');
insert into public.checkout_payments(checkout_id,card_last_four,card_type,amount,status,payer_name) values
 ('e8500000-0000-4000-8000-000000000001','1234','debit_visa',9.99,'completed','Historical synthetic payer'),
 ('e8500000-0000-4000-8000-000000000001','1234','debit_visa',9.99,'failed','Historical synthetic payer'),
 ('e8500000-0000-4000-8000-000000000002','1234','debit_visa',9.99,'completed','Historical synthetic payer'),
 ('e8500000-0000-4000-8000-000000000003','1234','debit_visa',9.99,'completed','Historical synthetic payer');

set local role authenticated;
do $$declare result jsonb; repeated jsonb; sales jsonb; begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 result:=public.phonix_my_checkouts();
 repeated:=public.phonix_my_checkouts();
 if result is distinct from repeated then raise exception 'Legacy checkout import is not idempotent'; end if;
 if (select count(*) from jsonb_array_elements(result->'checkouts') c where c->>'checkout_code'='LEGACY-FIXTURE-CRS')<>1 then raise exception 'Verified original CRS checkout was not restored'; end if;
 if exists(select 1 from jsonb_array_elements(result->'checkouts') c where c->>'checkout_code' in ('LEGACY-FIXTURE-USD','LEGACY-FIXTURE-UNVERIFIED')) then raise exception 'Unverified/non-CRS checkout was assigned'; end if;
 if result::text like '%synthetic-legacy-secret%' then raise exception 'Original provider secret exposed in restored checkout'; end if;
 sales:=public.phonix_my_sales();
 if jsonb_array_length(sales->'sales')<>4 or jsonb_array_length(sales->'api_payments')<>1 then raise exception 'Sales overview omitted live or verified historic receipts'; end if;
 if (select count(*) from jsonb_array_elements(sales->'sales') s where (s->>'legacy')::boolean)<>1 then raise exception 'History included failed/unowned/non-CRS receipt'; end if;
 if (select sum((s->>'amount')::numeric) from jsonb_array_elements(sales->'sales') s)<>298.19 then raise exception 'Sales exact total mismatch'; end if;
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000002',true);
 if jsonb_array_length(public.phonix_my_sales()->'sales')<>0 then raise exception 'Buyer read merchant sales'; end if;
end $$;
reset role;
do $$begin
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000001')<>263.20 then raise exception 'Historic receipt replayed money'; end if;
 if (select count(*) from phonix_private.v2_checkout_payments where merchant_id='e8100000-0000-4000-8000-000000000001')<>3 then raise exception 'Historic receipt created a new settlement'; end if;
end $$;
select 'Verified legacy checkout import and read-only historical receipt checks passed' as result;
