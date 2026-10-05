import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, CreditCard, Eye, EyeOff, Copy, Trash2, Check, Download, Pencil, Palette, Building2, Key, ShoppingBag, Link, ExternalLink, AlertCircle, Snowflake, QrCode, ArrowDownToLine, ArrowUpFromLine, Wallet, Calendar } from 'lucide-react';
import { CheckoutDesignEditor, blocksToHtml, htmlToBlocks, type DesignBlock } from '@/components/CheckoutDesignEditor';
import { QRCodeSVG } from 'qrcode.react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { getBanks, createBank, deleteBank, importBankByApiKey, withdrawFromImportedBank, depositToImportedBank, updateBank, IMPORTED_BANK_PREFIXES, SUPPORTED_BANK_CLUBS, getCards, createCard, updateCard, deleteCard as deleteCardDb, getCheckouts, createCheckout, updateCheckout, deleteCheckout, type Bank, type Card, type Checkout, type PaymentMethodConfig, CHECKOUT_CATEGORIES } from '@/lib/database';
import { formatNumberWithCommas, getNumericValue } from '@/lib/formatNumber';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { PaymentMethodsSelector, hasValidPaymentMethod } from '@/components/PaymentMethodsSelector';
import { CardsLoadingSkeleton, BanksLoadingSkeleton, CheckoutsLoadingSkeleton } from '@/components/Skeleton';
import { ProductImageUpload } from '@/components/ProductImageUpload';
import { supabase } from '@/integrations/supabase/client';
import { CARD_MAX_BALANCE, crsLimitForClub, depositToCard, withdrawFromCard, moveBetweenCards, useAccountType } from '@/lib/accounts';
import { currencyForClub, formatWithCurrency, formatWithSymbol } from '@/lib/currency';
import { useIsMobile } from '@/hooks/use-mobile';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const CARD_COLORS = [
  { id: 'blue', name: 'Ocean Blue', gradient: 'from-blue-600 to-blue-800' },
  { id: 'purple', name: 'Royal Purple', gradient: 'from-purple-600 to-purple-800' },
  { id: 'emerald', name: 'Emerald', gradient: 'from-emerald-600 to-emerald-800' },
  { id: 'sunset', name: 'Sunset', gradient: 'from-orange-500 to-red-600' },
  { id: 'rose', name: 'Rose', gradient: 'from-pink-500 to-rose-600' },
  { id: 'teal', name: 'Teal', gradient: 'from-cyan-500 to-blue-600' },
  { id: 'gold', name: 'Gold', gradient: 'from-amber-500 to-yellow-600' },
  { id: 'midnight', name: 'Midnight', gradient: 'from-gray-800 to-gray-950' },
  { id: 'ruby', name: 'Ruby', gradient: 'from-red-600 to-red-800' },
  { id: 'forest', name: 'Forest', gradient: 'from-green-700 to-green-900' },
];

const AMEX_COLOR = 'from-slate-600 to-slate-900';

