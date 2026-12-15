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

  const fmtCrs = (n: number) =>
    `₡${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
        <div className="text-center space-y-4 max-w-md rounded-3xl border border-border bg-card p-10 shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-destructive/10 flex items-center justify-center mx-auto">
            <AlertCircle className="w-8 h-8 text-destructive" />
          </div>
          <h1 className="text-xl font-bold text-foreground">{error}</h1>
          <p className="text-muted-foreground text-sm">If you believe this is an error, please contact the merchant.</p>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-background">
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 sm:p-10 text-center space-y-6 shadow-sm animate-fade-in-up">
          <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
            <Check className="w-10 h-10 text-primary" strokeWidth={2.5} />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Payment successful</h1>
            <p className="text-muted-foreground text-sm">Paid to {payment?.checkout.store_name}</p>
          </div>
          <p className="text-4xl font-bold tracking-tight text-foreground tabular-nums">
            {fmtCrs(payment?.amount || 0)} <span className="text-base font-medium text-muted-foreground">CRS</span>
          </p>
          <div className="rounded-2xl bg-muted/60 p-4 text-left text-sm space-y-2">
            <div className="flex justify-between gap-3"><span className="text-muted-foreground">Item</span><span className="font-medium text-foreground text-right">{payment?.checkout.product_name}</span></div>
            <div className="flex justify-between gap-3"><span className="text-muted-foreground">Reference</span><span className="font-mono text-xs text-foreground break-all text-right">{payment?.payment_reference}</span></div>
          </div>
          {payment?.checkout.redirect_url && (
            <p className="text-sm text-muted-foreground">Taking you back to the store…</p>
          )}
        </div>
      </div>
    );
  }

  if (!payment) return null;

  const timeRemaining = getTimeRemaining();
  const digits = cardNumber.replace(/\s/g, '');
  const brand = getCardType(digits);
  const brandLabel = brand === 'unknown' ? 'PhonixPay' : brand.charAt(0).toUpperCase() + brand.slice(1);
  const previewNumber = (digits + '•'.repeat(Math.max(0, 16 - digits.length))).replace(/(.{4})/g, '$1 ').trim();

  const inputCls = 'h-14 text-base rounded-xl bg-muted/40 border-border focus-visible:bg-background transition-colors';
  const payButtonStyle = { backgroundColor: payment.checkout.button_color, color: payment.checkout.button_text_color };

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="bg-background/80 backdrop-blur-xl border-b border-border sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img src={phonixLogo} alt="PhonixPay" className="h-8 w-auto object-contain" />
            <span className="h-5 w-px bg-border hidden sm:block" />
            <span className="text-sm font-medium text-muted-foreground truncate hidden sm:block">{payment.checkout.store_name}</span>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground">
            <Lock className="w-3.5 h-3.5" /> Secure checkout
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-8 lg:gap-12">
          {/* Order summary */}
          <aside className="lg:order-2">
            <div className="lg:sticky lg:top-24 space-y-4">
              <div className="rounded-3xl border border-border bg-card shadow-sm overflow-hidden">
                <div className="p-6 sm:p-7 space-y-6">
                  <div className="flex items-center gap-3">
                    {payment.checkout.store_logo_url ? (
                      <img src={payment.checkout.store_logo_url} alt={payment.checkout.store_name} className="w-11 h-11 rounded-xl object-cover" />
                    ) : (
                      <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center">
                        <span className="text-primary font-bold">{payment.checkout.store_name[0]}</span>
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Pay</p>
                      <h2 className="font-semibold text-foreground truncate">{payment.checkout.store_name}</h2>
                    </div>
                  </div>

                  <div>
                    <p className="text-4xl sm:text-5xl font-bold tracking-tight text-foreground tabular-nums break-all">
                      {fmtCrs(payment.amount)}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">CRS · PhonixPay global currency</p>
                  </div>

                  <div className="flex items-center gap-4 rounded-2xl bg-muted/50 p-3">
                    {payment.checkout.product_image_url ? (
                      <img src={payment.checkout.product_image_url} alt={payment.checkout.product_name} className="w-16 h-16 rounded-xl object-cover bg-background" />
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-background flex items-center justify-center">
                        <CreditCard className="w-6 h-6 text-muted-foreground" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-foreground leading-snug truncate">{payment.checkout.product_name}</p>
                      <p className="text-xs text-muted-foreground mt-1 font-mono truncate">{payment.payment_reference}</p>
                    </div>
                    <p className="font-semibold text-foreground tabular-nums whitespace-nowrap">{fmtCrs(payment.amount)}</p>
                  </div>
                </div>

                <div className="border-t border-border bg-muted/30 px-6 sm:px-7 py-5 space-y-3 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="text-foreground tabular-nums">{fmtCrs(payment.amount)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Fees</span><span className="text-foreground">Included</span></div>
                  <div className="flex justify-between items-baseline pt-3 border-t border-border">
                    <span className="font-semibold text-foreground">Total due</span>
                    <span className="text-xl font-bold text-foreground tabular-nums">{fmtCrs(payment.amount)} <span className="text-xs font-medium text-muted-foreground">CRS</span></span>
                  </div>
                </div>
              </div>

              {timeRemaining && (
                <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Clock className="w-4 h-4" />
                  <span>Session expires in <strong className="text-foreground font-semibold tabular-nums">{timeRemaining}</strong></span>
                </div>
              )}
            </div>
          </aside>

          {/* Payment form */}
          <section className="lg:order-1 space-y-6">
            <div className="space-y-1.5">
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-foreground">Checkout</h1>
              <p className="text-muted-foreground">Pay with a PhonixPay card or straight from your PhonixPay balance.</p>
            </div>

            {/* Segmented method control */}
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
              {(['card', 'phonixpay'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => { setPayMethod(m); setPayError(''); }}
                  className={`h-12 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all ${
                    payMethod === m ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {m === 'card' ? <CreditCard className="w-4 h-4" /> : <img src={phonixLogo} alt="" className="h-4 w-auto object-contain" />}
                  {m === 'card' ? 'Card' : 'PhonixPay balance'}
                </button>
              ))}
            </div>

            {payError && (
              <div className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span className="font-medium">{payError}</span>
              </div>
            )}

            <div className="rounded-3xl border border-border bg-card shadow-sm p-5 sm:p-8 space-y-6">
              {payMethod === 'card' ? (
                <>
                  {/* Live card preview */}
                  <div className="relative mx-auto w-full max-w-sm aspect-[1.586] rounded-2xl gradient-primary p-5 sm:p-6 flex flex-col justify-between text-primary-foreground shadow-lg overflow-hidden">
                    <div className="flex items-start justify-between">
                      <img src={phonixLogo} alt="" className="h-6 w-auto object-contain" />
                      <span className="text-xs font-semibold uppercase tracking-widest opacity-90">{brandLabel}</span>
                    </div>
                    <p className="font-mono text-lg sm:text-xl tracking-[0.12em] tabular-nums">{previewNumber}</p>
                    <div className="flex items-end justify-between text-xs">
                      <div className="min-w-0">
                        <p className="opacity-70 uppercase tracking-wider text-[10px]">Cardholder</p>
                        <p className="font-semibold uppercase truncate">{cardholderName || 'Your name'}</p>
                      </div>
                      <div className="text-right">
                        <p className="opacity-70 uppercase tracking-wider text-[10px]">Expires</p>
                        <p className="font-semibold tabular-nums">{(expiryMonth || 'MM')}/{(expiryYear || 'YY')}</p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-foreground">Cardholder name</Label>
                      <Input value={cardholderName} onChange={(e) => setCardholderName(e.target.value)} placeholder="Name on card" autoComplete="cc-name" className={inputCls} />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-foreground">Card number</Label>
                      <div className="relative">
                        <Input
                          value={cardNumber}
                          onChange={(e) => setCardNumber(formatCardNumberInput(e.target.value))}
                          placeholder="1234 5678 9012 3456"
                          inputMode="numeric"
                          autoComplete="cc-number"
                          maxLength={19}
                          className={`${inputCls} font-mono tracking-wider pl-12`}
                        />
                        <CreditCard className="pointer-events-none absolute z-10 left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                      </div>
                      {cardError && <p className="text-xs text-destructive">{cardError}</p>}
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-foreground">Month</Label>
                        <Input value={expiryMonth} onChange={(e) => setExpiryMonth(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="MM" inputMode="numeric" autoComplete="cc-exp-month" maxLength={2} className={`${inputCls} text-center`} />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-foreground">Year</Label>
                        <Input value={expiryYear} onChange={(e) => setExpiryYear(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="YY" inputMode="numeric" autoComplete="cc-exp-year" maxLength={2} className={`${inputCls} text-center`} />
                      </div>
                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-foreground">CVV</Label>
                        <Input type="password" value={cvv} onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="•••" inputMode="numeric" autoComplete="cc-csc" maxLength={4} className={`${inputCls} text-center`} />
                      </div>
                    </div>
                    {expiryError && <p className="text-xs text-destructive">{expiryError}</p>}
                    {cvvError && <p className="text-xs text-destructive">{cvvError}</p>}
                    <p className="text-xs text-muted-foreground">Only PhonixPay cards with enough funds are accepted. The amount is taken from the card in its owner's city currency.</p>
                  </div>

                  <HapticButton onClick={handleCardPay} disabled={processing} className="w-full h-14 text-base font-semibold rounded-2xl shadow-md transition-all active:scale-[0.99]" style={payButtonStyle}>
                    {processing ? <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" /> : <><Lock className="w-4 h-4 mr-2" />Pay {fmtCrs(payment.amount)} CRS</>}
                  </HapticButton>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <h3 className="font-semibold text-foreground text-lg">Sign in to PhonixPay</h3>
                    <p className="text-sm text-muted-foreground">The amount is paid from your account balance, converted from CRS to your city currency.</p>
                  </div>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-foreground">Username</Label>
                      <Input value={phonixUsername} onChange={(e) => setPhonixUsername(e.target.value)} placeholder="Your PhonixPay username" autoComplete="username" className={inputCls} />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-foreground">Password</Label>
                      <Input type="password" value={phonixPassword} onChange={(e) => setPhonixPassword(e.target.value)} placeholder="Your password" autoComplete="current-password" className={inputCls} />
                    </div>
                  </div>
                  <HapticButton onClick={handlePhonixPay} disabled={processing || !phonixUsername.trim() || !phonixPassword.trim()} className="w-full h-14 text-base font-semibold rounded-2xl shadow-md transition-all active:scale-[0.99]" style={payButtonStyle}>
                    {processing ? <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" /> : `Pay ${fmtCrs(payment.amount)} CRS`}
                  </HapticButton>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><Shield className="w-3.5 h-3.5" /> Encrypted payment</span>
              <span className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> Verified by PhonixPay</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

export default ApiPayment;
