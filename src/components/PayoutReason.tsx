export function PayoutReason({ reason }: { reason?: string }) {
  if (!reason) return null;
  return <details className="mt-1 text-xs text-muted-foreground" onClick={event => event.stopPropagation()}>
    <summary className="cursor-pointer">Payout reason</summary>
    <p className="mt-1 whitespace-pre-wrap break-words">{reason}</p>
  </details>;
}
