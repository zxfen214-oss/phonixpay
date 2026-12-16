-- Restores original checkout and payroll workflows on the authenticated CRS ledger.
-- Apply after the restoration base (v2_operation_* / v2_record_event / v2_charge_card).
-- All monetary quantities returned to JavaScript are decimal strings.

create table if not exists phonix_private.v2_checkouts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references phonix_private.v2_accounts(auth_user_id),
  checkout_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20)),
  product_name text not null check (char_length(product_name) between 1 and 100),
  store_name text not null check (char_length(store_name) between 1 and 100),
  price numeric(24,2) not null check (price > 0 and price < 1e22),
  category text not null default 'Digital Products',
  product_image_url text,
  store_logo_url text,
  bg_color text not null default '#f5f5f5',
  button_color text not null default '#22c55e',
  button_text_color text not null default '#ffffff',
  button_text text not null default 'Pay now',
  custom_css text not null default '',
  custom_html text not null default '',
  redirect_url text,
  stripe_checkout_url text,
  gpay_checkout_url text,
  billing_frequency text,
  payment_methods jsonb not null default '{"wallet":{"enabled":true},"cards":{"enabled":true}}'::jsonb,
  is_active boolean not null default true,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists v2_checkouts_owner_idx on phonix_private.v2_checkouts(owner_id, created_at desc);
alter table phonix_private.v2_checkouts enable row level security;
revoke all on phonix_private.v2_checkouts from public, anon, authenticated;

