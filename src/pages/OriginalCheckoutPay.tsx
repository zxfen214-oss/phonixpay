import { usePendingOperation } from '@/lib/usePendingOperation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import { AlertCircle, Check, ChevronDown, CreditCard, Gift, Lock, ShoppingBag, Wallet } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CheckoutDesignSandbox } from '@/components/CheckoutDesignSandbox';
import { merchantRead, formatCrsAmount, getSubscriptionIntervalLabel, safeMerchantUrl, type MerchantCheckout } from '@/lib/merchant';
import { useRegions, regionLabel, normalizeRegion } from '@/lib/regions';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { NativeCheckoutFields } from '@/components/NativeCheckoutFields';
import { nativeCardCredentialsValid, payNativeCheckout, pendingNativeCheckout, type NativeCheckoutDetails, type NativeCardCredentials } from '@/lib/nativeCheckout';
import { toast } from 'sonner';
import { checkoutBreakdown } from '@/lib/checkoutBreakdown';
import { formatExactCRS } from '@/lib/compactMoney';
import gpayLogoImg from '@/assets/gpay-logo.png';
import stripeLogoImg from '@/assets/stripe-logo.jpg';

type PaymentCard = { id: string; nickname: string; type: string; card_number: string; active: boolean; balance_crs: string };
type PaymentReceipt = { discount_crs?: string; cashback_crs?: string; merchant_crs?: string; public_reference?: string; payment_id: string; checkout_id: string; amount_crs: string; created_at: string; request_id: string; kind: string };

