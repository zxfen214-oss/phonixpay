import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, CreditCard, Lock, AlertCircle, Clock, Shield } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { validateCardNumber, validateExpiry, validateCVV, getCardType, formatCardNumberInput } from '@/lib/cardValidation';
import { toast } from 'sonner';
const phonixLogo = 'https://i.ibb.co/svrpv5bp/Untitled52-20260422160712.png';

interface ApiPaymentData {
  id: string;
  payment_reference: string;
  amount: number;
  currency: string;
  status: string;
  expires_at: string | null;
  metadata: any;
  checkout: {
    product_name: string;
    store_name: string;
    product_image_url: string | null;
    store_logo_url: string | null;
    bg_color: string;
    button_color: string;
    button_text_color: string;
    redirect_url: string | null;
    profile_id: string;
  };
}

const buildRedirectUrl = (
  redirectUrl: string | null,
  reference: string,
  method: 'card' | 'phonixpay',
  extras?: { amount?: number; currency?: string; product_name?: string; store_name?: string; payer_name?: string }
) => {
  if (!redirectUrl) return null;

  try {
    const url = new URL(redirectUrl);
    url.searchParams.set('ref', reference);
    url.searchParams.set('status', 'completed');
    url.searchParams.set('method', method);
    if (extras?.amount) url.searchParams.set('amount', String(extras.amount));
    if (extras?.currency) url.searchParams.set('currency', extras.currency);
    if (extras?.product_name) url.searchParams.set('product', extras.product_name);
    if (extras?.store_name) url.searchParams.set('store', extras.store_name);
    if (extras?.payer_name) url.searchParams.set('payer', extras.payer_name);
    return url.toString();
  } catch {
    const params = new URLSearchParams({
      ref: reference,
      status: 'completed',
      method,
    });
    if (extras?.amount) params.set('amount', String(extras.amount));
    if (extras?.currency) params.set('currency', extras.currency);
    if (extras?.product_name) params.set('product', extras.product_name);
    if (extras?.store_name) params.set('store', extras.store_name);
    if (extras?.payer_name) params.set('payer', extras.payer_name);
    const separator = redirectUrl.includes('?') ? '&' : '?';
    return `${redirectUrl}${separator}${params.toString()}`;
  }
};

