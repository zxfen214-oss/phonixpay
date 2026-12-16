import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Check, ShieldCheck, Link2, X, ExternalLink } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import PhonixLogo from '@/components/PhonixLogo';
import { supabase } from '@/integrations/supabase/client';
import { formatCRS, type FreshAccount } from '@/lib/freshData';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { toast } from 'sonner';

const SCOPES: Record<string, string> = {
  read_profile: 'View your PhonixPay username and region',
  read_balance: 'View your username and CRS balance',
};
type RegisteredApp = { id: string; app_name: string; app_url: string; redirect_uri: string; scopes: string[]; token_days: number };

const OriginalConnect = ({ userId, account }: { userId: string; account: Pick<FreshAccount, 'username' | 'balance'> }) => {
  const [params] = useSearchParams();
  const [app, setApp] = useState<RegisteredApp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [pending, setPending] = useState(() => pendingOperation(userId));
  const lock = useRef(false);
  const readSequence = useRef(0);
  const clientId = (params.get('client_id') || '').toLowerCase();
  const redirectUri = params.get('redirect_uri') || '';
  const challenge = params.get('code_challenge') || '';
  const method = params.get('code_challenge_method') || '';
  const state = params.get('state') || '';
  const scopeValue = params.get('scope') || params.get('scopes') || 'read_profile';
  const requestedScopes = scopeValue.split(/[ ,]+/).filter(Boolean);
  const canRetry = !!pending && pending.fn === 'phonix_connection_approve'
    && pending.args.p_client === clientId && pending.args.p_redirect_uri === redirectUri
    && pending.args.p_challenge === challenge && pending.args.p_state === state;

  const load = useCallback(async () => {
    const sequence = ++readSequence.current;
    setLoading(true); setError(''); setApp(null);
    try {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) throw new Error('This link must include a registered client ID.');
      if (method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || state.length < 16 || state.length > 512) throw new Error('This connection requires S256 PKCE and a random state. Ask the app to start a new connection.');
      const scopes = scopeValue.split(/[ ,]+/).filter(Boolean);
      if (!scopes.length || scopes.some(scope => !(scope in SCOPES)) || new Set(scopes).size !== scopes.length) throw new Error('This app requested unsupported or duplicate permissions.');
      const callback = new URL(redirectUri);
      if (callback.protocol !== 'https:' || callback.hash || callback.username || callback.password) throw new Error('A registered HTTPS callback URL is required.');
      const { data, error: readError } = await (supabase as any).rpc('phonix_connection_info', { p_client: clientId, p_redirect_uri: redirectUri, p_scopes: scopes });
      if (readError) throw new Error(readError.message || 'This app is not registered.');
      const result = data as RegisteredApp;
      if (!result || result.id !== clientId || result.redirect_uri !== redirectUri || new URL(result.redirect_uri).origin !== result.app_url) throw new Error('The registered callback could not be verified.');
      if (sequence === readSequence.current) setApp(result);
    } catch (cause) { if (sequence === readSequence.current) setError(cause instanceof Error ? cause.message : 'Could not load this app.'); }
    finally { if (sequence === readSequence.current) setLoading(false); }
  }, [clientId, redirectUri, challenge, method, state, scopeValue]);
  useEffect(() => { setPending(pendingOperation(userId)); void load(); return () => { readSequence.current++; }; }, [load, userId]);

  function deny() {
    if (!app || working) return;
    const url = new URL(app.redirect_uri);
    url.searchParams.set('error', 'access_denied'); url.searchParams.set('state', state);
    window.location.assign(url.toString());
  }
  async function approve() {
    if (!app || lock.current || (pending && !canRetry)) return;
    lock.current = true; setWorking(true);
    try {
      const result = await runOperation(userId, 'phonix_connection_approve', {
        p_client: clientId, p_redirect_uri: redirectUri, p_scopes: requestedScopes, p_challenge: challenge, p_state: state,
      }, `Connect to ${app.app_name}`, canRetry);
      if (result.redirect_uri !== app.redirect_uri || result.state !== state || typeof result.code !== 'string') throw new Error('The connection response could not be verified.');
      if (Date.parse(result.expires_at) <= Date.now()) throw new Error('This approval expired. Click Approve again to create a new request.');
      const url = new URL(app.redirect_uri);
      // Only a short-lived authorization code is sent to the exact registered callback.
      url.searchParams.set('code', result.code); url.searchParams.set('state', state);
      window.location.assign(url.toString());
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'Connection approval failed.'); }
    finally { setPending(pendingOperation(userId)); setWorking(false); lock.current = false; }
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 16, filter: 'blur(10px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-md glass-card-strong rounded-3xl p-6 space-y-5"
      >
        <div className="flex items-center justify-center gap-3">
          <PhonixLogo size="lg" className="!w-14 !h-14" />
          <Link2 className="w-5 h-5 text-muted-foreground" />
          <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
            <ExternalLink className="w-6 h-6 text-primary" />
          </div>
        </div>

        <div className="text-center space-y-1">
          <h1 className="text-xl font-bold">Connect to {app?.app_name || 'App'}</h1>
          {app?.app_url && (
            <p className="text-xs text-muted-foreground break-all">{app.app_url}</p>
          )}
        </div>

        <div className="rounded-2xl border border-border/40 p-4 space-y-1">
          <p className="text-xs text-muted-foreground">Signed in as</p>
          <p className="font-semibold">@{account.username}</p>
          <p className="text-sm text-muted-foreground">Balance: {formatCRS(account.balance)} CRS</p>
        </div>

        {loading && <p className="text-sm text-muted-foreground text-center">Checking the registered app…</p>}
        {error && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {pending && !canRetry && <p role="status" className="text-sm text-muted-foreground">Complete your pending request in its original screen before approving this connection: {pending.label}</p>}
        <div className="space-y-2">
          <p className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" /> This app will be able to:
          </p>
          <ul className="space-y-1.5">
            {(app?.scopes || []).map((scope) => (
              <li key={scope} className="flex items-start gap-2 text-sm">
                <Check className="w-4 h-4 text-success mt-0.5 shrink-0" />
                <span>{SCOPES[scope]}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[11px] text-muted-foreground">
          Access expires after 30 days. You can revoke it any time in Settings → Connected Apps.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <HapticButton variant="outline" className="rounded-xl" onClick={deny} disabled={working || !app}>
            <X className="w-4 h-4 mr-1" /> Deny
          </HapticButton>
          <HapticButton className="rounded-xl gradient-primary text-white" onClick={() => void approve()} disabled={working || !app || !!error || (!!pending && !canRetry)}>
            <Check className="w-4 h-4 mr-1" /> {working ? 'Approving…' : canRetry ? 'Retry approval' : 'Approve'}
          </HapticButton>
        </div>
      </motion.div>
    </div>
  );
};

export default OriginalConnect;
