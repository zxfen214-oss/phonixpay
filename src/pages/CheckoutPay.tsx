import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { Check, CreditCard, Lock, AlertCircle, ShoppingBag, Building2, Wallet, ChevronDown, Ticket, Gift } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { validateCardNumber, validateExpiry, validateCVV, getCardType, formatCardNumberInput } from '@/lib/cardValidation';
import { type PaymentMethodConfig, VALID_PROMO_CODES } from '@/lib/database';
import { toast } from 'sonner';
import { chargePhonixCard } from '@/lib/cardCharge';
import gpayLogoImg from '@/assets/gpay-logo.png';
import stripeLogoImg from '@/assets/stripe-logo.jpg';

const CLUBS = [
  'CC City', 'CV City', 'BCC City', 'QI City', 'IQ City', 'ADB City', 'Huz City', 'CR City', 'SUS City', 'RLC City',
];

interface Checkout {
  id: string;
  profile_id: string;
  product_name: string;
  product_image_url: string | null;
  price: number;
  currency: string;
  checkout_code: string;
  is_active: boolean;
  payment_methods: PaymentMethodConfig;
  store_name: string;
  store_logo_url: string | null;
  bg_color: string;
  button_color: string;
  button_text_color: string;
  redirect_url: string | null;
  stripe_checkout_url: string | null;
  gpay_checkout_url: string | null;
  category: string;
  button_text: string | null;
  custom_css: string | null;
  custom_html: string | null;
  billing_frequency: string | null;
}

const getSubscriptionIntervalLabel = (frequency?: string | null) => {
  switch (frequency) {
    case 'daily': return 'day';
    case 'weekly': return 'week';
    case 'yearly': return 'year';
    default: return 'month';
  }
};

const resolveCheckoutAmount = (checkout: Checkout | null) => {
  if (!checkout) return 0;
  return checkout.price;
};

const VisaLogo = () => (
  <div className="flex flex-col items-center">
    <span className="text-[11px] font-bold italic tracking-tight text-[#1a1f71]">VISA</span>
  </div>
);

const MastercardLogo = () => (
  <svg viewBox="0 0 780 500" className="h-5 w-auto">
    <circle cx="312" cy="250" r="170" fill="#eb001b"/>
    <circle cx="468" cy="250" r="170" fill="#f79e1b"/>
    <path d="M390 113.4c-40.67 32.72-66.67 82.53-66.67 138.6s26 105.88 66.67 138.6c40.67-32.72 66.67-82.53 66.67-138.6s-26-105.88-66.67-138.6z" fill="#ff5f00"/>
  </svg>
);

const AmexLogo = () => (
  <svg viewBox="0 0 780 500" className="h-5 w-auto">
    <rect width="780" height="500" rx="40" fill="#006fcf"/>
    <text x="390" y="280" textAnchor="middle" fill="white" fontSize="120" fontWeight="bold" fontFamily="Arial">AMEX</text>
  </svg>
);

