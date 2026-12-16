-- Synthetic merchant regression checks. Run ONLY inside an outer transaction
-- after restoration drafts 07/08, and end that outer transaction with ROLLBACK.
-- No real user's credentials, API keys, balances or checkouts are used.
create temp table merchant_test_state(name text primary key,value jsonb) on commit drop;
grant all on merchant_test_state to authenticated,anon,service_role;
insert into auth.users(id,email,aud,role,encrypted_password,email_confirmed_at,is_anonymous,raw_app_meta_data,raw_user_meta_data)
values
 ('e8100000-0000-4000-8000-000000000001','merchant-fixture@phonixpay.invalid','authenticated','authenticated',extensions.crypt('Fixture-only-password',extensions.gen_salt('bf')),now(),false,'{}','{}'),
 ('e8100000-0000-4000-8000-000000000002','buyer-fixture@phonixpay.invalid','authenticated','authenticated',extensions.crypt('Fixture-only-password',extensions.gen_salt('bf')),now(),false,'{}','{}'),
 ('e8100000-0000-4000-8000-000000000003','outsider-fixture@phonixpay.invalid','authenticated','authenticated',extensions.crypt('Fixture-only-password',extensions.gen_salt('bf')),now(),false,'{}','{}');
insert into phonix_private.v2_accounts(auth_user_id,username,region,balance,account_type) values
 ('e8100000-0000-4000-8000-000000000001','MerchantFixtureRestore','RCC',0,'business'),
 ('e8100000-0000-4000-8000-000000000002','BuyerFixtureRestore','RCC',1000,'checking'),
 ('e8100000-0000-4000-8000-000000000003','OutsiderFixtureRestore','RCC',0,'business');
insert into phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits)
 values('merchant-test-product','RCC','Test product',0,'visa',2,10,'Fixture');
insert into phonix_private.v2_cards(card_id,owner_id,balance_crs,active,product_id,type,nickname,card_number,cvv,expiry_month,expiry_year)
 values('e8200000-0000-4000-8000-000000000001','e8100000-0000-4000-8000-000000000002',500,true,'merchant-test-product','debit_visa','Fixture card','4000000000000069','123','12','99');

set local role authenticated;
do $$declare r jsonb; req uuid:=gen_random_uuid(); begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 r:=public.phonix_checkout_save(req,null,'{"product_name":"Fixture product","store_name":"Fixture Store","price":"100.00","category":"Digital Products","payment_methods":{"wallet":{"enabled":true},"cards":{"enabled":true}}}');
 if r is distinct from public.phonix_checkout_save(req,null,'{"product_name":"Fixture product","store_name":"Fixture Store","price":"100.00","category":"Digital Products","payment_methods":{"wallet":{"enabled":true},"cards":{"enabled":true}}}') then raise exception 'Checkout create replay returned different result'; end if;
 insert into merchant_test_state values('checkout',r->'checkout');
 if r->'checkout'->>'price' is distinct from '100.00' then raise exception 'Checkout price is not an exact decimal string'; end if;
 begin perform * from phonix_private.v2_checkouts; raise exception 'Direct table access unexpectedly allowed'; exception when insufficient_privilege then null; end;
 begin perform public.phonix_api_dispatch('ppay_'||repeat('0',64),'list-checkouts','{}'); raise exception 'Authenticated user called service-only API dispatcher'; exception when insufficient_privilege then null; end;
 begin perform public.phonix_checkout_save(gen_random_uuid(),null,'{"product_name":"NaN","store_name":"Fixture","price":"NaN"}'); raise exception 'Invalid amount accepted'; exception when raise_exception then if sqlerrm='Invalid amount accepted' then raise; end if; end;
end $$;
reset role;

set local role anon;
do $$declare c jsonb; result jsonb; begin
 perform set_config('request.jwt.claim.sub','',true);
 select value into c from merchant_test_state where name='checkout';
 result:=public.phonix_checkout_get(c->>'checkout_code');
 if result ? 'owner_id' or result ? 'profile_id' or result ? 'api_key' or result ? 'key_hash' then raise exception 'Public checkout exposes private fields'; end if;
 if result->>'price' is distinct from '100.00' then raise exception 'Public quote mismatch'; end if;
 begin perform public.phonix_checkout_save(gen_random_uuid(),null,'{}'); raise exception 'Anonymous checkout mutation accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
