-- Disposable fixture only. Never execute against a hosted database.
INSERT INTO auth.users(id,email,aud,role,encrypted_password,is_anonymous) VALUES
 ('f9100000-0000-4000-8000-000000000001','payer@example.invalid','authenticated','authenticated',extensions.crypt('Fixture-password-2026',extensions.gen_salt('bf')),false),
 ('f9100000-0000-4000-8000-000000000002','merchant@example.invalid','authenticated','authenticated',extensions.crypt('Fixture-password-2026',extensions.gen_salt('bf')),false),
 ('f9100000-0000-4000-8000-000000000003','tax@example.invalid','authenticated','authenticated',extensions.crypt('Fixture-password-2026',extensions.gen_salt('bf')),false);
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,account_type) VALUES
 ('f9100000-0000-4000-8000-000000000001','FixturePayer','RCC',1000,'checking'),
 ('f9100000-0000-4000-8000-000000000002','FixtureMerchant','RCC',0,'business'),
 ('f9100000-0000-4000-8000-000000000003','PhonixPayTaxes','RCC',0,'checking');
