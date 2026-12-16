import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Code, Copy, ExternalLink, Link2, Pause, Play, Plus } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { toast } from 'sonner';

type App = { id: string; app_name: string; app_url: string; redirect_uri: string; active: boolean; created_at: string; connection_count: number };
const mutations = ['phonix_connected_app_save', 'phonix_connected_app_status'];

export default function OriginalAppRegistration({ userId }: { userId: string }) {
  const [apps, setApps] = useState<App[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [site, setSite] = useState('');
  const [callback, setCallback] = useState('');
  const [working, setWorking] = useState(false);
  const [pending, setPending] = useState(() => pendingOperation(userId));
  const [copied, setCopied] = useState('');
  const [exampleId, setExampleId] = useState<string | null>(null);
  const lock = useRef(false);
  const sequence = useRef(0);
  const blocked = working || !!pending;
  const serviceUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonix-connect-v2`;

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setLoading(true); setError('');
    try {
      const { data, error: readError } = await supabase.rpc('phonix_my_registered_apps' as never);
      if (readError) throw readError;
      const result = data as unknown as { apps: App[] };
      if (!Array.isArray(result?.apps)) throw new Error('Registered apps are unavailable.');
      if (current === sequence.current) setApps(result.apps);
    } catch (cause) { if (current === sequence.current) setError(cause instanceof Error ? cause.message : 'Could not load your registered apps.'); }
    finally { if (current === sequence.current) setLoading(false); }
  }, [userId]);
  useEffect(() => { setApps([]); setPending(pendingOperation(userId)); void load(); return () => { sequence.current++; }; }, [load, userId]);

  async function execute(fn: string, args: Record<string, string | boolean>, label: string, retry = false) {
    if (lock.current) return false;
    lock.current = true; setWorking(true);
    try {
      await runOperation(userId, fn, args, label, retry);
      toast.success(label); await load(); return true;
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'Operation not confirmed. Retry the same request.'); return false; }
    finally { setPending(pendingOperation(userId)); setWorking(false); lock.current = false; }
  }
  async function register() {
    if (blocked || !name.trim()) return;
    try {
      const website = new URL(site.trim()); const redirect = new URL(callback.trim());
      if (website.protocol !== 'https:' || redirect.protocol !== 'https:' || website.origin !== redirect.origin
        || website.username || website.password || redirect.username || redirect.password || redirect.hash) {
        throw new Error('Use HTTPS URLs on the same origin, without credentials or a callback fragment.');
      }
      if (await execute('phonix_connected_app_save', { p_name: name.trim(), p_origin: website.origin, p_redirect: redirect.href }, 'App registered')) {
        setName(''); setSite(''); setCallback('');
      }
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'Enter valid HTTPS URLs.'); }
  }
  async function copy(value: string, id: string) {
    try { await navigator.clipboard.writeText(value); setCopied(id); }
    catch { toast.error('Could not copy. Select and copy the text.'); }
  }
  const codeBlock = (value: string, id: string) => <div className="relative group"><pre className="bg-card/80 border border-border rounded-xl p-4 pr-10 text-xs overflow-x-auto text-foreground font-mono"><code>{value}</code></pre><button type="button" aria-label="Copy example" onClick={() => void copy(value, id)} className="absolute top-2 right-2 p-1.5 rounded-lg bg-muted/80">{copied === id ? <Check className="w-4 h-4 text-primary" /> : <Copy className="w-4 h-4 text-muted-foreground" />}</button></div>;
  function startExample(app: App) {
    return [
      'const base64url = bytes => btoa(String.fromCharCode(...bytes))',
      "  .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');",
      'const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));',
      'const state = base64url(crypto.getRandomValues(new Uint8Array(24)));',
      'const challenge = base64url(new Uint8Array(await crypto.subtle.digest(',
      "  'SHA-256', new TextEncoder().encode(verifier))));",
      "sessionStorage.setItem('phonix_connect', JSON.stringify({ verifier, state }));",
      `const url = new URL(${JSON.stringify(`${window.location.origin}/connect`)});`,
      `url.searchParams.set('client_id', ${JSON.stringify(app.id)});`,
      `url.searchParams.set('redirect_uri', ${JSON.stringify(app.redirect_uri)});`,
      "url.searchParams.set('scope', 'read_profile read_balance');",
      "url.searchParams.set('code_challenge', challenge);",
      "url.searchParams.set('code_challenge_method', 'S256');",
      "url.searchParams.set('state', state);",
      'window.location.assign(url.toString());',
    ].join('\n');
  }
  function callbackExample(app: App) {
    return [
      'const params = new URLSearchParams(window.location.search);',
      "const saved = JSON.parse(sessionStorage.getItem('phonix_connect') || 'null');",
      "if (!saved || params.get('state') !== saved.state) throw new Error('State mismatch');",
      "if (params.has('error')) throw new Error('Connection denied');",
      "const code = params.get('code');",
      "if (!code) throw new Error('Missing authorization code');",
      'history.replaceState(null, "", window.location.pathname);',
      `const response = await fetch(${JSON.stringify(`${serviceUrl}/token`)}, {`,
      "  method: 'POST', headers: { 'Content-Type': 'application/json' },",
      "  body: JSON.stringify({ grant_type: 'authorization_code', code,",
      `    client_id: ${JSON.stringify(app.id)},`,
      `    redirect_uri: ${JSON.stringify(app.redirect_uri)}, code_verifier: saved.verifier })`,
      '});',
      'const token = await response.json();',
      "if (!response.ok) throw new Error(token.error || 'Token exchange failed');",
      "sessionStorage.removeItem('phonix_connect');",
      `const profileResponse = await fetch(${JSON.stringify(`${serviceUrl}/me`)}, {`,
      "  headers: { Authorization: 'Bearer ' + token.access_token }",
      '});',
      "if (!profileResponse.ok) throw new Error('Connection expired or revoked');",
      'const profile = await profileResponse.json();',
      '// Keep access_token in memory or in your protected application backend.',
      '// CRS balances are decimal strings; do not round them through Number.',
    ].join('\n');
  }

  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-xl border border-destructive/30 p-4 space-y-2"><p className="text-sm text-destructive">{error}</p><HapticButton variant="outline" size="sm" onClick={() => void load()} disabled={loading}>Reload apps</HapticButton></div>}
    {pending && mutations.includes(pending.fn) && <div role="status" className="glass-card rounded-xl p-4 space-y-2"><p className="text-sm">Pending: {pending.label}</p><HapticButton variant="outline" size="sm" onClick={() => void execute(pending.fn, {}, 'Pending request confirmed', true)} disabled={working}>Retry same request</HapticButton></div>}
    <section className="glass-card rounded-2xl p-5 space-y-4">
      <h2 className="text-lg font-semibold flex items-center gap-2"><Link2 className="w-5 h-5 text-primary" />Register a connected app</h2>
      <p className="text-sm text-muted-foreground">Let users approve access to their username, region, or CRS balance. Each connection has explicit permissions, expires after 30 days, and can be revoked in Settings.</p>
      <div className="space-y-2"><Label htmlFor="connectAppName">App name</Label><Input id="connectAppName" placeholder="My Store" value={name} onChange={event => setName(event.target.value)} maxLength={80} disabled={blocked} className="h-12 rounded-xl" /></div>
      <div className="space-y-2"><Label htmlFor="connectAppUrl">Website URL</Label><Input id="connectAppUrl" type="url" placeholder="https://example.com" value={site} onChange={event => setSite(event.target.value)} maxLength={2048} disabled={blocked} className="h-12 rounded-xl" /></div>
      <div className="space-y-2"><Label htmlFor="connectAppCallback">Exact callback URL</Label><Input id="connectAppCallback" type="url" placeholder="https://example.com/phonix/callback" value={callback} onChange={event => setCallback(event.target.value)} maxLength={2048} disabled={blocked} className="h-12 rounded-xl" /><p className="text-xs text-muted-foreground">The HTTPS callback must use the same origin as your website. Wildcards and URL fragments are not supported.</p></div>
      <HapticButton className="rounded-xl" disabled={blocked || !name.trim() || !site.trim() || !callback.trim()} onClick={() => void register()}><Plus className="w-4 h-4 mr-2" />{working ? 'Saving…' : 'Register app'}</HapticButton>
    </section>
    <div className="space-y-3">
      {loading ? <p className="text-sm text-muted-foreground text-center p-5">Loading your registered apps…</p> : apps.length === 0 ? <div className="glass-card rounded-2xl p-8 text-center text-sm text-muted-foreground"><ExternalLink className="w-8 h-8 mx-auto mb-3 opacity-50" />No apps registered yet.</div> : apps.map(app => <section key={app.id} className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-semibold break-words">{app.app_name}</h3><p className="text-xs text-muted-foreground break-all">{app.app_url}</p><p className="text-xs text-muted-foreground mt-1">{app.active ? 'Active' : 'Paused'} · {app.connection_count} active connections</p></div><HapticButton variant="outline" size="sm" className="rounded-xl shrink-0" disabled={blocked} onClick={() => void execute('phonix_connected_app_status', { p_app: app.id, p_active: !app.active }, app.active ? 'App paused and its connections revoked' : 'App activated')}>{app.active ? <Pause className="w-4 h-4 mr-1" /> : <Play className="w-4 h-4 mr-1" />}{app.active ? 'Pause' : 'Activate'}</HapticButton></div>
        <div className="space-y-1"><p className="text-xs text-muted-foreground">Client ID</p><div className="flex items-center gap-2"><code className="text-sm break-all flex-1">{app.id}</code><HapticButton variant="ghost" size="icon" title="Copy client ID" onClick={() => void copy(app.id, app.id)}>{copied === app.id ? <Check className="w-4 h-4 text-primary" /> : <Copy className="w-4 h-4" />}</HapticButton></div></div>
        <div><p className="text-xs text-muted-foreground">Registered callback</p><p className="text-sm break-all">{app.redirect_uri}</p></div>
        <HapticButton variant="outline" size="sm" className="rounded-xl" onClick={() => setExampleId(exampleId === app.id ? null : app.id)}><Code className="w-4 h-4 mr-1" />{exampleId === app.id ? 'Hide integration example' : 'Integration example'}</HapticButton>
        {exampleId === app.id && <div className="space-y-3"><h4 className="text-sm font-semibold">1. Start from your website</h4>{codeBlock(startExample(app), `${app.id}-start`)}<h4 className="text-sm font-semibold">2. Handle your registered callback</h4>{codeBlock(callbackExample(app), `${app.id}-callback`)}<p className="text-xs text-muted-foreground">The code can be exchanged once within five minutes. Verify state before exchanging it. Use the returned token only over HTTPS and keep it out of URLs and logs. Pausing an app revokes its existing connections.</p></div>}
      </section>)}
    </div>
    <section className="glass-card rounded-2xl p-5 space-y-3"><h3 className="font-semibold">Connected-app endpoints</h3><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b"><th className="p-2 text-left">Method</th><th className="p-2 text-left">Path</th><th className="p-2 text-left">Purpose</th></tr></thead><tbody><tr className="border-b border-border/30"><td className="p-2 font-mono">POST</td><td className="p-2 font-mono">/token</td><td className="p-2">Exchange the authorization code with its PKCE verifier</td></tr><tr className="border-b border-border/30"><td className="p-2 font-mono">GET</td><td className="p-2 font-mono">/me</td><td className="p-2">Read only the information approved by the user</td></tr><tr><td className="p-2 font-mono">POST</td><td className="p-2 font-mono">/revoke</td><td className="p-2">Revoke the current connection token</td></tr></tbody></table></div>{codeBlock(serviceUrl, 'connect-base')}<p className="text-sm text-muted-foreground">The available scopes are <code>read_profile</code> and <code>read_balance</code>. Use merchant checkout payments when you need a user to approve spending CRS.</p></section>
  </div>;
}
