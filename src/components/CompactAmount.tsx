import { useState } from 'react';
import { formatCompactCRS, formatExactCRS, type MoneyValue } from '@/lib/compactMoney';

/** Tap a summary to reveal exact cents. Works on touch screens and with a keyboard. */
export function CompactAmount({ value, currency = true, className = '', label = 'Amount' }: {
  value: MoneyValue; currency?: boolean; className?: string; label?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const compact = formatCompactCRS(value);
  const exact = formatExactCRS(value);
  const suffix = currency && exact !== '—' ? ' CRS' : '';
  if (compact === exact) return <span className={'tabular-nums ' + className}>{exact}{suffix}</span>;
  return <button
    type="button"
    aria-label={`${label}: ${exact}${suffix}. ${expanded ? 'Show shorter amount' : 'Show exact amount'}`}
    aria-expanded={expanded}
    title={`${exact}${suffix} · tap to ${expanded ? 'shorten' : 'show exact amount'}`}
    className={'inline-block max-w-full align-baseline whitespace-normal text-inherit font-inherit text-left tabular-nums break-all rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current ' + className}
    onClick={event => { event.stopPropagation(); setExpanded(previous => !previous); }}
  >{expanded ? exact : compact}{suffix}</button>;
}
