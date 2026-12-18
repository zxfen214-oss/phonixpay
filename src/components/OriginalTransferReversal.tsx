import { useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCRS } from '@/lib/freshData';
import { runOperation } from '@/lib/freshOperations';
import { usePendingOperation } from '@/lib/usePendingOperation';

type Leg = { owner_id?: string; username: string; source: string; original_delta_crs: string; reversal_delta_crs: string; current_balance_crs: string; can_reverse: boolean };
type Review = {
  original_actor: string; original_request: string; public_reference: string; created_at: string;
  sender: string; recipient: string; amount_crs: string; total_crs: string; net_crs: string;
  tax_crs: string; tariff_crs: string; reversed: boolean; reversal_reference?: string; can_reverse: boolean; reason?: string; legs: Leg[];
};
export default function OriginalTransferReversal({ userId, onCommitted }: { userId: string; onCommitted: () => void }) {
  const [reference, setReference] = useState(''), [reason, setReason] = useState('');
  const [review, setReview] = useState<Review | null>(null), [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const [pending] = usePendingOperation(userId);
  const sequence = useRef(0), lock = useRef(false);
  async function load() {
    if (busy || !reference.trim()) return;
    const version = ++sequence.current;
    setBusy(true); setReview(null); setAcknowledged(false); setNotice('');
    try {
      const { data, error } = await (supabase as any).rpc('phonix_admin_transfer_review', { p_reference: reference.trim() });
      if (error || !data) throw new Error(error?.message || 'Transfer could not be reviewed.');
      if (sequence.current === version) setReview(data);
    } catch (error) { if (sequence.current === version) setNotice(error instanceof Error ? error.message : 'Review unavailable.'); }
    finally { if (sequence.current === version) setBusy(false); }
  }
  async function reverse() {
    if (!review?.can_reverse || !acknowledged || pending || busy || lock.current || reason.trim().length < 3) return;
    lock.current = true; setBusy(true); setNotice('');
    try {
      const result = await runOperation(userId, 'phonix_admin_transfer_reverse', {
        p_original_actor: review.original_actor, p_original_request: review.original_request,
        p_reason: reason.trim(), p_expected_debit: review.total_crs,
      }, 'Reverse transfer ' + review.public_reference);
      setReview(null); setAcknowledged(false); setReason('');
      setNotice('Full reversal completed. Reference: ' + (result.public_reference || result.request_id) + '. All original money entries remain in history.');
      onCommitted(); // Refresh the admin snapshot; runOperation already invalidated wallet data.
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Reversal outcome is not confirmed. Check the pending request.'); }
    finally { setBusy(false); lock.current = false; }
  }
  return <section className="space-y-4" aria-label="Transfer reversals">
    <div><h2 className="font-semibold text-lg">Reverse a transfer</h2><p className="text-sm text-muted-foreground">Review the original sender, recipient and fee entries. A full reversal restores each original amount exactly once.</p></div>
    <div className="flex flex-wrap items-end gap-2"><div className="flex-1 min-w-48 space-y-1"><Label htmlFor="reversal-reference">Transaction reference or full UUID</Label><Input id="reversal-reference" value={reference} disabled={busy} maxLength={80} placeholder="PP_… or transaction UUID" onChange={event => { sequence.current++; setReference(event.target.value); setReview(null); setAcknowledged(false); }}/></div><HapticButton disabled={busy || !reference.trim()} onClick={() => void load()}>Review transfer</HapticButton></div>
    {review && <div className="glass-card rounded-xl p-4 space-y-4">
      <div><p className="font-medium">@{review.sender} → @{review.recipient}</p><p className="text-xs text-muted-foreground break-all">{review.public_reference} · {review.original_request}</p><p className="text-xs text-muted-foreground">{new Date(review.created_at).toLocaleString()}</p></div>
      <div className="grid gap-2 text-sm">{[['Base amount', review.amount_crs], ['Original sender debit', review.total_crs], ['Original recipient proceeds', review.net_crs], ['Tax', review.tax_crs], ['Tariff', review.tariff_crs]].map(([label, value]) => <div key={label} className="flex justify-between gap-3"><span>{label}</span><span className="font-mono text-right break-all">{formatCRS(value)} CRS</span></div>)}</div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><caption className="text-left font-medium mb-2">Exact reversal entries</caption><thead><tr><th className="text-left p-2">Account</th><th className="text-right p-2">Original change</th><th className="text-right p-2">Reversal change</th></tr></thead><tbody>{review.legs.map((leg, index) => <tr key={leg.owner_id || index} className="border-t border-border"><td className="p-2">{leg.source === 'treasury' ? leg.username : '@' + leg.username}{!leg.can_reverse && <span className="block text-destructive">Balance cannot cover this reversal</span>}</td><td className="p-2 text-right whitespace-nowrap">{formatCRS(leg.original_delta_crs)} CRS</td><td className="p-2 text-right whitespace-nowrap">{formatCRS(leg.reversal_delta_crs)} CRS</td></tr>)}</tbody></table></div>
      {review.reason && <p role="status" className="text-sm">{review.reason}{review.reversal_reference ? ' · ' + review.reversal_reference : ''}</p>}
      {review.can_reverse && <><div className="space-y-1"><Label htmlFor="reversal-reason">Reason</Label><Input id="reversal-reason" minLength={3} maxLength={500} value={reason} disabled={busy} onChange={event => setReason(event.target.value)}/></div><label className="flex gap-2 items-start text-sm"><input type="checkbox" className="mt-1" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} disabled={busy}/>I reviewed the recipient, fee destination and each exact reversal amount.</label><HapticButton disabled={busy || !!pending || !acknowledged || reason.trim().length < 3} onClick={() => void reverse()}>Confirm full reversal</HapticButton></>}
    </div>}
    {notice && <p role="status" className="text-sm break-words">{notice}</p>}
  </section>;
}
