import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.89.0';
import { paymentHandler } from './handler.ts';

const publicOrigin = Deno.env.get('PHONIXPAY_PUBLIC_URL') || 'https://phonixpay-git-recovery-preview-zxfen214-oss-projects.vercel.app';
Deno.serve(paymentHandler(async (apiKey, action, payload) => {
  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!projectUrl || !serviceKey) throw new Error('Payment service unavailable');
  const client = createClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc('phonix_api_dispatch', { p_api_key: apiKey, p_action: action, p_payload: payload });
  if (error) throw error;
  return data;
}, publicOrigin));
