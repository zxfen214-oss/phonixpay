import { useEffect, useMemo, useState } from 'react';
import { CreditCard, Building2, Wallet, Check } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { type Card, type Bank } from '@/lib/database';
import { supabase } from '@/integrations/supabase/client';

export type PaymentMethodType = 'cards' | 'amex' | 'bank_deposit' | 'stripe';

export interface PaymentMethodConfig {
  cards?: { enabled: boolean; card_ids: string[] };
  amex?: { enabled: boolean; card_ids: string[] };
  bank_deposit?: { enabled: boolean; bank_id: string };
  stripe?: { enabled: boolean; api_key: string };
}

interface PaymentMethodsSelectorProps {
  clubName: string;
  cards: Card[];
  banks: Bank[];
  config: PaymentMethodConfig;
  onChange: (config: PaymentMethodConfig) => void;
}

// Fallback for clubs not yet in the regions DB
const FALLBACK_CLUB_PAYMENT_METHODS: Record<string, PaymentMethodType[]> = {
  'CC City': ['cards', 'amex', 'stripe', 'bank_deposit'],
  'CV City': ['cards', 'amex', 'stripe', 'bank_deposit'],
  'IQ City': ['stripe', 'bank_deposit'],
  'QI City': ['cards', 'stripe', 'bank_deposit'],
  'ADB City': ['stripe'],
  'BCC City': ['cards', 'amex', 'stripe', 'bank_deposit'],
  'Huz City': ['cards', 'amex', 'stripe', 'bank_deposit'],
  'HUZ City': ['cards', 'amex', 'stripe', 'bank_deposit'],
  'MLC City': ['cards', 'amex', 'stripe', 'bank_deposit'],
  'NMC City': ['cards', 'amex', 'stripe', 'bank_deposit'],
};

const METHOD_INFO: Record<PaymentMethodType, { label: string; icon: typeof CreditCard; description: string }> = {
  cards: { 
    label: 'Credit/Debit Cards', 
    icon: CreditCard, 
    description: 'Accept payments to your credit or debit cards' 
  },
  amex: { 
    label: 'American Express', 
    icon: CreditCard, 
    description: 'Accept payments to your AMEX cards' 
  },
  bank_deposit: { 
    label: 'Bank Deposit', 
    icon: Building2, 
    description: 'Accept payments directly to your bank' 
  },
  stripe: { 
    label: 'Stripe', 
    icon: Wallet, 
    description: 'Accept payments via Stripe' 
  },
};

