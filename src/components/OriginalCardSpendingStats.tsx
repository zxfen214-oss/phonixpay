import type { RestoredCard } from '@/lib/restoredCardTypes';
import { formatCRS } from '@/lib/freshData';

export function OriginalCardSpendingStats({ card }: { card: RestoredCard }) {
  return <div className="mt-4 border-t border-border pt-4 space-y-3"><div className="flex justify-between"><h3 className="font-semibold text-sm">Spending · all time</h3><span className="text-xs text-muted-foreground">{card.payments_count || 0} payments</span></div><div className="grid grid-cols-3 gap-3">{[['Spent', card.spent_crs], ['Cashback', card.cashback_crs], ['Saved', card.discounted_crs]].map(([label, amount]) => <div key={label}><p className="text-xs text-muted-foreground">{label}</p><p className="text-sm font-semibold tabular-nums break-words">₡{formatCRS(amount || '0')} CRS</p></div>)}</div>{card.last_spent_at && <p className="text-xs text-muted-foreground">Last payment {new Date(card.last_spent_at).toLocaleString()}</p>}</div>;
}
