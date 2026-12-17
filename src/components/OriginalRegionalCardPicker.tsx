import { useEffect, useState } from 'react';
import { CARD_ART } from '@/lib/regionalCards';
import type { RestoredCardProduct } from '@/lib/restoredCardTypes';
import { formatCRS } from '@/lib/freshData';
import { amountExceeds } from '@/lib/cardMoney';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function OriginalRegionalCardPicker({ open, onClose, onDefault, onPurchase, products, balance, busy, blocked }: {
  open: boolean; onClose: () => void; onDefault: () => void;
  onPurchase: (product: RestoredCardProduct, password: string) => Promise<boolean>;
  products: RestoredCardProduct[]; balance: string; busy: boolean; blocked: boolean;
}) {
  const [region, setRegion] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [affordable, setAffordable] = useState(false);
  const selected = products.find(product => product.id === selectedId && product.is_active);
  const insufficient = selected ? amountExceeds(selected.price_crs, balance) : false;
  useEffect(() => { if (open) { setSelectedId(null); setPassword(''); } }, [open]);
  const filtered = products.filter(p => p.is_active && (region === 'all' || p.region === region) && (!affordable || !amountExceeds(p.price_crs, balance)));

  async function purchase() {
    if (!selected || !password || busy || blocked) return;
    const currentPassword = password;
    setPassword('');
    if (await onPurchase(selected, currentPassword)) onClose();
  }

  return <Dialog open={open} onOpenChange={value => { if (!busy && !value) onClose(); }}><DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
    <DialogHeader><DialogTitle className="text-2xl">Choose your card</DialogTitle><DialogDescription>₡{formatCRS(balance)} CRS available</DialogDescription></DialogHeader>
    <Select value={region} onValueChange={setRegion}><SelectTrigger aria-label="Card region"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All regions</SelectItem>{[...new Set(products.map(p => p.region))].map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
    <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={affordable} onChange={e => setAffordable(e.target.checked)} /> Only show cards I can afford</label>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
      {filtered.map(p => <div key={p.id} className={`rounded-2xl border p-3 space-y-3 ${selected?.id === p.id ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
        <img src={p.artwork_url || CARD_ART[p.id] || '/placeholder.svg'} alt={p.name} className="w-full aspect-[1557/1010] object-contain rounded-xl bg-muted" />
        <div><p className="text-xs text-muted-foreground">{p.region} · {p.network.toUpperCase()}</p><h3 className="font-semibold">{p.name}</h3></div>
        <div className="flex gap-4 text-xs"><span>{p.cashback_percent}% cashback</span><span>{p.discount_percent}% per payment off</span></div>
        {p.benefits && <p className="text-xs text-muted-foreground whitespace-pre-line">{p.benefits}</p>}
        <div><p className="font-bold">₡{formatCRS(p.price_crs)} CRS</p></div>
        <HapticButton className="w-full" variant={selected?.id === p.id ? 'default' : 'outline'} disabled={busy || blocked} onClick={() => { setSelectedId(p.id); setPassword(''); }}>{selected?.id === p.id ? 'Selected' : 'Select card'}</HapticButton>
      </div>)}
    </div>
    {filtered.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No cards match these filters.</p>}
    {selected && <div className="border-t pt-4 space-y-3"><Label htmlFor="card-purchase-password">Account password</Label><Input id="card-purchase-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy || blocked} onKeyDown={e => { if (e.key === 'Enter') void purchase(); }} /><HapticButton className="w-full" disabled={busy || blocked || !password || insufficient} onClick={() => void purchase()}>{busy ? 'Purchasing…' : insufficient ? 'Insufficient balance' : `Buy for ₡${formatCRS(selected.price_crs)} CRS`}</HapticButton></div>}
    <HapticButton variant="ghost" onClick={onDefault} disabled={busy || blocked}>Create a default card</HapticButton>
  </DialogContent></Dialog>;
}