export const PaymentMethodsSelector = ({ 
  clubName, 
  cards, 
  banks, 
  config, 
  onChange 
}: PaymentMethodsSelectorProps) => {
  const normalizedClubName = useMemo(() => clubName.trim().toLowerCase(), [clubName]);
  // Don't auto-fill stripe API key - always start empty for new checkouts
  const [stripeApiKey, setStripeApiKey] = useState('');
  const [availableMethods, setAvailableMethods] = useState<PaymentMethodType[]>(
    FALLBACK_CLUB_PAYMENT_METHODS[clubName] || ['cards', 'amex', 'stripe', 'bank_deposit']
  );

  useEffect(() => {
    let cancelled = false;
    const loadRegion = async () => {
      // Try exact match, then case-insensitive
      let { data } = await supabase
        .from('regions')
        .select('credit_debit_enabled, amex_enabled, stripe_enabled, bank_transfer_enabled')
        .eq('name', clubName)
        .maybeSingle();

      if (!data) {
        const res = await supabase
          .from('regions')
          .select('credit_debit_enabled, amex_enabled, stripe_enabled, bank_transfer_enabled, name')
          .ilike('name', clubName.trim());
        data = res.data?.find((region) => region.name.trim().toLowerCase() === normalizedClubName) ?? res.data?.[0] ?? null;
      }

      if (cancelled) return;

      if (data) {
        const methods: PaymentMethodType[] = [];
        if (data.credit_debit_enabled) methods.push('cards');
        if (data.amex_enabled) methods.push('amex');
        if (data.stripe_enabled) methods.push('stripe');
        if (data.bank_transfer_enabled) methods.push('bank_deposit');
        setAvailableMethods(methods.length > 0 ? methods : ['cards', 'amex', 'stripe', 'bank_deposit']);
      } else {
        setAvailableMethods(FALLBACK_CLUB_PAYMENT_METHODS[clubName] || ['cards', 'amex', 'stripe', 'bank_deposit']);
      }
    };
    loadRegion();
    return () => { cancelled = true; };
  }, [clubName, normalizedClubName]);

  // Accept all non-amex card variants (credit, debit, credit_visa, debit_visa, etc.)
  const regularCards = cards.filter(c => c.type?.trim().toLowerCase() !== 'amex');
  const amexCards = cards.filter(c => c.type?.trim().toLowerCase() === 'amex');

  const toggleMethod = (method: PaymentMethodType) => {
    const newConfig = { ...config };
    
    switch (method) {
      case 'cards':
        if (newConfig.cards?.enabled) {
          newConfig.cards = { enabled: false, card_ids: [] };
        } else {
          newConfig.cards = { enabled: true, card_ids: [] };
        }
        break;
      case 'amex':
        if (newConfig.amex?.enabled) {
          newConfig.amex = { enabled: false, card_ids: [] };
        } else {
          newConfig.amex = { enabled: true, card_ids: [] };
        }
        break;
      case 'bank_deposit':
        if (newConfig.bank_deposit?.enabled) {
          newConfig.bank_deposit = { enabled: false, bank_id: '' };
        } else {
          newConfig.bank_deposit = { enabled: true, bank_id: '' };
        }
        break;
      case 'stripe':
        if (newConfig.stripe?.enabled) {
          newConfig.stripe = { enabled: false, api_key: '' };
          setStripeApiKey('');
        } else {
          newConfig.stripe = { enabled: true, api_key: stripeApiKey };
        }
        break;
    }
    
    onChange(newConfig);
  };

  const toggleCardSelection = (method: 'cards' | 'amex', cardId: string) => {
    const newConfig = { ...config };
    const currentIds = newConfig[method]?.card_ids || [];
    
    if (currentIds.includes(cardId)) {
      newConfig[method] = { 
        enabled: true, 
        card_ids: currentIds.filter(id => id !== cardId) 
      };
    } else {
      newConfig[method] = { 
        enabled: true, 
        card_ids: [...currentIds, cardId] 
      };
    }
    
    onChange(newConfig);
  };

  const selectBank = (bankId: string) => {
    onChange({
      ...config,
      bank_deposit: { enabled: true, bank_id: bankId }
    });
  };

  const updateStripeKey = (key: string) => {
    setStripeApiKey(key);
    if (config.stripe?.enabled) {
      onChange({
        ...config,
        stripe: { enabled: true, api_key: key }
      });
    }
  };

  const isMethodComplete = (method: PaymentMethodType): boolean => {
    if (!config[method]?.enabled) return false;
    
    switch (method) {
      case 'cards':
        return (config.cards?.card_ids?.length || 0) > 0;
      case 'amex':
        return (config.amex?.card_ids?.length || 0) > 0;
      case 'bank_deposit':
        return !!(config.bank_deposit?.bank_id);
      case 'stripe':
        return !!(config.stripe?.api_key?.trim());
      default:
        return false;
    }
  };

  if (availableMethods.length === 0) {
    return (
      <div className="p-4 rounded-xl bg-muted text-center">
        <p className="text-muted-foreground">No payment methods available for your club.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-medium">Payment Methods *</Label>
        <span className="text-xs text-muted-foreground">
          {clubName}
        </span>
      </div>
      
      <div className="space-y-3">
        {availableMethods.map((method) => {
          const info = METHOD_INFO[method];
          const Icon = info.icon;
          const isEnabled = config[method]?.enabled || false;
          const isComplete = isMethodComplete(method);
          
          return (
            <div key={method} className="rounded-xl border bg-card overflow-hidden">
              {/* Method Header */}
              <button
                type="button"
                onClick={() => toggleMethod(method)}
                className={`w-full p-4 flex items-center gap-3 text-left transition-colors ${
                  isEnabled ? 'bg-primary/5' : 'hover:bg-muted/50'
                }`}
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  isComplete ? 'bg-green-500/10' : isEnabled ? 'bg-primary/10' : 'bg-muted'
                }`}>
                  {isComplete ? (
                    <Check className="w-5 h-5 text-green-500" />
                  ) : (
                    <Icon className={`w-5 h-5 ${isEnabled ? 'text-primary' : 'text-muted-foreground'}`} />
                  )}
                </div>
                <div className="flex-1">
                  <p className="font-medium text-foreground">{info.label}</p>
                  <p className="text-xs text-muted-foreground">{info.description}</p>
                </div>
                <Checkbox checked={isEnabled} />
              </button>
              
              {/* Method Configuration */}
              {isEnabled && (
                <div className="p-4 pt-0 border-t">
                  {method === 'cards' && (
                    <div className="space-y-2">
                      {regularCards.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-2">
                          No credit/debit cards available. Create one first.
                        </p>
                      ) : (
                        <>
                          <p className="text-xs text-muted-foreground mb-2">
                            Select cards to receive payments:
                          </p>
                          {regularCards.map(card => (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => toggleCardSelection('cards', card.id)}
                              className={`w-full p-3 rounded-lg flex items-center gap-3 text-left border transition-colors ${
                                config.cards?.card_ids?.includes(card.id)
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border hover:bg-muted/50'
                              }`}
                            >
                              <div className={`w-8 h-5 rounded bg-gradient-to-br ${card.color}`} />
                              <div className="flex-1">
                                <p className="text-sm font-medium">
                                  {card.nickname || (card.type === 'credit' ? 'Credit Card' : 'Debit Card')}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  •••• {card.card_number.slice(-4)}
                                </p>
                              </div>
                              <Checkbox checked={config.cards?.card_ids?.includes(card.id)} />
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                  
                  {method === 'amex' && (
                    <div className="space-y-2">
                      {amexCards.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-2">
                          No AMEX cards available. Import one first.
                        </p>
                      ) : (
                        <>
                          <p className="text-xs text-muted-foreground mb-2">
                            Select AMEX cards to receive payments:
                          </p>
                          {amexCards.map(card => (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => toggleCardSelection('amex', card.id)}
                              className={`w-full p-3 rounded-lg flex items-center gap-3 text-left border transition-colors ${
                                config.amex?.card_ids?.includes(card.id)
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border hover:bg-muted/50'
                              }`}
                            >
                              <div className="w-8 h-5 rounded bg-gradient-to-br from-slate-600 to-slate-900" />
                              <div className="flex-1">
                                <p className="text-sm font-medium">
                                  {card.nickname || 'American Express'}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  •••• {card.card_number.slice(-5)}
                                </p>
                              </div>
                              <Checkbox checked={config.amex?.card_ids?.includes(card.id)} />
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                  
                  {method === 'bank_deposit' && (
                    <div className="space-y-2">
                      {banks.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-2">
                          No banks available. Create one first.
                        </p>
                      ) : (
                        <>
                          <p className="text-xs text-muted-foreground mb-2">
                            Select a bank to receive deposits:
                          </p>
                          {banks.map(bank => (
                            <button
                              key={bank.id}
                              type="button"
                              onClick={() => selectBank(bank.id)}
                              className={`w-full p-3 rounded-lg flex items-center gap-3 text-left border transition-colors ${
                                config.bank_deposit?.bank_id === bank.id
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border hover:bg-muted/50'
                              }`}
                            >
                              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                                <Building2 className="w-4 h-4 text-emerald-500" />
                              </div>
                              <div className="flex-1">
                                <p className="text-sm font-medium">{bank.bank_name}</p>
                                <p className="text-xs text-muted-foreground">
                                  API: {bank.api_key.slice(0, 12)}...
                                </p>
                              </div>
                              <div className={`w-4 h-4 rounded-full border-2 ${
                                config.bank_deposit?.bank_id === bank.id
                                  ? 'border-primary bg-primary'
                                  : 'border-muted-foreground'
                              }`}>
                                {config.bank_deposit?.bank_id === bank.id && (
                                  <Check className="w-3 h-3 text-primary-foreground" />
                                )}
                              </div>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                  
                  {method === 'stripe' && (
                    <div className="space-y-2 pt-2">
                      <Label htmlFor="stripeKey" className="text-xs">
                        Stripe API Key
                      </Label>
                      <Input
                        id="stripeKey"
                        type="password"
                        placeholder="sk_live_..."
                        value={stripeApiKey}
                        onChange={(e) => updateStripeKey(e.target.value)}
                        className="h-10 rounded-lg font-mono text-sm"
                      />
                      <p className="text-xs text-muted-foreground">
                        Enter your Stripe secret key to accept payments
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const hasValidPaymentMethod = (config: PaymentMethodConfig): boolean => {
  if (config.cards?.enabled && (config.cards.card_ids?.length || 0) > 0) return true;
  if (config.amex?.enabled && (config.amex.card_ids?.length || 0) > 0) return true;
  if (config.bank_deposit?.enabled && config.bank_deposit.bank_id) return true;
  if (config.stripe?.enabled && config.stripe.api_key?.trim()) return true;
  return false;
};

export const getEnabledPaymentMethods = (config: PaymentMethodConfig): PaymentMethodType[] => {
  const methods: PaymentMethodType[] = [];
  if (config.cards?.enabled && (config.cards.card_ids?.length || 0) > 0) methods.push('cards');
  if (config.amex?.enabled && (config.amex.card_ids?.length || 0) > 0) methods.push('amex');
  if (config.bank_deposit?.enabled && config.bank_deposit.bank_id) methods.push('bank_deposit');
  if (config.stripe?.enabled && config.stripe.api_key?.trim()) methods.push('stripe');
  return methods;
};
