INSERT INTO public.regions (name, balance_min, balance_max, citizen_id_min, citizen_id_max, credit_debit_enabled, amex_enabled, stripe_enabled, bank_transfer_enabled)
VALUES ('SUS City', 20000000, 35000000, 3000, 3099, true, true, true, true)
ON CONFLICT DO NOTHING;