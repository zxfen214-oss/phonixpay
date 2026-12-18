import { CreditCard, Eye, EyeOff, Pencil, Trash2, Snowflake } from 'lucide-react';
import type { RestoredCard } from '@/lib/restoredCardTypes';
import { CARD_ART, CLUB_CARD_ART } from '@/lib/regionalCards';
import { HapticButton } from '@/components/HapticButton';

const MSB_PRODUCTS = new Set(['msb-credit', 'msb-debit', 'msb-platinum', 'msb-business']);

// Original card frame and overlay. Regional artwork is never used as a balance field.
export function OriginalWalletCardFace({ card, revealed, disabled, onReveal, onEdit, onDelete, onCopy, onSelect, expanded = true }: {
  card: RestoredCard; revealed: boolean; disabled: boolean;
  onReveal: () => void; onEdit: () => void; onDelete: () => void; onCopy: (value: string) => void;
  onSelect?: () => void; expanded?: boolean;
}) {
  const art = card.artwork_url || (card.product_id ? CARD_ART[card.product_id] : null);
  // MSB and the new club cards print bank/category branding near the top.
  // Keep controls in the lower area, above the revealed personal details.
  const controlsPosition = card.product_id && (MSB_PRODUCTS.has(card.product_id) || Object.prototype.hasOwnProperty.call(CLUB_CARD_ART, card.product_id))
    ? `left-3 ${revealed ? 'bottom-24' : 'bottom-3'}`
    : 'top-3 right-3';
  return <div className={`wallet-card-face ${!card.is_active ? 'grayscale opacity-60' : ''}`}>
    {art ? <img src={art} alt={card.nickname || 'Regional card'} className="absolute inset-0 h-full w-full object-contain" /> : <div className={`wallet-card-default absolute inset-0 p-6 ${card.color ? `!bg-gradient-to-br ${card.color}` : ''}`}><p className="font-bold text-lg">PhonixPay</p><CreditCard className="absolute right-6 top-6 h-8 w-8 opacity-60" /><p className="absolute bottom-8 left-6 font-bold text-xl">{card.type === 'amex' ? 'AMEX' : card.type.includes('visa') ? 'VISA' : card.type.includes('mastercard') ? 'Mastercard' : 'CRS'}</p></div>}
    {onSelect && <button type="button" className="absolute inset-0 z-[1] rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary" aria-expanded={expanded} aria-controls={`card-details-${card.id}`} aria-label={`${expanded ? 'Collapse' : 'Expand'} ${card.nickname || card.card_category || card.type} card`} onClick={onSelect} />}
    {expanded && <div className={`absolute z-[2] ${controlsPosition} flex gap-1 wallet-card-controls rounded-full p-1`} onClick={e => e.stopPropagation()}><HapticButton variant="ghost" size="icon" className="h-8 w-8" title="Edit card name" aria-label="Edit card name" onClick={onEdit} disabled={disabled}><Pencil className="h-4 w-4" /></HapticButton><HapticButton variant="ghost" size="icon" className="h-8 w-8" title={revealed ? 'Hide card details' : 'Show card details'} aria-label={revealed ? 'Hide card details' : 'Show card details'} onClick={onReveal}>{revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</HapticButton><HapticButton variant="ghost" size="icon" className="h-8 w-8" title="Delete card" aria-label="Delete card" onClick={onDelete} disabled={disabled}><Trash2 className="h-4 w-4" /></HapticButton></div>}
    {!card.is_active && <span className="absolute left-3 top-3 wallet-card-controls rounded-full px-3 py-1 text-xs flex items-center gap-1"><Snowflake className="h-3 w-3" />Frozen</span>}
    {revealed && expanded && <div className="wallet-card-details absolute z-[2] inset-x-3 bottom-3 rounded-xl p-3 space-y-2" onClick={e => e.stopPropagation()}>{card.card_number ? <><HapticButton variant="ghost" className="h-auto p-0 font-mono text-base sm:text-lg" onClick={() => onCopy(card.card_number)}>{card.card_number.replace(/(.{4})/g, '$1 ').trim()}</HapticButton><div className="flex justify-between gap-2 text-xs"><span className="truncate">{card.cardholder_name}</span><span className="shrink-0">{card.expiry_month}/{card.expiry_year} · CVV {card.cvv}</span></div></> : <p className="font-mono text-xs break-all">Card ID: {card.id}</p>}</div>}
  </div>;
}
