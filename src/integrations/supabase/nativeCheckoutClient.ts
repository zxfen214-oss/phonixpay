import { createClient } from '@supabase/supabase-js';

// Native card authorization is independent of the app's signed-in account.
// In particular, signing in after an uncertain guest payment must not change
// its RPC role or prevent confirmation of the original request.
export const nativeCheckoutClient = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'phonix_native_checkout_anonymous' } },
);
