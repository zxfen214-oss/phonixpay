import { CreditCard, Lock } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { NativeCardCredentials } from '@/lib/nativeCheckout';

export function NativeCheckoutFields({ credentials, onChange, disabled = false }: {
  credentials: NativeCardCredentials; onChange: (value: NativeCardCredentials) => void; disabled?: boolean;
}) {
  const update = (field: keyof NativeCardCredentials, value: string) => onChange({ ...credentials, [field]: value });
  return <div className="border border-blue-500 rounded-xl overflow-hidden mb-2">
    <div className="flex items-center gap-2 p-4 bg-blue-50/40 text-[#1a1a1a]"><CreditCard className="w-5 h-5 text-blue-500" /><strong className="text-sm">PhonixPay Native Cards</strong><Lock className="w-4 h-4 ml-auto text-[#888]" /></div>
    <div className="border-t border-[#e3e3e3] p-4 space-y-3 bg-[#fafafa]">
      <p className="text-xs text-[#666]">Use the number, expiry, CVV and name shown on your PhonixPay card. No sign-in needed.</p>
      <Input aria-label="PhonixPay card number" placeholder="0000 0000 0000 0000" inputMode="numeric" autoComplete="off" maxLength={19} disabled={disabled} value={credentials.number} onChange={event => update('number', event.target.value.replace(/\D/g, '').slice(0,16).replace(/(.{4})/g, '$1 ').trim())} className="h-12 rounded-xl bg-[#f4f7f8] text-[#1a1a1a]" />
      <div className="grid grid-cols-[1fr_1fr_2fr] gap-2">
        <Input aria-label="Expiry month" placeholder="MM" inputMode="numeric" autoComplete="off" maxLength={2} disabled={disabled} value={credentials.month} onChange={event => update('month', event.target.value.replace(/\D/g, '').slice(0,2))} className="h-12 rounded-xl bg-[#f4f7f8] text-[#1a1a1a]" />
        <Input aria-label="Expiry year" placeholder="YY" inputMode="numeric" autoComplete="off" maxLength={2} disabled={disabled} value={credentials.year} onChange={event => update('year', event.target.value.replace(/\D/g, '').slice(0,2))} className="h-12 rounded-xl bg-[#f4f7f8] text-[#1a1a1a]" />
        <Input aria-label="PhonixPay security code" placeholder="CVV" type="password" inputMode="numeric" autoComplete="off" maxLength={3} disabled={disabled} value={credentials.security} onChange={event => update('security', event.target.value.replace(/\D/g, '').slice(0,3))} className="h-12 rounded-xl bg-[#f4f7f8] text-[#1a1a1a]" />
      </div>
      <Input aria-label="Name on card" placeholder="Name on card" autoComplete="off" maxLength={100} disabled={disabled} value={credentials.holder} onChange={event => update('holder', event.target.value)} className="h-12 rounded-xl bg-[#f4f7f8] text-[#1a1a1a]" />
    </div>
  </div>;
}
