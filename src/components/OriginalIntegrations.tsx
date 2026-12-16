import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Gamepad2, Link2, Trash2, Unlink } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { supabase } from '@/integrations/supabase/client';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { toast } from 'sonner';

type RobloxLink = { user_id: string; username: string; linked_at: string };
type Connection = { id: string; app_name: string; app_url: string | null; scopes: string[]; created_at: string; last_used_at: string | null; expires_at: string | null; legacy: boolean };
type Integrations = { roblox: RobloxLink | null; connections: Connection[] };
type LinkCode = { code: string; expires_at: string };
const ownOperations = ['phonix_roblox_code', 'phonix_roblox_unlink', 'phonix_connection_revoke'];

export default function OriginalIntegrations({ userId, onCommitted }: { userId: string; onCommitted?: () => void }) {
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [linkCode, setLinkCode] = useState<LinkCode | null>(null);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(() => pendingOperation(userId));
  const lock = useRef(false);
  const sequence = useRef(0);
  const blocked = working || !!pending;

  const load = useCallback(async (quiet = false) => {
    const current = ++sequence.current;
    if (!quiet) setLoading(true);
    setError('');
    try {
      const { data, error: readError } = await supabase.rpc('phonix_my_integrations' as never);
      if (readError) throw readError;
      const result = data as unknown as Integrations;
      if (!result || !Array.isArray(result.connections)) throw new Error('Integrations are unavailable.');
      if (current !== sequence.current) return;
      setIntegrations(result);
      if (result.roblox) { setLinkCode(null); setExpired(false); }
    } catch (cause) {
      if (current === sequence.current) setError(cause instanceof Error ? cause.message : 'Could not load your linked accounts.');
    } finally { if (current === sequence.current) setLoading(false); }
  }, [userId]);

  useEffect(() => {
    setIntegrations(null); setLinkCode(null); setExpired(false); setPending(pendingOperation(userId));
    void load();
    const refresh = () => { if (!lock.current && document.visibilityState === 'visible') { setPending(pendingOperation(userId)); void load(true); } };
    window.addEventListener('focus', refresh);
    return () => { sequence.current++; window.removeEventListener('focus', refresh); };
  }, [load, userId]);

  useEffect(() => {
    if (!linkCode) return;
    const refresh = () => {
      if (Date.now() >= Date.parse(linkCode.expires_at)) { setLinkCode(null); setExpired(true); return; }
      if (document.visibilityState === 'visible' && !lock.current) void load(true);
    };
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [linkCode, load]);

  async function execute(fn: string, args: Record<string, string>, label: string, retry = false) {
    if (lock.current) return;
    lock.current = true; setWorking(true);
    try {
      const result = await runOperation(userId, fn, args, label, retry);
      if (result.kind === 'roblox_code' && typeof result.code === 'string' && typeof result.expires_at === 'string') {
        setLinkCode({ code: result.code, expires_at: result.expires_at }); setExpired(false);
      }
      if (result.kind === 'roblox_unlink') { setLinkCode(null); setExpired(false); }
      toast.success(label);
      onCommitted?.(); await load(true);
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'Operation not confirmed. Retry the same request.'); }
    finally { setPending(pendingOperation(userId)); setWorking(false); lock.current = false; }
  }

  const robloxLink = integrations?.roblox;
  const connections = integrations?.connections || [];

  return <>
    {error && <div role="alert" className="rounded-xl border border-destructive/30 p-4 space-y-2"><p className="text-sm text-destructive">{error}</p><HapticButton variant="outline" size="sm" disabled={loading} onClick={() => void load()}>Reload linked accounts</HapticButton></div>}
    {pending && ownOperations.includes(pending.fn) && <div role="status" className="glass-card rounded-xl p-4 space-y-2"><p className="text-sm">Pending: {pending.label}</p><HapticButton variant="outline" size="sm" disabled={working} onClick={() => void execute(pending.fn, {}, 'Pending operation confirmed', true)}>Retry same request</HapticButton></div>}

    <div className="space-y-4">
      <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Roblox Account</h2>
      <div className="glass-card rounded-2xl p-4 space-y-4 animate-fade-in-up" style={{ animationDelay: '0.27s' }}>
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center"><Gamepad2 className="w-5 h-5 text-primary" /></div>
          <div className="flex-1"><p className="font-medium text-foreground">{loading && !integrations ? 'Loading…' : !integrations ? 'Link status unavailable' : robloxLink ? `Linked: ${robloxLink.username || robloxLink.user_id}` : 'Not Linked'}</p><p className="text-xs text-muted-foreground">Connect your Roblox identity to your PhonixPay account</p></div>
        </div>
        {robloxLink ? <HapticButton variant="outline" className="w-full" onClick={() => void execute('phonix_roblox_unlink', {}, 'Roblox account unlinked')} disabled={blocked}><Unlink className="w-4 h-4 mr-2" />Unlink Roblox Account</HapticButton> : linkCode ? <div className="space-y-3">
          <div className="bg-card/80 border border-border rounded-xl p-4 text-center"><p className="text-xs text-muted-foreground mb-2">Your link code · expires {new Date(linkCode.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p><p className="text-2xl sm:text-3xl font-mono font-bold text-primary tracking-widest break-all">{linkCode.code}</p></div>
          <HapticButton variant="outline" className="w-full" onClick={async () => { try { await navigator.clipboard.writeText(linkCode.code); toast.success('Code copied'); } catch { toast.error('Could not copy. Select and copy the code.'); } }}><Copy className="w-4 h-4 mr-2" />Copy Code</HapticButton>
          <p className="text-xs text-muted-foreground text-center">In the connected PhonixPay Roblox game, type <code className="text-foreground">/link {linkCode.code}</code> in the chat.</p>
          <HapticButton variant="ghost" size="sm" className="w-full" disabled={blocked} onClick={() => void execute('phonix_roblox_code', {}, 'New link code generated')}>Generate a new code</HapticButton>
        </div> : <><HapticButton className="w-full" onClick={() => void execute('phonix_roblox_code', {}, 'Code generated. Use it in your game within 15 minutes.')} disabled={blocked || !integrations}><Gamepad2 className="w-4 h-4 mr-2" />{working ? 'Generating...' : 'Generate Link Code'}</HapticButton>{expired && <p className="text-xs text-muted-foreground">Your previous code expired. Generate a new code to continue.</p>}</>}
      </div>
    </div>

    <div className="space-y-4">
      <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider px-2 animate-fade-in">Connected Apps</h2>
      <div className="glass-card rounded-2xl p-4 space-y-3 animate-fade-in-up" style={{ animationDelay: '0.29s' }}>
        {loading && !integrations ? <p className="text-sm text-muted-foreground py-4 text-center">Loading connected apps…</p> : !integrations ? <p className="text-sm text-muted-foreground py-4 text-center">Your connected apps could not be loaded.</p> : connections.length === 0 ? <div className="text-center py-4 text-sm text-muted-foreground"><Link2 className="w-6 h-6 mx-auto mb-2 opacity-50" />No external apps connected yet.<p className="text-xs mt-1">See the API tab for how to connect sites.</p></div> : connections.map(connection => <div key={connection.id} className="flex items-start gap-3 p-3 rounded-xl bg-muted/30">
          <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center shrink-0"><Link2 className="w-4 h-4 text-primary" /></div>
          <div className="flex-1 min-w-0"><p className="font-medium text-sm truncate">{connection.app_name}</p>{connection.app_url && <p className="text-[11px] text-muted-foreground truncate">{connection.app_url}</p>}<p className="text-[11px] text-muted-foreground mt-0.5">Permissions: {connection.scopes.join(', ')}</p>{connection.legacy ? <p className="text-[11px] text-muted-foreground mt-1">Original account connection. Reconnect to use your restored account.</p> : connection.expires_at && <p className="text-[11px] text-muted-foreground mt-1">Expires {new Date(connection.expires_at).toLocaleDateString()}</p>}{connection.last_used_at && <p className="text-[11px] text-muted-foreground">Last used {new Date(connection.last_used_at).toLocaleString()}</p>}</div>
          <HapticButton variant="ghost" size="icon" className="text-destructive" title={`Revoke ${connection.app_name}`} aria-label={`Revoke ${connection.app_name}`} disabled={blocked} onClick={() => void execute('phonix_connection_revoke', { p_connection: connection.id }, 'Connection revoked')}><Trash2 className="w-4 h-4" /></HapticButton>
        </div>)}
      </div>
    </div>
  </>;
}
