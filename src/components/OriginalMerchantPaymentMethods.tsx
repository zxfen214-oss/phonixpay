import { CreditCard, Wallet, Check } from 'lucide-react';
import type { MerchantPaymentMethods } from '@/lib/merchant';

export function OriginalMerchantPaymentMethods({ config, onChange }: { config: MerchantPaymentMethods; onChange: (config: MerchantPaymentMethods) => void }) {
  return <div className="space-y-3">
    <p className="text-sm font-medium">Payment Methods</p>
    <div className="grid grid-cols-2 gap-2">
      {([{ id: 'wallet', label: 'PhonixPay Wallet', icon: Wallet }, { id: 'cards', label: 'PhonixPay Cards', icon: CreditCard }] as const).map(({ id, label, icon: Icon }) => {
        const checked = Boolean(config[id]?.enabled);
        return <button key={id} type="button" aria-pressed={checked} onClick={() => onChange({ ...config, [id]: { enabled: !checked } })} className={`relative p-3 rounded-xl border-2 text-left transition-all ${checked ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'}`}>
          <div className="flex items-center justify-between mb-2"><Icon className="w-5 h-5 text-primary" />{checked && <Check className="w-4 h-4 text-primary" />}</div>
          <p className="text-xs font-medium text-foreground">{label}</p>
        </button>;
      })}
    </div>
    <p className="text-xs text-muted-foreground">Payments settle in your PhonixPay balance in CRS.</p>
  </div>;
}
