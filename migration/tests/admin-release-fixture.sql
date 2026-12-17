-- Isolated synthetic fixtures; never run against a hosted database.
DO $$DECLARE admin_email text; BEGIN
 admin_email:=substring(pg_get_functiondef('phonix_private.v2_is_admin()'::regprocedure) FROM $email$lower\(u\.email\)\s*=\s*'([^']+)'$email$);
 IF admin_email IS NULL THEN RAISE EXCEPTION 'Cannot resolve administrator gate for isolated fixture'; END IF;
 INSERT INTO auth.users(id,email,aud,role,encrypted_password,is_anonymous,raw_user_meta_data) VALUES
 ('ca110000-0000-4000-8000-000000000001',admin_email,'authenticated','authenticated',extensions.crypt('Release-fixture-password',extensions.gen_salt('bf')),false,'{}'),
 ('ca110000-0000-4000-8000-000000000002','release-recipient@example.invalid','authenticated','authenticated',extensions.crypt('Release-fixture-password',extensions.gen_salt('bf')),false,'{}'),
 ('ca110000-0000-4000-8000-000000000003','release-spoof@example.invalid','authenticated','authenticated',NULL,false,'{"role":"admin","is_admin":true}'),
 ('ca110000-0000-4000-8000-000000000004','release-manager@example.invalid','authenticated','authenticated',NULL,false,'{}'),
 ('ca110000-0000-4000-8000-000000000005','release-suspended@example.invalid','authenticated','authenticated',NULL,false,'{}'),
 ('ca110000-0000-4000-8000-000000000006','release-registration@example.invalid','authenticated','authenticated',NULL,false,'{}'),
 ('ca110000-0000-4000-8000-000000000007','release-historical@example.invalid','authenticated','authenticated',NULL,false,'{}'),
 ('ca110000-0000-4000-8000-000000000008','release-peer@example.invalid','authenticated','authenticated',NULL,false,'{}'),
 ('ca110000-0000-4000-8000-000000000009','release-capacity@example.invalid','authenticated','authenticated',NULL,false,'{}');
END $$;
INSERT INTO phonix_private.v2_regions(code,name,enabled) VALUES
 ('CR','Historical CR',true),('BCC','Historical BCC',true),('CV','Historical CV',true),('NMC','Historical NMC',true)
 ON CONFLICT(code) DO UPDATE SET enabled=true;
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance,status) VALUES
 ('ca110000-0000-4000-8000-000000000001','ReleaseAdmin','RCC',0,'active'),
 ('ca110000-0000-4000-8000-000000000002','ReleaseRecipient','RCC',100,'active'),
 ('ca110000-0000-4000-8000-000000000003','ReleaseSpoof','RCC',0,'active'),
 ('ca110000-0000-4000-8000-000000000004','ReleaseManager','RCC',0,'active'),
 ('ca110000-0000-4000-8000-000000000005','ReleaseSuspended','RCC',0,'suspended'),
 ('ca110000-0000-4000-8000-000000000007','ReleaseHistorical','CR',123.45,'active'),
 ('ca110000-0000-4000-8000-000000000008','ReleasePeer','RCC',10000,'active'),
 ('ca110000-0000-4000-8000-000000000009','ReleaseCapacity','RCC',9999999999999999999999.99,'active');
INSERT INTO phonix_private.v2_admins(auth_user_id) VALUES('ca110000-0000-4000-8000-000000000001');
INSERT INTO phonix_private.v2_managers(owner_id,assigned_by) VALUES('ca110000-0000-4000-8000-000000000004','ca110000-0000-4000-8000-000000000001');
INSERT INTO phonix_private.v2_card_products(id,region,name,price_crs,network,is_active) VALUES
 ('release-historical-cr','CR','Historical CR card',1,'visa',true),
 ('release-historical-bcc','BCC','Historical BCC card',1,'visa',true),
 ('release-historical-cv','CV','Historical CV card',1,'visa',true),
 ('release-historical-nmc','NMC','Historical NMC card',1,'visa',true);
INSERT INTO phonix_private.v2_cards(card_id,owner_id,product_id,balance_crs) VALUES
 ('ca220000-0000-4000-8000-000000000007','ca110000-0000-4000-8000-000000000007','release-historical-cr',10);
INSERT INTO phonix_private.v2_legacy_balance_snapshot(legacy_profile_id,username,club_name,original_amount,preferred_currency,club_currency,effective_currency,effective_crs,club_crs) VALUES
 ('ca330000-0000-4000-8000-000000000002','ReleaseRecipient','RCC',100,'CRS','CRS','CRS',100,100),
 ('ca330000-0000-4000-8000-000000000003','ReleaseSpoof','RCC',100,'CRS','CRS','CRS',100,100);
INSERT INTO phonix_private.v2_balance_restorations(legacy_profile_id,target_auth_id,approved_by,conversion_basis,amount_crs,previous_balance) VALUES
 ('ca330000-0000-4000-8000-000000000002','ca110000-0000-4000-8000-000000000002','ca110000-0000-4000-8000-000000000001','effective',100,0);
