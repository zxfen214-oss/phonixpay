import { useState } from 'react';
import { usePendingOperation } from '@/lib/usePendingOperation';
import { resolvePendingOperation, pendingOperationProblem } from '@/lib/freshOperations';
import { HapticButton } from '@/components/HapticButton';

export default function PendingOperationRecovery({ userId }: { userId: string }) {
  const [pending] = usePendingOperation(userId);
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  const problem = pendingOperationProblem(userId);
  async function resolve(cancel: boolean) {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const result = await resolvePendingOperation(userId, cancel);
      if (result.status === 'committed') {
        const receipt = result.receipt!;
        setNotice('Completed: ' + (receipt.public_reference || receipt.request_id) + '. The original receipt is confirmed. Open Activity to see its exact amounts.');
      } else if (result.status === 'cancelled') setNotice('The uncompleted request is cancelled. It cannot charge later. You can review the details and start again.');
      else if (result.status === 'processing') setNotice('The original request is still processing. Check again shortly.');
      else setNotice('No completed receipt yet. Retry the same request from its original screen, or cancel it below.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not confirm this request.'); }
    finally { setBusy(false); }
  }
  if (!pending && !problem && !notice) return null;
  return <section aria-label="Pending request" className="mx-4 mt-4 rounded-xl border border-border bg-card p-4 space-y-3 text-sm">
    {pending && <><p className="font-medium">Pending: {pending.label}</p><p className="text-muted-foreground">Check the original request before starting another action. Cancelling below only cancels an uncompleted request; a completed payment returns its receipt.</p>
      <div className="flex flex-wrap gap-2"><HapticButton size="sm" disabled={busy} onClick={() => void resolve(false)}>{busy ? 'Checking…' : 'Check status'}</HapticButton><HapticButton size="sm" variant="outline" disabled={busy} onClick={() => void resolve(true)}>Cancel uncompleted request</HapticButton></div></>}
    {problem && <p role="alert">{problem}</p>}{notice && <p role="status" className="break-words">{notice}</p>}
  </section>;
}