create table if not exists phonix_private.v2_checkout_payments (
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null references phonix_private.v2_checkouts(id),
  merchant_id uuid not null references phonix_private.v2_accounts(auth_user_id),
  payer_id uuid not null references phonix_private.v2_accounts(auth_user_id),
  request_id uuid not null,
  product_name text not null,
  store_name text not null,
  listed_price_crs numeric(24,2) not null,
  amount_crs numeric(24,2) not null,
  paid_crs numeric(24,2) not null,
  discount_crs numeric(24,2) not null default 0,
  cashback_crs numeric(24,2) not null default 0,
  payment_method text not null check (payment_method in ('wallet','card')),
  card_id uuid references phonix_private.v2_cards(card_id),
  source text not null default 'checkout' check (source in ('checkout','api')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(payer_id,request_id),
  check (listed_price_crs > 0 and amount_crs >= 0 and paid_crs > 0 and discount_crs >= 0 and cashback_crs >= 0)
);
create index if not exists v2_checkout_payments_merchant_idx on phonix_private.v2_checkout_payments(merchant_id,created_at desc);
create index if not exists v2_checkout_payments_checkout_idx on phonix_private.v2_checkout_payments(checkout_id);
create index if not exists v2_checkout_payments_payer_idx on phonix_private.v2_checkout_payments(payer_id);
create index if not exists v2_checkout_payments_card_idx on phonix_private.v2_checkout_payments(card_id);
alter table phonix_private.v2_checkout_payments enable row level security;
revoke all on phonix_private.v2_checkout_payments from public, anon, authenticated;

create table if not exists phonix_private.v2_merchant_keys (
  owner_id uuid primary key references phonix_private.v2_accounts(auth_user_id),
  key_hash text not null unique,
  key_prefix text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  window_started_at timestamptz not null default now(),
  window_requests integer not null default 0
);
alter table phonix_private.v2_merchant_keys enable row level security;
revoke all on phonix_private.v2_merchant_keys from public,anon,authenticated;

create table if not exists phonix_private.v2_api_payment_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references phonix_private.v2_accounts(auth_user_id),
  checkout_id uuid not null references phonix_private.v2_checkouts(id),
  payment_reference text not null check(char_length(payment_reference) between 1 and 128),
  request_payload jsonb not null,
  amount_crs numeric(24,2) not null check(amount_crs > 0 and amount_crs < 1e22),
  product_name text not null,
  store_name text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check(status in ('pending','completed')),
  expires_at timestamptz not null default now()+interval '30 minutes',
  paid_by uuid references phonix_private.v2_accounts(auth_user_id),
  payment_id uuid references phonix_private.v2_checkout_payments(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique(owner_id,payment_reference)
);
create index if not exists v2_api_sessions_checkout_idx on phonix_private.v2_api_payment_sessions(checkout_id);
create index if not exists v2_api_sessions_paid_by_idx on phonix_private.v2_api_payment_sessions(paid_by);
create index if not exists v2_api_sessions_payment_idx on phonix_private.v2_api_payment_sessions(payment_id);
create index if not exists v2_api_sessions_owner_created_idx on phonix_private.v2_api_payment_sessions(owner_id,created_at desc);
alter table phonix_private.v2_api_payment_sessions enable row level security;
revoke all on phonix_private.v2_api_payment_sessions from public,anon,authenticated;
alter table phonix_private.v2_checkout_payments add column if not exists api_payment_id uuid references phonix_private.v2_api_payment_sessions(id);
create unique index if not exists v2_checkout_api_payment_once_idx on phonix_private.v2_checkout_payments(api_payment_id) where api_payment_id is not null;

create table if not exists phonix_private.v2_employees (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references phonix_private.v2_accounts(auth_user_id),
  employee_id uuid not null references phonix_private.v2_accounts(auth_user_id),
  role_title text not null default '',
  amount numeric(24,2) not null check (amount > 0 and amount < 1e22),
  frequency text not null check (frequency in ('daily','weekly','monthly')),
  is_active boolean not null default true,
  last_paid_at timestamptz,
  next_payout_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(business_id,employee_id),
  check (business_id <> employee_id)
);
create index if not exists v2_employees_employee_idx on phonix_private.v2_employees(employee_id);
create index if not exists v2_employees_due_idx on phonix_private.v2_employees(business_id,next_payout_at) where is_active;
alter table phonix_private.v2_employees enable row level security;
revoke all on phonix_private.v2_employees from public, anon, authenticated;

create or replace function phonix_private.v2_merchant_url(p_value text)
returns text language plpgsql immutable set search_path='' as $$
declare value text := nullif(btrim(p_value),'');
begin
  if value is null then return null; end if;
  if char_length(value)>2048 or value !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/|[?#]|$)' or value ~ '[[:space:]]' then
    raise exception 'Use a complete HTTPS URL without credentials';
  end if;
  return value;
end $$;
revoke all on function phonix_private.v2_merchant_url(text) from public,anon,authenticated;

create or replace function phonix_private.v2_checkout_json(c phonix_private.v2_checkouts)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'id',c.id,'checkout_code',c.checkout_code,'product_name',c.product_name,'store_name',c.store_name,
    'price',c.price::text,'currency','CRS','category',c.category,'product_image_url',c.product_image_url,
    'store_logo_url',c.store_logo_url,'bg_color',c.bg_color,'button_color',c.button_color,'button_text_color',c.button_text_color,
    'button_text',c.button_text,'custom_css',c.custom_css,'custom_html',c.custom_html,'redirect_url',c.redirect_url,
    'stripe_checkout_url',c.stripe_checkout_url,'gpay_checkout_url',c.gpay_checkout_url,
    'billing_frequency',c.billing_frequency,'payment_methods',c.payment_methods,'is_active',c.is_active,'created_at',c.created_at
  );
$$;
revoke all on function phonix_private.v2_checkout_json(phonix_private.v2_checkouts) from public,anon,authenticated;

-- Only the admin-approved account mapping can restore ownership. No old balances
-- or checkout settlements are replayed. Ambiguous non-CRS prices stay untouched.
create or replace function phonix_private.v2_import_owner_checkouts(p_owner uuid)
returns void language plpgsql set search_path='' as $$
begin
 if auth.uid() is not null and auth.uid()<>p_owner then raise exception 'Not authorized' using errcode='42501'; end if;
 insert into phonix_private.v2_checkouts(id,owner_id,checkout_code,product_name,store_name,price,category,product_image_url,store_logo_url,bg_color,button_color,button_text_color,button_text,custom_css,custom_html,redirect_url,stripe_checkout_url,gpay_checkout_url,billing_frequency,payment_methods,is_active,created_at)
 select c.id,p_owner,upper(c.checkout_code),left(coalesce(nullif(btrim(c.product_name),''),'Product'),100),left(coalesce(nullif(btrim(c.store_name),''),'Store'),100),c.price,
   case when c.category in ('Digital Products','Physical Products','Event Tickets','Subscriptions','Services','Donations','Memberships','Courses & Education','Software & Apps','Other') then c.category else 'Other' end,
   case when c.product_image_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/|[?#]|$)' and c.product_image_url !~ '[[:space:]]' then c.product_image_url end,
   case when c.store_logo_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/|[?#]|$)' and c.store_logo_url !~ '[[:space:]]' then c.store_logo_url end,
   case when c.bg_color ~ '^#[0-9a-fA-F]{6}$' then c.bg_color else '#f5f5f5' end,
   case when c.button_color ~ '^#[0-9a-fA-F]{6}$' then c.button_color else '#22c55e' end,
   case when c.button_text_color ~ '^#[0-9a-fA-F]{6}$' then c.button_text_color else '#ffffff' end,
   left(coalesce(nullif(c.button_text,''),'Pay now'),80),left(coalesce(c.custom_css,''),10000),left(coalesce(c.custom_html,''),50000),
   case when c.redirect_url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/|[?#]|$)' and c.redirect_url !~ '[[:space:]]' then c.redirect_url end,
   case when c.stripe_checkout_url ~ '^https://(checkout|buy)\.stripe\.com/' then c.stripe_checkout_url end,
   case when c.gpay_checkout_url ~ '^https://pay\.google\.com/' then c.gpay_checkout_url end,
   case when c.category='Subscriptions' and c.billing_frequency in ('daily','weekly','monthly','yearly') then c.billing_frequency end,
   '{"wallet":{"enabled":true},"cards":{"enabled":true}}'::jsonb,c.is_active,c.created_at
 from public.checkouts c join phonix_private.v2_balance_restorations r on r.legacy_profile_id=c.profile_id
 where r.target_auth_id=p_owner and upper(c.currency)='CRS' and c.price>0 and c.price<1e22 and c.price=round(c.price,2)
   and c.checkout_code is not null and char_length(c.checkout_code) between 1 and 64
 on conflict do nothing;
end $$;
revoke all on function phonix_private.v2_import_owner_checkouts(uuid) from public,anon,authenticated;
-- Restore already verified accounts immediately so their shared links work.
do $$declare owner_id uuid; begin
 for owner_id in select distinct r.target_auth_id from phonix_private.v2_balance_restorations r loop
   perform phonix_private.v2_import_owner_checkouts(owner_id);
 end loop;
end $$;

create or replace function phonix_private.v2_my_checkouts()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); result jsonb;
begin
  perform phonix_private.v2_import_owner_checkouts(actor);
  select jsonb_build_object('checkouts',coalesce(jsonb_agg(phonix_private.v2_checkout_json(c) order by c.created_at desc,c.id),'[]'::jsonb))
  into result from phonix_private.v2_checkouts c where c.owner_id=actor and c.deleted_at is null;
  return result||jsonb_build_object('account_type',(select account_type from phonix_private.v2_accounts where auth_user_id=actor));
end $$;

create or replace function phonix_private.v2_checkout_save(p_request uuid,p_checkout uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); prior jsonb; payload jsonb;
 c phonix_private.v2_checkouts; d jsonb; v_price numeric; methods jsonb; wallet boolean; cards boolean;
begin
 payload:=jsonb_build_object('checkout',p_checkout,'data',p_data);
 prior:=phonix_private.v2_operation_begin(p_request,'checkout_save',payload);
 if prior is not null then return prior; end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>100000 then raise exception 'Invalid checkout details'; end if;
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor and account_type='business' for update;
 if not found then raise exception 'Switch to a business account in Settings to create a checkout'; end if;
 perform phonix_private.v2_require_member();
 if p_checkout is not null then
   select * into c from phonix_private.v2_checkouts where id=p_checkout and owner_id=actor and deleted_at is null for update;
   if not found then raise exception 'Checkout not found'; end if;
   d:=phonix_private.v2_checkout_json(c)||p_data;
 else d:=p_data; end if;
 v_price:=(d->>'price')::numeric;
 perform phonix_private.v2_check_amount(v_price);
 if char_length(btrim(coalesce(d->>'product_name',''))) not between 1 and 100 or char_length(btrim(coalesce(d->>'store_name',''))) not between 1 and 100 then raise exception 'Product and store names must contain 1 to 100 characters'; end if;
 if coalesce(d->>'category','Digital Products') not in ('Digital Products','Physical Products','Event Tickets','Subscriptions','Services','Donations','Memberships','Courses & Education','Software & Apps','Other') then raise exception 'Invalid checkout category'; end if;
 if d->>'category'='Subscriptions' and coalesce(d->>'billing_frequency','monthly') not in ('daily','weekly','monthly','yearly') then raise exception 'Invalid payment period'; end if;
 methods:=coalesce(d->'payment_methods','{"wallet":{"enabled":true},"cards":{"enabled":true}}'::jsonb);
 wallet:=coalesce((methods#>>'{wallet,enabled}')::boolean,false); cards:=coalesce((methods#>>'{cards,enabled}')::boolean,false);
 if not wallet and not cards then raise exception 'Select at least one payment method'; end if;
 if coalesce(d->>'bg_color','#f5f5f5') !~ '^#[0-9A-Fa-f]{6}$' or coalesce(d->>'button_color','#22c55e') !~ '^#[0-9A-Fa-f]{6}$' or coalesce(d->>'button_text_color','#ffffff') !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Invalid checkout color'; end if;
 if char_length(coalesce(d->>'button_text','Pay now')) not between 1 and 80 or char_length(coalesce(d->>'custom_html',''))>50000 or char_length(coalesce(d->>'custom_css',''))>10000 then raise exception 'Checkout design is too long'; end if;
 if nullif(d->>'stripe_checkout_url','') is not null and d->>'stripe_checkout_url' !~ '^https://(checkout|buy)\.stripe\.com/' then raise exception 'Enter a Stripe-hosted checkout link'; end if;
 if nullif(d->>'gpay_checkout_url','') is not null and d->>'gpay_checkout_url' !~ '^https://pay\.google\.com/' then raise exception 'Enter a Google Pay checkout link'; end if;
 if p_checkout is null then
   insert into phonix_private.v2_checkouts(owner_id,product_name,store_name,price)
   values(actor,btrim(d->>'product_name'),btrim(d->>'store_name'),v_price) returning * into c;
 end if;
 update phonix_private.v2_checkouts set
   product_name=btrim(d->>'product_name'),store_name=btrim(d->>'store_name'),price=v_price,
   category=coalesce(d->>'category','Digital Products'),
   product_image_url=phonix_private.v2_merchant_url(d->>'product_image_url'),store_logo_url=phonix_private.v2_merchant_url(d->>'store_logo_url'),
   bg_color=coalesce(d->>'bg_color','#f5f5f5'),button_color=coalesce(d->>'button_color','#22c55e'),button_text_color=coalesce(d->>'button_text_color','#ffffff'),
   button_text=coalesce(d->>'button_text','Pay now'),custom_css=coalesce(d->>'custom_css',''),custom_html=coalesce(d->>'custom_html',''),
   redirect_url=phonix_private.v2_merchant_url(d->>'redirect_url'),stripe_checkout_url=phonix_private.v2_merchant_url(d->>'stripe_checkout_url'),gpay_checkout_url=phonix_private.v2_merchant_url(d->>'gpay_checkout_url'),
   billing_frequency=case when d->>'category'='Subscriptions' then coalesce(d->>'billing_frequency','monthly') else null end,
   payment_methods=jsonb_build_object('wallet',jsonb_build_object('enabled',wallet),'cards',jsonb_build_object('enabled',cards)),updated_at=now()
 where id=c.id returning * into c;
 return phonix_private.v2_operation_finish(p_request,'checkout_save',payload,jsonb_build_object('checkout',phonix_private.v2_checkout_json(c)));
end $$;

create or replace function phonix_private.v2_checkout_status(p_request uuid,p_checkout uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); prior jsonb; payload jsonb; c phonix_private.v2_checkouts;
begin
 payload:=jsonb_build_object('checkout',p_checkout,'action',p_action);
 prior:=phonix_private.v2_operation_begin(p_request,'checkout_status',payload); if prior is not null then return prior; end if;
 if p_action is null or p_action not in ('pause','activate','delete') then raise exception 'Invalid checkout action'; end if;
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor for update;
 select * into c from phonix_private.v2_checkouts where id=p_checkout and owner_id=actor and deleted_at is null for update;
 if not found then raise exception 'Checkout not found'; end if;
 update phonix_private.v2_checkouts set is_active=(p_action='activate'),deleted_at=case when p_action='delete' then now() else null end,updated_at=now() where id=c.id;
 return phonix_private.v2_operation_finish(p_request,'checkout_status',payload,jsonb_build_object('checkout_id',c.id,'action',p_action));
end $$;

create or replace function phonix_private.v2_checkout_get(p_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c phonix_private.v2_checkouts;
begin
 if p_code is null or char_length(p_code)>64 then raise exception 'Checkout not found or inactive'; end if;
 select c0.* into c from phonix_private.v2_checkouts c0
 join auth.users u on u.id=c0.owner_id
 where c0.checkout_code=upper(btrim(p_code)) and c0.is_active and c0.deleted_at is null
   and phonix_private.v2_account_available(c0.owner_id);
 if not found then raise exception 'Checkout not found or inactive'; end if;
 return phonix_private.v2_checkout_json(c);
end $$;

create or replace function phonix_private.v2_checkout_pay(p_request uuid,p_code text,p_card uuid,p_expected_price numeric,p_details jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); payload jsonb; prior jsonb; c phonix_private.v2_checkouts;
 a phonix_private.v2_accounts; api_session phonix_private.v2_api_payment_sessions; result jsonb; charge jsonb; payment uuid; settled numeric; paid numeric; discount numeric:=0; cashback numeric:=0; details jsonb; source text;
begin
 payload:=jsonb_build_object('code',p_code,'card',p_card,'expected_price',p_expected_price,'details',p_details);
 prior:=phonix_private.v2_operation_begin(p_request,'checkout_payment',payload); if prior is not null then return prior; end if;
 perform phonix_private.v2_check_amount(p_expected_price);
 if p_details is null or jsonb_typeof(p_details)<>'object' or octet_length(p_details::text)>12000 then raise exception 'Invalid checkout details'; end if;
 if p_code is null or char_length(p_code)>64 then raise exception 'Checkout not found or inactive'; end if;
 select * into c from phonix_private.v2_checkouts where checkout_code=upper(btrim(p_code));
 if not found or not c.is_active or c.deleted_at is not null then raise exception 'Checkout not found or inactive'; end if;
 if c.owner_id=actor then raise exception 'You cannot pay your own checkout'; end if;
 -- Every wallet mutation uses the same account lock order as transfers and cards.
 perform 1 from phonix_private.v2_accounts where auth_user_id in(actor,c.owner_id) order by auth_user_id for update;
 select * into c from phonix_private.v2_checkouts where id=c.id and is_active and deleted_at is null for update;
 if not found then raise exception 'Checkout not found or inactive'; end if;
 perform phonix_private.v2_require_member();
 if not phonix_private.v2_account_available(c.owner_id) then raise exception 'Merchant unavailable'; end if;
 if nullif(p_details->>'api_payment_id','') is not null then
   select * into api_session from phonix_private.v2_api_payment_sessions where id=(p_details->>'api_payment_id')::uuid and checkout_id=c.id and owner_id=c.owner_id for update;
   if not found then raise exception 'Payment session not found'; end if;
   if api_session.status<>'pending' then raise exception 'This payment has already been completed'; end if;
   if api_session.expires_at<=now() then raise exception 'Payment session expired. Request a new payment link'; end if;
   c.price:=api_session.amount_crs;
   c.product_name:=api_session.product_name;
   c.store_name:=api_session.store_name;
 end if;
 if c.price is distinct from p_expected_price then raise exception 'Price changed. Refresh the checkout before paying'; end if;
 if p_card is null and not coalesce((c.payment_methods#>>'{wallet,enabled}')::boolean,false) then raise exception 'Wallet payment is not accepted'; end if;
 if p_card is not null and not coalesce((c.payment_methods#>>'{cards,enabled}')::boolean,false) then raise exception 'Card payment is not accepted'; end if;
 details:=jsonb_strip_nulls(jsonb_build_object(
   'contact',left(p_details->>'contact',200),'first_name',left(p_details->>'first_name',100),'last_name',left(p_details->>'last_name',100),
   'region',phonix_private.v2_region(left(p_details->>'region',20)),'address',left(p_details->>'address',300),'apartment',left(p_details->>'apartment',100),
   'city',left(p_details->>'city',100),'postal_code',left(p_details->>'postal_code',30),'billing_address',left(p_details->>'billing_address',500)
 ));
 source:=case when api_session.id is not null then 'api' else 'checkout' end;
 if p_card is null then
   select * into a from phonix_private.v2_accounts where auth_user_id=actor;
   if a.balance<c.price then raise exception 'Insufficient CRS in wallet'; end if;
   perform phonix_private.v2_record_event(p_request,'checkout_payment','Payment for '||c.product_name,c.owner_id,'sent');
   update phonix_private.v2_accounts set balance=balance-c.price where auth_user_id=actor;
   perform phonix_private.v2_record_event(p_request,'checkout_sale','Sold '||c.product_name,actor,'sale');
   update phonix_private.v2_accounts set balance=balance+c.price where auth_user_id=c.owner_id;
   settled:=c.price; paid:=c.price;
 else
   charge:=phonix_private.v2_charge_card(actor,p_card,c.price,c.owner_id,p_request,'Payment for '||c.product_name);
   settled:=(charge->>'merchant_crs')::numeric; paid:=(charge->>'amount_crs')::numeric;
   discount:=coalesce((charge->>'discount_crs')::numeric,0); cashback:=coalesce((charge->>'cashback_crs')::numeric,0);
 end if;
 insert into phonix_private.v2_checkout_payments(checkout_id,merchant_id,payer_id,request_id,product_name,store_name,listed_price_crs,amount_crs,paid_crs,discount_crs,cashback_crs,payment_method,card_id,source,details,api_payment_id)
 values(c.id,c.owner_id,actor,p_request,c.product_name,c.store_name,c.price,settled,paid,discount,cashback,case when p_card is null then 'wallet' else 'card' end,p_card,source,details,api_session.id) returning id into payment;
 if api_session.id is not null then
   update phonix_private.v2_api_payment_sessions set status='completed',paid_by=actor,payment_id=payment,completed_at=now() where id=api_session.id;
 end if;
 result:=jsonb_build_object('payment_id',payment,'checkout_id',c.id,'amount_crs',paid::text,'merchant_crs',settled::text,'discount_crs',discount::text,'cashback_crs',cashback::text,'product_name',c.product_name,'api_payment_id',api_session.id);
 return phonix_private.v2_operation_finish(p_request,'checkout_payment',payload,result);
end $$;

create or replace function phonix_private.v2_my_sales()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); sales jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'checkout_id',p.checkout_id,'product_name',p.product_name,'store_name',p.store_name,'checkout_code',c.checkout_code,
   'amount',p.amount_crs::text,'paid_crs',p.paid_crs::text,'payer_name',a.username,'created_at',p.created_at,'source',p.source,'payment_method',p.payment_method,'details',p.details) order by p.created_at desc,p.id),'[]'::jsonb)
 into sales from phonix_private.v2_checkout_payments p
 join phonix_private.v2_checkouts c on c.id=p.checkout_id join phonix_private.v2_accounts a on a.auth_user_id=p.payer_id
 where p.merchant_id=actor;
 return jsonb_build_object('sales',sales);
end $$;

create or replace function phonix_private.v2_employee_json(e phonix_private.v2_employees)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',e.id,'employee_username',a.username,'role_title',e.role_title,'amount',e.amount::text,'frequency',e.frequency,
   'is_active',e.is_active,'last_paid_at',e.last_paid_at,'next_payout_at',e.next_payout_at,'created_at',e.created_at)
 from phonix_private.v2_accounts a where a.auth_user_id=e.employee_id;
$$;
revoke all on function phonix_private.v2_employee_json(phonix_private.v2_employees) from public,anon,authenticated;

create or replace function phonix_private.v2_pay_interval(p_frequency text)
returns interval language sql immutable set search_path='' as $$
 select case p_frequency when 'daily' then interval '1 day' when 'weekly' then interval '7 days' when 'monthly' then interval '30 days' else null end;
$$;
revoke all on function phonix_private.v2_pay_interval(text) from public,anon,authenticated;

create or replace function phonix_private.v2_my_business()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); result jsonb;
begin
 select jsonb_build_object('account_type',a.account_type,'balance',a.balance::text,'employees',
  coalesce((select jsonb_agg(phonix_private.v2_employee_json(e) order by e.created_at desc,e.id) from phonix_private.v2_employees e where e.business_id=actor),'[]'::jsonb))
 into result from phonix_private.v2_accounts a where a.auth_user_id=actor;
 return result;
end $$;

create or replace function phonix_private.v2_employee_save(p_request uuid,p_employee uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); payload jsonb; prior jsonb; e phonix_private.v2_employees;
 target uuid; v_amount numeric; v_frequency text; v_role_title text; enabled boolean;
begin
 payload:=jsonb_build_object('employee',p_employee,'data',p_data);
 prior:=phonix_private.v2_operation_begin(p_request,'employee_save',payload); if prior is not null then return prior; end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>2000 then raise exception 'Invalid employee details'; end if;
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor and account_type='business' for update;
 if not found then raise exception 'Switch to a business account in Settings to manage payroll'; end if;
 if p_employee is not null then
   select * into e from phonix_private.v2_employees where id=p_employee and business_id=actor for update;
   if not found then raise exception 'Employee not found'; end if;
   target:=e.employee_id;
 else
   select a.auth_user_id into target from phonix_private.v2_accounts a join auth.users u on u.id=a.auth_user_id where lower(a.username)=lower(btrim(p_data->>'username'))
     and phonix_private.v2_account_available(a.auth_user_id);
   if target is null then raise exception 'No PhonixPay user found with that username'; end if;
   if target=actor then raise exception 'You cannot add yourself as an employee'; end if;
 end if;
 v_amount:=coalesce((p_data->>'amount')::numeric,e.amount); perform phonix_private.v2_check_amount(v_amount);
 v_frequency:=coalesce(p_data->>'frequency',e.frequency,'monthly');
 if v_frequency not in ('daily','weekly','monthly') then raise exception 'Invalid pay frequency'; end if;
 v_role_title:=coalesce(p_data->>'role_title',e.role_title,''); if char_length(v_role_title)>100 then raise exception 'Role must contain at most 100 characters'; end if;
 enabled:=coalesce((p_data->>'is_active')::boolean,e.is_active,true);
 if p_employee is null then
   insert into phonix_private.v2_employees(business_id,employee_id,role_title,amount,frequency,is_active,next_payout_at)
   values(actor,target,btrim(v_role_title),v_amount,v_frequency,enabled,now()+phonix_private.v2_pay_interval(v_frequency)) returning * into e;
 else
   update phonix_private.v2_employees set amount=v_amount,role_title=btrim(v_role_title),frequency=v_frequency,is_active=enabled,
    next_payout_at=case when v_frequency<>e.frequency or (enabled and not e.is_active) then now()+phonix_private.v2_pay_interval(v_frequency) else e.next_payout_at end,updated_at=now()
   where id=e.id returning * into e;
 end if;
 return phonix_private.v2_operation_finish(p_request,'employee_save',payload,jsonb_build_object('employee',phonix_private.v2_employee_json(e)));
end $$;

create or replace function phonix_private.v2_employee_remove(p_request uuid,p_employee uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); payload jsonb:=jsonb_build_object('employee',p_employee); prior jsonb;
begin
 prior:=phonix_private.v2_operation_begin(p_request,'employee_remove',payload); if prior is not null then return prior; end if;
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor for update;
 delete from phonix_private.v2_employees where id=p_employee and business_id=actor;
 if not found then raise exception 'Employee not found'; end if;
 return phonix_private.v2_operation_finish(p_request,'employee_remove',payload,jsonb_build_object('employee_id',p_employee));
end $$;

create or replace function phonix_private.v2_payroll_run(p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); payload jsonb:='{}'::jsonb; prior jsonb;
 e phonix_private.v2_employees; v_balance numeric; employee_balance numeric; paid integer:=0; skipped integer:=0; total numeric:=0; results jsonb:='[]'::jsonb; employee_name text; business_name text;
begin
 prior:=phonix_private.v2_operation_begin(p_request,'payroll',payload); if prior is not null then return prior; end if;
 -- Lock employer and every enrolled employee in the same order as transfers.
 perform 1 from phonix_private.v2_accounts a where a.auth_user_id=actor or a.auth_user_id in(select employee_id from phonix_private.v2_employees where business_id=actor) order by a.auth_user_id for update;
 select a.username,a.balance into business_name,v_balance from phonix_private.v2_accounts a where a.auth_user_id=actor and a.account_type='business';
 if not found then raise exception 'Switch to a business account in Settings to run payroll'; end if;
 perform phonix_private.v2_require_member();
 for e in select * from phonix_private.v2_employees where business_id=actor and is_active and next_payout_at<=now() order by id for update loop
   select a.username,a.balance into employee_name,employee_balance from phonix_private.v2_accounts a join auth.users u on u.id=a.auth_user_id where a.auth_user_id=e.employee_id
     and phonix_private.v2_account_available(a.auth_user_id);
   if not found or v_balance<e.amount or employee_balance+e.amount>=1e22 then
     skipped:=skipped+1;
     results:=results||jsonb_build_array(jsonb_build_object('employee_id',e.id,'status',case when not found then 'account_unavailable' when v_balance<e.amount then 'insufficient_balance' else 'recipient_balance_limit' end));
     continue;
   end if;
   perform phonix_private.v2_record_event(p_request,'payroll','Payroll to '||employee_name,e.employee_id,'sent');
   update phonix_private.v2_accounts a set balance=a.balance-e.amount where auth_user_id=actor;
   perform phonix_private.v2_record_event(p_request,'payroll','Payroll from '||business_name,actor,'received');
   update phonix_private.v2_accounts a set balance=a.balance+e.amount where auth_user_id=e.employee_id;
   update phonix_private.v2_employees set last_paid_at=now(),next_payout_at=now()+phonix_private.v2_pay_interval(e.frequency),updated_at=now() where id=e.id;
   v_balance:=v_balance-e.amount; paid:=paid+1; total:=total+e.amount;
   results:=results||jsonb_build_array(jsonb_build_object('employee_id',e.id,'employee_username',employee_name,'status','paid','amount_crs',e.amount::text));
 end loop;
 return phonix_private.v2_operation_finish(p_request,'payroll',payload,jsonb_build_object('paid',paid,'skipped',skipped,'amount_crs',total::text,'results',results));
end $$;

-- Public RPCs expose only deliberately granted private routines, never the tables.
create or replace function public.phonix_my_checkouts() returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_my_checkouts();$$;
create or replace function public.phonix_checkout_save(p_request uuid,p_checkout uuid,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_checkout_save(p_request,p_checkout,p_data);$$;
create or replace function public.phonix_checkout_status(p_request uuid,p_checkout uuid,p_action text) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_checkout_status(p_request,p_checkout,p_action);$$;
create or replace function public.phonix_checkout_get(p_code text) returns jsonb language sql stable security invoker set search_path='' as $$select phonix_private.v2_checkout_get(p_code);$$;
create or replace function public.phonix_checkout_pay(p_request uuid,p_code text,p_card uuid,p_expected_price numeric,p_details jsonb) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_checkout_pay(p_request,p_code,p_card,p_expected_price,p_details);$$;
create or replace function public.phonix_my_sales() returns jsonb language sql stable security invoker set search_path='' as $$select phonix_private.v2_my_sales();$$;
create or replace function public.phonix_my_business() returns jsonb language sql stable security invoker set search_path='' as $$select phonix_private.v2_my_business();$$;
create or replace function public.phonix_employee_save(p_request uuid,p_employee uuid,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_employee_save(p_request,p_employee,p_data);$$;
create or replace function public.phonix_employee_remove(p_request uuid,p_employee uuid) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_employee_remove(p_request,p_employee);$$;
create or replace function public.phonix_payroll_run(p_request uuid) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_payroll_run(p_request);$$;

revoke all on function phonix_private.v2_my_checkouts(),phonix_private.v2_checkout_save(uuid,uuid,jsonb),phonix_private.v2_checkout_status(uuid,uuid,text),phonix_private.v2_checkout_get(text),phonix_private.v2_checkout_pay(uuid,text,uuid,numeric,jsonb),phonix_private.v2_my_sales(),phonix_private.v2_my_business(),phonix_private.v2_employee_save(uuid,uuid,jsonb),phonix_private.v2_employee_remove(uuid,uuid),phonix_private.v2_payroll_run(uuid) from public,anon,authenticated;
revoke all on function public.phonix_my_checkouts(),public.phonix_checkout_save(uuid,uuid,jsonb),public.phonix_checkout_status(uuid,uuid,text),public.phonix_checkout_get(text),public.phonix_checkout_pay(uuid,text,uuid,numeric,jsonb),public.phonix_my_sales(),public.phonix_my_business(),public.phonix_employee_save(uuid,uuid,jsonb),public.phonix_employee_remove(uuid,uuid),public.phonix_payroll_run(uuid) from public,anon,authenticated;
grant usage on schema phonix_private to anon,authenticated;
grant execute on function phonix_private.v2_my_checkouts(),phonix_private.v2_checkout_save(uuid,uuid,jsonb),phonix_private.v2_checkout_status(uuid,uuid,text),phonix_private.v2_checkout_pay(uuid,text,uuid,numeric,jsonb),phonix_private.v2_my_sales(),phonix_private.v2_my_business(),phonix_private.v2_employee_save(uuid,uuid,jsonb),phonix_private.v2_employee_remove(uuid,uuid),phonix_private.v2_payroll_run(uuid) to authenticated;
grant execute on function public.phonix_my_checkouts(),public.phonix_checkout_save(uuid,uuid,jsonb),public.phonix_checkout_status(uuid,uuid,text),public.phonix_checkout_pay(uuid,text,uuid,numeric,jsonb),public.phonix_my_sales(),public.phonix_my_business(),public.phonix_employee_save(uuid,uuid,jsonb),public.phonix_employee_remove(uuid,uuid),public.phonix_payroll_run(uuid) to authenticated;
grant execute on function phonix_private.v2_checkout_get(text),public.phonix_checkout_get(text) to anon,authenticated;

-- Merchant API keys are generated on the server and retained only as SHA-256.
-- Rotation deliberately returns the new secret once; an interrupted response is
-- resolved by rotating again, never by persisting the raw secret in receipts.
create or replace function phonix_private.v2_api_settings()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); k phonix_private.v2_merchant_keys; pages jsonb;
begin
 pages:=phonix_private.v2_my_checkouts();
 select * into k from phonix_private.v2_merchant_keys where owner_id=actor and revoked_at is null;
 return pages||jsonb_build_object('key_prefix',k.key_prefix,'key_created_at',k.created_at,'has_api_key',k.owner_id is not null);
end $$;

create or replace function phonix_private.v2_api_key_rotate()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); secret text; prefix text;
begin
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor and account_type='business' for update;
 if not found then raise exception 'Switch to a business account in Settings to use the merchant API'; end if;
 secret:='ppay_'||encode(extensions.gen_random_bytes(32),'hex'); prefix:=left(secret,17);
 insert into phonix_private.v2_merchant_keys(owner_id,key_hash,key_prefix)
 values(actor,encode(extensions.digest(secret,'sha256'),'hex'),prefix)
 on conflict(owner_id) do update set key_hash=excluded.key_hash,key_prefix=excluded.key_prefix,created_at=now(),revoked_at=null;
 return jsonb_build_object('api_key',secret,'prefix',prefix,'key_prefix',prefix,'created_at',now(),'key_created_at',now());
end $$;

create or replace function phonix_private.v2_api_key_revoke()
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member();
begin
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor for update;
 update phonix_private.v2_merchant_keys set revoked_at=now() where owner_id=actor and revoked_at is null;
 return jsonb_build_object('revoked',true);
end $$;

create or replace function phonix_private.v2_api_session_json(s phonix_private.v2_api_payment_sessions)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
  'id',s.id,'payment_id',s.id,'payment_reference',s.payment_reference,'checkout_code',c.checkout_code,
  'amount',s.amount_crs::text,'currency','CRS','status',case when s.status='completed' then 'completed' when s.expires_at<=now() then 'expired' else 'pending' end,
  'expires_at',s.expires_at,'created_at',s.created_at,'completed_at',s.completed_at,'payer_name',a.username,'receipt_id',s.payment_id,
  'paid_amount',p.paid_crs::text,'merchant_amount',p.amount_crs::text,'metadata',s.metadata,
  'payment_url','/pay/'||c.checkout_code||'?payment_id='||s.id::text,
  'payment_path','/pay/'||c.checkout_code||'?payment_id='||s.id::text,
  'checkouts',jsonb_build_object('product_name',s.product_name,'store_name',s.store_name,'checkout_code',c.checkout_code)
 ) from phonix_private.v2_checkouts c
 left join phonix_private.v2_accounts a on a.auth_user_id=s.paid_by
 left join phonix_private.v2_checkout_payments p on p.id=s.payment_id
 where c.id=s.checkout_id;
$$;
revoke all on function phonix_private.v2_api_session_json(phonix_private.v2_api_payment_sessions) from public,anon,authenticated;

create or replace function phonix_private.v2_api_dispatch(p_api_key text,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k phonix_private.v2_merchant_keys; actor uuid; c phonix_private.v2_checkouts; s phonix_private.v2_api_payment_sessions;
 reference text; metadata jsonb; payload jsonb; pages jsonb;
begin
 if p_api_key is null or p_api_key !~ '^ppay_[a-f0-9]{64}$' then raise exception 'Invalid API key' using errcode='42501'; end if;
 select * into k from phonix_private.v2_merchant_keys where key_hash=encode(extensions.digest(p_api_key,'sha256'),'hex') and revoked_at is null;
 if not found then raise exception 'Invalid API key' using errcode='42501'; end if;
 actor:=k.owner_id;
 -- Lock order matches key rotation and checkout administration.
 perform 1 from phonix_private.v2_accounts where auth_user_id=actor and account_type='business' for update;
 if not found or not phonix_private.v2_account_available(actor) then raise exception 'Merchant unavailable' using errcode='42501'; end if;
 select * into k from phonix_private.v2_merchant_keys where owner_id=actor and key_hash=encode(extensions.digest(p_api_key,'sha256'),'hex') and revoked_at is null for update;
 if not found then raise exception 'Invalid API key' using errcode='42501'; end if;
 if k.window_started_at<=now()-interval '1 minute' then k.window_started_at:=now(); k.window_requests:=0; end if;
 if k.window_requests>=120 then raise exception 'API rate limit reached. Retry after one minute' using errcode='P0001'; end if;
 update phonix_private.v2_merchant_keys set window_started_at=k.window_started_at,window_requests=k.window_requests+1 where owner_id=actor;
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>12000 then raise exception 'Invalid API payload'; end if;
 if p_action='list-checkouts' then
   perform phonix_private.v2_import_owner_checkouts(actor);
   select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'product_name',x.product_name,'store_name',x.store_name,'checkout_code',x.checkout_code,'price',x.price::text,'currency','CRS','is_active',x.is_active) order by x.created_at desc),'[]'::jsonb)
    into pages from phonix_private.v2_checkouts x where x.owner_id=actor and x.deleted_at is null;
   return jsonb_build_object('checkouts',pages);
 elsif p_action='create-payment' then
   reference:=btrim(p_payload->>'reference'); metadata:=coalesce(p_payload->'metadata','{}'::jsonb);
   if reference is null or char_length(reference) not between 1 and 128 then raise exception 'Supply a unique reference of 1 to 128 characters'; end if;
   if jsonb_typeof(metadata)<>'object' or octet_length(metadata::text)>8192 then raise exception 'Metadata must be an object no larger than 8 KB'; end if;
   payload:=jsonb_build_object('checkout_code',upper(btrim(p_payload->>'checkout_code')),'metadata',metadata);
   select * into s from phonix_private.v2_api_payment_sessions where owner_id=actor and payment_reference=reference;
   if found then
     if s.request_payload is distinct from payload then raise exception 'Reference already used with different payment details'; end if;
     return phonix_private.v2_api_session_json(s);
   end if;
   select * into c from phonix_private.v2_checkouts where checkout_code=upper(btrim(p_payload->>'checkout_code')) and owner_id=actor and is_active and deleted_at is null for share;
   if not found then raise exception 'Active checkout not found for this API key'; end if;
   if (select count(*) from phonix_private.v2_api_payment_sessions where owner_id=actor and created_at>now()-interval '1 minute')>=60 then raise exception 'Payment creation rate limit reached. Retry after one minute'; end if;
   insert into phonix_private.v2_api_payment_sessions(owner_id,checkout_id,payment_reference,request_payload,amount_crs,product_name,store_name,metadata)
   values(actor,c.id,reference,payload,c.price,c.product_name,c.store_name,metadata) returning * into s;
   return phonix_private.v2_api_session_json(s);
 elsif p_action='verify-payment' then
   select * into s from phonix_private.v2_api_payment_sessions where id=(p_payload->>'payment_id')::uuid and owner_id=actor;
   if not found then raise exception 'Payment not found'; end if;
   return phonix_private.v2_api_session_json(s);
 else raise exception 'Unknown API action';
 end if;
end $$;

create or replace function phonix_private.v2_api_payment_get(p_payment_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s phonix_private.v2_api_payment_sessions; c phonix_private.v2_checkouts;
begin
 select * into s from phonix_private.v2_api_payment_sessions where id=p_payment_id;
 if not found then raise exception 'Payment session not found'; end if;
 select * into c from phonix_private.v2_checkouts where id=s.checkout_id and is_active and deleted_at is null;
 if not found or not phonix_private.v2_account_available(s.owner_id) then raise exception 'Checkout not found or inactive'; end if;
 return phonix_private.v2_checkout_json(c)||jsonb_build_object('price',s.amount_crs::text,'product_name',s.product_name,'store_name',s.store_name,
  'api_payment_id',s.id,'payment_reference',s.payment_reference,'status',case when s.status='completed' then 'completed' when s.expires_at<=now() then 'expired' else 'pending' end,'expires_at',s.expires_at);
end $$;

-- Sales includes pending and expired API sessions, while revenue uses only
-- committed checkout settlements. No provider webhook success is invented.
create or replace function phonix_private.v2_my_sales()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=phonix_private.v2_require_member(); sales jsonb; sessions jsonb;
begin
 select coalesce(jsonb_agg(item order by created_at desc),'[]'::jsonb) into sales from (
   select p.created_at,jsonb_build_object('id',p.id,'checkout_id',p.checkout_id,'product_name',p.product_name,'store_name',p.store_name,'checkout_code',c.checkout_code,
     'amount',p.amount_crs::text,'paid_crs',p.paid_crs::text,'payer_name',a.username,'created_at',p.created_at,'source',p.source,'payment_method',p.payment_method,'details',p.details,'legacy',false) as item
   from phonix_private.v2_checkout_payments p join phonix_private.v2_checkouts c on c.id=p.checkout_id
   join phonix_private.v2_accounts a on a.auth_user_id=p.payer_id where p.merchant_id=actor
   union all
   select p.created_at,jsonb_build_object('id','legacy_'||p.id::text,'checkout_id',c.id,'product_name',c.product_name,'store_name',c.store_name,'checkout_code',c.checkout_code,
     'amount',round(p.amount,2)::text,'paid_crs',round(p.amount,2)::text,'payer_name',p.payer_name,'created_at',p.created_at,'source','checkout','payment_method','card','legacy',true)
   from public.checkout_payments p join public.checkouts c on c.id=p.checkout_id
   join phonix_private.v2_balance_restorations r on r.legacy_profile_id=c.profile_id
   where r.target_auth_id=actor and upper(c.currency)='CRS' and p.status='completed'
     and p.amount>=0 and p.amount::text not in ('NaN','Infinity','-Infinity')
 ) recorded;
 select coalesce(jsonb_agg(phonix_private.v2_api_session_json(s) order by s.created_at desc,s.id),'[]'::jsonb) into sessions
  from phonix_private.v2_api_payment_sessions s where s.owner_id=actor;
 return jsonb_build_object('sales',sales,'api_payments',sessions);
end $$;

create or replace function public.phonix_api_settings() returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_api_settings();$$;
create or replace function public.phonix_api_key_rotate() returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_api_key_rotate();$$;
create or replace function public.phonix_api_key_revoke() returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_api_key_revoke();$$;
create or replace function public.phonix_api_dispatch(p_api_key text,p_action text,p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$select phonix_private.v2_api_dispatch(p_api_key,p_action,p_payload);$$;
create or replace function public.phonix_api_payment_get(p_payment_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select phonix_private.v2_api_payment_get(p_payment_id);$$;

revoke all on function phonix_private.v2_api_settings(),phonix_private.v2_api_key_rotate(),phonix_private.v2_api_key_revoke(),phonix_private.v2_api_dispatch(text,text,jsonb),phonix_private.v2_api_payment_get(uuid) from public,anon,authenticated,service_role;
revoke all on function public.phonix_api_settings(),public.phonix_api_key_rotate(),public.phonix_api_key_revoke(),public.phonix_api_dispatch(text,text,jsonb),public.phonix_api_payment_get(uuid) from public,anon,authenticated,service_role;
grant execute on function phonix_private.v2_api_settings(),phonix_private.v2_api_key_rotate(),phonix_private.v2_api_key_revoke(),public.phonix_api_settings(),public.phonix_api_key_rotate(),public.phonix_api_key_revoke() to authenticated;
grant execute on function phonix_private.v2_api_payment_get(uuid),public.phonix_api_payment_get(uuid) to anon,authenticated;
grant usage on schema phonix_private to service_role;
grant execute on function phonix_private.v2_api_dispatch(text,text,jsonb),public.phonix_api_dispatch(text,text,jsonb) to service_role;
