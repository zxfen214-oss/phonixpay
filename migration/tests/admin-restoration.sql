-- Isolated-only administrator regression suite; caller owns BEGIN/ROLLBACK.
-- Synthetic identities are never added to a hosted project by this suite.
create temp table admin_test_state(name text primary key,value jsonb) on commit drop;
grant all on admin_test_state to authenticated,anon,service_role;
create or replace function pg_temp.admin_expect_error(p_sql text,p_fragment text)
returns void language plpgsql as $$
begin
 begin execute p_sql;
 exception when others then
  if position(lower(p_fragment) in lower(sqlerrm))=0 then raise exception 'Unexpected failure: % (expected %)',sqlerrm,p_fragment; end if;
  return;
 end;
 raise exception 'Expected rejection containing %',p_fragment;
end $$;

do $$declare admin_email text; begin
 -- Read the existing gate definition; do not duplicate the configured email in tests.
 admin_email:=substring(pg_get_functiondef('phonix_private.v2_is_admin()'::regprocedure) from $email$lower\(u\.email\)\s*=\s*'([^']+)'$email$);
 if admin_email is null then raise exception 'Cannot resolve original administrator gate for isolated fixture'; end if;
 insert into auth.users(id,email,aud,role,is_anonymous,raw_app_meta_data,raw_user_meta_data) values
  ('ea100000-0000-4000-8000-000000000001',admin_email,'authenticated','authenticated',false,'{}','{}'),
  ('ea100000-0000-4000-8000-000000000002','admin-target-fixture@example.invalid','authenticated','authenticated',false,'{}','{}'),
  ('ea100000-0000-4000-8000-000000000003','admin-spoof-fixture@example.invalid','authenticated','authenticated',false,'{"role":"admin","is_admin":true}','{"role":"admin","is_admin":true}'),
  ('ea100000-0000-4000-8000-000000000004','salary-fixture@example.invalid','authenticated','authenticated',false,'{}','{}'),
  ('ea100000-0000-4000-8000-000000000005','salary-insufficient-fixture@example.invalid','authenticated','authenticated',false,'{}','{}');
end $$;
insert into phonix_private.v2_accounts(auth_user_id,username,region,balance) values
 ('ea100000-0000-4000-8000-000000000001','RestorationAdminFixture','CC',0),
 ('ea100000-0000-4000-8000-000000000002','RestorationAdminTarget','CC',50.10),
 ('ea100000-0000-4000-8000-000000000003','RestorationAdminSpoof','CC',0),
 ('ea100000-0000-4000-8000-000000000004','RestorationSalaryFixture','CC',10),
 ('ea100000-0000-4000-8000-000000000005','RestorationSalarySkipped','CC',0);