export default function OriginalCheckoutPay({ userId, code: suppliedCode, onCommitted }: { userId?: string; code?: string; onCommitted?: () => void }) {
  const params = useParams<{ code: string }>();
  const code = suppliedCode || params.code || '';
  const location = useLocation();
  const apiPaymentId = new URLSearchParams(location.search).get('payment_id') || null;
  const regions = useRegions();
  const [checkout, setCheckout] = useState<MerchantCheckout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [paymentError, setPaymentError] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoBonus, setPromoBonus] = useState('0.00');
  const [promoProcessing, setPromoProcessing] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [region, setRegion] = useState('CC');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [address, setAddress] = useState('');
  const [apartment, setApartment] = useState('');
  const [city, setCity] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [saveInfo, setSaveInfo] = useState(false);
  const [billingAddressSame, setBillingAddressSame] = useState(true);
  const [billingAddress, setBillingAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'card'>('wallet');
  const [nativeCredentials, setNativeCredentials] = useState<NativeCardCredentials>({ number: '', month: '', year: '', security: '', holder: '' });
  const [nativePending, setNativePending] = useState(() => pendingNativeCheckout(code, apiPaymentId));
  const nativeMode = !userId || !!nativePending;
  const [selectedCard, setSelectedCard] = useState('');
  const [cards, setCards] = useState<PaymentCard[]>([]);
  const [walletBalance, setWalletBalance] = useState('0.00');
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const [pending, setPending] = usePendingOperation(userId);
  const lock = useRef(false);
  const sourceSequence = useRef(0);
  const checkoutSequence = useRef(0);

  const loadCheckout = useCallback(async () => {
    const sequence = ++checkoutSequence.current;
    setLoading(true); setError('');
    try {
      if (!code) throw new Error('Invalid checkout link');
      const result = apiPaymentId ? await merchantRead<MerchantCheckout & { status: string; expires_at: string }>('phonix_api_payment_get', { p_payment_id: apiPaymentId }) : await merchantRead<MerchantCheckout>('phonix_checkout_get', { p_code: code });
      if (sequence !== checkoutSequence.current) return;
      if (!result?.id || result.checkout_code.toUpperCase() !== code.toUpperCase()) throw new Error('Checkout not found or inactive');
      if (apiPaymentId && !pendingNativeCheckout(code, apiPaymentId) && (result as any).status === 'completed') throw new Error('This payment has already been completed.');
      if (apiPaymentId && !pendingNativeCheckout(code, apiPaymentId) && (result as any).status === 'expired') throw new Error('This payment link has expired. Request a new link from the merchant.');
      setCheckout(result);
      setPaymentMethod(result.payment_methods.wallet?.enabled ? 'wallet' : 'card');
    } catch (e) { if (sequence === checkoutSequence.current) setError(e instanceof Error ? e.message : 'Could not load checkout'); }
    finally { if (sequence === checkoutSequence.current) setLoading(false); }
  }, [code, apiPaymentId]);

  const loadSources = useCallback(async () => {
    const sequence = ++sourceSequence.current;
    if (!userId) { setCards([]); setWalletBalance('0.00'); return; }
    setSourcesLoading(true); setSourceError('');
    try {
      const [account, products] = await Promise.all([
        merchantRead<{ balance: string; email: string; region: string }>('phonix_my_account'),
        merchantRead<{ cards: PaymentCard[] }>('phonix_my_cards'),
      ]);
      if (sequence !== sourceSequence.current) return;
      if (!account) throw new Error('Finish setting up your PhonixPay account to pay.');
      setWalletBalance(account.balance); setCards(products.cards || []);
      setContactEmail(value => value || account.email || '');
      if (!pendingNativeCheckout(code, apiPaymentId)) setRegion(normalizeRegion(account.region));
    } catch (e) { if (sequence === sourceSequence.current) setSourceError(e instanceof Error ? e.message : 'Could not load payment methods.'); }
    finally { if (sequence === sourceSequence.current) setSourcesLoading(false); }
  }, [userId, code, apiPaymentId]);

  useEffect(() => { setReceipt(null); void loadCheckout(); return () => { checkoutSequence.current++; }; }, [loadCheckout]);
  useEffect(() => {
    setReceipt(null); setPromoApplied(false); setPromoCode(''); setSelectedCard(''); setPending(userId ? pendingOperation(userId) : null);
    setContactEmail(''); setFirstName(''); setLastName(''); setAddress(''); setApartment(''); setCity(''); setPostalCode(''); setBillingAddress(''); setSaveInfo(false);
    if (userId) {
      try {
        const saved = JSON.parse(localStorage.getItem('phonix_checkout_delivery_' + userId) || 'null');
        if (saved) {
          setContactEmail(String(saved.contact || '')); setFirstName(String(saved.first_name || '')); setLastName(String(saved.last_name || ''));
          setAddress(String(saved.address || '')); setApartment(String(saved.apartment || '')); setCity(String(saved.city || '')); setPostalCode(String(saved.postal_code || '')); setSaveInfo(true);
        }
      } catch { /* Invalid saved form data is ignored. */ }
    }
    void loadSources();
    return () => { sourceSequence.current++; };
  }, [userId, loadSources]);

  useEffect(() => {
    setNativeCredentials({ number: '', month: '', year: '', security: '', holder: '' });
    const restore = () => {
      const saved = pendingNativeCheckout(code, apiPaymentId);
      setNativePending(saved);
      if (!saved) return;
      const details = saved.details;
      setContactEmail(details.contact); setFirstName(details.first_name); setLastName(details.last_name);
      setRegion(details.region); setAddress(details.address); setApartment(details.apartment);
      setCity(details.city); setPostalCode(details.postal_code); setBillingAddress(details.billing_address);
      setBillingAddressSame(details.billing_address === details.address);
    };
    restore();
    window.addEventListener('storage', restore); window.addEventListener('focus', restore);
    return () => { window.removeEventListener('storage', restore); window.removeEventListener('focus', restore); };
  }, [code, apiPaymentId, userId]);

  const handlePayment = async (retry = false) => {
    const savedNative = pendingNativeCheckout(code, apiPaymentId);
    const useNative = !userId || !!savedNative;
    if ((!checkout && !(retry && savedNative)) || lock.current) return;
    if (!retry) {
      if (!contactEmail.trim()) { setPaymentError('Enter your email or mobile phone number.'); return; }
      if (checkout?.category === 'Physical Products' && (!lastName.trim() || !address.trim() || !city.trim())) { setPaymentError('Complete the delivery name, address and city.'); return; }
      if (!billingAddressSame && !billingAddress.trim()) { setPaymentError('Enter your billing address.'); return; }
      if (!useNative && paymentMethod === 'card' && !selectedCard) { setPaymentError('Choose a saved card.'); return; }
    }
    if (useNative && ((!savedNative && !checkout?.payment_methods.cards?.enabled) || !nativeCardCredentialsValid(nativeCredentials))) {
      setPaymentError('Enter your 16-digit PhonixPay card number, expiry, CVV and name on the card.'); return;
    }
    lock.current = true; setProcessing(true); setPaymentError('');
    const details: NativeCheckoutDetails = { contact: contactEmail.trim(), first_name: firstName.trim(), last_name: lastName.trim(), region: normalizeRegion(region), address: address.trim(), apartment: apartment.trim(), city: city.trim(), postal_code: postalCode.trim(), billing_address: billingAddressSame ? address.trim() : billingAddress.trim(), channel: apiPaymentId ? 'api' : 'checkout', api_payment_id: apiPaymentId };
    try {
      const result = useNative
        ? await payNativeCheckout(savedNative || { checkoutId: checkout!.id, code, expectedPrice: checkout!.price, details }, nativeCredentials, retry)
        : await runOperation(userId!, 'phonix_checkout_pay', { p_code: code, p_card: paymentMethod === 'card' ? selectedCard : null, p_expected_price: checkout!.price, p_details: details } as any, `Pay for ${checkout!.product_name}`, retry);
      if (result?.kind === 'checkout_payment' && result.checkout_id === (savedNative?.checkoutId || checkout?.id) && (result.api_payment_id || null) === apiPaymentId) {
        setReceipt(result as PaymentReceipt);
        setNativeCredentials({ number: '', month: '', year: '', security: '', holder: '' });
        try {
          if (userId && saveInfo) localStorage.setItem('phonix_checkout_delivery_' + userId, JSON.stringify(details));
          else if (userId) localStorage.removeItem('phonix_checkout_delivery_' + userId);
        } catch { /* Optional delivery storage must not obscure a committed payment. */ }
      } else if (result.kind === 'promo_redeem') { setPromoApplied(true); setPromoBonus(result.amount_crs); }
      else toast.success('Previous request confirmed. Review this checkout before paying.');
      void loadSources();
    } catch (e) { setPaymentError(e instanceof Error ? e.message : 'Payment was not confirmed. Retry the same request.'); }
    finally {
      lock.current = false; setProcessing(false); setPending(userId ? pendingOperation(userId) : null);
      setNativePending(pendingNativeCheckout(code, apiPaymentId));
      if (useNative) setNativeCredentials(current => ({ ...current, security: '' }));
    }
  };
  const handleRedeemPromo = async () => {
    if (!userId || !promoCode.trim() || lock.current) return;
    lock.current = true; setPromoProcessing(true); setPromoError('');
    try {
      const result = await runOperation(userId, 'phonix_promo_redeem', { p_code: promoCode.trim().toUpperCase() }, 'Redeem promotion');
      setPromoBonus(result.amount_crs); setPromoApplied(true); void loadSources();
    } catch (e) { setPromoError(e instanceof Error ? e.message : 'Promotion was not confirmed. Retry the same request.'); }
    finally { lock.current = false; setPromoProcessing(false); setPending(pendingOperation(userId)); }
  };
  const formatPrice = (value: string, _currency?: string) => `${formatCrsAmount(value)} CRS`;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (error && !receipt) {
    return (
      <div className="min-h-screen bg-[#f5f5f5] flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-20 h-20 mx-auto rounded-full bg-destructive/10 flex items-center justify-center mb-4">
            <AlertCircle className="w-10 h-10 text-destructive" />
          </div>
          <h1 className="text-xl font-bold mb-2">Checkout Unavailable</h1>
          <p className="text-muted-foreground">{error}</p>
          {nativePending && <div className="mt-6 max-w-md mx-auto text-left space-y-3">
            <p className="text-sm text-muted-foreground">Your previous payment still needs confirmation. Enter the same PhonixPay card details to recover its receipt.</p>
            <NativeCheckoutFields credentials={nativeCredentials} onChange={setNativeCredentials} disabled={processing} />
            {paymentError && <p role="alert" className="text-sm text-red-600">{paymentError}</p>}
            <button className="w-full rounded-xl bg-primary text-primary-foreground p-3 font-semibold disabled:opacity-50" disabled={processing} onClick={() => handlePayment(true)}>{processing ? 'Confirming…' : 'Retry same request'}</button>
          </div>}
        </div>
      </div>
    );
  }

  const price = nativePending?.expectedPrice || checkout?.price || '0.00';
  const currency = 'CRS';
  const billingInterval = checkout?.category === 'Subscriptions'
    ? getSubscriptionIntervalLabel(checkout?.billing_frequency)
    : null;

  if (receipt) {
    const breakdown=checkoutBreakdown(receipt);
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
            Your payment has been processed. {breakdown.net !== null ? <>Your balance decreased by {formatPrice(breakdown.net)}.</> : <>Charge: {formatPrice(receipt.amount_crs)}.</>}
          </p>
          <dl className="rounded-xl border border-[#ddd] bg-white p-4 mb-5 text-sm space-y-2 text-left text-[#333]">
            {([['Listed price',breakdown.listed],['Discount',breakdown.discount],['Charge before cashback',breakdown.gross],['Cashback returned',breakdown.cashback],['Final balance reduction',breakdown.net],['Merchant receives',breakdown.merchant]] as const).filter(([,value])=>value!==null&&value!==undefined).map(([label,value])=><div key={label} className="flex justify-between gap-6"><dt>{label}</dt><dd className="font-semibold tabular-nums">{formatExactCRS(value)} CRS</dd></div>)}
          </dl>
          {breakdown.subsidy&&<p className="text-sm text-muted-foreground mb-4">PhonixPay funded {formatPrice(breakdown.subsidy)} of this payment so the merchant received the full listed price.</p>}
          <details className="text-xs text-muted-foreground font-mono break-all mb-2"><summary className="cursor-pointer">Receipt: {receipt.public_reference || receipt.payment_id.slice(0,8).toUpperCase()}</summary><p className="mt-2">Receipt ID: {receipt.payment_id}</p><p>Request ID: {receipt.request_id}</p></details>
          <p className="text-sm text-muted-foreground mb-6">{new Date(receipt.created_at).toLocaleString()}</p>
          {safeMerchantUrl(checkout?.redirect_url) ? <a className="inline-block rounded-xl px-5 py-3 bg-primary text-primary-foreground font-semibold" href={safeMerchantUrl(checkout?.redirect_url)!} rel="noopener noreferrer">Continue to {new URL(checkout!.redirect_url!).hostname}</a> : <p className="text-sm text-muted-foreground">Thank you for your purchase!</p>}
          <Link to="/home" className="block mt-4 text-sm text-primary">Back to PhonixPay</Link>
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
              {safeMerchantUrl(checkout.stripe_checkout_url) && (
                <button
                  onClick={() => window.location.assign(safeMerchantUrl(checkout.stripe_checkout_url)!)}
                  className="flex items-center justify-center gap-2 h-12 px-7 bg-white hover:bg-[#fafafa] active:scale-[0.98] rounded-xl font-medium transition-all border border-[#e3e3e3] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                >
                  <img src={stripeLogoImg} alt="Stripe" className="h-5 w-auto" />
                </button>
              )}
              {safeMerchantUrl(checkout.gpay_checkout_url) && (
                <button
                  onClick={() => window.location.assign(safeMerchantUrl(checkout.gpay_checkout_url)!)}
                  className="flex items-center justify-center gap-2 h-12 px-7 bg-white hover:bg-[#fafafa] active:scale-[0.98] rounded-xl font-medium transition-all border border-[#e3e3e3] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                >
                  <img src={gpayLogoImg} alt="Google Pay" className="h-5 w-auto" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-4 mt-7 max-w-md mx-auto">
              <div className="flex-1 h-px bg-[#e3e3e3]" />
              <span className="text-[11px] font-semibold text-[#999] uppercase tracking-[0.15em]">Or pay with PhonixPay</span>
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
                disabled={processing || !!nativePending} value={contactEmail}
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
                      disabled={processing || !!nativePending} value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      className="w-full h-14 text-base rounded-xl border border-[#dcdcdc] bg-white px-4 pr-11 appearance-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                    >
                      {regions.map((c) => (
                        <option key={c} value={c}>{regionLabel(c)}</option>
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
                      disabled={processing || !!nativePending} value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <Input
                      placeholder="Last name"
                      disabled={processing || !!nativePending} value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                    />
                  </div>
                </div>

                <Input
                  placeholder="Address"
                  disabled={processing || !!nativePending} value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                />

                <Input
                  placeholder="Apartment, suite, etc. (optional)"
                  disabled={processing || !!nativePending} value={apartment}
                  onChange={(e) => setApartment(e.target.value)}
                  className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    placeholder="City"
                    disabled={processing || !!nativePending} value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                  />
                  <Input
                    placeholder="Postal code (optional)"
                    disabled={processing || !!nativePending} value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="h-14 text-base rounded-xl border-[#dcdcdc] focus:border-blue-500"
                  />
                </div>

                <label className="flex items-center gap-3 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    disabled={processing || !!nativePending} checked={saveInfo}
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
              <p className="text-sm text-[#888] mb-5">Pay with your PhonixPay wallet or native card.</p>
              {nativeMode ? ((nativePending || checkout?.payment_methods.cards?.enabled) ? <>
                <NativeCheckoutFields credentials={nativeCredentials} onChange={setNativeCredentials} disabled={processing} />
                {nativePending && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-[#555]"><p>Your payment of {formatPrice(nativePending.expectedPrice)} still needs confirmation. Re-enter the same card details and retry. Your original order details are kept for this request.</p></div>}
              </> : <p className="text-sm text-[#555]">This merchant accepts wallet payments only. <Link className="text-blue-600 underline" to={`/login?redirect=${encodeURIComponent('/pay/' + code + (apiPaymentId ? '?payment_id=' + apiPaymentId : ''))}`}>Sign in to pay.</Link></p>) : <>
                <div className="border-2 border-blue-500 rounded-2xl overflow-hidden mb-2">
                  <div className="p-4 sm:p-5 flex items-center justify-between bg-blue-50/40 gap-3">
                    <div className="flex items-center gap-3"><Wallet className="w-5 h-5 text-blue-500" /><span className="text-sm sm:text-base font-semibold text-[#1a1a1a]">PhonixPay</span></div>
                    <Lock className="w-4 h-4 text-[#888]" />
                  </div>
                  <div className="border-t border-[#e3e3e3] p-4 sm:p-5 space-y-4 bg-[#fafafa]">
                    {sourcesLoading ? <p className="text-sm text-[#555]">Loading your payment methods…</p> : <>
                      <div className="grid grid-cols-2 gap-3">
                        {checkout?.payment_methods.wallet?.enabled && <button type="button" onClick={() => setPaymentMethod('wallet')} className={`h-14 rounded-xl border-2 text-sm font-semibold transition-colors ${paymentMethod === 'wallet' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-[#dcdcdc] text-[#555]'}`}><Wallet className="inline w-4 h-4 mr-2" />Wallet</button>}
                        {checkout?.payment_methods.cards?.enabled && <button type="button" onClick={() => setPaymentMethod('card')} className={`h-14 rounded-xl border-2 text-sm font-semibold transition-colors ${paymentMethod === 'card' ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-[#dcdcdc] text-[#555]'}`}><CreditCard className="inline w-4 h-4 mr-2" />Native card</button>}
                      </div>
                      {paymentMethod === 'wallet' ? <div className="h-14 px-4 rounded-xl border border-[#dcdcdc] bg-white flex items-center justify-between gap-3 text-[#1a1a1a]"><span className="text-sm">Wallet balance</span><span className="font-semibold tabular-nums">{formatPrice(walletBalance)}</span></div> : <div className="space-y-1.5">
                        <Label className="text-sm font-medium text-[#555]">Saved card</Label>
                        <select aria-label="Saved card" value={selectedCard} onChange={(e) => setSelectedCard(e.target.value)} className="w-full h-14 text-base rounded-xl border border-[#dcdcdc] bg-white px-4 text-[#1a1a1a]">
                          <option value="">Select a PhonixPay card</option>
                          {cards.map(card => <option key={card.id} value={card.id} disabled={!card.active}>{card.nickname || card.type || 'Card'} ···· {card.card_number.slice(-4)} · {formatPrice(card.balance_crs)}{!card.active ? ' (Frozen)' : ''}</option>)}
                        </select>
                        {cards.length === 0 && <Link className="text-sm text-blue-600" to="/virtual-cards">Create a card in PhonixPay</Link>}
                      </div>}
                    </>}
                    {sourceError && <p role="alert" className="text-sm text-red-600">{sourceError}<button type="button" className="ml-2 underline" onClick={loadSources}>Retry</button></p>}
                  </div>
                </div>
                {pending && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-[#555]"><p>A request needs confirmation: {pending.label}</p><button className="mt-2 font-semibold text-blue-600 underline" disabled={processing} onClick={() => handlePayment(true)}>Retry same request</button></div>}
              </>}
            </div>

            {/* Billing Address */}
            <div className="bg-white rounded-2xl border border-[#ececec] p-5 sm:p-7 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
              <h2 className="text-xl sm:text-2xl font-bold text-[#1a1a1a] mb-5 tracking-tight">Billing address</h2>
              <div className="space-y-3">
                <label className={`flex items-center gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${billingAddressSame ? 'border-blue-500 bg-blue-50/40' : 'border-[#e3e3e3] hover:border-[#d0d0d0]'}`}>
                  <input
                    type="radio"
                    name="billing"
                    disabled={processing || !!nativePending} checked={billingAddressSame}
                    onChange={() => setBillingAddressSame(true)}
                    className="w-5 h-5 text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-base font-medium text-[#1a1a1a]">Same as shipping address</span>
                </label>
                <label className={`flex items-center gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${!billingAddressSame ? 'border-blue-500 bg-blue-50/40' : 'border-[#e3e3e3] hover:border-[#d0d0d0]'}`}>
                  <input
                    type="radio"
                    name="billing"
                    disabled={processing || !!nativePending} checked={!billingAddressSame}
                    onChange={() => setBillingAddressSame(false)}
                    className="w-5 h-5 text-blue-500 focus:ring-blue-500"
                  />
                  <span className="text-base font-medium text-[#1a1a1a]">Use a different billing address</span>
                </label>
                {!billingAddressSame && <Input placeholder="Billing address" disabled={processing || !!nativePending} value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} className="h-14 text-base rounded-xl border-[#dcdcdc]" maxLength={500} />}
              </div>
            </div>

            {paymentError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">{paymentError}<button type="button" className="ml-2 underline" onClick={loadCheckout}>Refresh checkout</button></p>}
            {billingInterval && <p className="text-sm text-[#666]">This payment covers one {billingInterval}. Future periods require a new payment.</p>}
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
                      <p className="text-sm text-green-600">+{formatPrice(promoBonus)} balance bonus added</p>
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
                        maxLength={32}
                      />
                      <button
                        onClick={handleRedeemPromo}
                        disabled={promoProcessing || processing || !userId || !!pending || !!nativePending || !promoCode.trim()}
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
                    <p className="text-xs text-[#999]">Redeem a valid PhonixPay promotion code.</p>
                  </div>
                )}
              </div>
            )}

            {/* Pay Button */}
            <button
              onClick={() => handlePayment(!!nativePending)}
              disabled={processing || promoProcessing || (nativeMode ? (!nativePending && !checkout?.payment_methods.cards?.enabled) : (sourcesLoading || !!sourceError || !!pending || (paymentMethod === 'card' && !selectedCard)))}
              className="w-full h-16 rounded-2xl text-lg font-bold tracking-tight transition-all shadow-[0_4px_14px_rgba(0,0,0,0.1)] hover:shadow-[0_6px_18px_rgba(0,0,0,0.14)] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100"
              style={{ backgroundColor: btnColor, color: btnTextColor }}
            >
              {processing ? (
                <span className="flex items-center justify-center gap-3">
                  <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
                  Processing...
                </span>
              ) : (
                nativePending ? 'Retry same request' : buttonText
              )}
            </button>

            {/* Trust line */}
            <div className="flex items-center justify-center gap-2 text-xs text-[#888] pt-1">
              <Lock className="w-3.5 h-3.5" />
              <span>Secured by PhonixPay</span>
            </div>

            {/* Custom HTML */}
            {checkout?.custom_html && (
              <div className="mt-4"><CheckoutDesignSandbox html={checkout.custom_html} css={checkout.custom_css || ''} /></div>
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
                      ? `Subscription · payment every ${billingInterval}`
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
                    <span className="text-[#555]">Payment period</span>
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
