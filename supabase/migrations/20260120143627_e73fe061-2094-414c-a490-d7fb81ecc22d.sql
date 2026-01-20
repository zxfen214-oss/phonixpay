-- Add payment method configuration columns to checkouts table
ALTER TABLE public.checkouts
ADD COLUMN payment_methods JSONB DEFAULT '{}' NOT NULL;

-- The payment_methods JSONB will store:
-- {
--   "cards": { "enabled": true, "card_ids": ["id1", "id2"] },  -- Credit/Debit cards
--   "amex": { "enabled": true, "card_ids": ["id1"] },  -- AMEX cards
--   "bank_deposit": { "enabled": true, "bank_id": "bank_id" },  -- Bank deposit
--   "stripe": { "enabled": true, "api_key": "sk_..." }  -- Stripe
-- }

-- Update RLS for checkout_payments to allow public inserts (for customers paying)
CREATE POLICY "Anyone can create checkout payments"
ON public.checkout_payments
FOR INSERT
WITH CHECK (true);