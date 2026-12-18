import { useEffect, useState } from 'react';
import { pendingOperation } from '@/lib/freshOperations';

/** Same-tab and cross-tab pending state, scoped to the signed-in account. */
export function usePendingOperation(userId?: string) {
  const [pending, setPending] = useState(() => userId ? pendingOperation(userId) : null);
  useEffect(() => {
    const refresh = () => setPending(userId ? pendingOperation(userId) : null);
    refresh();
    window.addEventListener('phonix-pending-changed', refresh);
    window.addEventListener('phonix-operation-completed', refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('phonix-pending-changed', refresh);
      window.removeEventListener('phonix-operation-completed', refresh);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [userId]);
  return [pending, setPending] as const;
}
