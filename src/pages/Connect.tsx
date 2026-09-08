import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Check, ShieldCheck, Link2, X, ExternalLink } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import PhonixLogo from '@/components/PhonixLogo';
import { supabase } from '@/integrations/supabase/client';
import { formatBalance } from '@/lib/balanceUtils';
import { currencyForClub, formatCurrencyAmount } from '@/lib/currency';
import { toast } from 'sonner';

// Consent screen for third-party sites to connect to a PhonixPay account.
// Called as: /connect?app_name=MyStore&app_url=https://mystore.com&redirect_uri=https://mystore.com/callback&scopes=read_balance,charge,credit
const ALL_SCOPES: Record<string, string> = {
  read_balance: 'View your username and balance',
  charge: 'Charge (deduct) funds from your account',
  credit: 'Send funds to your account (payouts / sales)',
};

const genToken = () =>
  'pxc_' + Array.from(crypto.getRandomValues(new Uint8Array(24)))
    .map((b) => b.toString(16).padStart(2, '0')).join('');

const Connect = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [working, setWorking] = useState(false);

  const appName = params.get('app_name') || 'External App';
  const appUrl = params.get('app_url') || '';
  const redirectUri = params.get('redirect_uri') || '';
  const requestedScopes = useMemo(
    () => (params.get('scopes') || 'read_balance,charge,credit')
      .split(',').map((s) => s.trim()).filter((s) => s in ALL_SCOPES),
    [params]
  );

  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const stored = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !stored) {
      const back = encodeURIComponent(window.location.pathname + window.location.search);
      navigate(`/login?next=${back}`);
      return;
    }
    const u = JSON.parse(stored);
    supabase.from('profiles').select('id, username, balance').eq('id', u.profileId).maybeSingle()
      .then(({ data }) => setUser(data ? { ...u, ...data, profileId: data.id } : u));
  }, [navigate]);

  const finish = (token: string | null) => {
    if (!redirectUri) {
      if (token) toast.success('Connection approved. Copy your token below.');
      return;
    }
    try {
      const url = new URL(redirectUri);
      if (token) {
        url.searchParams.set('phonix_token', token);
        url.searchParams.set('phonix_username', user.username);
      } else {
        url.searchParams.set('phonix_error', 'access_denied');
      }
      window.location.href = url.toString();
    } catch {
      toast.error('Invalid redirect_uri');
    }
  };

  const approve = async () => {
    if (!user) return;
    setWorking(true);
    const token = genToken();
    const { error } = await supabase.from('connections').insert({
      profile_id: user.profileId,
      app_name: appName,
      app_url: appUrl || null,
      connection_token: token,
      scopes: requestedScopes,
    });
    setWorking(false);
    if (error) {
      toast.error('Could not create connection');
      return;
    }
    finish(token);
  };

  if (!user) return null;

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
          <h1 className="text-xl font-bold">Connect to {appName}</h1>
          {appUrl && (
            <p className="text-xs text-muted-foreground break-all">{appUrl}</p>
          )}
        </div>

        <div className="rounded-2xl border border-border/40 p-4 space-y-1">
          <p className="text-xs text-muted-foreground">Signed in as</p>
          <p className="font-semibold">@{user.username}</p>
          <p className="text-sm text-muted-foreground">Balance: {formatCurrencyAmount(user.balance)} {currencyForClub(user.clubName).code}</p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" /> This app will be able to:
          </p>
          <ul className="space-y-1.5">
            {requestedScopes.map((s) => (
              <li key={s} className="flex items-start gap-2 text-sm">
                <Check className="w-4 h-4 text-success mt-0.5 shrink-0" />
                <span>{ALL_SCOPES[s]}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[11px] text-muted-foreground">
          You can revoke this connection anytime in Settings → Connected Apps.
        </p>

        <div className="grid grid-cols-2 gap-2">
          <HapticButton variant="outline" className="rounded-xl" onClick={() => finish(null)} disabled={working}>
            <X className="w-4 h-4 mr-1" /> Deny
          </HapticButton>
          <HapticButton className="rounded-xl gradient-primary text-white" onClick={approve} disabled={working}>
            <Check className="w-4 h-4 mr-1" /> Approve
          </HapticButton>
        </div>
      </motion.div>
    </div>
  );
};

export default Connect;
