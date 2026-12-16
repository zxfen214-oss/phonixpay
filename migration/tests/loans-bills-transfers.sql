-- Isolated database only. Run after the restoration migrations inside an outer
-- transaction ending in ROLLBACK. These are synthetic accounts and ledger funds.
CREATE OR REPLACE FUNCTION pg_temp.economy_expect_error(p_sql text,p_message text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 BEGIN EXECUTE p_sql;
 EXCEPTION WHEN OTHERS THEN
  IF position(lower(p_message) in lower(SQLERRM))=0 THEN RAISE EXCEPTION 'Unexpected failure: % (wanted %)',SQLERRM,p_message; END IF;
  RETURN;
 END;
 RAISE EXCEPTION 'Expected rejection containing %',p_message;
END $$;
INSERT INTO auth.users(id,email,aud,role,is_anonymous)
VALUES('e7200000-0000-4000-8000-000000000001','economy-a@example.invalid','authenticated','authenticated',false),
 ('e7200000-0000-4000-8000-000000000002','economy-b@example.invalid','authenticated','authenticated',false);
INSERT INTO phonix_private.v2_regions(code,name) VALUES('TEA','Economy A'),('TEB','Economy B');
INSERT INTO phonix_private.v2_accounts(auth_user_id,username,region,balance)
VALUES('e7200000-0000-4000-8000-000000000001','economy_test_a','TEA',100000),
 ('e7200000-0000-4000-8000-000000000002','economy_test_b','TEB',100000);
INSERT INTO phonix_private.v2_tariffs(from_region,to_region,rate) VALUES('TEB','TEA',0.05);
INSERT INTO phonix_private.v2_cards(card_id,owner_id,nickname,balance_crs)
VALUES('e7200000-0000-4000-8000-000000000101','e7200000-0000-4000-8000-000000000001','Economy A card',0),
 ('e7200000-0000-4000-8000-000000000102','e7200000-0000-4000-8000-000000000002','Economy B card',200);
SELECT set_config('request.jwt.claims','{"sub":"e7200000-0000-4000-8000-000000000001","role":"authenticated"}',true);
SELECT set_config('request.jwt.claim.sub','e7200000-0000-4000-8000-000000000001',true);

DO $$
DECLARE a uuid:='e7200000-0000-4000-8000-000000000001'; b uuid:='e7200000-0000-4000-8000-000000000002';
 c uuid:='e7200000-0000-4000-8000-000000000101'; other_card uuid:='e7200000-0000-4000-8000-000000000102';
 quote jsonb; result jsonb; replay jsonb; snap jsonb; qid uuid; req uuid; loan_id uuid; loan_request uuid; repay_request uuid;
 bill_request uuid; card_bill_request uuid; wallet_before numeric; recipient_before numeric; treasury_before numeric; card_before numeric;
BEGIN
 -- Moving one's own funds cannot manufacture lending eligibility.
 PERFORM public.phonix_card_funds(gen_random_uuid(),c,'deposit',500);
 PERFORM public.phonix_card_funds(gen_random_uuid(),c,'withdraw',500);
 snap:=(public.phonix_my_loans())->'snapshot';
 IF (snap->>'daily_volume_crs')::numeric<>0 OR (snap->>'eligible_loan_crs')::numeric<>0 OR (snap->>'credit_score')::integer<>0 THEN RAISE EXCEPTION 'Self card funding inflated loan eligibility'; END IF;
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_loan_request(gen_random_uuid(),1)','eligible loan limit');

 wallet_before:=(SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a);
 recipient_before:=(SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=b);
 treasury_before:=(SELECT available_crs FROM phonix_private.v2_treasury WHERE id=1);
 quote:=public.phonix_transfer_quote('@ECONOMY_TEST_B',100); qid:=(quote->>'quote_id')::uuid;
 IF (quote->>'tax_crs')::numeric<>1.85 OR (quote->>'tariff_crs')::numeric<>5 OR (quote->>'net_crs')::numeric<>98.15 OR (quote->>'total_crs')::numeric<>105 THEN RAISE EXCEPTION 'Transfer fee quote is incorrect'; END IF;
 req:=gen_random_uuid(); result:=public.phonix_transfer_confirm(req,qid); replay:=public.phonix_transfer_confirm(req,qid);
 IF result<>replay THEN RAISE EXCEPTION 'Transfer replay changed receipt'; END IF;
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a)<>wallet_before-105
 OR (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=b)<>recipient_before+98.15
 OR (SELECT available_crs FROM phonix_private.v2_treasury WHERE id=1)<>treasury_before+6.85 THEN RAISE EXCEPTION 'Transfer settlement did not conserve fees and funds'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_account_journal WHERE request_id=req)<>2
 OR (SELECT count(*) FROM phonix_private.v2_treasury_operations WHERE request_id=req AND kind='transfer_fees')<>1 THEN RAISE EXCEPTION 'Transfer ledger is incomplete or duplicated'; END IF;
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_transfer_confirm(gen_random_uuid(),%L)',qid),'already been paid');
 UPDATE phonix_private.v2_transfer_quotes SET expires_at=now()-interval '1 minute' WHERE id=qid;
 IF public.phonix_transfer_confirm(req,qid)<>result THEN RAISE EXCEPTION 'Committed quote failed replay after expiry'; END IF;

 quote:=public.phonix_transfer_quote('economy_test_b',10); qid:=(quote->>'quote_id')::uuid;
 UPDATE phonix_private.v2_transfer_quotes SET expires_at=now()-interval '1 minute' WHERE id=qid;
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_transfer_confirm(gen_random_uuid(),%L)',qid),'expired');
 quote:=public.phonix_transfer_quote('economy_test_b',10); qid:=(quote->>'quote_id')::uuid;
 UPDATE phonix_private.v2_tariffs SET rate=0.06 WHERE from_region='TEB' AND to_region='TEA';
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_transfer_confirm(gen_random_uuid(),%L)',qid),'terms changed');
 UPDATE phonix_private.v2_tariffs SET rate=0.05 WHERE from_region='TEB' AND to_region='TEA';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',b::text,true);
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_transfer_confirm(gen_random_uuid(),%L)',qid),'Quote not found');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',a::text,true);
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_transfer_quote(''economy_test_b'',1000000)','Insufficient CRS');
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_transfer_quote(''economy_test_a'',1)','Recipient unavailable');
 UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id=b;
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_transfer_quote(''economy_test_b'',1)','Recipient unavailable');
 UPDATE phonix_private.v2_accounts SET status='active' WHERE auth_user_id=b;

 snap:=(public.phonix_my_loans())->'snapshot';
 IF (snap->>'daily_volume_crs')::numeric<>105 OR (snap->>'eligible_loan_crs')::numeric<>105 THEN RAISE EXCEPTION 'Actual transfer history did not produce correct loan limit'; END IF;
 wallet_before:=(SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a);
 loan_request:=gen_random_uuid(); result:=public.phonix_loan_request(loan_request,30); loan_id:=(result->>'loan_id')::uuid;
 IF public.phonix_loan_request(loan_request,30)<>result OR (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a)<>wallet_before+30 THEN RAISE EXCEPTION 'Loan issue replay duplicated credit'; END IF;
 snap:=(public.phonix_my_loans())->'snapshot';
 IF (snap->>'daily_volume_crs')::numeric<>105 OR (snap->>'eligible_loan_crs')::numeric<>75 OR (snap->>'outstanding_crs')::numeric<>30 THEN RAISE EXCEPTION 'Outstanding loan or disbursement affected eligibility incorrectly'; END IF;
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_loan_request(gen_random_uuid(),75.01)','eligible loan limit');
 repay_request:=gen_random_uuid(); result:=public.phonix_loan_repay(repay_request,loan_id,10);
 IF public.phonix_loan_repay(repay_request,loan_id,10)<>result OR (result->>'remaining_crs')::numeric<>20 THEN RAISE EXCEPTION 'Partial repayment or its replay is wrong'; END IF;
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_loan_repay(gen_random_uuid(),%L,20.01)',loan_id),'outstanding loan');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',b::text,true);
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_loan_repay(gen_random_uuid(),%L,1)',loan_id),'Active loan not found');
 IF jsonb_array_length((public.phonix_my_loans())->'loans')<>0 THEN RAISE EXCEPTION 'Other user saw loan history'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',a::text,true);
 result:=public.phonix_loan_repay(gen_random_uuid(),loan_id,20);
 IF (result->>'remaining_crs')::numeric<>0 OR (SELECT status FROM phonix_private.v2_loans WHERE id=loan_id)<>'repaid'
 OR (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a)<>wallet_before THEN RAISE EXCEPTION 'Full repayment did not close an interest-free loan exactly'; END IF;

 PERFORM public.phonix_card_funds(gen_random_uuid(),c,'deposit',100);
 wallet_before:=(SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a);
 treasury_before:=(SELECT available_crs FROM phonix_private.v2_treasury WHERE id=1);
 bill_request:=gen_random_uuid(); result:=public.phonix_bill_pay(bill_request,'electricity','TEST-ELEC',12.34,NULL);
 IF public.phonix_bill_pay(bill_request,'electricity','TEST-ELEC',12.34,NULL)<>result THEN RAISE EXCEPTION 'Wallet bill replay changed result'; END IF;
 IF (SELECT balance FROM phonix_private.v2_accounts WHERE auth_user_id=a)<>wallet_before-12.34
 OR (SELECT available_crs FROM phonix_private.v2_treasury WHERE id=1)<>treasury_before+12.34 THEN RAISE EXCEPTION 'Wallet bill did not settle to treasury'; END IF;
 card_before:=(SELECT balance_crs FROM phonix_private.v2_cards WHERE card_id=c);
 card_bill_request:=gen_random_uuid(); result:=public.phonix_bill_pay(card_bill_request,'water','TEST-WATER',23.45,c);
 IF public.phonix_bill_pay(card_bill_request,'water','TEST-WATER',23.45,c)<>result THEN RAISE EXCEPTION 'Card bill replay changed result'; END IF;
 IF (SELECT balance_crs FROM phonix_private.v2_cards WHERE card_id=c)<>card_before-23.45
 OR (SELECT available_crs FROM phonix_private.v2_treasury WHERE id=1)<>treasury_before+35.79 THEN RAISE EXCEPTION 'Card bill did not settle to treasury'; END IF;
 IF (SELECT count(*) FROM phonix_private.v2_bills WHERE owner_id=a)<>2 OR jsonb_array_length((public.phonix_my_bills())->'payments')<>2
 OR (SELECT count(*) FROM phonix_private.v2_card_journal WHERE request_id=card_bill_request AND kind='bill_payment')<>1 THEN RAISE EXCEPTION 'Bill history or journal is incomplete'; END IF;
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_bill_pay(gen_random_uuid(),''phone'',''OTHER-CARD'',1,%L)',other_card),'Card unavailable');
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_bill_pay(gen_random_uuid(),''invalid'',''TEST'',1,NULL)','bill category');
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=false WHERE code='TEA';
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_bill_pay(gen_random_uuid(),''phone'',''PAUSED'',1,%L)',c),'paused');
 UPDATE phonix_private.v2_regions SET credit_debit_enabled=true WHERE code='TEA';
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',b::text,true);
 IF jsonb_array_length((public.phonix_my_bills())->'payments')<>0 THEN RAISE EXCEPTION 'Other user saw bill history'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true); PERFORM set_config('request.jwt.claim.sub',a::text,true);

 UPDATE phonix_private.v2_accounts SET status='suspended' WHERE auth_user_id=a;
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_loan_request(gen_random_uuid(),1)','suspended');
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_loan_repay(gen_random_uuid(),%L,1)',loan_id),'suspended');
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_bill_pay(gen_random_uuid(),''phone'',''SUSPENDED'',1,NULL)','suspended');
 PERFORM pg_temp.economy_expect_error('SELECT public.phonix_transfer_quote(''economy_test_b'',1)','suspended');
 PERFORM pg_temp.economy_expect_error(format('SELECT public.phonix_transfer_confirm(gen_random_uuid(),%L)',qid),'suspended');
END $$;
SELECT 'Transfer fees/quotes, loans/repayments, bills/treasury and suspension assertions passed' AS result;
