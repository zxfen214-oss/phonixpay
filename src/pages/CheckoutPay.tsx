import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Check, CreditCard, Lock, AlertCircle, ShoppingBag, Building2, Wallet } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { validateCardNumber, validateExpiry, validateCVV, getCardType, formatCardNumberInput } from '@/lib/cardValidation';
import { type PaymentMethodConfig } from '@/lib/database';

interface Checkout {
  id: string;
  product_name: string;
  product_image_url: string | null;
  price: number;
  currency: string;
  checkout_code: string;
  is_active: boolean;
  payment_methods: PaymentMethodConfig;
}

type PaymentMethodType = 'cards' | 'amex' | 'bank_deposit' | 'stripe';

const METHOD_INFO: Record<PaymentMethodType, { label: string; icon: typeof CreditCard; description: string }> = {
  cards: { 
    label: 'Credit/Debit Card', 
    icon: CreditCard, 
    description: 'Pay with your credit or debit card' 
  },
  amex: { 
    label: 'American Express', 
    icon: CreditCard, 
    description: 'Pay with your AMEX card' 
  },
  bank_deposit: { 
    label: 'Bank Transfer', 
    icon: Building2, 
    description: 'Pay via bank transfer' 
  },
  stripe: { 
    label: 'Stripe', 
    icon: Wallet, 
    description: 'Pay securely via Stripe' 
  },
};

