import { useEffect, useState } from 'react';
import { CARD_ART, fetchCardProducts, type CardProduct } from '@/lib/regionalCards';
import { getStoredUser } from '@/lib/accounts';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { HapticButton } from '@/components/HapticButton';
import { toast } from 'sonner';

export function AdminCardProducts() {
  const [products, setProducts] = useState<CardProduct[]>([]);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { fetchCardProducts().then(setProducts).catch(() => toast.error('Could not load card products')); }, []);
  function update(id: string, patch: Partial<CardProduct>) { setProducts(old => old.map(p => p.id === id ? { ...p, ...patch } : p)); }
  async function save(p: CardProduct) {
    const user = getStoredUser(); if (!user?.profileId || !password) return;
    setBusy(p.id);
    const { error } = await supabase.rpc('update_card_product', { p_profile_id: user.profileId, p_password: password, p_id: p.id, p_cashback: Number(p.cashback_percent), p_discount: Number(p.discount_percent), p_benefits: p.benefits, p_active: p.is_active });
    setBusy(null); setPassword(''); error ? toast.error(error.message) : toast.success('Card benefits saved');
  }
  return <div className="space-y-6"><h2 className="text-xl font-bold">Regional cards</h2><div className="max-w-sm space-y-2"><Label htmlFor="admin-card-password">Admin account password</Label><Input id="admin-card-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></div><div className="grid sm:grid-cols-2 gap-6">{products.map(p => <div key={p.id} className="border border-border bg-card rounded-2xl p-4 space-y-4">
    <img src={CARD_ART[p.id]} alt={p.name} className="aspect-[1557/1010] w-full object-contain rounded-xl bg-muted" />
    <div><h3 className="font-semibold">{p.name}</h3><p className="text-sm text-muted-foreground">{p.region} · ${p.price_usd} USD</p></div>
    <div className="grid grid-cols-2 gap-3"><div className="space-y-2"><Label htmlFor={`cb-${p.id}`}>Cashback %</Label><Input id={`cb-${p.id}`} type="number" min="0" max="25" step="0.1" value={p.cashback_percent} onChange={e => update(p.id, { cashback_percent: Number(e.target.value) })} /></div><div className="space-y-2"><Label htmlFor={`off-${p.id}`}>Per payment off %</Label><Input id={`off-${p.id}`} type="number" min="0" max="50" step="0.1" value={p.discount_percent} onChange={e => update(p.id, { discount_percent: Number(e.target.value) })} /></div></div>
    <div className="space-y-2"><Label htmlFor={`benefits-${p.id}`}>Additional benefits</Label><Textarea id={`benefits-${p.id}`} value={p.benefits} maxLength={2000} onChange={e => update(p.id, { benefits: e.target.value })} /></div>
    <p className="text-xs text-muted-foreground">Discounts reduce the payment total. Cashback returns to the card and is deducted from merchant proceeds.</p>
    <div className="flex items-center justify-between"><Label htmlFor={`active-${p.id}`}>Available to purchase</Label><Switch id={`active-${p.id}`} checked={p.is_active} onCheckedChange={v => update(p.id, { is_active: v })} /></div>
    <HapticButton className="w-full" disabled={!password || busy !== null} onClick={() => save(p)}>{busy === p.id ? 'Saving…' : 'Save benefits'}</HapticButton>
  </div>)}</div></div>;
}