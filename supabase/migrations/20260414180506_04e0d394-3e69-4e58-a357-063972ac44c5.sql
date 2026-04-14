
CREATE TABLE public.webhook_logs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  api_payment_id UUID NOT NULL REFERENCES public.api_payments(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  webhook_url TEXT NOT NULL,
  status_code INTEGER,
  response_body TEXT,
  error_message TEXT,
  success BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.webhook_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on webhook_logs" ON public.webhook_logs FOR SELECT USING (true);
CREATE POLICY "Allow public insert on webhook_logs" ON public.webhook_logs FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public delete on webhook_logs" ON public.webhook_logs FOR DELETE USING (true);

CREATE INDEX idx_webhook_logs_payment ON public.webhook_logs(api_payment_id);
