import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, CreditCard, Lock, AlertCircle, Clock, Shield } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { validateCardNumber, validateExpiry, validateCVV, getCardType, formatCardNumberInput } from '@/lib/cardValidation';
import { toast } from 'sonner';
import phonixLogo from '@/assets/phonixpay-logo.png';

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

  useEffect(() => {
    loadPayment();
  }, [ref]);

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
    if (!cardholderName.trim()) { hasError = true; }
    if (hasError) return;

    setProcessing(true);

    try {
      // Add amount to merchant balance
      const { data: merchant } = await supabase
        .from('profiles')
        .select('balance')
        .eq('id', payment.checkout.profile_id)
        .single();

      if (merchant) {
        await supabase
          .from('profiles')
          .update({ balance: merchant.balance + payment.amount })
          .eq('id', payment.checkout.profile_id);
      }

      // Record checkout payment
      await supabase.from('checkout_payments').insert({
        checkout_id: (await supabase.from('api_payments').select('checkout_id').eq('id', payment.id).single()).data?.checkout_id || '',
        amount: payment.amount,
        card_last_four: cardNumber.replace(/\s/g, '').slice(-4),
        card_type: getCardType(cardNumber.replace(/\s/g, '')),
        payer_name: cardholderName,
        status: 'completed',
      });

      // Complete the API payment via edge function (triggers webhook)
      const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonixpay-api`;
      await fetch(`${baseUrl}/complete-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': 'internal' },
        body: JSON.stringify({
          reference: payment.payment_reference,
          payer_name: cardholderName,
        }),
      });

      // Record sale notification
      await supabase.from('sale_notifications').insert({
        profile_id: payment.checkout.profile_id,
        product_name: payment.checkout.product_name,
        amount: payment.amount,
      });

      setSuccess(true);
      toast.success('Payment completed!');

      // Redirect after delay if configured
      if (payment.checkout.redirect_url) {
        setTimeout(() => {
          window.location.href = payment.checkout.redirect_url!;
        }, 3000);
      }
    } catch (err) {
      console.error('Payment error:', err);
      toast.error('Payment failed. Please try again.');
    }
    setProcessing(false);
  };

  const handlePhonixPay = async () => {
    if (!payment || !phonixUsername.trim() || !phonixPassword.trim()) return;
    setProcessing(true);

    try {
      // Authenticate payer
      const { data: payer } = await supabase
        .from('profiles')
        .select('*')
        .eq('username', phonixUsername)
        .eq('password', phonixPassword)
        .single();

      if (!payer) {
        toast.error('Invalid PhonixPay credentials');
        setProcessing(false);
        return;
      }

      if (payer.balance < payment.amount) {
        toast.error('Insufficient balance');
        setProcessing(false);
        return;
      }

      // Deduct from payer
      await supabase
        .from('profiles')
        .update({ balance: payer.balance - payment.amount })
        .eq('id', payer.id);

      // Add to merchant
      const { data: merchant } = await supabase
        .from('profiles')
        .select('balance')
        .eq('id', payment.checkout.profile_id)
        .single();

      if (merchant) {
        await supabase
          .from('profiles')
          .update({ balance: merchant.balance + payment.amount })
          .eq('id', payment.checkout.profile_id);
      }

      // Record transaction for both parties
      const txId = 'PX' + Math.random().toString().slice(2, 10);
      await supabase.from('transactions').insert([
        {
          profile_id: payer.id,
          type: 'sent',
          amount: payment.amount,
          recipient_username: 'Store: ' + payment.checkout.store_name,
          sender_username: payer.username,
          transaction_id: txId,
        },
        {
          profile_id: payment.checkout.profile_id,
          type: 'received',
          amount: payment.amount,
          sender_username: payer.username,
          recipient_username: payment.checkout.store_name,
          transaction_id: txId,
        },
      ]);

      // Complete API payment (triggers webhook)
      const baseUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/phonixpay-api`;
      await fetch(`${baseUrl}/complete-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': 'internal' },
        body: JSON.stringify({
          reference: payment.payment_reference,
          payer_name: payer.username,
          payer_profile_id: payer.id,
        }),
      });

      // Sale notification
      await supabase.from('sale_notifications').insert({
        profile_id: payment.checkout.profile_id,
        product_name: payment.checkout.product_name,
        amount: payment.amount,
      });

      setSuccess(true);
      toast.success('Payment completed!');

      if (payment.checkout.redirect_url) {
        setTimeout(() => {
          window.location.href = payment.checkout.redirect_url!;
        }, 3000);
      }
    } catch (err) {
      console.error('Payment error:', err);
      toast.error('Payment failed');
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
      <div className="max-w-5xl mx-auto p-4 md:p-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Order Summary - Right on desktop, top on mobile */}
          <div className="md:order-2 space-y-6">
            <div className="bg-card rounded-2xl p-6 shadow-sm border border-border space-y-4">
              {/* Store header */}
              <div className="flex items-center gap-3">
                {payment.checkout.store_logo_url ? (
                  <img src={payment.checkout.store_logo_url} alt={payment.checkout.store_name} className="w-10 h-10 rounded-full object-cover" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">{payment.checkout.store_name[0]}</span>
                  </div>
                )}
                <div>
                  <h2 className="font-semibold text-foreground">{payment.checkout.store_name}</h2>
                  <p className="text-xs text-muted-foreground">Powered by PhonixPay</p>
                </div>
              </div>

              {/* Product */}
              <div className="flex items-center gap-4 py-4 border-t border-border">
                {payment.checkout.product_image_url ? (
                  <img src={payment.checkout.product_image_url} alt={payment.checkout.product_name} className="w-16 h-16 rounded-xl object-cover" />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-muted flex items-center justify-center">
                    <CreditCard className="w-6 h-6 text-muted-foreground" />
                  </div>
                )}
                <div className="flex-1">
                  <p className="font-medium text-foreground">{payment.checkout.product_name}</p>
                  <p className="text-sm text-muted-foreground">Ref: {payment.payment_reference}</p>
                </div>
                <p className="text-lg font-bold text-foreground">${payment.amount.toFixed(2)}</p>
              </div>

              {/* Timer */}
              {timeRemaining && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground bg-muted/50 rounded-xl px-4 py-3">
                  <Clock className="w-4 h-4" />
                  <span>Expires in <strong className="text-foreground">{timeRemaining}</strong></span>
                </div>
              )}

              {/* Total */}
              <div className="flex items-center justify-between pt-4 border-t border-border">
                <span className="font-semibold text-foreground">Total</span>
                <span className="text-2xl font-bold text-foreground">${payment.amount.toFixed(2)} {payment.currency}</span>
              </div>
            </div>

            {/* Security badge */}
            <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Shield className="w-4 h-4" />
              <span>Secured by PhonixPay • 256-bit encryption</span>
            </div>
          </div>

          {/* Payment Form - Left on desktop, bottom on mobile */}
          <div className="md:order-1 space-y-6">
            {/* Method toggle */}
            <div className="bg-card rounded-2xl p-6 shadow-sm border border-border space-y-4">
              <h2 className="font-semibold text-foreground">Payment Method</h2>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setPayMethod('card')}
                  className={`p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                    payMethod === 'card'
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-border text-muted-foreground hover:border-primary/30'
                  }`}
                >
                  <CreditCard className="w-5 h-5 mx-auto mb-1" />
                  Card
                </button>
                <button
                  onClick={() => setPayMethod('phonixpay')}
                  className={`p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                    payMethod === 'phonixpay'
                      ? 'border-primary bg-primary/5 text-primary'
                      : 'border-border text-muted-foreground hover:border-primary/30'
                  }`}
                >
                  <img src={phonixLogo} alt="PhonixPay" className="w-5 h-5 mx-auto mb-1 rounded" />
                  PhonixPay
                </button>
              </div>
            </div>

            {payMethod === 'card' ? (
              <div className="bg-card rounded-2xl p-6 shadow-sm border border-border space-y-4">
                <h3 className="font-semibold text-foreground flex items-center gap-2">
                  <Lock className="w-4 h-4 text-primary" /> Card Details
                </h3>

                <div className="space-y-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">Cardholder Name</Label>
                    <Input
                      value={cardholderName}
                      onChange={(e) => setCardholderName(e.target.value)}
                      placeholder="John Doe"
                      className="mt-1"
                    />
                  </div>

                  <div>
                    <Label className="text-xs text-muted-foreground">Card Number</Label>
                    <Input
                      value={cardNumber}
                      onChange={(e) => setCardNumber(formatCardNumberInput(e.target.value))}
                      placeholder="4242 4242 4242 4242"
                      maxLength={19}
                      className="mt-1 font-mono"
                    />
                    {cardError && <p className="text-xs text-destructive mt-1">{cardError}</p>}
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <Label className="text-xs text-muted-foreground">Month</Label>
                      <Input
                        value={expiryMonth}
                        onChange={(e) => setExpiryMonth(e.target.value.replace(/\D/g, '').slice(0, 2))}
                        placeholder="MM"
                        maxLength={2}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">Year</Label>
                      <Input
                        value={expiryYear}
                        onChange={(e) => setExpiryYear(e.target.value.replace(/\D/g, '').slice(0, 2))}
                        placeholder="YY"
                        maxLength={2}
                        className="mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-muted-foreground">CVV</Label>
                      <Input
                        type="password"
                        value={cvv}
                        onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="•••"
                        maxLength={4}
                        className="mt-1"
                      />
                    </div>
                  </div>
                  {expiryError && <p className="text-xs text-destructive">{expiryError}</p>}
                  {cvvError && <p className="text-xs text-destructive">{cvvError}</p>}
                </div>

                <HapticButton
                  onClick={handleCardPay}
                  disabled={processing}
                  className="w-full h-12 text-base font-semibold rounded-xl"
                  style={{
                    backgroundColor: payment.checkout.button_color,
                    color: payment.checkout.button_text_color,
                  }}
                >
                  {processing ? (
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                  ) : (
                    `Pay $${payment.amount.toFixed(2)}`
                  )}
                </HapticButton>
              </div>
            ) : (
              <div className="bg-card rounded-2xl p-6 shadow-sm border border-border space-y-4">
                <h3 className="font-semibold text-foreground flex items-center gap-2">
                  <img src={phonixLogo} alt="" className="w-5 h-5 rounded" /> Pay with PhonixPay
                </h3>
                <p className="text-sm text-muted-foreground">Log in with your PhonixPay account to pay directly from your balance.</p>

                <div className="space-y-3">
                  <div>
                    <Label className="text-xs text-muted-foreground">Username</Label>
                    <Input
                      value={phonixUsername}
                      onChange={(e) => setPhonixUsername(e.target.value)}
                      placeholder="Your PhonixPay username"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Password</Label>
                    <Input
                      type="password"
                      value={phonixPassword}
                      onChange={(e) => setPhonixPassword(e.target.value)}
                      placeholder="Your password"
                      className="mt-1"
                    />
                  </div>
                </div>

                <HapticButton
                  onClick={handlePhonixPay}
                  disabled={processing || !phonixUsername.trim() || !phonixPassword.trim()}
                  className="w-full h-12 text-base font-semibold rounded-xl"
                  style={{
                    backgroundColor: payment.checkout.button_color,
                    color: payment.checkout.button_text_color,
                  }}
                >
                  {processing ? (
                    <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                  ) : (
                    `Pay $${payment.amount.toFixed(2)} with PhonixPay`
                  )}
                </HapticButton>
              </div>
            )}

            {/* PhonixPay branding */}
            <div className="flex items-center justify-center gap-2 py-4">
              <img src={phonixLogo} alt="PhonixPay" className="w-6 h-6 rounded" />
              <span className="text-sm text-muted-foreground font-medium">PhonixPay Checkout</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ApiPayment;
