
-- Create sale_notifications table
CREATE TABLE public.sale_notifications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  profile_id UUID NOT NULL,
  product_name TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.sale_notifications ENABLE ROW LEVEL SECURITY;

-- Public insert (anyone can create a notification when purchasing)
CREATE POLICY "Allow public insert on sale_notifications"
ON public.sale_notifications FOR INSERT
WITH CHECK (true);

-- Public read (profile filtering done in app)
CREATE POLICY "Allow public read on sale_notifications"
ON public.sale_notifications FOR SELECT
USING (true);

-- Public delete (so users can clear notifications)
CREATE POLICY "Allow public delete on sale_notifications"
ON public.sale_notifications FOR DELETE
USING (true);

-- Enable realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.sale_notifications;
