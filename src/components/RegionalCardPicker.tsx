import { useEffect, useState } from 'react';
import { CARD_ART, fetchCardProducts, type CardProduct } from '@/lib/regionalCards';
import { supabase } from '@/integrations/supabase/client';
import { currencyForClub, CRS_CURRENCY, convertCurrency, formatWithCurrency } from '@/lib/currency';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

export function RegionalCardPicker({ open, onClose, onPurchased, onDefault, profileId, clubName, balance }: { open: boolean; onClose: () => void; onPurchased: () => void; onDefault: () => void; profileId: string | null; clubName: string; balance: number }) {
  const [products, setProducts] = useState<CardProduct[]>([]);
  const [region, setRegion] = useState('all');
  const [selected, setSelected] = useState<CardProduct | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [affordable, setAffordable] = useState(false);
  useEffect(() => { if (open) { fetchCardProducts().then(setProducts).catch(() => toast.error('Could not load cards')); setSelected(null); setPassword(''); } }, [open]);
  const currency = currencyForClub(clubName);
  const price = (p: CardProduct) => Math.round(convertCurrency(p.price_usd, CRS_CURRENCY, currency) * 100) / 100;
  async function purchase() {
    if (!profileId || !selected || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('purchase_regional_card', { p_profile_id: profileId, p_password: password, p_product_id: selected.id });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setPassword(''); toast.success('Your regional card is ready'); onPurchased(); onClose();
  }
  return <Dialog open={open} onOpenChange={(v) => { if (!busy && !v) onClose(); }}><DialogContent className="max-w-3xl">
    <DialogHeader><DialogTitle className="text-2xl">Choose your card</DialogTitle><DialogDescription>{formatWithCurrency(balance, currency)} available</DialogDescription></DialogHeader>
    <Select value={region} onValueChange={setRegion}><SelectTrigger aria-label="Card region"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All regions</SelectItem>{[...new Set(products.map(p => p.region))].map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
    <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={affordable} onChange={e => setAffordable(e.target.checked)} /> Only show cards I can afford</label>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
      {products.filter(p => p.is_active && (region === 'all' || p.region === region) && (!affordable || balance >= price(p))).map(p => <div key={p.id} className={`rounded-2xl border p-3 space-y-3 ${selected?.id === p.id ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
        <img src={CARD_ART[p.id]} alt={p.name} className="w-full aspect-[1557/1010] object-contain rounded-xl bg-muted" />
        <div><p className="text-xs text-muted-foreground">{p.region} · {p.network.toUpperCase()}</p><h3 className="font-semibold">{p.name}</h3></div>
        <div className="flex gap-4 text-xs"><span>{p.cashback_percent}% cashback</span><span>{p.discount_percent}% per payment off</span></div>
        {p.benefits && <p className="text-xs text-muted-foreground whitespace-pre-line">{p.benefits}</p>}
        <div><p className="font-bold">₡{p.price_usd} CRS</p><p className="text-xs text-muted-foreground break-words">{formatWithCurrency(price(p), currency)}</p></div>
        <HapticButton className="w-full" variant={selected?.id === p.id ? 'default' : 'outline'} onClick={() => { setSelected(p); setPassword(''); }}>{selected?.id === p.id ? 'Selected' : 'Select card'}</HapticButton>
      </div>)}
    </div>
    {selected && <div className="border-t pt-4 space-y-3"><Label htmlFor="card-purchase-password">Account password</Label><Input id="card-purchase-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /><HapticButton className="w-full" disabled={busy || !password || balance < price(selected)} onClick={purchase}>{busy ? 'Purchasing…' : balance < price(selected) ? 'Insufficient balance' : `Buy for ${formatWithCurrency(price(selected), currency)}`}</HapticButton></div>}
    <HapticButton variant="ghost" onClick={onDefault} disabled={busy}>Create a default card</HapticButton>
  </DialogContent></Dialog>;
}