do $$declare c jsonb; r jsonb; req uuid:=gen_random_uuid(); begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000003',true);
 select value into c from merchant_test_state where name='checkout';
 begin perform public.phonix_checkout_status(gen_random_uuid(),(c->>'id')::uuid,'delete'); raise exception 'Wrong owner deleted checkout'; exception when raise_exception then if sqlerrm='Wrong owner deleted checkout' then raise; end if; end;
 begin perform public.phonix_checkout_save(gen_random_uuid(),(c->>'id')::uuid,'{"price":"1.00"}'); raise exception 'Wrong owner edited checkout'; exception when raise_exception then if sqlerrm='Wrong owner edited checkout' then raise; end if; end;
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000002',true);
 begin perform public.phonix_checkout_pay(gen_random_uuid(),c->>'checkout_code',null,99,'{}'); raise exception 'Stale quote was accepted'; exception when raise_exception then if sqlerrm='Stale quote was accepted' then raise; end if; end;
 r:=public.phonix_checkout_pay(req,c->>'checkout_code',null,100,'{"contact":"fixture@invalid"}');
 if r is distinct from public.phonix_checkout_pay(req,c->>'checkout_code',null,100,'{"contact":"fixture@invalid"}') then raise exception 'Payment replay changed result'; end if;
 if r->>'amount_crs' is distinct from '100.00' then raise exception 'Wrong wallet charge'; end if;
 begin perform public.phonix_checkout_pay(req,c->>'checkout_code',null,100,'{"contact":"changed@invalid"}'); raise exception 'Reused request accepted different payload'; exception when raise_exception then if sqlerrm='Reused request accepted different payload' then raise; end if; end;
 r:=public.phonix_checkout_pay(gen_random_uuid(),c->>'checkout_code','e8200000-0000-4000-8000-000000000001',100,'{}');
 if r->>'amount_crs' is distinct from '90.00' or r->>'merchant_crs' is distinct from '88.20' or r->>'cashback_crs' is distinct from '1.80' then raise exception 'Card benefits settlement mismatch'; end if;
end $$;
reset role;
do $$begin
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000001')<>188.20 then raise exception 'Merchant credit was not atomic/exact'; end if;
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000002')<>900 then raise exception 'Wallet payer balance mismatch'; end if;
 if (select balance_crs from phonix_private.v2_cards where card_id='e8200000-0000-4000-8000-000000000001')<>411.80 then raise exception 'Card payer balance mismatch'; end if;
 if (select count(*) from phonix_private.v2_checkout_payments where merchant_id='e8100000-0000-4000-8000-000000000001')<>2 then raise exception 'Replay created duplicate payment'; end if;
 if (select count(*) from phonix_private.v2_account_journal where owner_id='e8100000-0000-4000-8000-000000000001' and entry_type='sale')<>2 then raise exception 'Checkout sale missing from Home activity'; end if;
end $$;

-- Due payroll pays at most once across distinct request IDs.
set local role authenticated;
do $$declare r jsonb; begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 r:=public.phonix_employee_save(gen_random_uuid(),null,'{"username":"BuyerFixtureRestore","amount":"25.00","frequency":"daily","role_title":"Test"}');
 insert into merchant_test_state values('employee',r->'employee');
end $$;
reset role;
update phonix_private.v2_employees set next_payout_at=now()-interval '1 day' where business_id='e8100000-0000-4000-8000-000000000001';
set local role authenticated;
do $$declare r jsonb; req uuid:=gen_random_uuid(); begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 r:=public.phonix_payroll_run(req);
 if r->>'paid' is distinct from '1' then raise exception 'Due payroll not paid'; end if;
 if r is distinct from public.phonix_payroll_run(req) then raise exception 'Payroll replay changed'; end if;
 if public.phonix_payroll_run(gen_random_uuid())->>'paid' is distinct from '0' then raise exception 'Payroll paid twice for one due period'; end if;
end $$;
reset role;
do $$begin
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000001')<>163.20 then raise exception 'Payroll employer balance mismatch'; end if;
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000002')<>925 then raise exception 'Payroll employee balance mismatch'; end if;
end $$;

-- Generate synthetic API credentials in the transaction; never print them.
set local role authenticated;
do $$declare settings jsonb; begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 insert into merchant_test_state values('merchant_key',public.phonix_api_key_rotate());
 settings:=public.phonix_api_settings();
 if settings ? 'api_key' or settings ? 'key_hash' then raise exception 'API settings leaked secret'; end if;
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000003',true);
 insert into merchant_test_state values('outsider_key',public.phonix_api_key_rotate());
end $$;
reset role;
set local role service_role;
do $$declare key text; other_key text; c jsonb; r jsonb; begin
 perform set_config('request.jwt.claim.sub','',true);
 select value->>'api_key' into key from merchant_test_state where name='merchant_key';
 select value->>'api_key' into other_key from merchant_test_state where name='outsider_key';
 select value into c from merchant_test_state where name='checkout';
 r:=public.phonix_api_dispatch(key,'create-payment',jsonb_build_object('checkout_code',c->>'checkout_code','reference','fixture-order-1','metadata','{"order":1}'::jsonb));
 insert into merchant_test_state values('api_session',r);
 if r is distinct from public.phonix_api_dispatch(key,'create-payment',jsonb_build_object('checkout_code',c->>'checkout_code','reference','fixture-order-1','metadata','{"order":1}'::jsonb)) then raise exception 'API create reference replay changed session'; end if;
 begin perform public.phonix_api_dispatch(key,'create-payment',jsonb_build_object('checkout_code',c->>'checkout_code','reference','fixture-order-1','metadata','{"order":2}'::jsonb)); raise exception 'API reference reused for another request'; exception when raise_exception then if sqlerrm='API reference reused for another request' then raise; end if; end;
 begin perform public.phonix_api_dispatch(other_key,'verify-payment',jsonb_build_object('payment_id',r->>'id')); raise exception 'API key read another merchant payment'; exception when raise_exception then if sqlerrm='API key read another merchant payment' then raise; end if; end;