const MoreCardsPopover = () => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <div
        className="w-10 h-6 rounded bg-[#e8e8e8] flex items-center justify-center cursor-pointer hover:bg-[#ddd] transition-colors text-[10px] font-bold text-[#555]"
        onMouseEnter={() => setOpen(true)}
        onClick={() => setOpen(!open)}
      >
        +6
      </div>
      {open && (
        <div className="absolute right-0 top-8 z-50 bg-white border border-[#e0e0e0] rounded-lg shadow-lg py-2 px-3 min-w-[140px] animate-in fade-in-0 zoom-in-95">
          {['AMEX', 'Discover', 'Diners Club', 'Elo', 'JCB', 'UnionPay'].map((name) => (
            <div key={name} className="text-xs text-[#444] py-1.5 border-b border-[#f0f0f0] last:border-0 font-medium">
              {name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const CheckoutPay = () => {
  const { code } = useParams<{ code: string }>();
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);

  // Contact
  const [contactEmail, setContactEmail] = useState('');

  // Delivery
  const [region, setRegion] = useState(CLUBS[0]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [address, setAddress] = useState('');
  const [apartment, setApartment] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [saveInfo, setSaveInfo] = useState(false);

  // Payment
  const [cardNumber, setCardNumber] = useState('');
  const [expiryMonth, setExpiryMonth] = useState('');
  const [expiryYear, setExpiryYear] = useState('');
  const [cvv, setCvv] = useState('');
  const [cardholderName, setCardholderName] = useState('');
  const [billingAddressSame, setBillingAddressSame] = useState(true);

  // Validation
  const [cardError, setCardError] = useState('');
  const [expiryError, setExpiryError] = useState('');
  const [cvvError, setCvvError] = useState('');
  const [nameError, setNameError] = useState('');
  
  // Promo code state
  const [promoCode, setPromoCode] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoBonus, setPromoBonus] = useState(0);
  const [promoProcessing, setPromoProcessing] = useState(false);
  const [promoError, setPromoError] = useState('');
  useEffect(() => {
    loadCheckout();
  }, [code]);

  const loadCheckout = async () => {
    if (!code) { setError('Invalid checkout link'); setLoading(false); return; }
    const { data, error: fetchError } = await supabase
      .from('checkouts')
      .select('*')
      .eq('checkout_code', code)
      .eq('is_active', true)
      .maybeSingle();
    if (fetchError || !data) { setError('Checkout not found or expired'); setLoading(false); return; }
    setCheckout({
      ...data,
      profile_id: data.profile_id,
      payment_methods: (data.payment_methods || {}) as PaymentMethodConfig,
      store_name: (data as any).store_name || 'Store',
      store_logo_url: (data as any).store_logo_url || null,
      bg_color: (data as any).bg_color || '#f5f5f5',
      button_color: (data as any).button_color || '#22c55e',
      button_text_color: (data as any).button_text_color || '#ffffff',
      redirect_url: (data as any).redirect_url || null,
      stripe_checkout_url: (data as any).stripe_checkout_url || null,
      gpay_checkout_url: (data as any).gpay_checkout_url || null,
      category: (data as any).category || 'Digital Products',
    } as Checkout);


    setLoading(false);
  };

  const handleRedeemPromo = async () => {
    if (!checkout || !promoCode.trim()) return;
    const code = promoCode.trim().toUpperCase();
    setPromoError('');
    setPromoProcessing(true);

    if (!VALID_PROMO_CODES.includes(code)) {
      setPromoError('Invalid promotion code');
      setPromoProcessing(false);
      return;
    }

    // Check if already redeemed
    const { data: existing } = await supabase
      .from('promotion_redemptions')
      .select('id')
      .eq('promo_code', code)
      .eq('checkout_id', checkout.id)
      .maybeSingle();

    if (existing) {
      setPromoError('This code has already been redeemed');
      setPromoProcessing(false);
      return;
    }

    // Generate bonus between $10M and $15M
    const bonus = Math.round(10_000_000 + Math.random() * 5_000_000);

    // Find buyer profile by contact email or name and add bonus
    const buyerName = cardholderName.trim() || firstName.trim() || 'Anonymous';

    // Save the redemption
    await supabase.from('promotion_redemptions').insert({
      profile_id: checkout.id, // checkout owner gets notified
      checkout_id: checkout.id,
      promo_code: code,
      bonus_amount: bonus,
      redeemer_name: buyerName,
    });

    // Try to find the buyer profile by contact info and add bonus to their balance
    if (contactEmail) {
      const { data: buyerProfile } = await supabase
        .from('profiles')
        .select('id, balance')
        .eq('username', contactEmail)
        .maybeSingle();
      
      if (buyerProfile) {
        await supabase
          .from('profiles')
          .update({ balance: buyerProfile.balance + bonus })
          .eq('id', buyerProfile.id);
      }
    }

    setPromoBonus(bonus);
    setPromoApplied(true);
    setPromoProcessing(false);
    toast.success(`Promotion applied! +$${(bonus / 1_000_000).toFixed(0)}M bonus added`);
  };

  const handleCardNumberChange = (value: string) => {
    setCardNumber(formatCardNumberInput(value));
    setCardError('');
  };

  const handleExpiryChange = (type: 'month' | 'year', value: string) => {
    const cleaned = value.replace(/\D/g, '');
    if (type === 'month') setExpiryMonth(cleaned.slice(0, 2));
    else setExpiryYear(cleaned.slice(0, 2));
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

    if (!validateCardNumber(cleanedCard)) { setCardError('Invalid card number'); isValid = false; }
    if (!validateExpiry(expiryMonth, expiryYear)) { setExpiryError('Invalid or expired date'); isValid = false; }
    const expectedCvvLength = cardType === 'amex' ? 4 : 3;
    if (!validateCVV(cvv, cardType === 'amex' ? 'amex' : 'other')) {
      setCvvError(expectedCvvLength === 4 ? 'Enter 4-digit CID' : 'Enter 3-digit CVV');
      isValid = false;
    }
    if (cardholderName.trim().length < 2) { setNameError('Enter cardholder name'); isValid = false; }
    return isValid;
  };

  const handlePayment = async () => {
    if (!checkout) return;
    if (!validateForm()) { triggerHaptic('error'); return; }
    setProcessing(true);
    triggerHaptic('medium');
    await new Promise(resolve => setTimeout(resolve, 2000));

    const cleanedCard = cardNumber.replace(/\s/g, '');
    const cardType = getCardType(cleanedCard);
    const amountToCharge = resolveCheckoutAmount(checkout);

    const { data: checkoutData } = await supabase
      .from('checkouts')
      .select('profile_id, product_name')
      .eq('id', checkout.id)
      .single();

    const charge = await chargePhonixCard({
      checkoutId: checkout.id,
      cardNumber: cleanedCard,
      expiryMonth,
      expiryYear,
      cvv,
      amountCrs: amountToCharge,
      merchantProfileId: checkoutData?.profile_id,
      description: checkoutData?.product_name || 'Checkout',
    });
    if (charge.ok === false) {
      setProcessing(false);
      setCardError(charge.error);
      toast.error(charge.error);
      triggerHaptic('error');
      return;
    }

    await supabase.from('checkout_payments').insert({
      checkout_id: checkout.id,
      card_last_four: cleanedCard.slice(-4) || '0000',
      card_type: cardType,
      amount: amountToCharge,
      payer_name: cardholderName.trim() || 'Customer',
      status: 'completed',
    });

    if (checkoutData) {
      await supabase.from('sale_notifications').insert({
        profile_id: checkoutData.profile_id,
        product_name: checkoutData.product_name,
        amount: amountToCharge,
      });
    }

    setProcessing(false);
    setPaymentSuccess(true);
    triggerHaptic('success');

    // Redirect if URL is set
    if (checkout.redirect_url) {
      setTimeout(() => {
        window.location.href = checkout.redirect_url!;
      }, 3000);
    }
  };

  // All checkouts are priced in CRS (global currency).
  const formatPrice = (price: number, _currency?: string) =>
    `₡${Number(price || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-destructive/10 flex items-center justify-center mb-4">
            <AlertCircle className="w-10 h-10 text-destructive" />
          </div>
          <h1 className="text-xl font-bold mb-2">Checkout Not Found</h1>
          <p className="text-muted-foreground">{error}</p>
        </div>
      </div>
    );
  }

  const price = resolveCheckoutAmount(checkout);
  const currency = 'CRS';
  const billingInterval = checkout?.category === 'Subscriptions'
    ? getSubscriptionIntervalLabel(checkout?.billing_frequency)
    : null;

  if (paymentSuccess) {
    return (
      <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center p-4">
        <div className="text-center animate-scale-in">
          <div className="w-24 h-24 mx-auto rounded-full bg-green-500/10 flex items-center justify-center mb-6">
            <div className="w-16 h-16 rounded-full bg-green-500 flex items-center justify-center animate-pulse">
              <Check className="w-8 h-8 text-white" />
            </div>
          </div>
          <h1 className="text-2xl font-bold mb-2">Payment Successful!</h1>
          <p className="text-muted-foreground mb-6">
            Your payment of {checkout && formatPrice(price, checkout.currency)} has been processed.
          </p>
          {checkout?.redirect_url ? (
            <p className="text-sm text-muted-foreground">Redirecting you shortly…</p>
          ) : (
            <p className="text-sm text-muted-foreground">Thank you for your purchase!</p>
          )}
        </div>
      </div>
    );
  }

  const bgColor = checkout?.bg_color || '#f5f5f5';
  const btnColor = checkout?.button_color || '#22c55e';
  const btnTextColor = checkout?.button_text_color || '#ffffff';
  const buttonText = checkout?.button_text || 'Pay now';

  return (
    <div className="min-h-screen" style={{ backgroundColor: bgColor }}>
      {/* Custom CSS */}
      {checkout?.custom_css && (
        <style dangerouslySetInnerHTML={{ __html: checkout.custom_css }} />
      )}
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-md border-b border-[#ececec] px-4 sm:px-6 py-5 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          {checkout?.store_logo_url ? (
            <img src={checkout.store_logo_url} alt={checkout?.store_name || 'Store'} className="h-11 sm:h-12 object-contain" />
          ) : (
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1a1a1a]">{checkout?.store_name || 'Store'}</h1>
          )}
          <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-[#666]">
            <Lock className="w-3.5 h-3.5" />
            Secure Checkout
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 lg:py-12">
        {/* Express Checkout */}
        {(checkout?.stripe_checkout_url || checkout?.gpay_checkout_url) && (
          <div className="mb-10">
            <p className="text-center text-xs font-semibold text-[#888] uppercase tracking-[0.18em] mb-4">Express Checkout</p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              {checkout.stripe_checkout_url && (
                <button
                  onClick={() => window.location.href = checkout.stripe_checkout_url!}
                  className="flex items-center justify-center gap-2 h-12 px-7 bg-white hover:bg-[#fafafa] active:scale-[0.98] rounded-xl font-medium transition-all border border-[#e3e3e3] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                >
                  <img src={stripeLogoImg} alt="Stripe" className="h-5 w-auto" />
                </button>
              )}
              {checkout.gpay_checkout_url && (
                <button
                  onClick={() => window.location.href = checkout.gpay_checkout_url!}
                  className="flex items-center justify-center gap-2 h-12 px-7 bg-white hover:bg-[#fafafa] active:scale-[0.98] rounded-xl font-medium transition-all border border-[#e3e3e3] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                >
                  <img src={gpayLogoImg} alt="Google Pay" className="h-5 w-auto" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-4 mt-7 max-w-md mx-auto">
              <div className="flex-1 h-px bg-[#e3e3e3]" />
              <span className="text-[11px] font-semibold text-[#999] uppercase tracking-[0.15em]">Or pay with card</span>
              <div className="flex-1 h-px bg-[#e3e3e3]" />
            </div>
          </div>
        )}

        <div className="flex flex-col-reverse lg:flex-row gap-6 lg:gap-10">
          {/* LEFT SIDE - Checkout Form */}
          <div className="flex-1 lg:max-w-[62%] space-y-5 sm:space-y-6">

            {/* Contact */}
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] mb-5 tracking-tight">Contact</h2>
              <Input
                placeholder="Email or mobile phone number"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500 focus:ring-blue-500"
              />
            </div>

            {/* Delivery */}
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] mb-5 tracking-tight">Delivery</h2>
              <div className="space-y-4">
                {/* Region dropdown */}
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium text-[#555]">City Region</Label>
                  <div className="relative">
                    <select
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      className="w-full h-14 text-base rounded-xl border border-[#dcdcdc] bg-white px-4 pr-11 appearance-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                    >
                      {CLUBS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[#999] pointer-events-none" />
                  </div>
                </div>

                {/* Name row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Input
                      placeholder="First name (optional)"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <Input
                      placeholder="Last name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                    />
                  </div>
                </div>

                <Input
                  placeholder="Address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                />

                <Input
                  placeholder="Apartment, suite, etc. (optional)"
                  value={apartment}
                  onChange={(e) => setApartment(e.target.value)}
                  className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    placeholder="City"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                  />
                  <Input
                    placeholder="Postal code (optional)"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                  />
                </div>

                <label className="flex items-center gap-3 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={saveInfo}
                    onChange={(e) => setSaveInfo(e.target.checked)}
                    className="w-5 h-5 rounded-md border-[#dcdcdc] text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-sm font-medium text-[#555]">Save this information for next time</span>
                </label>
              </div>
            </div>

            {/* Shipping Method */}
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] mb-5 tracking-tight">Shipping method</h2>
              <div className="border-2 border-blue-500 rounded-xl p-5 flex items-center justify-between bg-blue-50/40">
                <span className="text-base font-medium text-[#1a1a1a]">Standard</span>
                <span className="text-base font-semibold text-[#1a1a1a]">FREE</span>
              </div>
            </div>

            {/* Payment */}
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] mb-1 tracking-tight">Payment</h2>
              <p className="text-sm text-[#888] mb-5">All transactions are secure and encrypted.</p>

              {/* Payment method selector */}
              <div className="border-2 border-blue-500 rounded-2xl overflow-hidden mb-2">
                <div className="p-4 sm:p-5 flex items-center justify-between bg-blue-50/40 gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-5 rounded-full border-2 border-blue-500 flex items-center justify-center">
                      <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                    </div>
                    <span className="text-sm sm:text-base font-semibold text-[#1a1a1a]">PhonixPay Native Cards</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-10 h-6 rounded-md border border-[#e0e0e0] bg-white flex items-center justify-center p-0.5">
                      <VisaLogo />
                    </div>
                    <div className="w-10 h-6 rounded-md border border-[#e0e0e0] bg-white flex items-center justify-center p-0.5">
                      <MastercardLogo />
                    </div>
                    <MoreCardsPopover />
                  </div>
                </div>

                {/* Card form inside the box */}
                <div className="border-t border-[#e3e3e3] p-4 sm:p-5 space-y-4 bg-[#fafafa]">
                  {/* Card Number */}
                  <div className="space-y-1.5">
                    <div className="relative">
                      <Input
                        placeholder="Card number"
                        value={cardNumber}
                        onChange={(e) => handleCardNumberChange(e.target.value)}
                        className={`h-14 text-base rounded-xl border-[#dcdcdc] pl-12 focus:border-blue-500 ${cardError ? 'border-destructive' : ''}`}
                        maxLength={19}
                      />
                      <Lock className="pointer-events-none absolute z-10 left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#999]" />
                    </div>
                    {cardError && <p className="text-xs text-destructive">{cardError}</p>}
                  </div>

                  {/* Expiry & CVV row */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <div className="flex gap-2">
                        <Input
                          placeholder="MM"
                          value={expiryMonth}
                          onChange={(e) => handleExpiryChange('month', e.target.value)}
                          className={`h-14 text-base rounded-xl border-[#dcdcdc] text-center focus:border-blue-500 ${expiryError ? 'border-destructive' : ''}`}
                          maxLength={2}
                        />
                        <Input
                          placeholder="YY"
                          value={expiryYear}
                          onChange={(e) => handleExpiryChange('year', e.target.value)}
                          className={`h-14 text-base rounded-xl border-[#dcdcdc] text-center focus:border-blue-500 ${expiryError ? 'border-destructive' : ''}`}
                          maxLength={2}
                        />
                      </div>
                      {expiryError && <p className="text-xs text-destructive">{expiryError}</p>}
                    </div>
                    <div className="space-y-1.5">
                      <Input
                        placeholder="Security code"
                        value={cvv}
                        onChange={(e) => handleCvvChange(e.target.value)}
                        className={`h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500 ${cvvError ? 'border-destructive' : ''}`}
                        maxLength={4}
                        type="password"
                      />
                      {cvvError && <p className="text-xs text-destructive">{cvvError}</p>}
                    </div>
                  </div>

                  {/* Cardholder Name */}
                  <div className="space-y-1.5">
                    <Input
                      placeholder="Name on card"
                      value={cardholderName}
                      onChange={(e) => { setCardholderName(e.target.value); setNameError(''); }}
                      className={`h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500 ${nameError ? 'border-destructive' : ''}`}
                    />
                    {nameError && <p className="text-xs text-destructive">{nameError}</p>}
                  </div>
                </div>
              </div>
            </div>

            {/* Billing Address */}
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] mb-5 tracking-tight">Billing address</h2>
              <div className="space-y-3">
                <label className={`flex items-center gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${billingAddressSame ? 'border-blue-500 bg-blue-50/40' : 'border-[#e3e3e3] hover:border-[#d0d0d0]'}`}>
                  <input
                    type="radio"
                    name="billing"
                    checked={billingAddressSame}
                    onChange={() => setBillingAddressSame(true)}
                    className="w-5 h-5 text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-base font-medium text-[#1a1a1a]">Same as shipping address</span>
                </label>
                <label className={`flex items-center gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${!billingAddressSame ? 'border-blue-500 bg-blue-50/40' : 'border-[#e3e3e3] hover:border-[#d0d0d0]'}`}>
                  <input
                    type="radio"
                    name="billing"
                    checked={!billingAddressSame}
                    onChange={() => setBillingAddressSame(false)}
                    className="w-5 h-5 text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-base font-medium text-[#1a1a1a]">Use a different billing address</span>
                </label>
              </div>
            </div>

            {/* Promotion Code - Only for Event Tickets */}
            {checkout?.category === 'Event Tickets' && (
              <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
                <div className="flex items-center gap-2.5 mb-5">
                  <Gift className="w-6 h-6 text-purple-500" />
                  <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] tracking-tight">Redeem Promotion Code</h2>
                </div>
                {promoApplied ? (
                  <div className="flex items-center gap-3 p-5 rounded-xl bg-green-50 border border-green-200">
                    <Check className="w-6 h-6 text-green-600 flex-shrink-0" />
                    <div>
                      <p className="text-base font-semibold text-green-800">Promotion Applied!</p>
                      <p className="text-sm text-green-600">+${(promoBonus / 1_000_000).toFixed(0)}M balance bonus added</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        placeholder="Enter promotion code (e.g., A7XQ-9L2M)"
                        value={promoCode}
                        onChange={(e) => { setPromoCode(e.target.value.toUpperCase()); setPromoError(''); }}
                        className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-purple-500 flex-1 uppercase tracking-wider font-mono"
                        maxLength={9}
                      />
                      <button
                        onClick={handleRedeemPromo}
                        disabled={promoProcessing || !promoCode.trim()}
                        className="h-14 px-7 rounded-xl bg-purple-500 text-white font-semibold text-base hover:bg-purple-600 active:scale-[0.98] transition-all disabled:opacity-50"
                      >
                        {promoProcessing ? 'Verifying...' : 'Redeem'}
                      </button>
                    </div>
                    {promoError && (
                      <p className="text-sm text-red-500 flex items-center gap-1.5">
                        <AlertCircle className="w-4 h-4" /> {promoError}
                      </p>
                    )}
                    <p className="text-xs text-[#999]">Enter a valid promotion code to receive a balance bonus of $10M–$15M</p>
                  </div>
                )}
              </div>
            )}

            {/* Pay Button */}
            <button
              onClick={handlePayment}
              disabled={processing}
              className="w-full h-16 rounded-2xl text-lg font-bold tracking-tight transition-all shadow-[0_4px_14px_rgba(0,0,0,0.1)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.14)] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100"
              style={{ backgroundColor: btnColor, color: btnTextColor }}
            >
              {processing ? (
                <span className="flex items-center justify-center gap-3">
                  <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                  Processing...
                </span>
              ) : (
                buttonText
              )}
            </button>

            {/* Trust line */}
            <div className="flex items-center justify-center gap-2 text-xs text-[#888] pt-1">
              <Lock className="w-3.5 h-3.5" />
              <span>Secured payment · 256-bit SSL encryption</span>
            </div>

            {/* Custom HTML */}
            {checkout?.custom_html && (
              <div className="mt-4" dangerouslySetInnerHTML={{ __html: checkout.custom_html }} />
            )}
          </div>

          {/* RIGHT SIDE - Order Summary */}
          <div className="lg:w-[38%]">
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)] lg:sticky lg:top-28">
              <h3 className="text-xs font-semibold text-[#888] uppercase tracking-[0.15em] mb-5">Order Summary</h3>
              {/* Product */}
              <div className="flex items-start gap-4 pb-5 border-b border-[#ececec]">
                {checkout?.product_image_url ? (
                  <img
                    src={checkout.product_image_url}
                    alt={checkout?.product_name}
                    className="w-20 h-20 rounded-xl object-cover border border-[#ececec]"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-xl bg-[#f4f4f4] flex items-center justify-center border border-[#ececec]">
                    <ShoppingBag className="w-8 h-8 text-[#999]" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-base text-[#1a1a1a] leading-snug">{checkout?.product_name}</p>
                  <p className="text-xs text-[#999] mt-1">
                    {checkout?.category === 'Subscriptions' && billingInterval
                      ? `Subscription · billed every ${billingInterval}`
                      : checkout?.category || 'Digital Products'}
                  </p>
                </div>
                <p className="font-bold text-base text-[#1a1a1a] whitespace-nowrap">
                  {formatPrice(price, currency)}
                </p>
              </div>

              {/* Pricing summary */}
              <div className="py-5 space-y-3 border-b border-[#ececec]">
                <div className="flex justify-between text-base">
                  <span className="text-[#555]">Subtotal</span>
                  <span className="text-[#1a1a1a] font-medium">{formatPrice(price, currency)}</span>
                </div>
                {billingInterval ? (
                  <div className="flex justify-between text-base">
                    <span className="text-[#555]">Billing cycle</span>
                    <span className="text-[#1a1a1a] font-medium">Every {billingInterval}</span>
                  </div>
                ) : (
                  <div className="flex justify-between text-base">
                    <span className="text-[#555]">Shipping</span>
                    <span className="text-[#1a1a1a] font-medium">FREE</span>
                  </div>
                )}
              </div>

              {/* Total */}
              <div className="pt-5">
                <div className="flex justify-between items-baseline gap-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-lg font-semibold text-[#1a1a1a]">Total</span>
                    <span className="text-xs font-medium text-[#999] uppercase">{currency}</span>
                  </div>
                  <span className="text-2xl sm:text-3xl font-bold text-[#1a1a1a] tracking-tight">
                    {formatPrice(price, currency)}{billingInterval ? <span className="text-base font-medium text-[#888]"> / {billingInterval}</span> : null}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CheckoutPay;
