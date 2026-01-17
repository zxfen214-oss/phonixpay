import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Check, CreditCard, Lock, AlertCircle, ShoppingBag } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { validateCardNumber, validateExpiry, validateCVV, getCardType, formatCardNumberInput } from '@/lib/cardValidation';

interface Checkout {
  id: string;
  product_name: string;
  product_image_url: string | null;
  price: number;
  currency: string;
  checkout_code: string;
  is_active: boolean;
}

const CheckoutPay = () => {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);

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

    setCheckout(data as Checkout);
    setLoading(false);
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
    const maxLength = cardType === 'amex' ? 4 : 3;
    setCvv(cleaned.slice(0, maxLength));
    setCvvError('');
  };

  const validateForm = (): boolean => {
    let isValid = true;
    const cleanedCard = cardNumber.replace(/\s/g, '');
    const cardType = getCardType(cleanedCard);

    // Validate card number
    if (!validateCardNumber(cleanedCard)) {
      setCardError('Invalid card number');
      isValid = false;
    }

    // Validate expiry
    if (!validateExpiry(expiryMonth, expiryYear)) {
      setExpiryError('Invalid or expired date');
      isValid = false;
    }

    // Validate CVV
    if (!validateCVV(cvv, cardType)) {
      setCvvError(cardType === 'amex' ? 'Enter 4-digit CID' : 'Enter 3-digit CVV');
      isValid = false;
    }

    // Validate name
    if (cardholderName.trim().length < 2) {
      setNameError('Enter cardholder name');
      isValid = false;
    }

    return isValid;
  };

  const handlePayment = async () => {
    if (!checkout) return;
    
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
        card_last_four: cleanedCard.slice(-4),
        card_type: cardType,
        amount: checkout.price,
        payer_name: cardholderName.trim(),
        status: 'completed'
      });

    if (paymentError) {
      console.error('Payment recording error:', paymentError);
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

        {/* Payment Form */}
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
                placeholder="1234 5678 9012 3456"
                value={cardNumber}
                onChange={(e) => handleCardNumberChange(e.target.value)}
                className={`h-12 pl-12 rounded-xl ${cardError ? 'border-destructive' : ''}`}
                maxLength={19}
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
              <Label htmlFor="cvv">{getCardType(cardNumber) === 'amex' ? 'CID' : 'CVV'}</Label>
              <Input
                id="cvv"
                placeholder={getCardType(cardNumber) === 'amex' ? '1234' : '123'}
                value={cvv}
                onChange={(e) => handleCvvChange(e.target.value)}
                className={`h-12 rounded-xl ${cvvError ? 'border-destructive' : ''}`}
                maxLength={getCardType(cardNumber) === 'amex' ? 4 : 3}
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
      </div>
    </div>
  );
};

export default CheckoutPay;