end $$;
reset role;
-- An API quote remains fixed if the merchant edits the checkout later.
set local role authenticated;
do $$declare c jsonb; begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 select value into c from merchant_test_state where name='checkout';
 perform public.phonix_checkout_save(gen_random_uuid(),(c->>'id')::uuid,'{"price":"105.00","product_name":"Edited product"}');
end $$;
reset role;
set local role anon;
do $$declare s jsonb; result jsonb; begin
 perform set_config('request.jwt.claim.sub','',true);
 select value into s from merchant_test_state where name='api_session';
 result:=public.phonix_api_payment_get((s->>'id')::uuid);
 if result->>'price' is distinct from '100.00' or result ? 'metadata' or result ? 'payer_name' then raise exception 'Public API quote incorrect or leaked private metadata'; end if;
end $$;
reset role;
set local role authenticated;
do $$declare c jsonb; s jsonb; r jsonb; req uuid:=gen_random_uuid(); begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000002',true);
 select value into c from merchant_test_state where name='checkout'; select value into s from merchant_test_state where name='api_session';
 r:=public.phonix_checkout_pay(req,c->>'checkout_code',null,100,jsonb_build_object('api_payment_id',s->>'id'));
 if r->>'product_name' is distinct from 'Fixture product' then raise exception 'API receipt lost original product quote'; end if;
 if r is distinct from public.phonix_checkout_pay(req,c->>'checkout_code',null,100,jsonb_build_object('api_payment_id',s->>'id')) then raise exception 'API settlement replay changed'; end if;
 begin perform public.phonix_checkout_pay(gen_random_uuid(),c->>'checkout_code',null,100,jsonb_build_object('api_payment_id',s->>'id')); raise exception 'Completed API session charged twice'; exception when raise_exception then if sqlerrm='Completed API session charged twice' then raise; end if; end;
end $$;
reset role;
set local role service_role;
do $$declare key text; s jsonb; r jsonb; begin
 perform set_config('request.jwt.claim.sub','',true);
 select value->>'api_key' into key from merchant_test_state where name='merchant_key'; select value into s from merchant_test_state where name='api_session';
 r:=public.phonix_api_dispatch(key,'verify-payment',jsonb_build_object('payment_id',s->>'id'));
 if r->>'status' is distinct from 'completed' or r->>'paid_amount' is distinct from '100.00' or r->>'receipt_id' is null then raise exception 'API verify did not reflect committed settlement'; end if;
end $$;
reset role;
do $$begin
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000001')<>263.20 then raise exception 'API merchant settlement mismatch'; end if;
 if (select balance from phonix_private.v2_accounts where auth_user_id='e8100000-0000-4000-8000-000000000002')<>825 then raise exception 'API payer settlement mismatch'; end if;
 if (select count(*) from phonix_private.v2_checkout_payments where merchant_id='e8100000-0000-4000-8000-000000000001')<>3 then raise exception 'API replay duplicated settlement'; end if;
 if exists(select 1 from phonix_private.v2_operations where actor_id in('e8100000-0000-4000-8000-000000000001','e8100000-0000-4000-8000-000000000003') and result::text like '%ppay_%') then raise exception 'Raw API secret retained in operation receipt'; end if;
end $$;

-- Stopped/suspended merchants cannot continue accepting money.
update phonix_private.v2_accounts set status='suspended' where auth_user_id='e8100000-0000-4000-8000-000000000001';
set local role authenticated;
do $$declare c jsonb; begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000002',true);
 select value into c from merchant_test_state where name='checkout';
 begin perform public.phonix_checkout_pay(gen_random_uuid(),c->>'checkout_code',null,105,'{}'); raise exception 'Suspended merchant accepted payment'; exception when raise_exception then if sqlerrm='Suspended merchant accepted payment' then raise; end if; end;
end $$;
reset role;
update phonix_private.v2_accounts set status='active' where auth_user_id='e8100000-0000-4000-8000-000000000001';
set local role authenticated;
do $$begin
 perform set_config('request.jwt.claim.sub','e8100000-0000-4000-8000-000000000001',true);
 perform public.phonix_api_key_revoke();
end $$;
reset role;
set local role service_role;
do $$declare key text; begin
 perform set_config('request.jwt.claim.sub','',true);
 select value->>'api_key' into key from merchant_test_state where name='merchant_key';
 begin perform public.phonix_api_dispatch(key,'list-checkouts','{}'); raise exception 'Revoked API key remained valid'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Merchant ownership, exact settlement, card benefits, replay, payroll, API quotes and revocation checks passed' as result;