-- Even an email matching the original gate needs its private assignment.
set local role authenticated;
select set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000001',true);
select pg_temp.admin_expect_error('select public.phonix_admin_snapshot()','Administrator');
reset role;
insert into phonix_private.v2_admins(auth_user_id) values('ea100000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000003',true);
select pg_temp.admin_expect_error('select public.phonix_admin_snapshot()','Administrator');
select pg_temp.admin_expect_error($sql$select public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000003','{"balance":"999"}','Spoofed metadata',0)$sql$,'Administrator');
select pg_temp.admin_expect_error('select public.phonix_admin_salary_run(gen_random_uuid())','Administrator');
reset role;
set local role anon;
select pg_temp.admin_expect_error('select public.phonix_admin_snapshot()','permission denied');
reset role;

set local role authenticated;
do $$declare request uuid:=gen_random_uuid(); result jsonb; snapshot jsonb; begin
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000001',true);
 result:=public.phonix_admin_account_update(request,'ea100000-0000-4000-8000-000000000002',
  '{"balance":"9007199254740993.01","region":"RSC City","account_type":"business"}','Synthetic precision regression',50.10);
 if result->>'balance_crs' is distinct from '9007199254740993.01' then raise exception 'Administrator balance lost cents above JavaScript safe integer'; end if;
 if result is distinct from public.phonix_admin_account_update(request,'ea100000-0000-4000-8000-000000000002',
  '{"balance":"9007199254740993.01","region":"RSC City","account_type":"business"}','Synthetic precision regression',50.10) then raise exception 'Administrator edit replay changed result'; end if;
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000002','{"balance":"1"}','Stale administrator edit',50.10)$sql$,'Balance changed');
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000002','{"balance":"1.001"}','Invalid precision',9007199254740993.01)$sql$,'Invalid balance');
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000002','{"balance":"NaN"}','Invalid amount',9007199254740993.01)$sql$,'Invalid balance');
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000001','{"status":"suspended"}','Self suspension')$sql$,'own administrator');
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000002','{"role":"admin"}','Unapproved role edit')$sql$,'Invalid account changes');
 insert into admin_test_state values('account_edit',result);
 snapshot:=public.phonix_admin_snapshot('RestorationAdminTarget');
 if snapshot->'users'->0->>'balance' is distinct from '9007199254740993.01' or snapshot->'users'->0->>'region' is distinct from 'RCC' then raise exception 'Administrator snapshot lost precision or RCC normalization'; end if;
end $$;
reset role;
do $$declare request uuid; begin
 select (value->>'request_id')::uuid into request from admin_test_state where name='account_edit';
 if (select count(*) from phonix_private.v2_admin_audit where request_id=request)<>1 then raise exception 'Admin replay duplicated audit record'; end if;
 if (select after_data->>'balance' from phonix_private.v2_admin_audit where request_id=request) is distinct from '9007199254740993.01' then raise exception 'Audit balance lost exact decimal'; end if;
 if (select count(*) from phonix_private.v2_account_journal where request_id=request)<>1 then raise exception 'Admin balance adjustment was not journaled once'; end if;
end $$;

-- Bank adjustments have the same guard and audit, and are visible only to owner.
insert into phonix_private.v2_banks(id,owner_id,bank_name,account_type,balance_crs) values
 ('ea200000-0000-4000-8000-000000000001','ea100000-0000-4000-8000-000000000002','Fixture bank','checking',0);
set local role authenticated;
do $$declare request uuid:=gen_random_uuid(); result jsonb; lookup jsonb; begin
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000001',true);
 result:=public.phonix_admin_bank_update(request,'ea200000-0000-4000-8000-000000000001','{"balance_crs":"9007199254740993.99","bank_name":"Renamed fixture bank","active":false}','Synthetic bank adjustment',0);
 if result->>'balance_crs' is distinct from '9007199254740993.99' then raise exception 'Bank balance lost cents'; end if;
 if result is distinct from public.phonix_admin_bank_update(request,'ea200000-0000-4000-8000-000000000001','{"balance_crs":"9007199254740993.99","bank_name":"Renamed fixture bank","active":false}','Synthetic bank adjustment',0) then raise exception 'Bank edit replay changed result'; end if;
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_bank_update(gen_random_uuid(),'ea200000-0000-4000-8000-000000000001','{"balance_crs":"1"}','Stale bank adjustment',0)$sql$,'Bank balance changed');
 insert into admin_test_state values('bank_edit',result);
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000002',true);
 lookup:=public.phonix_transaction_lookup(request::text);
 if jsonb_array_length(lookup->'items')<>1 or lookup->'items'->0->>'source' is distinct from 'bank' or lookup->'items'->0->>'delta_crs' is distinct from '9007199254740993.99' then raise exception 'Owner bank lookup missing exact journal'; end if;
 if not exists(select 1 from jsonb_array_elements(public.phonix_my_activity()->'items') x where x->>'request_id'=request::text and x->>'source'='bank') then raise exception 'Bank adjustment absent from Home activity'; end if;
 perform pg_temp.admin_expect_error('select public.phonix_transaction_lookup(''ea200000'')','complete transaction');
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000003',true);
 if jsonb_array_length(public.phonix_transaction_lookup(request::text)->'items')<>0 then raise exception 'Transaction lookup exposed another user'; end if;
 perform pg_temp.admin_expect_error($sql$select public.phonix_admin_bank_update(gen_random_uuid(),'ea200000-0000-4000-8000-000000000001','{"active":true}','Unauthorized bank change',0)$sql$,'Administrator');
end $$;
reset role;

-- Paused stock products remain visible when a user owns them.
insert into phonix_private.v2_stock_catalog(stock_id,ticker,company_name,price_crs,active) values
 ('ea300000-0000-4000-8000-000000000001','TSTPAUSE','Paused stock fixture',10,false);
insert into phonix_private.v2_stock_holdings(owner_id,stock_id,shares,avg_price_crs) values
 ('ea100000-0000-4000-8000-000000000002','ea300000-0000-4000-8000-000000000001',3,9.50);
