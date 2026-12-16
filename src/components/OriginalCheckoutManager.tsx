import { useCallback, useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { ShoppingBag, Plus, Pencil, Trash2, QrCode, Check, Copy, ExternalLink, Link, AlertCircle, Pause, Play } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CheckoutsLoadingSkeleton } from '@/components/Skeleton';
import { OriginalProductImageUpload as ProductImageUpload } from '@/components/OriginalProductImageUpload';
import { OriginalMerchantPaymentMethods as PaymentMethodsSelector } from '@/components/OriginalMerchantPaymentMethods';
import { OriginalCheckoutDesignEditor as CheckoutDesignEditor, blocksToHtml, htmlToBlocks, type DesignBlock } from '@/components/OriginalCheckoutDesignEditor';
import { CheckoutDesignSandbox } from '@/components/CheckoutDesignSandbox';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { CHECKOUT_CATEGORIES, formatCrsAmount, validPositiveAmount, validateMerchantUrls, merchantRead, hasValidPaymentMethod, getSubscriptionIntervalLabel, type MerchantCheckout, type MerchantPaymentMethods } from '@/lib/merchant';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { toast } from 'sonner';

/** Original Cards > Checkout tab and dialogs, with authenticated server operations. */
export function OriginalCheckoutManager({ userId, onCommitted }: { userId: string; onCommitted?: () => void }) {
  const [checkouts, setCheckouts] = useState<MerchantCheckout[]>([]);
  const [isLoadingCheckouts, setIsLoadingCheckouts] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [accountType, setAccountType] = useState('checking');
  const [mutating, setMutating] = useState(false);
  const [pending, setPending] = useState(() => pendingOperation(userId));
  const [showCreateCheckoutModal, setShowCreateCheckoutModal] = useState(false);
  const [deleteCheckoutId, setDeleteCheckoutId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const lock = useRef(false);
  // Checkout form state
  const [checkoutProductName, setCheckoutProductName] = useState('');
  const [checkoutStoreName, setCheckoutStoreName] = useState('');
  const [checkoutPrice, setCheckoutPrice] = useState('');
  const [checkoutImageUrl, setCheckoutImageUrl] = useState<string | null>(null);
  const [checkoutPaymentMethods, setCheckoutPaymentMethods] = useState<MerchantPaymentMethods>({ wallet: { enabled: true }, cards: { enabled: true } });
  const [checkoutCategory, setCheckoutCategory] = useState('Digital Products');
  const [isCreatingCheckout, setIsCreatingCheckout] = useState(false);

  // Edit checkout state
  const [editCheckout, setEditCheckout] = useState<MerchantCheckout | null>(null);
  const [editProductName, setEditProductName] = useState('');
  const [editStoreName, setEditStoreName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editImageUrl, setEditImageUrl] = useState<string | null>(null);
  const [editPaymentMethods, setEditPaymentMethods] = useState<MerchantPaymentMethods>({ wallet: { enabled: true }, cards: { enabled: true } });
  const [editStoreLogoUrl, setEditStoreLogoUrl] = useState<string | null>(null);
  const [editBgColor, setEditBgColor] = useState('#f5f5f5');
  const [editButtonColor, setEditButtonColor] = useState('#22c55e');
  const [editButtonTextColor, setEditButtonTextColor] = useState('#ffffff');
  const [editRedirectUrl, setEditRedirectUrl] = useState('');
  const [editStripeCheckoutUrl, setEditStripeCheckoutUrl] = useState('');
  const [editGpayCheckoutUrl, setEditGpayCheckoutUrl] = useState('');
  const [editCategory, setEditCategory] = useState('Digital Products');
  const [editButtonText, setEditButtonText] = useState('Pay now');
  const [editCustomCss, setEditCustomCss] = useState('');
  const [editCustomHtml, setEditCustomHtml] = useState('');
  const [editDesignBlocks, setEditDesignBlocks] = useState<DesignBlock[]>([]);
  const [editBillingFrequency, setEditBillingFrequency] = useState('monthly');
  const [isSavingCheckout, setIsSavingCheckout] = useState(false);
  const [qrCheckout, setQrCheckout] = useState<MerchantCheckout | null>(null);

  // Create checkout subscription state
  const [checkoutBillingFrequency, setCheckoutBillingFrequency] = useState('monthly');


  const loadCheckouts = useCallback(async () => {
    setIsLoadingCheckouts(true);
    setLoadError('');
    try {
      const result = await merchantRead<{ checkouts: MerchantCheckout[]; account_type: string }>('phonix_my_checkouts');
      setCheckouts(result.checkouts || []); setAccountType(result.account_type);
    } catch (e) { setLoadError(e instanceof Error ? e.message : 'Could not load checkouts.'); }
    finally { setIsLoadingCheckouts(false); }
  }, [userId]);
  useEffect(() => { void loadCheckouts(); }, [loadCheckouts]);

  const execute = async (fn: string, args: Record<string, unknown>, label: string, retry = false) => {
    if (lock.current) return null;
    lock.current = true;
    setMutating(true);
    try {
      const result = await runOperation(userId, fn, args as any, label, retry);
      toast.success(label);
      onCommitted?.();
      await loadCheckouts();
      return result;
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save checkout.'); return null; }
    finally { lock.current = false; setMutating(false); setPending(pendingOperation(userId)); }
  };

  const handleCreateCheckout = async () => {
    if (!validPositiveAmount(checkoutPrice.trim())) { toast.error('Enter a CRS price with at most two decimals.'); return; }
    if (!checkoutProductName.trim() || !checkoutStoreName.trim() || !hasValidPaymentMethod(checkoutPaymentMethods)) return;
    setIsCreatingCheckout(true);
    const result = await execute('phonix_checkout_save', {
      p_checkout: null,
      p_data: { product_name: checkoutProductName.trim(), store_name: checkoutStoreName.trim(), price: checkoutPrice.trim(), product_image_url: checkoutImageUrl, category: checkoutCategory, billing_frequency: checkoutCategory === 'Subscriptions' ? checkoutBillingFrequency : null, payment_methods: checkoutPaymentMethods },
    }, 'Checkout created');
    setIsCreatingCheckout(false);
    if (result) {
      setShowCreateCheckoutModal(false); setCheckoutProductName(''); setCheckoutStoreName(''); setCheckoutPrice(''); setCheckoutImageUrl(null); setCheckoutCategory('Digital Products');
      setCheckoutPaymentMethods({ wallet: { enabled: true }, cards: { enabled: true } });
    }
  };

  const openEditCheckout = (checkout: MerchantCheckout) => {
    setEditCheckout(checkout); setEditProductName(checkout.product_name); setEditStoreName(checkout.store_name);
    setEditPrice(checkout.price); setEditImageUrl(checkout.product_image_url); setEditPaymentMethods(checkout.payment_methods);
    setEditStoreLogoUrl(checkout.store_logo_url); setEditBgColor(checkout.bg_color); setEditButtonColor(checkout.button_color); setEditButtonTextColor(checkout.button_text_color);
    setEditRedirectUrl(checkout.redirect_url || ''); setEditStripeCheckoutUrl(checkout.stripe_checkout_url || ''); setEditGpayCheckoutUrl(checkout.gpay_checkout_url || '');
    setEditCategory(checkout.category); setEditButtonText(checkout.button_text || 'Pay now'); setEditCustomCss(checkout.custom_css || ''); setEditCustomHtml(checkout.custom_html || '');
    setEditDesignBlocks(htmlToBlocks(checkout.custom_html || '')); setEditBillingFrequency(checkout.billing_frequency || 'monthly');
  };

  const handleSaveCheckout = async () => {
    if (!editCheckout || !editProductName.trim() || !editStoreName.trim()) return;
    if (!validPositiveAmount(editPrice.trim())) { toast.error('Enter a CRS price with at most two decimals.'); return; }
    if (!hasValidPaymentMethod(editPaymentMethods)) { toast.error('Select at least one PhonixPay payment method.'); return; }
    try { validateMerchantUrls([editImageUrl, editStoreLogoUrl, editRedirectUrl, editStripeCheckoutUrl, editGpayCheckoutUrl]); }
    catch (e) { toast.error((e as Error).message); return; }
    setIsSavingCheckout(true);
    const result = await execute('phonix_checkout_save', { p_checkout: editCheckout.id, p_data: {
      product_name: editProductName.trim(), store_name: editStoreName.trim(), price: editPrice.trim(), product_image_url: editImageUrl, payment_methods: editPaymentMethods,
      store_logo_url: editStoreLogoUrl, bg_color: editBgColor, button_color: editButtonColor, button_text_color: editButtonTextColor, button_text: editButtonText.trim() || 'Pay now',
      category: editCategory, redirect_url: editRedirectUrl.trim() || null, stripe_checkout_url: editStripeCheckoutUrl.trim() || null, gpay_checkout_url: editGpayCheckoutUrl.trim() || null,
      custom_css: editCustomCss, custom_html: blocksToHtml(editDesignBlocks), billing_frequency: editCategory === 'Subscriptions' ? editBillingFrequency : null,
    } }, 'Checkout updated');
    setIsSavingCheckout(false);
    if (result) setEditCheckout(null);
  };

  const handleStatus = async (checkout: MerchantCheckout, action: 'pause' | 'activate') => {
    await execute('phonix_checkout_status', { p_checkout: checkout.id, p_action: action }, action === 'pause' ? 'Checkout paused' : 'Checkout activated');
  };
  const handleDeleteCheckout = async (id: string) => {
    const result = await execute('phonix_checkout_status', { p_checkout: id, p_action: 'delete' }, 'Checkout deleted');
    if (result) setDeleteCheckoutId(null);
  };
  const getCheckoutLink = (code: string) => `${window.location.origin}/pay/${encodeURIComponent(code)}`;
  const formatPrice = (value: string) => `${formatCrsAmount(value)} CRS`;
  const copyToClipboard = async (value: string, field: string) => {
    try { await navigator.clipboard.writeText(value); setCopiedField(field); }
    catch { toast.error('Could not copy the link.'); }
  };

  return <>
    {loadError && <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">{loadError}<HapticButton variant="outline" size="sm" onClick={loadCheckouts} className="ml-3">Retry</HapticButton></div>}
    {!isLoadingCheckouts && !loadError && accountType !== "business" && <p className="mb-4 rounded-xl border border-border p-4 text-sm text-muted-foreground">Use a <RouterLink className="text-primary underline" to="/settings">Business Account</RouterLink> to create and edit checkout pages.</p>}
    {pending && <div className="mb-4 rounded-xl border border-amber-500/30 p-4 text-sm"><p>A previous request needs confirmation: {pending.label}</p><HapticButton className="mt-2" variant="outline" disabled={mutating} onClick={() => execute(pending.fn, {}, 'Previous request confirmed', true)}>Retry same request</HapticButton></div>}
            {loadError ? null : isLoadingCheckouts ? (
              <CheckoutsLoadingSkeleton />
            ) : checkouts.length === 0 ? (
              <div className="text-center py-16 animate-fade-in-up">
                <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
                  <ShoppingBag className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="font-semibold text-foreground">No Checkout Pages</p>
                <p className="text-sm text-muted-foreground mt-1 mb-6">Create a checkout page and share the link</p>
                <HapticButton
                  className="gradient-primary rounded-xl px-6 h-12"
                  onClick={() => setShowCreateCheckoutModal(true)}
                >
                  <Plus className="w-5 h-5 mr-2" />
                  Create Checkout
                </HapticButton>
              </div>
            ) : (
              <div className="space-y-4">
                {checkouts.map((checkout, index) => (
                  <div
                    key={checkout.id}
                    className="animate-fade-in-up rounded-2xl bg-card p-4 shadow-lg"
                    style={{ animationDelay: `${index * 0.1}s` }}
                  >
                    <div className="flex gap-4">
                      {checkout.product_image_url ? (
                        <img
                          src={checkout.product_image_url}
                          alt={checkout.product_name}
                          className="w-20 h-20 rounded-xl object-cover"
                        />
                      ) : (
                        <div className="w-20 h-20 rounded-xl bg-muted flex items-center justify-center">
                          <ShoppingBag className="w-8 h-8 text-muted-foreground" />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-foreground truncate">{checkout.product_name}</h3>
                        <p className="text-xl font-bold text-primary">{formatPrice(checkout.price)}{checkout.category === 'Subscriptions' ? ` / ${getSubscriptionIntervalLabel((checkout as any).billing_frequency || 'monthly')}` : ''}</p>
                        <p className="text-xs text-muted-foreground mt-1">{checkout.category === 'Subscriptions' ? `Subscription · payment every ${getSubscriptionIntervalLabel((checkout as any).billing_frequency || 'monthly')}` : checkout.category}</p>
                        <p className="text-xs text-muted-foreground mt-1">{checkout.is_active ? "Active" : "Paused"}</p>
                        <p className="text-xs text-muted-foreground mt-1">Code: {checkout.checkout_code}</p>
                      </div>
                      <div className="flex flex-col gap-1">
                        <HapticButton variant="ghost" size="icon" aria-label={checkout.is_active ? 'Pause checkout' : 'Activate checkout'} disabled={mutating} className="rounded-full h-8 w-8" onClick={() => handleStatus(checkout, checkout.is_active ? 'pause' : 'activate')}>
                          {checkout.is_active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </HapticButton>
                        <HapticButton
                          variant="ghost"
                          size="icon"
                          className="rounded-full h-8 w-8"
                          onClick={() => openEditCheckout(checkout)}
                        >
                          <Pencil className="w-4 h-4" />
                        </HapticButton>
                        <HapticButton
                          variant="ghost"
                          size="icon"
                          className="rounded-full h-8 w-8 text-destructive hover:text-destructive"
                          onClick={() => setDeleteCheckoutId(checkout.id)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </HapticButton>
                      </div>
                    </div>

                    <div className="mt-3 flex gap-2">
                      <HapticButton
                        variant="outline"
                        className="h-10 w-10 rounded-xl"
                        onClick={() => setQrCheckout(checkout)}
                      >
                        <QrCode className="w-4 h-4" />
                      </HapticButton>
                      <HapticButton
                        variant="outline"
                        className="flex-1 h-10 rounded-xl text-sm"
                        onClick={() => copyToClipboard(getCheckoutLink(checkout.checkout_code), `link_${checkout.id}`)}
                      >
                        {copiedField === `link_${checkout.id}` ? (
                          <>
                            <Check className="w-4 h-4 mr-2 text-green-500" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <Link className="w-4 h-4 mr-2" />
                            Copy Link
                          </>
                        )}
                      </HapticButton>
                      <HapticButton
                        variant="outline"
                        className="h-10 w-10 rounded-xl"
                        onClick={() => window.open(getCheckoutLink(checkout.checkout_code), '_blank', 'noopener,noreferrer')}
                      >
                        <ExternalLink className="w-4 h-4" />
                      </HapticButton>
                    </div>
                  </div>
                ))}

                <HapticButton
                  variant="outline"
                  className="w-full h-14 rounded-2xl glass-card border-dashed"
                  onClick={() => setShowCreateCheckoutModal(true)}
                >
                  <Plus className="w-5 h-5 mr-2" />
                  Create Checkout
                </HapticButton>
              </div>
            )}

      {qrCheckout && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => setQrCheckout(null)}>
          <div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in" onClick={(e) => e.stopPropagation()}>
            <div className="text-center space-y-2">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center">
                <QrCode className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Checkout QR Code</h2>
              <p className="text-sm text-muted-foreground">Scan to open this checkout instantly</p>
            </div>

            <div className="bg-white rounded-2xl p-4 flex justify-center">
              <QRCodeSVG value={getCheckoutLink(qrCheckout.checkout_code)} size={220} level="H" includeMargin fgColor="#0aaaf7" bgColor="#ffffff" />
            </div>

            <div className="text-center space-y-1">
              <p className="font-semibold text-foreground">{qrCheckout.product_name}</p>
              <p className="text-sm text-muted-foreground break-all">{getCheckoutLink(qrCheckout.checkout_code)}</p>
            </div>

            <div className="flex gap-3">
              <HapticButton variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => copyToClipboard(getCheckoutLink(qrCheckout.checkout_code), `qr_${qrCheckout.id}`)}>
                {copiedField === `qr_${qrCheckout.id}` ? <><Check className="w-4 h-4 mr-2 text-green-500" />Copied!</> : <><Copy className="w-4 h-4 mr-2" />Copy Link</>}
              </HapticButton>
              <HapticButton className="flex-1 h-12 rounded-xl gradient-primary" onClick={() => window.open(getCheckoutLink(qrCheckout.checkout_code), '_blank', 'noopener,noreferrer')}>
                Open Checkout
              </HapticButton>
            </div>
          </div>
        </div>
      )}


      {/* Create Checkout Modal */}
      {showCreateCheckoutModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            if (mutating) return;
            setShowCreateCheckoutModal(false);
            setCheckoutProductName('');
            setCheckoutStoreName('');
            setCheckoutPrice('');
            setCheckoutImageUrl(null);
            setCheckoutPaymentMethods({ wallet: { enabled: true }, cards: { enabled: true } });
              setCheckoutCategory('Digital Products');
          }}
        >
          <div
            className="bg-background rounded-2xl p-6 w-full max-w-md space-y-6 animate-scale-in max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <ShoppingBag className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Create Checkout</h2>
              <p className="text-sm text-muted-foreground mt-1">Generate a payment link for your product</p>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="storeName" className="text-sm font-medium">
                  Store Name *
                </Label>
                <Input
                  id="storeName"
                  placeholder="e.g., My Awesome Store"
                  value={checkoutStoreName}
                  onChange={(e) => setCheckoutStoreName(e.target.value)}
                  className="h-12 rounded-xl"
                  maxLength={100}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="productName" className="text-sm font-medium">
                  Product Name *
                </Label>
                <Input
                  id="productName"
                  placeholder="e.g., Premium Subscription"
                  value={checkoutProductName}
                  onChange={(e) => setCheckoutProductName(e.target.value)}
                  className="h-12 rounded-xl"
                  maxLength={100}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="price" className="text-sm font-medium">
                  Price (CRS) *
                </Label>
                <Input
                  id="price"
                  type="text" inputMode="decimal"
                  placeholder="99.99"
                  value={checkoutPrice}
                  onChange={(e) => setCheckoutPrice(e.target.value)}
                  className="h-12 rounded-xl"
                  min="0.01"
                  step="0.01"
                />
              </div>

              {checkoutCategory === 'Subscriptions' && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Payment Period *</Label>
                  <select
                    value={checkoutBillingFrequency}
                    onChange={(e) => setCheckoutBillingFrequency(e.target.value)}
                    className="w-full h-12 rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-sm font-medium">Category *</Label>
                <select
                  value={checkoutCategory}
                  onChange={(e) => setCheckoutCategory(e.target.value)}
                  className="w-full h-12 rounded-xl border border-input bg-background px-3 text-sm"
                >
                  {CHECKOUT_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <ProductImageUpload
                imageUrl={checkoutImageUrl}
                onImageChange={setCheckoutImageUrl}
              />

              {/* Payment Methods Section */}
              <PaymentMethodsSelector
                config={checkoutPaymentMethods}
                onChange={setCheckoutPaymentMethods}
              />

              {!hasValidPaymentMethod(checkoutPaymentMethods) && checkoutProductName && checkoutPrice && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                  <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Select at least one payment method to enable checkout
                  </p>
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowCreateCheckoutModal(false);
                  setCheckoutProductName('');
                  setCheckoutStoreName('');
                  setCheckoutPrice('');
                  setCheckoutImageUrl(null);
                  setCheckoutPaymentMethods({ wallet: { enabled: true }, cards: { enabled: true } });
                  setCheckoutCategory('Digital Products');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleCreateCheckout}
                disabled={!checkoutProductName.trim() || !checkoutStoreName.trim() || !checkoutPrice || !hasValidPaymentMethod(checkoutPaymentMethods) || isCreatingCheckout || mutating}
              >
                {isCreatingCheckout ? 'Installing...' : 'Install'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Edit Checkout Modal */}
      {editCheckout && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => { if (!mutating) setEditCheckout(null); }}
        >
          <div
            className="bg-background rounded-2xl p-6 w-full max-w-md space-y-6 animate-scale-in max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Pencil className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Edit Checkout</h2>
              <p className="text-sm text-muted-foreground mt-1">Update your checkout page settings</p>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label className="text-sm font-medium">Store Name *</Label>
                <Input
                  placeholder="e.g., My Awesome Store"
                  value={editStoreName}
                  onChange={(e) => setEditStoreName(e.target.value)}
                  className="h-12 rounded-xl"
                  maxLength={100}
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">Product Name *</Label>
                <Input
                  placeholder="e.g., Premium Subscription"
                  value={editProductName}
                  onChange={(e) => setEditProductName(e.target.value)}
                  className="h-12 rounded-xl"
                  maxLength={100}
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">Price (CRS) *</Label>
                <Input
                  type="text" inputMode="decimal"
                  placeholder="99.99"
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                  className="h-12 rounded-xl"
                  min="0.01"
                  step="0.01"
                />
              </div>

              {editCategory === 'Subscriptions' && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Payment Period *</Label>
                  <select
                    value={editBillingFrequency}
                    onChange={(e) => setEditBillingFrequency(e.target.value)}
                    className="w-full h-12 rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              )}

              <div className="space-y-2">
                <Label className="text-sm font-medium">Category</Label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full h-12 rounded-xl border border-input bg-background px-3 text-sm"
                >
                  {CHECKOUT_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <ProductImageUpload
                imageUrl={editImageUrl}
                onImageChange={setEditImageUrl}
              />

              {/* Store Logo */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Store Logo (replaces store name text)</Label>
                <ProductImageUpload
                  imageUrl={editStoreLogoUrl}
                  onImageChange={setEditStoreLogoUrl}
                />
              </div>

              {/* Customization */}
              <div className="space-y-3 border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-foreground">Page Customization</h3>

                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Background</Label>
                    <div className="relative">
                      <input
                        type="color"
                        value={editBgColor}
                        onChange={(e) => setEditBgColor(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Button Color</Label>
                    <div className="relative">
                      <input
                        type="color"
                        value={editButtonColor}
                        onChange={(e) => setEditButtonColor(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Button Text</Label>
                    <div className="relative">
                      <input
                        type="color"
                        value={editButtonTextColor}
                        onChange={(e) => setEditButtonTextColor(e.target.value)}
                        className="w-full h-10 rounded-lg border border-border cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Button Text */}
                <div className="space-y-2">
                  <Label className="text-xs font-medium">Button Text</Label>
                  <Input
                    placeholder="Pay now"
                    value={editButtonText}
                    onChange={(e) => setEditButtonText(e.target.value)}
                    className="h-10 rounded-xl text-sm"
                  />
                </div>

                {/* Preview */}
                <div className="rounded-xl p-4 border border-border" style={{ backgroundColor: editBgColor }}>
                  <p className="text-xs text-center mb-2" style={{ color: '#666' }}>Preview</p>

                  <button
                    className="w-full h-10 rounded-lg text-sm font-semibold phonixpay-btn"
                    style={{ backgroundColor: editButtonColor, color: editButtonTextColor }}
                    disabled
                  >
                    {editButtonText || 'Pay now'}
                  </button>
                  {(editDesignBlocks.length > 0 || editCustomHtml) && (
                    <CheckoutDesignSandbox html={blocksToHtml(editDesignBlocks) || editCustomHtml} css={editCustomCss} />
                  )}
                </div>
              </div>

              {/* Visual Design Editor */}
              <CheckoutDesignEditor
                blocks={editDesignBlocks}
                onChange={setEditDesignBlocks}
                customCss={editCustomCss}
                onCssChange={setEditCustomCss}
              />

              {/* Redirect URL */}
              <div className="space-y-2 border-t border-border pt-4">
                <Label className="text-sm font-medium">Redirect After Payment (optional)</Label>
                <Input
                  placeholder="https://example.com/thank-you"
                  value={editRedirectUrl}
                  onChange={(e) => setEditRedirectUrl(e.target.value)}
                  className="h-12 rounded-xl"
                  type="url"
                />
                <p className="text-xs text-muted-foreground">
                  Customers can continue to this URL after a successful payment
                </p>
              </div>

              {/* Express Checkout Links */}
              <div className="space-y-3 border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-foreground">Express Checkout</h3>
                <p className="text-xs text-muted-foreground">Add external payment links that appear as express checkout options on your checkout page.</p>

                <div className="space-y-2">
                  <Label className="text-xs font-medium">Stripe Checkout URL</Label>
                  <Input
                    placeholder="https://checkout.stripe.com/..."
                    value={editStripeCheckoutUrl}
                    onChange={(e) => setEditStripeCheckoutUrl(e.target.value)}
                    className="h-10 rounded-xl text-sm"
                    type="url"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-medium">Google Pay URL</Label>
                  <Input
                    placeholder="https://pay.google.com/..."
                    value={editGpayCheckoutUrl}
                    onChange={(e) => setEditGpayCheckoutUrl(e.target.value)}
                    className="h-10 rounded-xl text-sm"
                    type="url"
                  />
                </div>
              </div>

              {/* Payment Methods */}
              <PaymentMethodsSelector
                config={editPaymentMethods}
                onChange={setEditPaymentMethods}
              />
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => { if (!mutating) setEditCheckout(null); }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleSaveCheckout}
                disabled={!editProductName.trim() || !editStoreName.trim() || !editPrice || isSavingCheckout || mutating}
              >
                {isSavingCheckout ? 'Saving...' : 'Save Changes'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}


      <AlertDialog open={!!deleteCheckoutId} onOpenChange={() => setDeleteCheckoutId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Checkout?</AlertDialogTitle>
            <AlertDialogDescription>
              The checkout link will stop working. Previous sales remain in your history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteCheckoutId && handleDeleteCheckout(deleteCheckoutId)}
              disabled={mutating} className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
  </>;
}

export default OriginalCheckoutManager;