const VirtualCards = () => {
  const navigate = useNavigate();
  const [cards, setCards] = useState<Card[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [checkouts, setCheckouts] = useState<Checkout[]>([]);
  const [activeTab, setActiveTab] = useState('cards');
  const { isBusiness } = useAccountType();
  const isMobile = useIsMobile();
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const stacked = isMobile && cards.length > 1;
  


  const [cardFundsModal, setCardFundsModal] = useState<{ card: Card; mode: 'deposit' | 'withdraw' } | null>(null);
  const [cardFundsAmount, setCardFundsAmount] = useState('');
  const [cardFundsBusy, setCardFundsBusy] = useState(false);
  const [accountBalance, setAccountBalance] = useState(0);
  const [moveModal, setMoveModal] = useState<Card | null>(null);
  const [moveTargetId, setMoveTargetId] = useState('');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);
  const [freezingAll, setFreezingAll] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCreateBankModal, setShowCreateBankModal] = useState(false);
  const [showCreateCheckoutModal, setShowCreateCheckoutModal] = useState(false);
  const [showNicknameModal, setShowNicknameModal] = useState<string | null>(null);
  const [showColorModal, setShowColorModal] = useState<string | null>(null);
  const [selectedCardType, setSelectedCardType] = useState<'debit' | 'credit'>('debit');
  const [selectedCardNetwork, setSelectedCardNetwork] = useState<'visa' | 'mastercard'>('visa');
  const [selectedColor, setSelectedColor] = useState(CARD_COLORS[0].gradient);
  const [revealedCards, setRevealedCards] = useState<Set<string>>(new Set());
  const [revealedBanks, setRevealedBanks] = useState<Set<string>>(new Set());
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [deleteCardId, setDeleteCardId] = useState<string | null>(null);
  const [deleteBankId, setDeleteBankId] = useState<string | null>(null);
  const [deleteCheckoutId, setDeleteCheckoutId] = useState<string | null>(null);
  const [importKey, setImportKey] = useState('');
  const [importError, setImportError] = useState('');
  const [nicknameInput, setNicknameInput] = useState('');
  const [createNickname, setCreateNickname] = useState('');
  const [bankNameInput, setBankNameInput] = useState('');
  const [isCreatingBank, setIsCreatingBank] = useState(false);
  const [showImportBankModal, setShowImportBankModal] = useState(false);
  const [importBankKey, setImportBankKey] = useState('');
  const [importBankError, setImportBankError] = useState('');
  const [isImportingBank, setIsImportingBank] = useState(false);
  const [bankFundsModal, setBankFundsModal] = useState<{ bank: Bank; mode: 'withdraw' | 'deposit' } | null>(null);
  const [bankFundsAmount, setBankFundsAmount] = useState('');
  const [isProcessingBankFunds, setIsProcessingBankFunds] = useState(false);
  const [editBankNameId, setEditBankNameId] = useState<string | null>(null);
  const [editBankNameValue, setEditBankNameValue] = useState('');
  const [editBankIncomeId, setEditBankIncomeId] = useState<string | null>(null);
  const [editBankIncomeValue, setEditBankIncomeValue] = useState('');
  const [profileId, setProfileId] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [clubName, setClubName] = useState('');
  
  // Checkout form state
  const [checkoutProductName, setCheckoutProductName] = useState('');
  const [checkoutStoreName, setCheckoutStoreName] = useState('');
  const [checkoutPrice, setCheckoutPrice] = useState('');
  const [checkoutImageUrl, setCheckoutImageUrl] = useState<string | null>(null);
  const [checkoutPaymentMethods, setCheckoutPaymentMethods] = useState<PaymentMethodConfig>({});
  const [checkoutCategory, setCheckoutCategory] = useState('Digital Products');
  const [isCreatingCheckout, setIsCreatingCheckout] = useState(false);
  
  // Edit checkout state
  const [editCheckout, setEditCheckout] = useState<Checkout | null>(null);
  const [editProductName, setEditProductName] = useState('');
  const [editStoreName, setEditStoreName] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editImageUrl, setEditImageUrl] = useState<string | null>(null);
  const [editPaymentMethods, setEditPaymentMethods] = useState<PaymentMethodConfig>({});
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
  const [qrCheckout, setQrCheckout] = useState<Checkout | null>(null);
  
  // Create checkout subscription state
  const [checkoutBillingFrequency, setCheckoutBillingFrequency] = useState('monthly');
  
  // Loading states
  const [isLoadingCards, setIsLoadingCards] = useState(true);
  const [isLoadingBanks, setIsLoadingBanks] = useState(true);
  const [isLoadingCheckouts, setIsLoadingCheckouts] = useState(true);

  // Money on cards is held in the same currency as the account balance.
  const cardCurrency = currencyForClub(clubName);
  const cardCap = crsLimitForClub(CARD_MAX_BALANCE, clubName);
  const cardsTotal = cards.reduce((sum, c) => sum + Number(c.balance || 0), 0);
  const banksTotal = banks.reduce(
    (sum, b) => sum + Number((b as any).imported_balance || 0),
    0
  );
  const walletTotal = accountBalance + cardsTotal + banksTotal;
  const allFrozen = cards.length > 0 && cards.every((c) => !c.is_active);


  useEffect(() => {
    const isLoggedIn = localStorage.getItem('phoenixpay_logged_in');
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (isLoggedIn !== 'true' || !storedUser) {
      navigate('/');
      return;
    }
    const user = JSON.parse(storedUser);
    setProfileId(user.profileId);
    setUsername(user.username || '');
    setClubName(user.clubName || '');
    
    // Load data from database
    if (user.profileId) {
      loadCards(user.profileId);
      loadBanks(user.profileId);
      loadCheckouts(user.profileId);
    }
  }, [navigate]);

  const loadCards = async (pId: string) => {
    setIsLoadingCards(true);
    const cardsData = await getCards(pId);
    setCards(cardsData);
    const { data: profile } = await supabase
      .from('profiles')
      .select('balance, club_name')
      .eq('id', pId)
      .maybeSingle();
    if (profile) {
      setAccountBalance(Number((profile as any).balance) || 0);
      if ((profile as any).club_name) setClubName((profile as any).club_name);
    }
    setIsLoadingCards(false);
  };

  /** Freeze or unfreeze every card at once. */
  const handleFreezeAll = async (freeze: boolean) => {
    if (!profileId || cards.length === 0) return;
    setFreezingAll(true);
    triggerHaptic('medium');
    await supabase.from('cards').update({ is_active: !freeze }).eq('profile_id', profileId);
    await loadCards(profileId);
    setFreezingAll(false);
    toast.success(freeze ? 'All cards frozen' : 'All cards unfrozen');
  };

  const handleMoveSubmit = async () => {
    if (!profileId || !moveModal) return;
    const amount = getNumericValue(moveAmount);
    if (!moveTargetId) {
      toast.error('Choose a card to move funds to');
      return;
    }
    setMoveBusy(true);
    triggerHaptic('medium');
    const result = await moveBetweenCards(profileId, moveModal.id, moveTargetId, amount);
    setMoveBusy(false);
    if (result.ok === false) {
      toast.error(result.error);
      return;
    }
    toast.success(`Moved ${formatWithSymbol(amount, cardCurrency)} between your cards`);
    await loadCards(profileId);
    setMoveModal(null);
    setMoveAmount('');
    setMoveTargetId('');
  };

  const loadBanks = async (pId: string) => {
    setIsLoadingBanks(true);
    const banksData = await getBanks(pId);
    setBanks(banksData);
    setIsLoadingBanks(false);
  };

  const loadCheckouts = async (pId: string) => {
    setIsLoadingCheckouts(true);
    const checkoutsData = await getCheckouts(pId);
    setCheckouts(checkoutsData);
    setIsLoadingCheckouts(false);
  };

  const getSubscriptionIntervalLabel = (frequency: string) => {
    switch (frequency) {
      case 'daily': return 'day';
      case 'weekly': return 'week';
      case 'yearly': return 'year';
      default: return 'month';
    }
  };

  const generateCardNumber = () => {
    const segments = [];
    for (let i = 0; i < 4; i++) {
      segments.push(Math.floor(1000 + Math.random() * 9000).toString());
    }
    return segments.join('');
  };

  const generateAmexNumber = () => {
    const prefix = Math.random() > 0.5 ? '37' : '34';
    let rest = '';
    for (let i = 0; i < 13; i++) {
      rest += Math.floor(Math.random() * 10).toString();
    }
    return prefix + rest;
  };

  const generateCVV = (isAmex = false) => {
    if (isAmex) {
      return Math.floor(1000 + Math.random() * 9000).toString();
    }
    return Math.floor(100 + Math.random() * 900).toString();
  };

  const generateExpiry = () => {
    const now = new Date();
    const futureYear = now.getFullYear() + 3 + Math.floor(Math.random() * 3);
    const month = (Math.floor(Math.random() * 12) + 1).toString().padStart(2, '0');
    return { month, year: futureYear.toString().slice(-2) };
  };

  const validateImportKey = (key: string) => {
    const pattern = /^PPP-[A-Z]{4}-\d{4}$/;
    return pattern.test(key.toUpperCase());
  };

  const importAmexCard = async () => {
    if (!profileId) return;
    const formattedKey = importKey.toUpperCase();
    
    if (!validateImportKey(formattedKey)) {
      setImportError('Invalid key format. Use PPP-XXXX-9999');
      return;
    }

    triggerHaptic('success');
    
    const expiry = generateExpiry();
    const newCard = await createCard(
      profileId,
      'amex',
      generateAmexNumber(),
      expiry.month,
      expiry.year,
      generateCVV(true),
      username.toUpperCase(),
      AMEX_COLOR,
      'American Express',
      true
    );

    if (newCard) {
      setCards(prev => [newCard, ...prev]);
    }
    
    setShowImportModal(false);
    setImportKey('');
    setImportError('');
  };

  const updateNickname = async (cardId: string) => {
    triggerHaptic('light');
    
    const updated = await updateCard(cardId, { nickname: nicknameInput.trim() || undefined });
    if (updated) {
      setCards(prev => prev.map(c => c.id === cardId ? updated : c));
    }
    
    setShowNicknameModal(null);
    setNicknameInput('');
  };

  const handleCreateCard = async () => {
    if (!profileId) {
      toast.error('Please log in again');
      return;
    }
    triggerHaptic('success');
    
    const expiry = generateExpiry();
    const cardType = `${selectedCardType}_${selectedCardNetwork}`;
    try {
      const newCard = await createCard(
        profileId,
        cardType,
        generateCardNumber(),
        expiry.month,
        expiry.year,
        generateCVV(),
        username.toUpperCase(),
        selectedColor,
        createNickname.trim() || undefined,
        false
      );

      if (newCard) {
        setCards(prev => [newCard, ...prev]);
        toast.success('Card created!');
      } else {
        toast.error('Failed to create card');
      }
    } catch (err) {
      console.error('Card creation error:', err);
      toast.error('Failed to create card');
    }
    
    setShowCreateModal(false);
    setCreateNickname('');
    setSelectedColor(CARD_COLORS[0].gradient);
    setSelectedCardNetwork('visa');
  };

  const updateCardColor = async (cardId: string, newColor: string) => {
    triggerHaptic('light');
    
    const updated = await updateCard(cardId, { color: newColor });
    if (updated) {
      setCards(prev => prev.map(c => c.id === cardId ? updated : c));
    }
    
    setShowColorModal(null);
  };

  const handleDeleteCard = async (cardId: string) => {
    triggerHaptic('medium');
    
    const success = await deleteCardDb(cardId);
    if (success) {
      setCards(prev => prev.filter(c => c.id !== cardId));
    }
    setDeleteCardId(null);
  };

  const toggleBankReveal = (bankId: string) => {
    triggerHaptic('light');
    const newRevealed = new Set(revealedBanks);
    if (newRevealed.has(bankId)) {
      newRevealed.delete(bankId);
    } else {
      newRevealed.add(bankId);
    }
    setRevealedBanks(newRevealed);
  };

  const handleCreateBank = async () => {
    if (!profileId || !bankNameInput.trim()) return;
    
    setIsCreatingBank(true);
    triggerHaptic('success');
    
    const newBank = await createBank(profileId, bankNameInput.trim());
    if (newBank) {
      setBanks(prev => [newBank, ...prev]);
    }
    
    setShowCreateBankModal(false);
    setBankNameInput('');
    setIsCreatingBank(false);
  };

  const handleDeleteBank = async (bankId: string) => {
    triggerHaptic('medium');
    const success = await deleteBank(bankId);
    if (success) {
      setBanks(prev => prev.filter(b => b.id !== bankId));
    }
    setDeleteBankId(null);
  };

  const handleImportBank = async () => {
    if (!profileId) return;
    setImportBankError('');
    setIsImportingBank(true);
    triggerHaptic('medium');

    const result = await importBankByApiKey(profileId, importBankKey);
    if (result.ok === false) {
      setImportBankError(result.error);
      toast.error(result.error);
      setIsImportingBank(false);
      return;
    }

    setBanks(prev => [result.bank, ...prev]);
    toast.success(`${result.bank.bank_name} linked successfully`);
    setShowImportBankModal(false);
    setImportBankKey('');
    setIsImportingBank(false);
  };

  const handleCardFundsSubmit = async () => {
    if (!profileId || !cardFundsModal) return;
    const amount = getNumericValue(cardFundsAmount);
    if (!(amount > 0)) {
      toast.error('Enter an amount greater than 0');
      return;
    }
    setCardFundsBusy(true);
    triggerHaptic('medium');

    const fn = cardFundsModal.mode === 'deposit' ? depositToCard : withdrawFromCard;
    const result = await fn(profileId, cardFundsModal.card.id, amount);

    if (result.ok === false) {
      toast.error(result.error);
      setCardFundsBusy(false);
      return;
    }

    toast.success(
      cardFundsModal.mode === 'deposit'
        ? `Moved ${formatWithCurrency(amount, cardCurrency)} onto your card`
        : `Moved ${formatWithCurrency(amount, cardCurrency)} back to your account`
    );
    await loadCards(profileId);
    setCardFundsModal(null);
    setCardFundsAmount('');
    setCardFundsBusy(false);
  };

  const handleBankFundsSubmit = async () => {
    if (!profileId || !bankFundsModal) return;
    const amount = getNumericValue(bankFundsAmount);
    if (!(amount > 0)) {
      toast.error('Enter an amount greater than 0');
      return;
    }
    setIsProcessingBankFunds(true);
    triggerHaptic('medium');

    const fn = bankFundsModal.mode === 'withdraw' ? withdrawFromImportedBank : depositToImportedBank;
    const result = await fn(profileId, bankFundsModal.bank.id, amount);

    if (result.ok === false) {
      toast.error(result.error);
      setIsProcessingBankFunds(false);
      return;
    }

    toast.success(
      bankFundsModal.mode === 'withdraw'
        ? `Withdrew $${amount.toLocaleString()} from ${bankFundsModal.bank.bank_name}`
        : `Deposited $${amount.toLocaleString()} into ${bankFundsModal.bank.bank_name}`
    );
    await loadBanks(profileId);
    setBankFundsModal(null);
    setBankFundsAmount('');
    setIsProcessingBankFunds(false);
  };

  const handleSaveBankName = async (bankId: string) => {
    const trimmed = editBankNameValue.trim();
    if (!trimmed) {
      toast.error('Name cannot be empty');
      return;
    }
    triggerHaptic('light');
    const updated = await updateBank(bankId, { bank_name: trimmed });
    if (!updated) {
      toast.error('Failed to update name');
      return;
    }
    setBanks(prev => prev.map(b => (b.id === bankId ? { ...b, bank_name: updated.bank_name } : b)));
    setEditBankNameId(null);
    setEditBankNameValue('');
    toast.success('Bank name updated');
  };

  const handleSaveBankIncome = async (bankId: string) => {
    const value = getNumericValue(editBankIncomeValue);
    if (!Number.isFinite(value) || value < 0) {
      toast.error('Enter a valid amount');
      return;
    }
    triggerHaptic('light');
    const updated = await updateBank(bankId, { daily_income: value });
    if (!updated) {
      toast.error('Failed to update daily income');
      return;
    }
    setBanks(prev => prev.map(b => (b.id === bankId ? { ...b, daily_income: updated.daily_income } : b)));
    setEditBankIncomeId(null);
    setEditBankIncomeValue('');
    toast.success('Daily income updated');
  };

  const handleCreateCheckout = async () => {
    if (!profileId || !checkoutProductName.trim() || !checkoutStoreName.trim() || !checkoutPrice) return;
    
    // Check if at least one payment method is configured
    if (!hasValidPaymentMethod(checkoutPaymentMethods)) {
      triggerHaptic('error');
      return;
    }
    
    setIsCreatingCheckout(true);
    triggerHaptic('success');

    const price = parseFloat(checkoutPrice);
    if (isNaN(price) || price <= 0) {
      setIsCreatingCheckout(false);
      return;
    }
    
    const newCheckout = await createCheckout(
      profileId,
      checkoutProductName.trim(),
      price,
      'USD',
      checkoutImageUrl || undefined,
      checkoutPaymentMethods,
      checkoutStoreName.trim(),
      checkoutCategory,
      checkoutCategory === 'Subscriptions' ? checkoutBillingFrequency : undefined
    );
    
    if (newCheckout) {
      setCheckouts(prev => [newCheckout, ...prev]);
    }
    
    setShowCreateCheckoutModal(false);
    setCheckoutProductName('');
    setCheckoutStoreName('');
    setCheckoutPrice('');
    setCheckoutImageUrl(null);
    setCheckoutPaymentMethods({});
    setCheckoutCategory('Digital Products');
    setIsCreatingCheckout(false);
  };

  const handleDeleteCheckout = async (checkoutId: string) => {
    triggerHaptic('medium');
    const success = await deleteCheckout(checkoutId);
    if (success) {
      setCheckouts(prev => prev.filter(c => c.id !== checkoutId));
    }
    setDeleteCheckoutId(null);
  };

  const openEditCheckout = (checkout: Checkout) => {
    setEditCheckout(checkout);
    setEditProductName(checkout.product_name);
    setEditStoreName((checkout as any).store_name || 'My Store');
    setEditPrice(checkout.price.toString());
    setEditImageUrl(checkout.product_image_url || null);
    setEditPaymentMethods(checkout.payment_methods);
    setEditStoreLogoUrl((checkout as any).store_logo_url || null);
    setEditBgColor((checkout as any).bg_color || '#f5f5f5');
    setEditButtonColor((checkout as any).button_color || '#22c55e');
    setEditButtonTextColor((checkout as any).button_text_color || '#ffffff');
    setEditRedirectUrl((checkout as any).redirect_url || '');
    setEditStripeCheckoutUrl((checkout as any).stripe_checkout_url || '');
    setEditGpayCheckoutUrl((checkout as any).gpay_checkout_url || '');
    setEditCategory((checkout as any).category || 'Digital Products');
    setEditButtonText((checkout as any).button_text || 'Pay now');
    setEditCustomCss((checkout as any).custom_css || '');
    setEditCustomHtml((checkout as any).custom_html || '');
    setEditDesignBlocks(htmlToBlocks((checkout as any).custom_html || ''));
    setEditBillingFrequency((checkout as any).billing_frequency || 'monthly');
  };
  const handleSaveCheckout = async () => {
    if (!editCheckout || !editProductName.trim() || !editStoreName.trim() || !editPrice) return;
    setIsSavingCheckout(true);
    triggerHaptic('medium');

    const price = parseFloat(editPrice);
    if (isNaN(price) || price <= 0) { setIsSavingCheckout(false); return; }

    const generatedHtml = blocksToHtml(editDesignBlocks);
    const finalHtml = generatedHtml || editCustomHtml;

    const updated = await updateCheckout(editCheckout.id, {
      product_name: editProductName.trim(),
      price,
      product_image_url: editImageUrl,
      payment_methods: editPaymentMethods,
      store_name: editStoreName.trim(),
      store_logo_url: editStoreLogoUrl,
      bg_color: editBgColor,
      button_color: editButtonColor,
      button_text_color: editButtonTextColor,
      redirect_url: editRedirectUrl.trim() || null,
      stripe_checkout_url: editStripeCheckoutUrl.trim() || null,
      gpay_checkout_url: editGpayCheckoutUrl.trim() || null,
      category: editCategory,
      button_text: editButtonText.trim() || 'Pay now',
      custom_css: editCustomCss,
      custom_html: finalHtml,
      billing_frequency: editCategory === 'Subscriptions' ? editBillingFrequency : null,
    });

    if (updated) {
      setCheckouts(prev => prev.map(c => c.id === editCheckout.id ? updated : c));
      triggerHaptic('success');
    }

    setEditCheckout(null);
    setIsSavingCheckout(false);
  };

  const getCheckoutLink = (checkoutCode: string) => {
    return `${window.location.origin}/pay/${checkoutCode}`;
  };

  const toggleReveal = (cardId: string) => {
    triggerHaptic('light');
    const newRevealed = new Set(revealedCards);
    if (newRevealed.has(cardId)) {
      newRevealed.delete(cardId);
    } else {
      newRevealed.add(cardId);
    }
    setRevealedCards(newRevealed);
  };

  const copyToClipboard = (text: string, fieldId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldId);
    triggerHaptic('light');
    setTimeout(() => setCopiedField(null), 2000);
  };

  const formatCardNumber = (number: string, revealed: boolean, isAmex = false) => {
    if (revealed) {
      if (isAmex) {
        return `${number.slice(0, 4)} ${number.slice(4, 10)} ${number.slice(10)}`;
      }
      return number.replace(/(.{4})/g, '$1 ').trim();
    }
    if (isAmex) {
      return '•••• •••••• ' + number.slice(-5);
    }
    return '•••• •••• •••• ' + number.slice(-4);
  };

  const getCardTypeLabel = (type: string) => {
    if (type === 'amex') return 'American Express';
    const isCredit = type.includes('credit');
    const isVisa = type.includes('visa') || type === 'credit';
    const isMastercard = type.includes('mastercard') || type === 'debit';
    const network = isVisa ? 'Visa' : isMastercard ? 'Mastercard' : '';
    return `${isCredit ? 'Credit' : 'Debit'} Card${network ? ` • ${network}` : ''}`;
  };

  const openNicknameModal = (card: Card) => {
    setNicknameInput(card.nickname || '');
    setShowNicknameModal(card.id);
  };

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(price);
  };

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-foreground">Cards & Banks</h1>
          <div className="flex items-center gap-1">
            {activeTab === 'cards' && (
              <>
                <HapticButton 
                  variant="ghost" 
                  size="icon" 
                  onClick={() => setShowImportModal(true)} 
                  className="rounded-full"
                  title="Import AMEX"
                >
                  <Download className="w-5 h-5" />
                </HapticButton>
                <HapticButton 
                  variant="ghost" 
                  size="icon" 
                  onClick={() => setShowCreateModal(true)} 
                  className="rounded-full"
                >
                  <Plus className="w-5 h-5" />
                </HapticButton>
              </>
            )}
            {activeTab === 'banks' && (
              <>
                <HapticButton
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowImportBankModal(true)}
                  className="rounded-full"
                  title="Import bank via API key"
                >
                  <Download className="w-5 h-5" />
                </HapticButton>
                <HapticButton
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowCreateBankModal(true)}
                  className="rounded-full"
                  title="Create custom bank"
                >
                  <Plus className="w-5 h-5" />
                </HapticButton>
              </>
            )}
            {activeTab === 'checkout' && isBusiness && (
              <HapticButton 
                variant="ghost" 
                size="icon" 
                onClick={() => setShowCreateCheckoutModal(true)} 
                className="rounded-full"
              >
                <Plus className="w-5 h-5" />
              </HapticButton>
            )}
          </div>
        </div>

        {/* Tabs */}
        <Tabs
          value={!isBusiness && activeTab === 'checkout' ? 'cards' : activeTab}
          onValueChange={setActiveTab}
          className="w-full"
        >
          <TabsList className={`grid w-full ${isBusiness ? 'grid-cols-3' : 'grid-cols-2'} rounded-xl`}>
            <TabsTrigger value="cards" className="rounded-lg text-xs">
              <CreditCard className="w-4 h-4 mr-1" />
              Cards
            </TabsTrigger>
            <TabsTrigger value="banks" className="rounded-lg text-xs">
              <Building2 className="w-4 h-4 mr-1" />
              Banks
            </TabsTrigger>
            {isBusiness && (
              <TabsTrigger value="checkout" className="rounded-lg text-xs">
                <ShoppingBag className="w-4 h-4 mr-1" />
                Checkout
              </TabsTrigger>
            )}
          </TabsList>

          {/* Cards Tab */}
          <TabsContent value="cards" className="mt-4">
            {isLoadingCards ? (
              <CardsLoadingSkeleton />
            ) : cards.length === 0 ? (
              <div className="text-center py-16 animate-fade-in-up">
                <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
                  <CreditCard className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="font-semibold text-foreground">No Virtual Cards</p>
                <p className="text-sm text-muted-foreground mt-1 mb-6">Create your first virtual card</p>
                <div className="flex flex-col gap-3 max-w-xs mx-auto">
                  <HapticButton 
                    className="gradient-primary rounded-xl px-6 h-12"
                    onClick={() => setShowCreateModal(true)}
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create Card
                  </HapticButton>
                  <HapticButton 
                    variant="outline"
                    className="rounded-xl px-6 h-12"
                    onClick={() => setShowImportModal(true)}
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Import AMEX Card
                  </HapticButton>
                </div>
              </div>
            ) : (
              <div className={stacked ? 'pb-2' : 'space-y-6'}>
                {stacked && (
                  <p className="text-xs text-muted-foreground text-center mb-3">
                    Tap a card to open it
                  </p>
                )}
                {cards.map((card, index) => {
                  const isRevealed = revealedCards.has(card.id);
                  const isAmex = card.type === 'amex';
                  const isOpen = !stacked || activeCardId === card.id;
                  return (
                    <div 
                      key={card.id} 
                      className="animate-fade-in-up transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        animationDelay: `${index * 0.1}s`,
                        marginTop: stacked ? (index === 0 ? 0 : isOpen ? 20 : -132) : undefined,
                        zIndex: isOpen ? 40 : index,
                        position: stacked ? 'relative' : undefined,
                        transform: stacked && isOpen ? 'scale(1)' : stacked ? 'scale(0.97)' : undefined,
                      }}
                      onClick={() => {
                        if (!stacked) return;
                        triggerHaptic('light');
                        setActiveCardId((prev) => (prev === card.id ? null : card.id));
                      }}
                    >

                      {/* Card Visual */}
                      <div className={`relative rounded-2xl p-6 bg-gradient-to-br ${card.color} text-white shadow-xl overflow-hidden ${!card.is_active ? 'opacity-60 grayscale' : ''}`}>
                        {/* Frozen overlay */}
                        {!card.is_active && (
                          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/20 backdrop-blur-[1px] rounded-2xl">
                            <div className="flex items-center gap-2 bg-black/40 px-4 py-2 rounded-full">
                              <Snowflake className="w-5 h-5 text-blue-200" />
                              <span className="text-sm font-semibold text-white">Frozen</span>
                            </div>
                          </div>
                        )}
                        {/* Background Pattern */}
                        <div className="absolute inset-0 opacity-10">
                          <div className="absolute -right-8 -top-8 w-32 h-32 rounded-full border-4 border-white" />
                          <div className="absolute -right-4 -top-4 w-24 h-24 rounded-full border-4 border-white" />
                        </div>
                        
                        <div className="relative space-y-6">
                          {/* Card Header */}
                          <div className="flex items-start justify-between">
                            <div>
                              <p className="text-xs opacity-75 uppercase tracking-wider">
                                {isAmex ? 'American Express' : 'PhonixPay'}
                              </p>
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-medium">
                                  {card.nickname || getCardTypeLabel(card.type)}
                                </p>
                                <HapticButton 
                                  variant="ghost" 
                                  size="icon"
                                  className="text-white hover:bg-white/20 rounded-full h-6 w-6"
                                  onClick={() => openNicknameModal(card)}
                                >
                                  <Pencil className="w-3 h-3" />
                                </HapticButton>
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {!isAmex && (
                                <HapticButton 
                                  variant="ghost" 
                                  size="icon"
                                  className="text-white hover:bg-white/20 rounded-full h-8 w-8"
                                  onClick={() => setShowColorModal(card.id)}
                                >
                                  <Palette className="w-4 h-4" />
                                </HapticButton>
                              )}
                              <HapticButton 
                                variant="ghost" 
                                size="icon"
                                className="text-white hover:bg-white/20 rounded-full h-8 w-8"
                                onClick={() => toggleReveal(card.id)}
                              >
                                {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </HapticButton>
                              <HapticButton 
                                variant="ghost" 
                                size="icon"
                                className="text-white hover:bg-white/20 rounded-full h-8 w-8"
                                onClick={() => setDeleteCardId(card.id)}
                              >
                                <Trash2 className="w-4 h-4" />
                              </HapticButton>
                            </div>
                          </div>

                          {/* Card Number */}
                          <div 
                            className="flex items-center gap-2 cursor-pointer group"
                            onClick={() => isRevealed && copyToClipboard(card.card_number, `num_${card.id}`)}
                          >
                            <p className="text-xl font-mono tracking-wider">
                              {formatCardNumber(card.card_number, isRevealed, isAmex)}
                            </p>
                            {isRevealed && (
                              copiedField === `num_${card.id}` ? (
                                <Check className="w-4 h-4 text-green-300" />
                              ) : (
                                <Copy className="w-4 h-4 opacity-0 group-hover:opacity-75 transition-opacity" />
                              )
                            )}
                          </div>

                          {/* Card Footer */}
                          <div className="flex items-end justify-between">
                            <div>
                              <p className="text-xs opacity-75 uppercase">Card Holder</p>
                              <p className="font-medium">{card.cardholder_name}</p>
                            </div>
                            <div className="flex gap-6 items-end">
                              <div>
                                <p className="text-xs opacity-75 uppercase">Expires</p>
                                <p className="font-medium font-mono">{card.expiry_month}/{card.expiry_year}</p>
                              </div>
                              <div 
                                className="cursor-pointer group"
                                onClick={() => isRevealed && copyToClipboard(card.cvv, `cvv_${card.id}`)}
                              >
                                <p className="text-xs opacity-75 uppercase">{isAmex ? 'CID' : 'CVV'}</p>
                                <div className="flex items-center gap-1">
                                  <p className="font-medium font-mono">
                                    {isRevealed ? card.cvv : (isAmex ? '••••' : '•••')}
                                  </p>
                                  {isRevealed && (
                                    copiedField === `cvv_${card.id}` ? (
                                      <Check className="w-3 h-3 text-green-300" />
                                    ) : (
                                      <Copy className="w-3 h-3 opacity-50 group-hover:opacity-100 transition-opacity" />
                                    )
                                  )}
                                </div>
                              </div>
                              {/* Card Network Logo */}
                              {isAmex ? (
                                <div className="text-right">
                                  <span className="text-xs font-bold tracking-widest opacity-90">AMEX</span>
                                </div>
                              ) : (card.type.includes('visa') || card.type === 'credit') ? (
                                <div className="flex flex-col items-end">
                                  <span className="text-[10px] opacity-60 uppercase">Visa</span>
                                  <span className="text-lg font-bold italic tracking-tight leading-none">VISA</span>
                                </div>
                              ) : (
                                <div className="flex flex-col items-end">
                                  <span className="text-[10px] opacity-60 uppercase">Mastercard</span>
                                  <div className="flex -space-x-1.5">
                                    <div className="w-5 h-5 rounded-full bg-red-500 opacity-90" />
                                    <div className="w-5 h-5 rounded-full bg-yellow-400 opacity-80" />
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {isOpen && (
                      <>
                      {/* Card Details & Freeze Toggle */}
                      <div className="mt-3 px-2 flex items-center justify-between animate-fade-in">

                        <div className="flex items-center gap-3">
                          <p className="text-xs text-muted-foreground">
                            {card.is_imported ? 'Imported' : 'Created'} {new Date(card.created_at).toLocaleDateString()}
                          </p>
                          {card.type !== 'amex' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary capitalize">
                              {card.type}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">{card.is_active ? 'Active' : 'Frozen'}</span>
                          <Switch
                            checked={card.is_active}
                            onCheckedChange={async (checked) => {
                              const updated = await updateCard(card.id, { is_active: checked });
                              if (updated) {
                                setCards(prev => prev.map(c => c.id === card.id ? updated : c));
                                triggerHaptic(checked ? 'success' : 'medium');
                              }
                            }}
                          />
                        </div>
                      </div>

                      {/* Card Balance */}
                      <div className="mt-3 rounded-2xl glass-card p-4 flex items-center justify-between gap-3 flex-wrap" onClick={(e) => e.stopPropagation()}>
                        <div>
                          <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Card balance</p>
                          <p className="text-xl font-bold text-foreground tabular-nums">
                            {formatWithCurrency(Number(card.balance || 0), cardCurrency)}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Holds up to {formatWithCurrency(cardCap, cardCurrency)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <HapticButton
                            variant="outline"
                            className="rounded-xl h-10 text-xs"
                            onClick={() => { setCardFundsAmount(''); setCardFundsModal({ card, mode: 'deposit' }); }}
                          >
                            <ArrowDownToLine className="w-4 h-4 mr-1" /> Add funds
                          </HapticButton>
                          <HapticButton
                            variant="outline"
                            className="rounded-xl h-10 text-xs"
                            onClick={() => { setCardFundsAmount(''); setCardFundsModal({ card, mode: 'withdraw' }); }}
                          >
                            <ArrowUpFromLine className="w-4 h-4 mr-1" /> Withdraw
                          </HapticButton>
                        </div>
                      </div>
                      </>
                      )}
                    </div>

                  );
                })}

                {/* Add Card Buttons */}
                <div className="flex gap-3">
                  <HapticButton 
                    variant="outline"
                    className="flex-1 h-14 rounded-2xl glass-card border-dashed"
                    onClick={() => setShowCreateModal(true)}
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create
                  </HapticButton>
                  <HapticButton 
                    variant="outline"
                    className="flex-1 h-14 rounded-2xl glass-card border-dashed"
                    onClick={() => setShowImportModal(true)}
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Import AMEX
                  </HapticButton>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Banks Tab */}
          <TabsContent value="banks" className="mt-4">
            {isLoadingBanks ? (
              <BanksLoadingSkeleton />
            ) : banks.length === 0 ? (
              <div className="text-center py-16 animate-fade-in-up">
                <div className="w-20 h-20 mx-auto rounded-full bg-muted flex items-center justify-center mb-4">
                  <Building2 className="w-10 h-10 text-muted-foreground" />
                </div>
                <p className="font-semibold text-foreground">No Banks</p>
                <p className="text-sm text-muted-foreground mt-1 mb-6">
                  Import a bank with an API key, or create your own
                </p>
                <div className="flex gap-2 justify-center">
                  <HapticButton
                    className="gradient-primary rounded-xl px-6 h-12"
                    onClick={() => setShowImportBankModal(true)}
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Import Bank
                  </HapticButton>
                  <HapticButton
                    variant="outline"
                    className="rounded-xl px-6 h-12"
                    onClick={() => setShowCreateBankModal(true)}
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create
                  </HapticButton>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {banks.map((bank, index) => {
                  const isRevealed = revealedBanks.has(bank.id);
                  const isImported = bank.is_imported;
                  const gradient = isImported
                    ? 'from-indigo-600 to-violet-800'
                    : 'from-emerald-600 to-teal-800';
                  return (
                    <div
                      key={bank.id}
                      className="animate-fade-in-up"
                      style={{ animationDelay: `${index * 0.1}s` }}
                    >
                      <div className={`rounded-2xl p-5 bg-gradient-to-br ${gradient} text-white shadow-xl`}>
                        <div className="flex items-start justify-between mb-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center">
                              <Building2 className="w-5 h-5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              {editBankNameId === bank.id ? (
                                <div className="flex items-center gap-1">
                                  <Input
                                    autoFocus
                                    value={editBankNameValue}
                                    onChange={(e) => setEditBankNameValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveBankName(bank.id);
                                      if (e.key === 'Escape') {
                                        setEditBankNameId(null);
                                        setEditBankNameValue('');
                                      }
                                    }}
                                    className="h-8 rounded-md bg-white/20 border-white/30 text-white placeholder:text-white/60 text-base font-bold"
                                    maxLength={50}
                                  />
                                  <HapticButton
                                    variant="ghost"
                                    size="icon"
                                    className="text-white hover:bg-white/20 rounded-full h-7 w-7 flex-shrink-0"
                                    onClick={() => handleSaveBankName(bank.id)}
                                  >
                                    <Check className="w-4 h-4" />
                                  </HapticButton>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <p className="font-bold text-lg truncate">{bank.bank_name}</p>
                                  <HapticButton
                                    variant="ghost"
                                    size="icon"
                                    className="text-white/80 hover:text-white hover:bg-white/20 rounded-full h-6 w-6 flex-shrink-0"
                                    onClick={() => {
                                      setEditBankNameId(bank.id);
                                      setEditBankNameValue(bank.bank_name);
                                    }}
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </HapticButton>
                                </div>
                              )}
                              <p className="text-xs opacity-75">
                                {isImported ? 'Imported via API' : 'Custom Bank'}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <HapticButton
                              variant="ghost"
                              size="icon"
                              className="text-white hover:bg-white/20 rounded-full h-8 w-8"
                              onClick={() => toggleBankReveal(bank.id)}
                            >
                              {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </HapticButton>
                            <HapticButton
                              variant="ghost"
                              size="icon"
                              className="text-white hover:bg-white/20 rounded-full h-8 w-8"
                              onClick={() => setDeleteBankId(bank.id)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </HapticButton>
                          </div>
                        </div>

                        {isImported ? (
                          <div className="space-y-3">
                            {/* Imported bank balance + daily income */}
                            <div className="grid grid-cols-2 gap-2">
                              <div className="bg-white/10 rounded-xl p-3">
                                <p className="text-[10px] opacity-75 uppercase mb-1 flex items-center gap-1">
                                  <Wallet className="w-3 h-3" /> Balance
                                </p>
                                <p className="text-xl font-bold tabular-nums truncate">
                                  ${Number(bank.imported_balance).toLocaleString()}
                                </p>
                              </div>
                              <div className="bg-white/10 rounded-xl p-3">
                                <p className="text-[10px] opacity-75 uppercase mb-1 flex items-center gap-1">
                                  <Calendar className="w-3 h-3" /> Daily Income
                                </p>
                                <p className="text-xl font-bold tabular-nums truncate">
                                  ${Number(bank.daily_income ?? 0).toLocaleString()}
                                </p>
                              </div>
                            </div>

                            {/* API Key (read-only) */}
                            <div>
                              <p className="text-xs opacity-75 uppercase mb-1">API Key</p>
                              <div
                                className="flex items-center gap-2 cursor-pointer group bg-white/10 rounded-lg px-3 py-2"
                                onClick={() => isRevealed && copyToClipboard(bank.api_key, `api_${bank.id}`)}
                              >
                                <Key className="w-4 h-4 opacity-75" />
                                <p className="font-mono text-sm flex-1 truncate">
                                  {isRevealed ? bank.api_key : '••••••••••••••••••••••••'}
                                </p>
                                {isRevealed && (
                                  copiedField === `api_${bank.id}` ? (
                                    <Check className="w-4 h-4 text-green-300" />
                                  ) : (
                                    <Copy className="w-4 h-4 opacity-50 group-hover:opacity-100" />
                                  )
                                )}
                              </div>
                            </div>

                            {/* Withdraw / Deposit actions */}
                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <HapticButton
                                className="bg-white text-indigo-700 hover:bg-white/90 rounded-xl h-11 font-semibold"
                                onClick={() => {
                                  setBankFundsModal({ bank, mode: 'withdraw' });
                                  setBankFundsAmount('');
                                }}
                              >
                                <ArrowDownToLine className="w-4 h-4 mr-1.5" />
                                Withdraw
                              </HapticButton>
                              <HapticButton
                                className="bg-white/20 text-white hover:bg-white/30 rounded-xl h-11 font-semibold border border-white/30"
                                onClick={() => {
                                  setBankFundsModal({ bank, mode: 'deposit' });
                                  setBankFundsAmount('');
                                }}
                              >
                                <ArrowUpFromLine className="w-4 h-4 mr-1.5" />
                                Deposit
                              </HapticButton>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {/* API Key */}
                            <div>
                              <p className="text-xs opacity-75 uppercase mb-1">API Key</p>
                              <div
                                className="flex items-center gap-2 cursor-pointer group bg-white/10 rounded-lg px-3 py-2"
                                onClick={() => isRevealed && copyToClipboard(bank.api_key, `api_${bank.id}`)}
                              >
                                <Key className="w-4 h-4 opacity-75" />
                                <p className="font-mono text-sm flex-1 truncate">
                                  {isRevealed ? bank.api_key : '••••••••••••••••••••••••••••••••'}
                                </p>
                                {isRevealed && (
                                  copiedField === `api_${bank.id}` ? (
                                    <Check className="w-4 h-4 text-green-300" />
                                  ) : (
                                    <Copy className="w-4 h-4 opacity-50 group-hover:opacity-100" />
                                  )
                                )}
                              </div>
                            </div>

                            {/* Secret Key */}
                            <div>
                              <p className="text-xs opacity-75 uppercase mb-1">Secret Key</p>
                              <div
                                className="flex items-center gap-2 cursor-pointer group bg-white/10 rounded-lg px-3 py-2"
                                onClick={() => isRevealed && bank.secret_key && copyToClipboard(bank.secret_key, `secret_${bank.id}`)}
                              >
                                <Key className="w-4 h-4 opacity-75" />
                                <p className="font-mono text-sm flex-1 truncate">
                                  {isRevealed ? (bank.secret_key ?? '—') : '••••••••••••••••••••••••••••••••'}
                                </p>
                                {isRevealed && (
                                  copiedField === `secret_${bank.id}` ? (
                                    <Check className="w-4 h-4 text-green-300" />
                                  ) : (
                                    <Copy className="w-4 h-4 opacity-50 group-hover:opacity-100" />
                                  )
                                )}
                              </div>
                            </div>

                            {/* Expiry & CVV */}
                            <div className="flex gap-4">
                              <div className="flex-1">
                                <p className="text-xs opacity-75 uppercase mb-1">Expiry Date</p>
                                <div
                                  className="flex items-center gap-2 cursor-pointer group bg-white/10 rounded-lg px-3 py-2"
                                  onClick={() => isRevealed && bank.expiry_date && copyToClipboard(bank.expiry_date, `exp_${bank.id}`)}
                                >
                                  <p className="font-mono text-sm">
                                    {isRevealed ? (bank.expiry_date ?? '—') : '••/••'}
                                  </p>
                                  {isRevealed && (
                                    copiedField === `exp_${bank.id}` ? (
                                      <Check className="w-3 h-3 text-green-300" />
                                    ) : (
                                      <Copy className="w-3 h-3 opacity-50 group-hover:opacity-100" />
                                    )
                                  )}
                                </div>
                              </div>
                              <div className="flex-1">
                                <p className="text-xs opacity-75 uppercase mb-1">CVV</p>
                                <div
                                  className="flex items-center gap-2 cursor-pointer group bg-white/10 rounded-lg px-3 py-2"
                                  onClick={() => isRevealed && bank.cvv && copyToClipboard(bank.cvv, `cvv_${bank.id}`)}
                                >
                                  <p className="font-mono text-sm">
                                    {isRevealed ? (bank.cvv ?? '—') : '•••'}
                                  </p>
                                  {isRevealed && (
                                    copiedField === `cvv_${bank.id}` ? (
                                      <Check className="w-3 h-3 text-green-300" />
                                    ) : (
                                      <Copy className="w-3 h-3 opacity-50 group-hover:opacity-100" />
                                    )
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-2 px-2">
                        {isImported ? 'Imported' : 'Created'} {new Date(bank.created_at).toLocaleDateString()}
                      </p>
                    </div>
                  );
                })}

                <div className="grid grid-cols-2 gap-2">
                  <HapticButton
                    variant="outline"
                    className="h-14 rounded-2xl glass-card border-dashed"
                    onClick={() => setShowImportBankModal(true)}
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Import Bank
                  </HapticButton>
                  <HapticButton
                    variant="outline"
                    className="h-14 rounded-2xl glass-card border-dashed"
                    onClick={() => setShowCreateBankModal(true)}
                  >
                    <Plus className="w-5 h-5 mr-2" />
                    Create Bank
                  </HapticButton>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Checkout Tab */}
          <TabsContent value="checkout" className="mt-4">
            {isLoadingCheckouts ? (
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
                        <p className="text-xs text-muted-foreground mt-1">{checkout.category === 'Subscriptions' ? `Subscription · billed every ${getSubscriptionIntervalLabel((checkout as any).billing_frequency || 'monthly')}` : checkout.category}</p>
                        <p className="text-xs text-muted-foreground mt-1">Code: {checkout.checkout_code}</p>
                      </div>
                      <div className="flex flex-col gap-1">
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
                        onClick={() => window.open(getCheckoutLink(checkout.checkout_code), '_blank')}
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
          </TabsContent>
        </Tabs>
      </div>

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
              <HapticButton className="flex-1 h-12 rounded-xl gradient-primary" onClick={() => window.open(getCheckoutLink(qrCheckout.checkout_code), '_blank')}>
                Open Checkout
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Create Card Modal */}
      {showCreateModal && (
        <div 
          className="fixed inset-0 bg-black/50 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setShowCreateModal(false)}
        >
          <div 
            className="bg-background rounded-t-2xl sm:rounded-2xl p-6 w-full sm:max-w-sm space-y-6 animate-scale-in max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <CreditCard className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Create Virtual Card</h2>
              <p className="text-sm text-muted-foreground mt-1">Choose your card type</p>
            </div>

            {/* Nickname Input */}
            <div className="space-y-2">
              <Label htmlFor="nickname" className="text-sm font-medium">
                Card Nickname (optional)
              </Label>
              <Input
                id="nickname"
                placeholder="e.g., Shopping, Subscriptions"
                value={createNickname}
                onChange={(e) => setCreateNickname(e.target.value)}
                className="h-12 rounded-xl"
                maxLength={30}
              />
            </div>

            {/* Color Selection */}
            <div className="space-y-2">
              <Label className="text-sm font-medium">Card Color</Label>
              <div className="grid grid-cols-5 gap-2">
                {CARD_COLORS.map((colorOption) => (
                  <button
                    key={colorOption.id}
                    onClick={() => setSelectedColor(colorOption.gradient)}
                    className={`aspect-square rounded-lg bg-gradient-to-br ${colorOption.gradient} transition-all ${
                      selectedColor === colorOption.gradient ? 'ring-2 ring-offset-2 ring-primary scale-110' : 'hover:scale-105'
                    }`}
                    title={colorOption.name}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <Label className="text-sm font-medium">Card Type</Label>
              <div className="grid grid-cols-2 gap-3">
                <HapticButton
                  variant={selectedCardType === 'debit' ? 'default' : 'outline'}
                  className={`h-14 rounded-xl justify-center gap-2 ${
                    selectedCardType === 'debit' ? 'gradient-primary' : 'glass-card'
                  }`}
                  onClick={() => setSelectedCardType('debit')}
                >
                  <CreditCard className={`w-4 h-4 ${selectedCardType === 'debit' ? 'text-white' : 'text-primary'}`} />
                  <span className={`font-semibold text-sm ${selectedCardType === 'debit' ? 'text-white' : 'text-foreground'}`}>
                    Debit
                  </span>
                </HapticButton>

                <HapticButton
                  variant={selectedCardType === 'credit' ? 'default' : 'outline'}
                  className={`h-14 rounded-xl justify-center gap-2 ${
                    selectedCardType === 'credit' ? 'gradient-primary' : 'glass-card'
                  }`}
                  onClick={() => setSelectedCardType('credit')}
                >
                  <CreditCard className={`w-4 h-4 ${selectedCardType === 'credit' ? 'text-white' : 'text-primary'}`} />
                  <span className={`font-semibold text-sm ${selectedCardType === 'credit' ? 'text-white' : 'text-foreground'}`}>
                    Credit
                  </span>
                </HapticButton>
              </div>
            </div>

            <div className="space-y-3">
              <Label className="text-sm font-medium">Card Network</Label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setSelectedCardNetwork('visa')}
                  className={`h-14 rounded-xl border-2 flex items-center justify-center transition-all ${
                    selectedCardNetwork === 'visa' ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border hover:border-primary/30'
                  }`}
                >
                  <span className="text-lg font-bold italic tracking-tight text-[#1a1f71]">VISA</span>
                </button>
                <button
                  onClick={() => setSelectedCardNetwork('mastercard')}
                  className={`h-14 rounded-xl border-2 flex items-center justify-center transition-all ${
                    selectedCardNetwork === 'mastercard' ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border hover:border-primary/30'
                  }`}
                >
                  <div className="flex -space-x-1.5">
                    <div className="w-6 h-6 rounded-full bg-red-500 opacity-90" />
                    <div className="w-6 h-6 rounded-full bg-yellow-400 opacity-80" />
                  </div>
                </button>
              </div>
            </div>

            <div className="flex gap-3">
              <HapticButton 
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowCreateModal(false);
                  setCreateNickname('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton 
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleCreateCard}
              >
                Create
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Import AMEX Modal */}
      {showImportModal && (
        <div 
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setShowImportModal(false);
            setImportKey('');
            setImportError('');
          }}
        >
          <div 
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-6 animate-scale-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-slate-600/10 flex items-center justify-center mb-4">
                <CreditCard className="w-8 h-8 text-slate-600" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Import American Express</h2>
              <p className="text-sm text-muted-foreground mt-1">Enter your import key</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="importKey" className="text-sm font-medium">
                Import Key
              </Label>
              <Input
                id="importKey"
                placeholder="PPP-XXXX-9999"
                value={importKey}
                onChange={(e) => {
                  setImportKey(e.target.value.toUpperCase());
                  setImportError('');
                }}
                className="h-12 rounded-xl font-mono text-center tracking-wider"
                maxLength={13}
              />
              <p className="text-xs text-muted-foreground text-center">
                Format: PPP-XXXX-9999 (e.g., PPP-ABCD-1234)
              </p>
              {importError && (
                <p className="text-sm text-destructive text-center font-medium">{importError}</p>
              )}
            </div>

            <div className="flex gap-3">
              <HapticButton 
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowImportModal(false);
                  setImportKey('');
                  setImportError('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton 
                className="flex-1 h-12 rounded-xl bg-slate-700 hover:bg-slate-600 text-white"
                onClick={importAmexCard}
                disabled={!importKey}
              >
                Import
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Edit Nickname Modal */}
      {showNicknameModal && (
        <div 
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setShowNicknameModal(null);
            setNicknameInput('');
          }}
        >
          <div 
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-6 animate-scale-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Pencil className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Edit Nickname</h2>
              <p className="text-sm text-muted-foreground mt-1">Give your card a custom name</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="editNickname" className="text-sm font-medium">
                Card Nickname
              </Label>
              <Input
                id="editNickname"
                placeholder="e.g., Shopping, Subscriptions"
                value={nicknameInput}
                onChange={(e) => setNicknameInput(e.target.value)}
                className="h-12 rounded-xl"
                maxLength={30}
              />
            </div>

            <div className="flex gap-3">
              <HapticButton 
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowNicknameModal(null);
                  setNicknameInput('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton 
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={() => showNicknameModal && updateNickname(showNicknameModal)}
              >
                Save
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Color Picker Modal */}
      {showColorModal && (
        <div 
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowColorModal(null)}
        >
          <div 
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-6 animate-scale-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Palette className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Choose Card Color</h2>
              <p className="text-sm text-muted-foreground mt-1">Personalize your card</p>
            </div>

            <div className="grid grid-cols-5 gap-3">
              {CARD_COLORS.map((colorOption) => {
                const currentCard = cards.find(c => c.id === showColorModal);
                const isSelected = currentCard?.color === colorOption.gradient;
                return (
                  <button
                    key={colorOption.id}
                    onClick={() => updateCardColor(showColorModal, colorOption.gradient)}
                    className={`aspect-square rounded-xl bg-gradient-to-br ${colorOption.gradient} transition-all ${
                      isSelected ? 'ring-2 ring-offset-2 ring-primary scale-110' : 'hover:scale-105'
                    }`}
                    title={colorOption.name}
                  />
                );
              })}
            </div>

            <HapticButton 
              variant="outline"
              className="w-full h-12 rounded-xl"
              onClick={() => setShowColorModal(null)}
            >
              Close
            </HapticButton>
          </div>
        </div>
      )}

      {/* Import Bank Modal */}
      {showImportBankModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setShowImportBankModal(false);
            setImportBankKey('');
            setImportBankError('');
          }}
        >
          <div
            className="bg-background rounded-2xl p-6 w-full max-w-md space-y-5 animate-scale-in max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-indigo-500/10 flex items-center justify-center mb-4">
                <Download className="w-8 h-8 text-indigo-500" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Import Bank</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Link an existing bank using its API key
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="importBankKey" className="text-sm font-medium">
                API Key
              </Label>
              <Input
                id="importBankKey"
                placeholder="Enter your API key"
                value={importBankKey}
                onChange={(e) => {
                  setImportBankKey(e.target.value);
                  if (importBankError) setImportBankError('');
                }}
                className="h-12 rounded-xl font-mono text-sm"
                autoComplete="off"
                spellCheck={false}
              />
              {importBankError && (
                <div className="flex items-start gap-2 text-sm text-destructive">
                  <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{importBankError}</span>
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-muted/50 space-y-2">
              <p className="text-sm font-medium text-foreground">Supported Clubs</p>
              <div className="flex flex-wrap gap-1.5">
                {SUPPORTED_BANK_CLUBS.map(({ prefix, club }) => (
                  <span
                    key={prefix}
                    className="text-xs bg-background border rounded-md px-2 py-0.5 text-foreground"
                  >
                    {club}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowImportBankModal(false);
                  setImportBankKey('');
                  setImportBankError('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleImportBank}
                disabled={!importBankKey.trim() || isImportingBank}
              >
                {isImportingBank ? 'Verifying...' : 'Import'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Bank Withdraw / Deposit Modal */}
      {cardFundsModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => { setCardFundsModal(null); setCardFundsAmount(''); }}
        >
          <div
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4">
                <Wallet className="w-8 h-8 text-primary" />
              </div>
              <h2 className="text-xl font-bold text-foreground">
                {cardFundsModal.mode === 'deposit' ? 'Add funds to card' : 'Withdraw from card'}
              </h2>
              <p className="text-sm text-muted-foreground mt-1 tabular-nums">
                Card balance: {formatWithCurrency(Number(cardFundsModal.card.balance || 0), cardCurrency)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Account balance: {formatWithCurrency(accountBalance, cardCurrency)}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="cardFundsAmount" className="text-sm font-medium">Amount ({cardCurrency.code})</Label>
                <button
                  type="button"
                  className="text-xs font-semibold text-primary hover:underline"
                  onClick={() => {
                    const cardBal = Number(cardFundsModal.card.balance || 0);
                    const max = cardFundsModal.mode === 'deposit'
                      ? Math.max(0, Math.min(accountBalance, cardCap - cardBal))
                      : Math.max(0, cardBal);
                    const rounded = Math.floor(max * 100) / 100;
                    setCardFundsAmount(formatNumberWithCommas(String(rounded)));
                  }}
                >
                  Max
                </button>
              </div>
              <Input
                id="cardFundsAmount"
                inputMode="decimal"
                placeholder="0.00"
                value={cardFundsAmount}
                onChange={(e) => setCardFundsAmount(formatNumberWithCommas(e.target.value))}
                className="h-14 rounded-xl text-xl font-semibold tabular-nums"
              />
              <p className="text-xs text-muted-foreground">
                Cards hold up to {formatWithCurrency(cardCap, cardCurrency)}.
              </p>
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => { setCardFundsModal(null); setCardFundsAmount(''); }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleCardFundsSubmit}
                disabled={!cardFundsAmount || cardFundsBusy}
              >
                {cardFundsBusy ? 'Processing...' : cardFundsModal.mode === 'deposit' ? 'Add funds' : 'Withdraw'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {bankFundsModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setBankFundsModal(null);
            setBankFundsAmount('');
          }}
        >
          <div
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-center">
              <div className={`w-16 h-16 mx-auto rounded-full flex items-center justify-center mb-4 ${
                bankFundsModal.mode === 'withdraw' ? 'bg-emerald-500/10' : 'bg-indigo-500/10'
              }`}>
                {bankFundsModal.mode === 'withdraw' ? (
                  <ArrowDownToLine className="w-8 h-8 text-emerald-600" />
                ) : (
                  <ArrowUpFromLine className="w-8 h-8 text-indigo-600" />
                )}
              </div>
              <h2 className="text-xl font-bold text-foreground">
                {bankFundsModal.mode === 'withdraw' ? 'Withdraw from' : 'Deposit to'} {bankFundsModal.bank.bank_name}
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {bankFundsModal.mode === 'withdraw'
                  ? `Bank balance: $${Number(bankFundsModal.bank.imported_balance).toLocaleString()}`
                  : 'Move funds from your PhonixPay account into this bank'}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fundsAmount" className="text-sm font-medium">Amount</Label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-lg font-semibold">$</span>
                <Input
                  id="fundsAmount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={bankFundsAmount}
                  onChange={(e) => setBankFundsAmount(formatNumberWithCommas(e.target.value))}
                  className="h-14 rounded-xl pl-9 text-xl font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setBankFundsModal(null);
                  setBankFundsAmount('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleBankFundsSubmit}
                disabled={!bankFundsAmount || isProcessingBankFunds}
              >
                {isProcessingBankFunds
                  ? 'Processing...'
                  : bankFundsModal.mode === 'withdraw' ? 'Withdraw' : 'Deposit'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {/* Create Bank Modal */}
      {showCreateBankModal && (
        <div 
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setShowCreateBankModal(false);
            setBankNameInput('');
          }}
        >
          <div 
            className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-6 animate-scale-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/10 flex items-center justify-center mb-4">
                <Building2 className="w-8 h-8 text-emerald-500" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Create Bank</h2>
              <p className="text-sm text-muted-foreground mt-1">Your custom bank with API credentials</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="bankName" className="text-sm font-medium">
                Bank Name
              </Label>
              <Input
                id="bankName"
                placeholder="e.g., My Private Bank"
                value={bankNameInput}
                onChange={(e) => setBankNameInput(e.target.value)}
                className="h-12 rounded-xl"
                maxLength={50}
              />
            </div>

            <div className="p-4 rounded-xl bg-muted/50 space-y-2">
              <p className="text-sm font-medium text-foreground">You'll receive:</p>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li className="flex items-center gap-2">
                  <Key className="w-4 h-4 text-primary" />
                  API Key (pk_live_...)
                </li>
                <li className="flex items-center gap-2">
                  <Key className="w-4 h-4 text-primary" />
                  Secret Key (sk_live_...)
                </li>
                <li className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-primary" />
                  Expiry Date & CVV
                </li>
              </ul>
            </div>

            <div className="flex gap-3">
              <HapticButton 
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowCreateBankModal(false);
                  setBankNameInput('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton 
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleCreateBank}
                disabled={!bankNameInput.trim() || isCreatingBank}
              >
                {isCreatingBank ? 'Creating...' : 'Create'}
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
            setShowCreateCheckoutModal(false);
            setCheckoutProductName('');
            setCheckoutStoreName('');
            setCheckoutPrice('');
            setCheckoutImageUrl(null);
            setCheckoutPaymentMethods({});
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
                  Price (USD) *
                </Label>
                <Input
                  id="price"
                  type="number"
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
                  <Label className="text-sm font-medium">Billing Frequency *</Label>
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
                clubName={clubName}
                cards={cards}
                banks={banks}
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
                  setCheckoutPaymentMethods({});
                  setCheckoutCategory('Digital Products');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton 
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleCreateCheckout}
                disabled={!checkoutProductName.trim() || !checkoutStoreName.trim() || !checkoutPrice || !hasValidPaymentMethod(checkoutPaymentMethods) || isCreatingCheckout}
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
          onClick={() => setEditCheckout(null)}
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
                <Label className="text-sm font-medium">Price (USD) *</Label>
                <Input
                  type="number"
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
                  <Label className="text-sm font-medium">Billing Frequency *</Label>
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
                  {editCustomCss && <style dangerouslySetInnerHTML={{ __html: editCustomCss }} />}
                  <button
                    className="w-full h-10 rounded-lg text-sm font-semibold phonixpay-btn"
                    style={{ backgroundColor: editButtonColor, color: editButtonTextColor }}
                    disabled
                  >
                    {editButtonText || 'Pay now'}
                  </button>
                  {(editDesignBlocks.length > 0 || editCustomHtml) && (
                    <div className="mt-2" dangerouslySetInnerHTML={{ __html: blocksToHtml(editDesignBlocks) || editCustomHtml }} />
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
                  Customers will be redirected to this URL after a successful payment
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
                clubName={clubName}
                cards={cards}
                banks={banks}
                config={editPaymentMethods}
                onChange={setEditPaymentMethods}
              />
            </div>

            <div className="flex gap-3">
              <HapticButton 
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => setEditCheckout(null)}
              >
                Cancel
              </HapticButton>
              <HapticButton 
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={handleSaveCheckout}
                disabled={!editProductName.trim() || !editStoreName.trim() || !editPrice || isSavingCheckout}
              >
                {isSavingCheckout ? 'Saving...' : 'Save Changes'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      <AlertDialog open={!!deleteCardId} onOpenChange={() => setDeleteCardId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Virtual Card?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. The card will be permanently deleted and cannot be recovered.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => deleteCardId && handleDeleteCard(deleteCardId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteBankId} onOpenChange={() => setDeleteBankId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Bank?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. The bank and its API keys will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => deleteBankId && handleDeleteBank(deleteBankId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteCheckoutId} onOpenChange={() => setDeleteCheckoutId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Checkout?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. The checkout link will stop working.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={() => deleteCheckoutId && handleDeleteCheckout(deleteCheckoutId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default VirtualCards;
