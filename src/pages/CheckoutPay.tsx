import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { Check, CreditCard, Lock, AlertCircle, ShoppingBag, Building2, Wallet, ChevronDown } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { validateCardNumber, validateExpiry, validateCVV, getCardType, formatCardNumberInput } from '@/lib/cardValidation';
import { type PaymentMethodConfig } from '@/lib/database';
import gpayLogoImg from '@/assets/gpay-logo.png';

const CLUBS = [
  'CC City', 'CV City', 'BCC City', 'QI City', 'IQ City', 'ADB City', 'Huz City',
];

interface Checkout {
  id: string;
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
}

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
        +5
      </div>
      {open && (
        <div className="absolute right-0 top-8 z-50 bg-white border border-[#e0e0e0] rounded-lg shadow-lg py-2 px-3 min-w-[140px] animate-in fade-in-0 zoom-in-95">
          {['Discover', 'Diners Club', 'Elo', 'JCB', 'UnionPay'].map((name) => (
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
      payment_methods: (data.payment_methods || {}) as PaymentMethodConfig,
      store_name: (data as any).store_name || 'Store',
      store_logo_url: (data as any).store_logo_url || null,
      bg_color: (data as any).bg_color || '#f5f5f5',
      button_color: (data as any).button_color || '#22c55e',
      button_text_color: (data as any).button_text_color || '#ffffff',
      redirect_url: (data as any).redirect_url || null,
      stripe_checkout_url: (data as any).stripe_checkout_url || null,
      gpay_checkout_url: (data as any).gpay_checkout_url || null,
    } as Checkout);
    setLoading(false);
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

    await supabase.from('checkout_payments').insert({
      checkout_id: checkout.id,
      card_last_four: cleanedCard.slice(-4) || '0000',
      card_type: cardType,
      amount: checkout.price,
      payer_name: cardholderName.trim() || 'Customer',
      status: 'completed',
    });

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

    // Redirect if URL is set
    if (checkout.redirect_url) {
      setTimeout(() => {
        window.location.href = checkout.redirect_url!;
      }, 3000);
    }
  };

  const formatPrice = (price: number, currency: string) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(price);
  };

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
            Your payment of {checkout && formatPrice(checkout.price, checkout.currency)} has been processed.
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

  const price = checkout ? checkout.price : 0;
  const currency = checkout ? checkout.currency : 'USD';

  const bgColor = checkout?.bg_color || '#f5f5f5';
  const btnColor = checkout?.button_color || '#22c55e';
  const btnTextColor = checkout?.button_text_color || '#ffffff';

  return (
    <div className="min-h-screen" style={{ backgroundColor: bgColor }}>
      {/* Header */}
      <div className="bg-white border-b border-[#e5e5e5] px-4 py-4">
        <div className="max-w-6xl mx-auto">
          {checkout?.store_logo_url ? (
            <img src={checkout.store_logo_url} alt={checkout?.store_name || 'Store'} className="h-10 object-contain" />
          ) : (
            <h1 className="text-lg font-semibold text-[#333]">{checkout?.store_name || 'Store'}</h1>
          )}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-8">
        {/* Express Checkout */}
        {(checkout?.stripe_checkout_url || checkout?.gpay_checkout_url) && (
          <div className="mb-8">
            <p className="text-center text-xs font-medium text-[#888] uppercase tracking-wider mb-3">Express Checkout</p>
            <div className="flex items-center justify-center gap-3">
              {checkout.stripe_checkout_url && (
                <button
                  onClick={() => window.location.href = checkout.stripe_checkout_url!}
                  className="flex items-center justify-center gap-2 h-11 px-6 bg-white hover:bg-[#f8f8f8] rounded-md font-medium transition-colors border border-[#dadce0] shadow-sm"
                >
                  <svg viewBox="0 0 60 25" className="h-[18px] w-auto">
                    <path d="M5 10.14c0-.67.55-1.04 1.46-1.04.88 0 1.98.27 2.86.74V7.08a8.59 8.59 0 00-2.86-.5c-2.33 0-3.88 1.22-3.88 3.26 0 3.17 4.37 2.67 4.37 4.04 0 .8-.69 1.05-1.66 1.05-1.44 0-2.47-.6-3.16-1.1v2.83a8.04 8.04 0 003.16.68c2.39 0 4.03-1.18 4.03-3.25-.02-3.43-4.32-2.82-4.32-4.1zM15 6.38h2.61v1.92h-2.6v3.8c0 1.57.74 2.1 2.03 2.1.57 0 .99-.09 1.33-.2v2.53c-.46.17-1.05.3-1.84.3-2.44 0-4.14-1.18-4.14-4.63v-3.9H10.7V6.38h1.7l.6-2.36h2v2.36zM23.53 6.09l-.14 2.44c-.32-.1-.68-.16-1.1-.16-1.46 0-2.33.85-2.33 2.58v5.3h-2.67V6.38h2.56v1.42c.65-1.32 1.68-1.63 2.47-1.63.4 0 .74.04 1.21.08zM24.24 6.38h2.67v9.88h-2.67V6.38zm0-3.36h2.67v2.2h-2.67V3.02zM33.54 6.09c-1.44 0-2.37.67-2.97 1.14l-.13-1.04h-2.4v13.57h2.66l.01-3.3c.62.45 1.52.88 2.83.88 2.87 0 4.55-2.31 4.55-5.67-.01-3.57-1.73-5.58-4.55-5.58zm-.68 8.76c-.94 0-1.5-.34-1.89-.76V9.16c.4-.47.97-.84 1.89-.84 1.45 0 2.44 1.26 2.44 3.26 0 2.04-1 3.27-2.44 3.27zM47 11.2c0-3.28-1.55-5.11-4.27-5.11-2.73 0-4.56 1.83-4.56 5.11 0 3.38 1.92 5.04 4.67 5.04 1.34 0 2.36-.3 3.12-.73v-2.1c-.77.4-1.64.66-2.75.66-1.1 0-2.04-.38-2.17-1.72h5.93c.01-.15.03-.76.03-1.15zm-5.99-.94c0-1.28.78-1.81 1.5-1.81.7 0 1.43.53 1.43 1.81h-2.93z" fill="#635bff"/>
                  </svg>
                </button>
              )}
              {checkout.gpay_checkout_url && (
                <button
                  onClick={() => window.location.href = checkout.gpay_checkout_url!}
                  className="flex items-center justify-center gap-2 h-11 px-6 bg-white hover:bg-[#f8f8f8] rounded-md font-medium transition-colors border border-[#dadce0] shadow-sm"
                >
                  <img src={gpayLogoImg} alt="Google Pay" className="h-5 w-auto" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-3 mt-5">
              <div className="flex-1 h-px bg-[#e0e0e0]" />
              <span className="text-xs text-[#999] uppercase">Or pay with card</span>
              <div className="flex-1 h-px bg-[#e0e0e0]" />
            </div>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-8">
          {/* LEFT SIDE - Checkout Form */}
          <div className="flex-1 lg:max-w-[65%] space-y-6">

            {/* Contact */}
            <div className="bg-white rounded-lg border border-[#e0e0e0] p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-[#333] mb-4">Contact</h2>
              <Input
                placeholder="Email or mobile phone number"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500 focus:ring-blue-500"
              />
            </div>

            {/* Delivery */}
            <div className="bg-white rounded-lg border border-[#e0e0e0] p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-[#333] mb-4">Delivery</h2>
              <div className="space-y-4">
                {/* Region dropdown */}
                <div className="space-y-1">
                  <Label className="text-sm text-[#555]">City Region</Label>
                  <div className="relative">
                    <select
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      className="w-full h-12 rounded-lg border border-[#d0d0d0] bg-white px-3 pr-10 text-sm appearance-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                    >
                      {CLUBS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#999] pointer-events-none" />
                  </div>
                </div>

                {/* Name row */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Input
                      placeholder="First name (optional)"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <Input
                      placeholder="Last name"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500"
                    />
                  </div>
                </div>

                <Input
                  placeholder="Address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500"
                />

                <Input
                  placeholder="Apartment, suite, etc. (optional)"
                  value={apartment}
                  onChange={(e) => setApartment(e.target.value)}
                  className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500"
                />

                <div className="grid grid-cols-2 gap-3">
                  <Input
                    placeholder="City"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500"
                  />
                  <Input
                    placeholder="Postal code (optional)"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500"
                  />
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveInfo}
                    onChange={(e) => setSaveInfo(e.target.checked)}
                    className="w-4 h-4 rounded border-[#d0d0d0] text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-sm text-[#555]">Save this information for next time</span>
                </label>
              </div>
            </div>

            {/* Shipping Method */}
            <div className="bg-white rounded-lg border border-[#e0e0e0] p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-[#333] mb-4">Shipping method</h2>
              <div className="border-2 border-blue-500 rounded-lg p-4 flex items-center justify-between bg-blue-50/30">
                <span className="text-sm font-medium text-[#333]">Standard</span>
                <span className="text-sm font-semibold text-[#333]">FREE</span>
              </div>
            </div>

            {/* Payment */}
            <div className="bg-white rounded-lg border border-[#e0e0e0] p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-[#333] mb-1">Payment</h2>
              <p className="text-xs text-[#999] mb-4">All transactions are secure and encrypted.</p>

              {/* Payment method selector */}
              <div className="border-2 border-blue-500 rounded-lg overflow-hidden mb-4">
                <div className="p-4 flex items-center justify-between bg-blue-50/30">
                  <div className="flex items-center gap-2">
                    <div className="w-4 h-4 rounded-full border-2 border-blue-500 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-full bg-blue-500" />
                    </div>
                    <span className="text-sm font-medium text-[#333]">PhonixPay Native Cards</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-10 h-6 rounded border border-[#e0e0e0] bg-white flex items-center justify-center p-0.5">
                      <VisaLogo />
                    </div>
                    <div className="w-10 h-6 rounded border border-[#e0e0e0] bg-white flex items-center justify-center p-0.5">
                      <MastercardLogo />
                    </div>
                    <div className="w-10 h-6 rounded border border-[#e0e0e0] bg-white flex items-center justify-center p-0.5">
                      <AmexLogo />
                    </div>
                    <MoreCardsPopover />
                  </div>
                </div>

                {/* Card form inside the box */}
                <div className="border-t border-[#e0e0e0] p-4 space-y-4 bg-[#fafafa]">
                  {/* Card Number */}
                  <div className="space-y-1">
                    <div className="relative">
                      <Input
                        placeholder="Card number"
                        value={cardNumber}
                        onChange={(e) => handleCardNumberChange(e.target.value)}
                        className={`h-12 rounded-lg border-[#d0d0d0] pl-11 focus:border-blue-500 ${cardError ? 'border-destructive' : ''}`}
                        maxLength={19}
                      />
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#999]" />
                    </div>
                    {cardError && <p className="text-xs text-destructive">{cardError}</p>}
                  </div>

                  {/* Expiry & CVV row */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex gap-2">
                        <Input
                          placeholder="MM"
                          value={expiryMonth}
                          onChange={(e) => handleExpiryChange('month', e.target.value)}
                          className={`h-12 rounded-lg border-[#d0d0d0] text-center focus:border-blue-500 ${expiryError ? 'border-destructive' : ''}`}
                          maxLength={2}
                        />
                        <Input
                          placeholder="YY"
                          value={expiryYear}
                          onChange={(e) => handleExpiryChange('year', e.target.value)}
                          className={`h-12 rounded-lg border-[#d0d0d0] text-center focus:border-blue-500 ${expiryError ? 'border-destructive' : ''}`}
                          maxLength={2}
                        />
                      </div>
                      {expiryError && <p className="text-xs text-destructive">{expiryError}</p>}
                    </div>
                    <div className="space-y-1">
                      <Input
                        placeholder="Security code"
                        value={cvv}
                        onChange={(e) => handleCvvChange(e.target.value)}
                        className={`h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500 ${cvvError ? 'border-destructive' : ''}`}
                        maxLength={4}
                        type="password"
                      />
                      {cvvError && <p className="text-xs text-destructive">{cvvError}</p>}
                    </div>
                  </div>

                  {/* Cardholder Name */}
                  <div className="space-y-1">
                    <Input
                      placeholder="Name on card"
                      value={cardholderName}
                      onChange={(e) => { setCardholderName(e.target.value); setNameError(''); }}
                      className={`h-12 rounded-lg border-[#d0d0d0] focus:border-blue-500 ${nameError ? 'border-destructive' : ''}`}
                    />
                    {nameError && <p className="text-xs text-destructive">{nameError}</p>}
                  </div>
                </div>
              </div>
            </div>

            {/* Billing Address */}
            <div className="bg-white rounded-lg border border-[#e0e0e0] p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-[#333] mb-4">Billing address</h2>
              <div className="space-y-3">
                <label className="flex items-center gap-3 p-3 rounded-lg border-2 cursor-pointer transition-colors border-blue-500 bg-blue-50/30">
                  <input
                    type="radio"
                    name="billing"
                    checked={billingAddressSame}
                    onChange={() => setBillingAddressSame(true)}
                    className="w-4 h-4 text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-sm font-medium text-[#333]">Same as shipping address</span>
                </label>
                <label className={`flex items-center gap-3 p-3 rounded-lg border-2 cursor-pointer transition-colors ${!billingAddressSame ? 'border-blue-500 bg-blue-50/30' : 'border-[#e0e0e0]'}`}>
                  <input
                    type="radio"
                    name="billing"
                    checked={!billingAddressSame}
                    onChange={() => setBillingAddressSame(false)}
                    className="w-4 h-4 text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-sm font-medium text-[#333]">Use a different billing address</span>
                </label>
              </div>
            </div>

            {/* Pay Button */}
            <button
              onClick={handlePayment}
              disabled={processing}
              className="w-full h-14 rounded-lg text-lg font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ backgroundColor: btnColor, color: btnTextColor }}
            >
              {processing ? (
                <span className="flex items-center justify-center gap-2">
                  <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
                  Processing...
                </span>
              ) : (
                'Pay now'
              )}
            </button>
          </div>

          {/* RIGHT SIDE - Order Summary */}
          <div className="lg:w-[35%]">
            <div className="bg-white rounded-lg border border-[#e0e0e0] p-6 shadow-sm sticky top-8">
              {/* Product */}
              <div className="flex items-start gap-4 pb-4 border-b border-[#e5e5e5]">
                {checkout?.product_image_url ? (
                  <img
                    src={checkout.product_image_url}
                    alt={checkout?.product_name}
                    className="w-16 h-16 rounded-lg object-cover border border-[#e0e0e0]"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-lg bg-[#f0f0f0] flex items-center justify-center border border-[#e0e0e0]">
                    <ShoppingBag className="w-7 h-7 text-[#999]" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-[#333] truncate">{checkout?.product_name}</p>
                  <p className="text-xs text-[#999] mt-0.5">Digital product</p>
                </div>
                <p className="font-semibold text-sm text-[#333]">
                  {formatPrice(price, currency)}
                </p>
              </div>

              {/* Pricing summary */}
              <div className="py-4 space-y-3 border-b border-[#e5e5e5]">
                <div className="flex justify-between text-sm">
                  <span className="text-[#555]">Subtotal</span>
                  <span className="text-[#333]">{formatPrice(price, currency)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-[#555]">Shipping</span>
                  <span className="text-[#333]">FREE</span>
                </div>
              </div>

              {/* Total */}
              <div className="pt-4">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="text-base font-semibold text-[#333]">Total</span>
                    <span className="text-xs text-[#999] ml-2">{currency}</span>
                  </div>
                  <span className="text-xl font-bold text-[#333]">{formatPrice(price, currency)}</span>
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