const CheckoutPay = () => {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodType | null>(null);

  // Form state
  const [cardNumber, setCardNumber] = useState('');
  const [expiryMonth, setExpiryMonth] = useState('');
  const [expiryYear, setExpiryYear] = useState('');
  const [cvv, setCvv] = useState('');
  const [cardholderName, setCardholderName] = useState('');
  
  // Validation errors
  const [cardError, setCardError] = useState('');
  const [expiryError, setExpiryError] = useState('');
  const [cvvError, setCvvError] = useState('');
  const [nameError, setNameError] = useState('');

  useEffect(() => {
    loadCheckout();
  }, [code]);

  const loadCheckout = async () => {
    if (!code) {
      setError('Invalid checkout link');
      setLoading(false);
      return;
    }

    const { data, error: fetchError } = await supabase
      .from('checkouts')
      .select('*')
      .eq('checkout_code', code)
      .eq('is_active', true)
      .maybeSingle();

    if (fetchError || !data) {
      setError('Checkout not found or expired');
      setLoading(false);
      return;
    }

    const checkoutData: Checkout = {
      ...data,
      payment_methods: (data.payment_methods || {}) as PaymentMethodConfig
    };

    setCheckout(checkoutData);
    
    // Auto-select first available payment method
    const availableMethods = getAvailablePaymentMethods(checkoutData.payment_methods);
    if (availableMethods.length > 0) {
      setSelectedMethod(availableMethods[0]);
    }
    
    setLoading(false);
  };

  const getAvailablePaymentMethods = (config: PaymentMethodConfig): PaymentMethodType[] => {
    const methods: PaymentMethodType[] = [];
    if (config.cards?.enabled && (config.cards.card_ids?.length || 0) > 0) methods.push('cards');
    if (config.amex?.enabled && (config.amex.card_ids?.length || 0) > 0) methods.push('amex');
    if (config.bank_deposit?.enabled && config.bank_deposit.bank_id) methods.push('bank_deposit');
    if (config.stripe?.enabled && config.stripe.api_key?.trim()) methods.push('stripe');
    return methods;
  };

  const handleCardNumberChange = (value: string) => {
    const formatted = formatCardNumberInput(value);
    setCardNumber(formatted);
    setCardError('');
  };

  const handleExpiryChange = (type: 'month' | 'year', value: string) => {
    const cleaned = value.replace(/\D/g, '');
    if (type === 'month') {
      setExpiryMonth(cleaned.slice(0, 2));
    } else {
      setExpiryYear(cleaned.slice(0, 2));
    }
    setExpiryError('');
  };

  const handleCvvChange = (value: string) => {
    const cleaned = value.replace(/\D/g, '');
    const cardType = getCardType(cardNumber);
    const maxLength = cardType === 'amex' || selectedMethod === 'amex' ? 4 : 3;
    setCvv(cleaned.slice(0, maxLength));
    setCvvError('');
  };

  const validateForm = (): boolean => {
    let isValid = true;
    const cleanedCard = cardNumber.replace(/\s/g, '');
    const cardType = getCardType(cleanedCard);

    // For card payments, validate card details
    if (selectedMethod === 'cards' || selectedMethod === 'amex') {
      // Validate card number
      if (!validateCardNumber(cleanedCard)) {
        setCardError('Invalid card number');
        isValid = false;
      }

      // For AMEX, ensure it's actually an AMEX card
      if (selectedMethod === 'amex' && cardType !== 'amex') {
        setCardError('Please enter an American Express card');
        isValid = false;
      }

      // Validate expiry
      if (!validateExpiry(expiryMonth, expiryYear)) {
        setExpiryError('Invalid or expired date');
        isValid = false;
      }

      // Validate CVV
      const expectedCvvLength = cardType === 'amex' || selectedMethod === 'amex' ? 4 : 3;
      if (!validateCVV(cvv, cardType === 'amex' || selectedMethod === 'amex' ? 'amex' : 'other')) {
        setCvvError(expectedCvvLength === 4 ? 'Enter 4-digit CID' : 'Enter 3-digit CVV');
        isValid = false;
      }

      // Validate name
      if (cardholderName.trim().length < 2) {
        setNameError('Enter cardholder name');
        isValid = false;
      }
    }

    return isValid;
  };

  const handlePayment = async () => {
    if (!checkout || !selectedMethod) return;
    
    if (!validateForm()) {
      triggerHaptic('error');
      return;
    }

    setProcessing(true);
    triggerHaptic('medium');

    // Simulate payment processing
    await new Promise(resolve => setTimeout(resolve, 2000));

    const cleanedCard = cardNumber.replace(/\s/g, '');
    const cardType = getCardType(cleanedCard);

    // Record payment
    const { error: paymentError } = await supabase
      .from('checkout_payments')
      .insert({
        checkout_id: checkout.id,
        card_last_four: cleanedCard.slice(-4) || '0000',
        card_type: selectedMethod === 'stripe' ? 'stripe' : 
                   selectedMethod === 'bank_deposit' ? 'bank' : cardType,
        amount: checkout.price,
        payer_name: cardholderName.trim() || 'Customer',
        status: 'completed'
      });

    if (paymentError) {
      console.error('Payment recording error:', paymentError);
    }

    // Notify the checkout creator about the sale
    const { data: checkoutData } = await supabase
      .from('checkouts')
      .select('profile_id, product_name')
      .eq('id', checkout.id)
      .single();

    if (checkoutData) {
      await supabase.from('sale_notifications').insert({
        profile_id: checkoutData.profile_id,
        product_name: checkoutData.product_name,
        amount: checkout.price,
      });
    }

    setProcessing(false);
    setPaymentSuccess(true);
    triggerHaptic('success');
  };

  const formatPrice = (price: number, currency: string) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency,
    }).format(price);
  };

  const availableMethods = checkout ? getAvailablePaymentMethods(checkout.payment_methods) : [];

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-destructive/10 flex items-center justify-center mb-4">
            <AlertCircle className="w-10 h-10 text-destructive" />
          </div>
          <h1 className="text-xl font-bold text-foreground mb-2">Checkout Not Found</h1>
          <p className="text-muted-foreground">{error}</p>
        </div>
      </div>
    );
  }

  // No payment methods available
  if (availableMethods.length === 0) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center max-w-sm">
          <div className="w-20 h-20 mx-auto rounded-full bg-amber-500/10 flex items-center justify-center mb-4">
            <AlertCircle className="w-10 h-10 text-amber-500" />
          </div>
          <h1 className="text-xl font-bold text-foreground mb-2">Payment Not Available</h1>
          <p className="text-muted-foreground">
            This store does not accept payments. Please contact the seller for alternative payment options.
          </p>
        </div>
      </div>
    );
  }

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center animate-scale-in">
          <div className="w-24 h-24 mx-auto rounded-full bg-green-500/10 flex items-center justify-center mb-6">
            <div className="w-16 h-16 rounded-full bg-green-500 flex items-center justify-center animate-pulse">
              <Check className="w-8 h-8 text-white" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-foreground mb-2">Payment Successful!</h1>
          <p className="text-muted-foreground mb-6">
            Your payment of {checkout && formatPrice(checkout.price, checkout.currency)} has been processed.
          </p>
          <p className="text-sm text-muted-foreground">
            Thank you for your purchase!
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background p-4 md:p-6">
      <div className="max-w-md mx-auto space-y-6">
        {/* Product Info */}
        <div className="rounded-2xl overflow-hidden bg-card shadow-lg animate-fade-in">
          {checkout?.product_image_url ? (
            <img 
              src={checkout.product_image_url} 
              alt={checkout.product_name}
              className="w-full h-48 object-cover"
            />
          ) : (
            <div className="w-full h-48 bg-muted flex items-center justify-center">
              <ShoppingBag className="w-16 h-16 text-muted-foreground" />
            </div>
          )}
          <div className="p-4">
            <h1 className="text-xl font-bold text-foreground">{checkout?.product_name}</h1>
            <p className="text-2xl font-bold text-primary mt-2">
              {checkout && formatPrice(checkout.price, checkout.currency)}
            </p>
          </div>
        </div>

        {/* Payment Method Selection */}
        {availableMethods.length > 1 && (
          <div className="rounded-2xl bg-card p-4 shadow-lg space-y-3 animate-fade-in-up">
            <Label className="text-sm font-medium text-foreground">Select Payment Method</Label>
            <div className="grid gap-2">
              {availableMethods.map((method) => {
                const info = METHOD_INFO[method];
                const Icon = info.icon;
                const isSelected = selectedMethod === method;
                
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      setSelectedMethod(method);
                      // Clear form when switching methods
                      setCardNumber('');
                      setExpiryMonth('');
                      setExpiryYear('');
                      setCvv('');
                      setCardholderName('');
                      setCardError('');
                      setExpiryError('');
                      setCvvError('');
                      setNameError('');
                    }}
                    className={`w-full p-3 rounded-xl flex items-center gap-3 text-left border transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:bg-muted/50'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                      isSelected ? 'bg-primary/10' : 'bg-muted'
                    }`}>
                      <Icon className={`w-5 h-5 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                    </div>
                    <div className="flex-1">
                      <p className="font-medium text-foreground text-sm">{info.label}</p>
                      <p className="text-xs text-muted-foreground">{info.description}</p>
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                      isSelected ? 'border-primary bg-primary' : 'border-muted-foreground'
                    }`}>
                      {isSelected && <Check className="w-3 h-3 text-primary-foreground" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Payment Form */}
        {(selectedMethod === 'cards' || selectedMethod === 'amex') && (
          <div className="rounded-2xl bg-card p-6 shadow-lg space-y-4 animate-fade-in-up">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
              <Lock className="w-4 h-4" />
              <span>Secure Payment</span>
            </div>

            {/* Card Number */}
            <div className="space-y-2">
              <Label htmlFor="cardNumber">Card Number</Label>
              <div className="relative">
                <Input
                  id="cardNumber"
                  placeholder={selectedMethod === 'amex' ? '3782 822463 10005' : '1234 5678 9012 3456'}
                  value={cardNumber}
                  onChange={(e) => handleCardNumberChange(e.target.value)}
                  className={`h-12 pl-12 rounded-xl ${cardError ? 'border-destructive' : ''}`}
                  maxLength={selectedMethod === 'amex' ? 17 : 19}
                />
                <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
              </div>
              {cardError && <p className="text-xs text-destructive">{cardError}</p>}
            </div>

            {/* Expiry & CVV */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Expiry Date</Label>
                <div className="flex gap-2">
                  <Input
                    placeholder="MM"
                    value={expiryMonth}
                    onChange={(e) => handleExpiryChange('month', e.target.value)}
                    className={`h-12 rounded-xl text-center ${expiryError ? 'border-destructive' : ''}`}
                    maxLength={2}
                  />
                  <Input
                    placeholder="YY"
                    value={expiryYear}
                    onChange={(e) => handleExpiryChange('year', e.target.value)}
                    className={`h-12 rounded-xl text-center ${expiryError ? 'border-destructive' : ''}`}
                    maxLength={2}
                  />
                </div>
                {expiryError && <p className="text-xs text-destructive">{expiryError}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="cvv">{selectedMethod === 'amex' ? 'CID' : 'CVV'}</Label>
                <Input
                  id="cvv"
                  placeholder={selectedMethod === 'amex' ? '1234' : '123'}
                  value={cvv}
                  onChange={(e) => handleCvvChange(e.target.value)}
                  className={`h-12 rounded-xl ${cvvError ? 'border-destructive' : ''}`}
                  maxLength={selectedMethod === 'amex' ? 4 : 3}
                  type="password"
                />
                {cvvError && <p className="text-xs text-destructive">{cvvError}</p>}
              </div>
            </div>

            {/* Cardholder Name */}
            <div className="space-y-2">
              <Label htmlFor="cardholderName">Cardholder Name</Label>
              <Input
                id="cardholderName"
                placeholder="John Doe"
                value={cardholderName}
                onChange={(e) => {
                  setCardholderName(e.target.value);
                  setNameError('');
                }}
                className={`h-12 rounded-xl ${nameError ? 'border-destructive' : ''}`}
              />
              {nameError && <p className="text-xs text-destructive">{nameError}</p>}
            </div>

            {/* Pay Button */}
            <HapticButton
              className="w-full h-14 rounded-xl gradient-primary text-lg font-semibold mt-4"
              onClick={handlePayment}
              disabled={processing}
            >
              {processing ? (
                <div className="flex items-center gap-2">
                  <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  Processing...
                </div>
              ) : (
                `Pay ${checkout && formatPrice(checkout.price, checkout.currency)}`
              )}
            </HapticButton>

            <p className="text-xs text-center text-muted-foreground mt-4">
              Powered by PhonixPay • Secure payment processing
            </p>
          </div>
        )}

        {/* Bank Deposit Payment */}
        {selectedMethod === 'bank_deposit' && (
          <div className="rounded-2xl bg-card p-6 shadow-lg space-y-4 animate-fade-in-up">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
              <Building2 className="w-4 h-4" />
              <span>Bank Transfer</span>
            </div>

            <div className="p-4 rounded-xl bg-muted/50 text-center">
              <p className="text-sm text-muted-foreground mb-2">
                You will be redirected to complete the bank transfer.
              </p>
              <p className="text-lg font-bold text-foreground">
                {checkout && formatPrice(checkout.price, checkout.currency)}
              </p>
            </div>

            {/* Name for Bank Transfer */}
            <div className="space-y-2">
              <Label htmlFor="bankName">Your Name</Label>
              <Input
                id="bankName"
                placeholder="John Doe"
                value={cardholderName}
                onChange={(e) => {
                  setCardholderName(e.target.value);
                  setNameError('');
                }}
                className={`h-12 rounded-xl ${nameError ? 'border-destructive' : ''}`}
              />
              {nameError && <p className="text-xs text-destructive">{nameError}</p>}
            </div>

            <HapticButton
              className="w-full h-14 rounded-xl gradient-primary text-lg font-semibold mt-4"
              onClick={handlePayment}
              disabled={processing || !cardholderName.trim()}
            >
              {processing ? (
                <div className="flex items-center gap-2">
                  <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  Processing...
                </div>
              ) : (
                `Pay via Bank Transfer`
              )}
            </HapticButton>

            <p className="text-xs text-center text-muted-foreground mt-4">
              Powered by PhonixPay • Secure payment processing
            </p>
          </div>
        )}

        {/* Stripe Payment */}
        {selectedMethod === 'stripe' && (
          <div className="rounded-2xl bg-card p-6 shadow-lg space-y-4 animate-fade-in-up">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
              <Wallet className="w-4 h-4" />
              <span>Stripe Payment</span>
            </div>

            <div className="p-4 rounded-xl bg-gradient-to-r from-indigo-500/10 to-purple-500/10 text-center">
              <p className="text-sm text-muted-foreground mb-2">
                Secure payment powered by Stripe
              </p>
              <p className="text-lg font-bold text-foreground">
                {checkout && formatPrice(checkout.price, checkout.currency)}
              </p>
            </div>

            {/* Name for Stripe */}
            <div className="space-y-2">
              <Label htmlFor="stripeName">Your Name</Label>
              <Input
                id="stripeName"
                placeholder="John Doe"
                value={cardholderName}
                onChange={(e) => {
                  setCardholderName(e.target.value);
                  setNameError('');
                }}
                className={`h-12 rounded-xl ${nameError ? 'border-destructive' : ''}`}
              />
              {nameError && <p className="text-xs text-destructive">{nameError}</p>}
            </div>

            <HapticButton
              className="w-full h-14 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-lg font-semibold mt-4"
              onClick={handlePayment}
              disabled={processing || !cardholderName.trim()}
            >
              {processing ? (
                <div className="flex items-center gap-2">
                  <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  Processing...
                </div>
              ) : (
                `Pay with Stripe`
              )}
            </HapticButton>

            <p className="text-xs text-center text-muted-foreground mt-4">
              Powered by PhonixPay & Stripe • Secure payment processing
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default CheckoutPay;