set local role authenticated;
do $$begin
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000002',true);
 if not exists(select 1 from jsonb_array_elements(public.phonix_my_products()->'stocks') s where s->>'id'='ea300000-0000-4000-8000-000000000001' and s->>'shares'='3' and s->>'active'='false') then raise exception 'Paused holding disappeared'; end if;
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000003',true);
 if exists(select 1 from jsonb_array_elements(public.phonix_my_products()->'stocks') s where s->>'id'='ea300000-0000-4000-8000-000000000001') then raise exception 'Unowned paused product appeared in catalogue'; end if;
end $$;
reset role;

set local role authenticated;
do $$begin
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000001',true);
 perform public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000004','{"salary_crs":"25.01","salary_frequency":"daily"}','Configure synthetic salary');
 perform public.phonix_admin_account_update(gen_random_uuid(),'ea100000-0000-4000-8000-000000000005','{"salary_crs":"200.00","salary_frequency":"daily"}','Configure insufficient salary');
 if public.phonix_admin_salary_run(gen_random_uuid())->>'paid_count' is distinct from '0' then raise exception 'New salary paid immediately before first due date'; end if;
end $$;
reset role;
update phonix_private.v2_accounts set salary_next_at=now()-interval '1 minute' where auth_user_id in ('ea100000-0000-4000-8000-000000000004','ea100000-0000-4000-8000-000000000005');
update phonix_private.v2_treasury set available_crs=100 where id=1;
set local role authenticated;
do $$declare request uuid:=gen_random_uuid(); result jsonb; begin
 perform set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000001',true);
 result:=public.phonix_admin_salary_run(request);
 if result->>'paid_count' is distinct from '1' or result->>'skipped_count' is distinct from '1' or (result->>'paid_crs')::numeric<>25.01 or (result->>'treasury_crs')::numeric<>74.99 then raise exception 'Funded salary and insufficient treasury skip mismatch'; end if;
 if result is distinct from public.phonix_admin_salary_run(request) then raise exception 'Salary request replay changed result'; end if;
 if public.phonix_admin_salary_run(gen_random_uuid())->>'paid_count' is distinct from '0' then raise exception 'Salary paid twice for one due period'; end if;
 insert into admin_test_state values('salary_run',result);
end $$;
reset role;
do $$begin
 if (select balance from phonix_private.v2_accounts where auth_user_id='ea100000-0000-4000-8000-000000000004')<>35.01 then raise exception 'Salary recipient amount incorrect'; end if;
 if (select balance from phonix_private.v2_accounts where auth_user_id='ea100000-0000-4000-8000-000000000005')<>0 then raise exception 'Skipped salary credited funds'; end if;
 if (select available_crs from phonix_private.v2_treasury where id=1)<>74.99 then raise exception 'Salary treasury not debited exactly'; end if;
 if (select count(*) from phonix_private.v2_salary_payments where owner_id='ea100000-0000-4000-8000-000000000004')<>1 then raise exception 'Duplicate salary receipt'; end if;
 if (select count(*) from phonix_private.v2_account_journal where owner_id='ea100000-0000-4000-8000-000000000004' and kind='salary_received')<>1 then raise exception 'Salary journal missing or duplicated'; end if;
 if (select salary_next_at from phonix_private.v2_accounts where auth_user_id='ea100000-0000-4000-8000-000000000005')>=now() then raise exception 'Skipped salary due date advanced'; end if;
end $$;
-- The original restoration endpoints use the same current administrator gate.
update phonix_private.v2_accounts set status='suspended' where auth_user_id='ea100000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000001',true);
select pg_temp.admin_expect_error('select public.phonix_admin_restore_candidates()','suspended');
select pg_temp.admin_expect_error($sql$select public.phonix_admin_restore_balance('ea100000-0000-4000-8000-000000000002',gen_random_uuid(),'effective')$sql$,'suspended');
select pg_temp.admin_expect_error('select public.phonix_admin_snapshot()','suspended');
reset role;
update phonix_private.v2_accounts set status='active' where auth_user_id='ea100000-0000-4000-8000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','ea100000-0000-4000-8000-000000000003',true);
select pg_temp.admin_expect_error('select public.phonix_admin_restore_candidates()','Administrator');
reset role;
set local role anon;
select pg_temp.admin_expect_error('select public.phonix_admin_restore_candidates()','permission denied');
reset role;
select 'Administrator gate, spoof rejection, exact edits, audit, bank lookup, paused holdings and funded salary checks passed' as result;