const ApiPayment = () => {
  const [searchParams] = useSearchParams();
  const ref = searchParams.get('ref');

  const [payment, setPayment] = useState<ApiPaymentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [success, setSuccess] = useState(false);

  // Card fields
  const [cardNumber, setCardNumber] = useState('');
  const [expiryMonth, setExpiryMonth] = useState('');
  const [expiryYear, setExpiryYear] = useState('');
  const [cvv, setCvv] = useState('');
  const [cardholderName, setCardholderName] = useState('');

  // PhonixPay login
  const [payMethod, setPayMethod] = useState<'card' | 'phonixpay'>('card');
  const [phonixUsername, setPhonixUsername] = useState('');
  const [phonixPassword, setPhonixPassword] = useState('');

  // Validation
  const [cardError, setCardError] = useState('');
  const [expiryError, setExpiryError] = useState('');
  const [cvvError, setCvvError] = useState('');
  const [payError, setPayError] = useState('');
  const [, setTick] = useState(0);

  useEffect(() => {
    loadPayment();
  }, [ref]);

  // Re-render every second so the expiry countdown stays live.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const loadPayment = async () => {
    if (!ref) { setError('Invalid payment link - no reference provided'); setLoading(false); return; }

    const { data, error: fetchErr } = await supabase
      .from('api_payments')
      .select('*, checkouts!inner(product_name, store_name, product_image_url, store_logo_url, bg_color, button_color, button_text_color, redirect_url, profile_id)')
      .eq('payment_reference', ref)
      .single();

    if (fetchErr || !data) {
      setError('Payment not found or invalid reference');
      setLoading(false);
      return;
    }

    if (data.status === 'completed') {
      setError('This payment has already been completed');
      setLoading(false);
      return;
    }

    if (data.status === 'expired' || (data.expires_at && new Date(data.expires_at) < new Date())) {
      setError('This payment has expired');
      setLoading(false);
      return;
    }

    setPayment({
      id: data.id,
      payment_reference: data.payment_reference,
      amount: data.amount,
      currency: data.currency,
      status: data.status,
      expires_at: data.expires_at,
      metadata: data.metadata,
      checkout: {
        product_name: (data as any).checkouts.product_name,
        store_name: (data as any).checkouts.store_name,
        product_image_url: (data as any).checkouts.product_image_url,
        store_logo_url: (data as any).checkouts.store_logo_url,
        bg_color: (data as any).checkouts.bg_color,
        button_color: (data as any).checkouts.button_color,
        button_text_color: (data as any).checkouts.button_text_color,
        redirect_url: (data as any).checkouts.redirect_url,
        profile_id: (data as any).checkouts.profile_id,
      },
    });
    setLoading(false);
  };

  const getTimeRemaining = () => {
    if (!payment?.expires_at) return null;
    const diff = new Date(payment.expires_at).getTime() - Date.now();
    if (diff <= 0) return 'Expired';
    const mins = Math.floor(diff / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleCardPay = async () => {
    if (!payment) return;
    setCardError(''); setExpiryError(''); setCvvError('');
    let hasError = false;

    if (!validateCardNumber(cardNumber.replace(/\s/g, ''))) { setCardError('Invalid card number'); hasError = true; }
    if (!validateExpiry(expiryMonth, expiryYear)) { setExpiryError('Invalid expiry'); hasError = true; }
    if (!validateCVV(cvv, getCardType(cardNumber.replace(/\s/g, '')))) { setCvvError('Invalid CVV'); hasError = true; }
    if (!cardholderName.trim()) {
      toast.error('Enter the cardholder name');
      hasError = true;
    }
    if (hasError) return;

    setProcessing(true);
    setPayError('');

    try {
      const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonixpay-api`;
      const response = await fetch(`${baseUrl}/complete-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: payment.payment_reference,
          payment_method: 'card',
          payer_name: cardholderName,
          card_last_four: cardNumber.replace(/\s/g, '').slice(-4),
          card_type: getCardType(cardNumber.replace(/\s/g, '')),
          card_number: cardNumber.replace(/\s/g, ''),
          expiry_month: expiryMonth,
          expiry_year: expiryYear,
          cvv,
        }),
      });

      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'Payment failed');

      setSuccess(true);
      toast.success('Payment completed!');

      // Redirect after delay if configured
      const redirectTarget = buildRedirectUrl(payment.checkout.redirect_url, payment.payment_reference, 'card', {
        amount: payment.amount, currency: payment.currency, product_name: payment.checkout.product_name, store_name: payment.checkout.store_name, payer_name: cardholderName,
      });
      if (redirectTarget) {
        setTimeout(() => {
          window.location.href = redirectTarget;
        }, 3000);
      }
    } catch (err) {
      console.error('Payment error:', err);
      const msg = err instanceof Error ? err.message : 'Payment failed. Please try again.';
      setPayError(msg);
      toast.error(msg);
    }
    setProcessing(false);
  };

  const handlePhonixPay = async () => {
    if (!payment || !phonixUsername.trim() || !phonixPassword.trim()) return;
    setProcessing(true);
    setPayError('');

    try {
      const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonixpay-api`;
      const response = await fetch(`${baseUrl}/complete-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reference: payment.payment_reference,
          payment_method: 'phonixpay',
          phonix_username: phonixUsername.trim(),
          phonix_password: phonixPassword,
        }),
      });

      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'Payment failed');

      setSuccess(true);
      toast.success('Payment completed!');

      const redirectTarget = buildRedirectUrl(payment.checkout.redirect_url, payment.payment_reference, 'phonixpay', {
        amount: payment.amount, currency: payment.currency, product_name: payment.checkout.product_name, store_name: payment.checkout.store_name, payer_name: phonixUsername.trim(),
      });
      if (redirectTarget) {
        setTimeout(() => {
          window.location.href = redirectTarget;
        }, 3000);
      }
    } catch (err) {
      console.error('Payment error:', err);
      const msg = err instanceof Error ? err.message : 'Payment failed';
      setPayError(msg);
      toast.error(msg);
    }
    setProcessing(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="text-center space-y-4 max-w-md">
          <AlertCircle className="w-16 h-16 text-destructive mx-auto" />
          <h1 className="text-xl font-bold text-foreground">{error}</h1>
          <p className="text-muted-foreground text-sm">If you believe this is an error, please contact the merchant.</p>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" style={{ backgroundColor: payment?.checkout.bg_color || '#f5f5f5' }}>
        <div className="text-center space-y-6 max-w-md animate-fade-in">
          <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
            <Check className="w-10 h-10 text-primary" />
          </div>
          <h1 className="text-2xl font-bold text-foreground">Payment Successful!</h1>
          <p className="text-muted-foreground">
            Your payment of <strong>${payment?.amount.toFixed(2)} {payment?.currency}</strong> to <strong>{payment?.checkout.store_name}</strong> has been completed.
          </p>
          <p className="text-sm text-muted-foreground">
            Reference: <code className="bg-muted px-2 py-1 rounded">{payment?.payment_reference}</code>
          </p>
          {payment?.checkout.redirect_url && (
            <p className="text-sm text-muted-foreground">Redirecting you back...</p>
          )}
        </div>
      </div>
    );
  }

  if (!payment) return null;

  const timeRemaining = getTimeRemaining();

  return (
    <div className="min-h-screen" style={{ backgroundColor: payment.checkout.bg_color || '#f5f5f5' }}>
      {/* Top header */}
      <div className="bg-white/80 backdrop-blur-md border-b border-border/60 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img src={phonixLogo} alt="PhonixPay" className="w-9 h-9 rounded-xl object-contain" />
            <span className="text-base font-bold text-foreground tracking-tight">PhonixPay</span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Lock className="w-3.5 h-3.5" />
            Secure Checkout
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 lg:py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-10">
          {/* Order Summary - Right on desktop, top on mobile */}
          <div className="md:order-2 space-y-5">
            <div className="bg-card rounded-2xl p-6 sm:p-7 shadow-[0_2px_14px_rgba(0,0,0,0.05)] border border-border/70 space-y-5 md:sticky md:top-24">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-[0.15em]">Order Summary</h3>

              {/* Store header */}
              <div className="flex items-center gap-3">
                {payment.checkout.store_logo_url ? (
                  <img src={payment.checkout.store_logo_url} alt={payment.checkout.store_name} className="w-12 h-12 rounded-xl object-cover" />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                    <span className="text-primary font-bold text-base">{payment.checkout.store_name[0]}</span>
                  </div>
                )}
                <div>
                  <h2 className="font-bold text-foreground tracking-tight text-lg">{payment.checkout.store_name}</h2>
                  <p className="text-xs text-muted-foreground">Powered by PhonixPay</p>
                </div>
              </div>

              {/* Product */}
              <div className="flex items-start gap-4 py-5 border-t border-border/60">
                {payment.checkout.product_image_url ? (
                  <img src={payment.checkout.product_image_url} alt={payment.checkout.product_name} className="w-20 h-20 rounded-xl object-cover" />
                ) : (
                  <div className="w-20 h-20 rounded-xl bg-muted flex items-center justify-center">
                    <CreditCard className="w-7 h-7 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground text-base leading-snug">{payment.checkout.product_name}</p>
                  <p className="text-xs text-muted-foreground mt-1.5 break-all">Ref: {payment.payment_reference}</p>
                </div>
                <p className="text-lg font-bold text-foreground whitespace-nowrap">${payment.amount.toFixed(2)}</p>
              </div>

              {/* Timer */}
              {timeRemaining && (
                <div className="flex items-center gap-2.5 text-sm text-muted-foreground bg-muted/60 rounded-xl px-4 py-3">
                  <Clock className="w-4 h-4" />
                  <span>Expires in <strong className="text-foreground font-semibold">{timeRemaining}</strong></span>
                </div>
              )}

              {/* Total */}
              <div className="flex items-baseline justify-between pt-5 border-t border-border/60">
                <span className="font-semibold text-foreground text-lg">Total</span>
                <span className="text-3xl font-bold text-foreground tracking-tight">
                  ${payment.amount.toFixed(2)} <span className="text-sm font-medium text-muted-foreground">{payment.currency}</span>
                </span>
              </div>
            </div>

            {/* Security badge */}
            <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Shield className="w-4 h-4" />
              <span>Secured by PhonixPay • 256-bit encryption</span>
            </div>
          </div>

          {/* Payment Form - Left on desktop, bottom on mobile */}
          <div className="md:order-1 space-y-5 sm:space-y-6">
            {/* Header text */}
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">Complete your payment</h1>
              <p className="text-sm text-muted-foreground">Choose your preferred method below.</p>
            </div>

            {/* Method toggle */}
            <div className="bg-card rounded-2xl p-5 sm:p-6 shadow-[0_2px_14px_rgba(0,0,0,0.05)] border border-border/70 space-y-4">
              <h2 className="font-semibold text-foreground text-base">Payment Method</h2>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setPayMethod('card')}
                  className={`p-4 rounded-2xl border-2 text-sm font-semibold transition-all active:scale-[0.98] ${
                    payMethod === 'card'
                      ? 'border-primary bg-primary/5 text-primary shadow-[0_2px_8px_rgba(0,0,0,0.05)]'
                      : 'border-border text-muted-foreground hover:border-primary/40 hover:bg-muted/40'
                  }`}
                >
                  <CreditCard className="w-6 h-6 mx-auto mb-1.5" />
                  Card
                </button>
                <button
                  onClick={() => setPayMethod('phonixpay')}
                  className={`p-4 rounded-2xl border-2 text-sm font-semibold transition-all active:scale-[0.98] ${
                    payMethod === 'phonixpay'
                      ? 'border-primary bg-primary/5 text-primary shadow-[0_2px_8px_rgba(0,0,0,0.05)]'
                      : 'border-border text-muted-foreground hover:border-primary/40 hover:bg-muted/40'
                  }`}
                >
                  <img src={phonixLogo} alt="PhonixPay" className="w-9 h-9 mx-auto mb-1 rounded-lg object-contain" />
                  PhonixPay
                </button>
              </div>
            </div>

            {payMethod === 'card' ? (
              <div className="bg-card rounded-2xl p-5 sm:p-7 shadow-[0_2px_14px_rgba(0,0,0,0.05)] border border-border/70 space-y-5">
                <h3 className="font-bold text-foreground flex items-center gap-2 text-lg tracking-tight">
                  <Lock className="w-5 h-5 text-primary" /> Card Details
                </h3>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium text-foreground">Cardholder Name</Label>
                    <Input
                      value={cardholderName}
                      onChange={(e) => setCardholderName(e.target.value)}
                      placeholder="John Doe"
                      className="h-14 text-base rounded-xl"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium text-foreground">Card Number</Label>
                    <div className="relative">
                      <Input
                        value={cardNumber}
                        onChange={(e) => setCardNumber(formatCardNumberInput(e.target.value))}
                        placeholder="4242 4242 4242 4242"
                        maxLength={19}
                        className="h-14 text-base rounded-xl font-mono pl-12"
                      />
                      <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                    </div>
                    {cardError && <p className="text-xs text-destructive">{cardError}</p>}
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium text-foreground">Month</Label>
                      <Input
                        value={expiryMonth}
                        onChange={(e) => setExpiryMonth(e.target.value.replace(/\D/g, '').slice(0, 2))}
                        placeholder="MM"
                        maxLength={2}
                        className="h-14 text-base rounded-xl text-center"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium text-foreground">Year</Label>
                      <Input
                        value={expiryYear}
                        onChange={(e) => setExpiryYear(e.target.value.replace(/\D/g, '').slice(0, 2))}
                        placeholder="YY"
                        maxLength={2}
                        className="h-14 text-base rounded-xl text-center"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium text-foreground">CVV</Label>
                      <Input
                        type="password"
                        value={cvv}
                        onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="•••"
                        maxLength={4}
                        className="h-14 text-base rounded-xl text-center"
                      />
                    </div>
                  </div>
                  {expiryError && <p className="text-xs text-destructive">{expiryError}</p>}
                  {cvvError && <p className="text-xs text-destructive">{cvvError}</p>}
                </div>

                <HapticButton
                  onClick={handleCardPay}
                  disabled={processing}
                  className="w-full h-16 text-lg font-bold rounded-2xl tracking-tight shadow-[0_4px_14px_rgba(0,0,0,0.1)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.14)] active:scale-[0.99] transition-all"
                  style={{
                    backgroundColor: payment.checkout.button_color,
                    color: payment.checkout.button_text_color,
                  }}
                >
                  {processing ? (
                    <div className="animate-spin w-6 h-6 border-2 border-current border-t-transparent rounded-full" />
                  ) : (
                    `Pay $${payment.amount.toFixed(2)}`
                  )}
                </HapticButton>
              </div>
            ) : (
              <div className="bg-card rounded-2xl p-5 sm:p-7 shadow-[0_2px_14px_rgba(0,0,0,0.05)] border border-border/70 space-y-5">
                <h3 className="font-bold text-foreground flex items-center gap-2 text-lg tracking-tight">
                  <img src={phonixLogo} alt="" className="w-7 h-7 rounded-lg object-contain" /> Pay with PhonixPay
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">Log in with your PhonixPay account to pay directly from your balance.</p>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium text-foreground">Username</Label>
                    <Input
                      value={phonixUsername}
                      onChange={(e) => setPhonixUsername(e.target.value)}
                      placeholder="Your PhonixPay username"
                      className="h-14 text-base rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium text-foreground">Password</Label>
                    <Input
                      type="password"
                      value={phonixPassword}
                      onChange={(e) => setPhonixPassword(e.target.value)}
                      placeholder="Your password"
                      className="h-14 text-base rounded-xl"
                    />
                  </div>
                </div>

                <HapticButton
                  onClick={handlePhonixPay}
                  disabled={processing || !phonixUsername.trim() || !phonixPassword.trim()}
                  className="w-full h-16 text-lg font-bold rounded-2xl tracking-tight shadow-[0_4px_14px_rgba(0,0,0,0.1)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.14)] active:scale-[0.99] transition-all"
                  style={{
                    backgroundColor: payment.checkout.button_color,
                    color: payment.checkout.button_text_color,
                  }}
                >
                  {processing ? (
                    <div className="animate-spin w-6 h-6 border-2 border-current border-t-transparent rounded-full" />
                  ) : (
                    `Pay $${payment.amount.toFixed(2)} with PhonixPay`
                  )}
                </HapticButton>
              </div>
            )}

            {/* PhonixPay branding */}
            <div className="flex items-center justify-center gap-2 py-2">
              <img src={phonixLogo} alt="PhonixPay" className="w-7 h-7 rounded-lg object-contain" />
              <span className="text-sm text-muted-foreground font-medium">PhonixPay Checkout</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ApiPayment;
