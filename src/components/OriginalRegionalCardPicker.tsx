import { useEffect, useState } from 'react';
import { CARD_ART } from '@/lib/regionalCards';
import type { RestoredCardProduct } from '@/lib/restoredCardTypes';
import { formatCRS } from '@/lib/freshData';
import { amountExceeds } from '@/lib/cardMoney';
import { cardMinimumLabel, cardPurchaseAvailability } from '@/lib/regionalCardEligibility';
import { regionLabel } from '@/lib/regions';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function OriginalRegionalCardPicker({ open, onClose, onDefault, onPurchase, products, balance, accountRegion, busy, blocked }: {
  open: boolean; onClose: () => void; onDefault: () => void;
  onPurchase: (product: RestoredCardProduct, password: string) => Promise<boolean>;
  products: RestoredCardProduct[]; balance: string; accountRegion: string; busy: boolean; blocked: boolean;
}) {
  const [region, setRegion] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [affordable, setAffordable] = useState(false);
  const selected = products.find(product => product.id === selectedId && product.is_active);
  const selectedAvailability = selected ? cardPurchaseAvailability(selected, balance, accountRegion) : null;
  useEffect(() => { if (open) { setSelectedId(null); setPassword(''); } }, [open]);
  const activeRegions = [...new Set(products.filter(p => p.is_active).map(p => p.region))].sort();
  const filtered = products.filter(p => p.is_active && (region === 'all' || p.region === region) && (!affordable || cardPurchaseAvailability(p, balance, accountRegion).eligible));
  const groups = activeRegions.map(code => ({ code, cards: filtered.filter(p => p.region === code) })).filter(group => group.cards.length > 0);
  const clearSelection = () => { setSelectedId(null); setPassword(''); };

  async function purchase() {
    if (!selected || !password || busy || blocked || !selectedAvailability?.eligible) return;
    const currentPassword = password;
    setPassword('');
    if (await onPurchase(selected, currentPassword)) onClose();
  }

  return <Dialog open={open} onOpenChange={value => { if (!busy && !value) onClose(); }}><DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
    <DialogHeader><DialogTitle className="text-2xl">Choose your card</DialogTitle><DialogDescription>₡{formatCRS(balance)} CRS available</DialogDescription></DialogHeader>
    <Select value={region} onValueChange={value => { setRegion(value); clearSelection(); }}><SelectTrigger aria-label="Card region"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All regions</SelectItem>{activeRegions.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
    <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={affordable} onChange={e => { setAffordable(e.target.checked); clearSelection(); }} /> Only show cards I can purchase</label>
    <div className="space-y-6">
      {groups.map(group => <section key={group.code} aria-labelledby={`card-region-${group.code}`} className="space-y-3">
        <div className="border-b border-border pb-2"><h3 id={`card-region-${group.code}`} className="font-semibold">{group.code} cards</h3><p className="text-xs text-muted-foreground">Issued in {regionLabel(group.code)}</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {group.cards.map(p => {
            const availability = cardPurchaseAvailability(p, balance, accountRegion);
            const minimum = p.minimum_balance_crs ?? '0';
            return <article key={p.id} data-product-id={p.id} aria-labelledby={`card-product-${p.id}`} className={`rounded-2xl border p-3 space-y-3 ${selected?.id === p.id ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
              <img src={p.artwork_url || CARD_ART[p.id] || '/placeholder.svg'} alt={p.name} loading="lazy" className="w-full aspect-[1557/1010] object-contain rounded-xl bg-muted" />
              <div><p className="text-xs text-muted-foreground">{p.region} · {p.network.toUpperCase()}{p.card_category && <> · <span className="capitalize">{p.card_category}</span></>}</p><h4 id={`card-product-${p.id}`} className="font-semibold">{p.name}</h4></div>
              <div className="flex gap-4 text-xs"><span>{p.cashback_percent}% cashback</span><span>{p.discount_percent}% per payment off</span></div>
              {p.benefits && <p className="text-xs text-muted-foreground whitespace-pre-line">{p.benefits}</p>}
              {p.allowed_regions && <p className="text-xs text-muted-foreground">Available to {p.allowed_regions.join(', ')} accounts only.</p>}
              {amountExceeds(minimum, '0') && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">Minimum account balance: {cardMinimumLabel(minimum)} CRS</summary><p className="mt-1">At least {formatCRS(minimum)} CRS in your main account before purchase. This eligibility requirement is separate from the purchase price.</p></details>}
              <div><p className="text-xs text-muted-foreground">Purchase price</p><p className="font-bold">₡{formatCRS(p.price_crs)} CRS</p></div>
              {!availability.eligible && <p id={`card-eligibility-${p.id}`} className="text-xs text-muted-foreground">{availability.reason}</p>}
              <HapticButton className="w-full h-auto min-h-10 whitespace-normal" aria-label={`Select ${p.name}`} aria-describedby={!availability.eligible ? `card-eligibility-${p.id}` : undefined} variant={selected?.id === p.id ? 'default' : 'outline'} disabled={busy || blocked || !availability.eligible} onClick={() => { setSelectedId(p.id); setPassword(''); }}>{selected?.id === p.id ? 'Selected' : availability.code === 'region' ? 'Unavailable in your region' : availability.code === 'minimum_balance' ? `Requires ${cardMinimumLabel(minimum)} CRS` : availability.code === 'price' ? 'Insufficient balance' : !availability.eligible ? 'Unavailable' : 'Select card'}</HapticButton>
            </article>;
          })}
        </div>
      </section>)}
    </div>
    {filtered.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No cards match these filters.</p>}
    {selected && <div className="border-t pt-4 space-y-3"><p className="font-semibold">{selected.name}</p>{!selectedAvailability?.eligible && <p role="status" className="text-sm text-muted-foreground">{selectedAvailability?.reason}</p>}<Label htmlFor="card-purchase-password">Account password</Label><Input id="card-purchase-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy || blocked || !selectedAvailability?.eligible} onKeyDown={e => { if (e.key === 'Enter') void purchase(); }} /><HapticButton className="w-full" disabled={busy || blocked || !password || !selectedAvailability?.eligible} onClick={() => void purchase()}>{busy ? 'Purchasing…' : !selectedAvailability?.eligible ? 'Purchase requirements not met' : `Buy for ₡${formatCRS(selected.price_crs)} CRS`}</HapticButton></div>}
    <HapticButton variant="ghost" onClick={onDefault} disabled={busy || blocked}>Create a default card</HapticButton>
  </DialogContent></Dialog>;
}
