import { formatExactCRS } from '@/lib/compactMoney';

export function treasuryChartRows(history: { day: string; printed_crs: string; transferred_crs: string }[]) {
  return history.map(day => ({
    day: day.day,
    // Numbers are approximate chart coordinates only. Labels retain the original database decimals.
    printed: Number(day.printed_crs), transferred: Number(day.transferred_crs),
    printedExact: day.printed_crs, transferredExact: day.transferred_crs,
  }));
}

export function treasuryTooltipAmount(key: string, payload: Record<string, unknown>): string {
  return formatExactCRS(payload[key + 'Exact'] as string) + ' CRS';
}
