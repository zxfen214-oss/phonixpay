-- Synthetic isolated-test fixtures. Never apply to a hosted project.
INSERT INTO auth.users(id,email,aud,role,encrypted_password,is_anonymous) VALUES
 ('f9200000-0000-4000-8000-000000000001','native-payer@example.invalid','authenticated','authenticated',extensions.crypt('Fixture-password-2026',extensions.gen_salt('bf')),false),
 ('f9200000-0000-4000-8000-000000000002','native-merchant@example.invalid','authenticated','authenticated',extensions.crypt('Fixture-password-2026',extensions.gen_salt('bf')),false),
 ('f9200000-0000-4000-8000-000000000003','native-other@example.invalid','authenticated','authenticated',extensions.crypt('Fixture-password-2026',extensions.gen_salt('bf')),false);
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,account_type) VALUES
 ('f9200000-0000-4000-8000-000000000001','NativeFixturePayer','RCC',1000,'checking'),
 ('f9200000-0000-4000-8000-000000000002','NativeFixtureMerchant','RCC',0,'business'),
 ('f9200000-0000-4000-8000-000000000003','NativeFixtureOther','RCC',1000,'checking');
INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,cashback_percent,discount_percent,benefits) VALUES
 ('fixture-native-card','RCC','Native fixture card',5,'visa',2,10,'Fixture'),
 ('fixture-native-plain','RCC','Native plain card',5,'visa',0,0,'Fixture');
INSERT INTO phonix_private.v2_cards(card_id,owner_id,balance_crs,active,product_id,type,nickname,card_number,cvv,expiry_month,expiry_year,cardholder_name) VALUES
 ('f9200000-0000-4000-8000-000000000101','f9200000-0000-4000-8000-000000000001',1000,true,'fixture-native-card','debit_visa','Native fixture card','4000000000001016','731','12','99','NATIVE FIXTURE PAYER'),
 ('f9200000-0000-4000-8000-000000000102','f9200000-0000-4000-8000-000000000001',1000,true,'fixture-native-card','debit_visa','Second native fixture card','4000000000001024','732','12','99','NATIVE FIXTURE PAYER'),
 ('f9200000-0000-4000-8000-000000000103','f9200000-0000-4000-8000-000000000003',1000,true,'fixture-native-card','debit_visa','Other native fixture card','4000000000001032','733','12','99','NATIVE FIXTURE OTHER');
INSERT INTO phonix_private.v2_checkouts(id,owner_id,checkout_code,product_name,store_name,price,category,payment_methods) VALUES
 ('f9200000-0000-4000-8000-000000000201','f9200000-0000-4000-8000-000000000002','NATIVE-CHECKOUT','Native fixture product','Native fixture store',100,'Digital Products','{"wallet":{"enabled":true},"cards":{"enabled":true}}'),
 ('f9200000-0000-4000-8000-000000000202','f9200000-0000-4000-8000-000000000001','NATIVE-SELF','Own fixture product','Own fixture store',100,'Digital Products','{"wallet":{"enabled":true},"cards":{"enabled":true}}'),
 ('f9200000-0000-4000-8000-000000000203','f9200000-0000-4000-8000-000000000002','NATIVE-WALLET','Wallet fixture product','Native fixture store',100,'Digital Products','{"wallet":{"enabled":true},"cards":{"enabled":false}}'),
 ('f9200000-0000-4000-8000-000000000204','f9200000-0000-4000-8000-000000000002','NATIVE-PHYSICAL','Physical fixture product','Native fixture store',100,'Physical Products','{"wallet":{"enabled":true},"cards":{"enabled":true}}');
INSERT INTO phonix_private.v2_api_payment_sessions(id,owner_id,checkout_id,payment_reference,request_payload,amount_crs,product_name,store_name,expires_at) VALUES
 ('f9200000-0000-4000-8000-000000000301','f9200000-0000-4000-8000-000000000002','f9200000-0000-4000-8000-000000000201','native-valid','{}',75.50,'API native product','API native store',now()+interval '30 minutes'),
 ('f9200000-0000-4000-8000-000000000302','f9200000-0000-4000-8000-000000000002','f9200000-0000-4000-8000-000000000201','native-expired','{}',75.50,'Expired native product','API native store',now()-interval '1 minute'),
 ('f9200000-0000-4000-8000-000000000303','f9200000-0000-4000-8000-000000000002','f9200000-0000-4000-8000-000000000204','native-wrong-checkout','{}',75.50,'Wrong native product','API native store',now()+interval '30 minutes');
