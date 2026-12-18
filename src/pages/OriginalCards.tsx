import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, Building2, CreditCard, Download, Palette, Pencil, Plus, ShoppingBag, Snowflake, Wallet } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { CardsLoadingSkeleton } from '@/components/Skeleton';
import { OriginalWalletCardFace } from '@/components/OriginalWalletCardFace';
import { OriginalCardSpendingStats } from '@/components/OriginalCardSpendingStats';
import { OriginalRegionalCardPicker } from '@/components/OriginalRegionalCardPicker';
import { OriginalBanks } from '@/components/OriginalBanks';
import { OriginalCheckoutManager } from '@/components/OriginalCheckoutManager';
import { CompactAmount } from '@/components/CompactAmount';
import { useIsMobile } from '@/hooks/use-mobile';
import { formatNumberWithCommas } from '@/lib/formatNumber';
import { formatCRS } from '@/lib/freshData';
import { amountCents, amountExceeds, positiveAmount } from '@/lib/cardMoney';
import { triggerHaptic } from '@/lib/haptics';
import type { RestoredCard as Card, RestoredCardProduct as CardProduct, RestoredBank } from '@/lib/restoredCardTypes';
import { normalizeRegion } from '@/lib/regions';
import { supabase } from '@/integrations/supabase/client';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { usePendingOperation } from '@/lib/usePendingOperation';
import { toast } from 'sonner';

const fmt = (value: string) => `₡${formatCRS(value)} CRS`;
type LegacyCard = { id: string; name: string; type: string; balance_crs: string; claimed: boolean; product_id: string | null };
type CardResponse = Omit<Card, 'balance' | 'is_active'> & { balance_crs: string; active: boolean };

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


export default function OriginalCards({ userId, balance, onCommitted, isBusiness }: { userId: string; balance: string; onCommitted: () => void; isBusiness: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [cards, setCards] = useState<Card[]>([]);
  const [banks, setBanks] = useState<RestoredBank[]>([]);
  const [cardProducts, setCardProducts] = useState<CardProduct[]>([]);
  const [accountRegion, setAccountRegion] = useState('');
  const [isLoadingCards, setIsLoadingCards] = useState(true);
  const [isRefreshingCards, setIsRefreshingCards] = useState(false);
  const [loadError, setLoadError] = useState('');
  const requestedTab = searchParams.get('tab');
  const activeTab = requestedTab && ['cards', 'banks', ...(isBusiness ? ['checkout'] : [])].includes(requestedTab) ? requestedTab : 'cards';
  const setActiveTab = (tab: string) => { const next = new URLSearchParams(searchParams); next.set('tab', tab); setSearchParams(next, { replace: true }); };
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const stacked = useIsMobile() && cards.length > 1;
  const [showRegionalPicker, setShowRegionalPicker] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showNicknameModal, setShowNicknameModal] = useState<string | null>(null);
  const [showColorModal, setShowColorModal] = useState<string | null>(null);
  const [selectedCardType, setSelectedCardType] = useState<'debit' | 'credit'>('debit');
  const [selectedCardNetwork, setSelectedCardNetwork] = useState<'visa' | 'mastercard'>('visa');
  const [selectedColor, setSelectedColor] = useState(CARD_COLORS[0].gradient);
  const [createNickname, setCreateNickname] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [nicknameInput, setNicknameInput] = useState('');
  const [revealedCards, setRevealedCards] = useState<Set<string>>(new Set());
  const [deleteCardId, setDeleteCardId] = useState<string | null>(null);
  const [cardFundsModal, setCardFundsModal] = useState<{ card: Card; mode: 'deposit' | 'withdraw' } | null>(null);
  const [cardFundsAmount, setCardFundsAmount] = useState('');
  const [moveModal, setMoveModal] = useState<Card | null>(null);
  const [moveTargetId, setMoveTargetId] = useState('');
  const [moveAmount, setMoveAmount] = useState('');
  const [openBankCreate, setOpenBankCreate] = useState(0);
  const [openBankImport, setOpenBankImport] = useState(0);
  const [legacyCards, setLegacyCards] = useState<LegacyCard[]>([]);
  const [legacyId, setLegacyId] = useState('');
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [legacyError, setLegacyError] = useState('');
  const [importPassword, setImportPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = usePendingOperation(userId);
  const [pendingPassword, setPendingPassword] = useState('');
  const lock = useRef(false);
  const readSequence = useRef(0);
  const readInFlight = useRef<Promise<void> | null>(null);
  const refreshQueued = useRef(false);
  const hasLoaded = useRef(false);
  const disabled = busy || !!pending;
  const allFrozen = cards.length > 0 && cards.every(card => !card.is_active);
  const deleteCard = cards.find(card => card.id === deleteCardId);
  const pendingNeedsPassword = !!pending && ['phonix_card_purchase', 'phonix_card_issue', 'phonix_legacy_card_claim'].includes(pending.fn);

  const load = useCallback(async function refreshCards(refreshAfterCurrent = false): Promise<void> {
    if (readInFlight.current) {
      if (refreshAfterCurrent) refreshQueued.current = true;
      return readInFlight.current;
    }
    const sequence = ++readSequence.current;
    if (!hasLoaded.current) setIsLoadingCards(true);
    else setIsRefreshingCards(true);
    setLoadError('');
    const reading = (async () => { try {
      const { data, error } = await supabase.rpc('phonix_my_cards' as never);
      if (error) throw error;
      const result = data as unknown as { cards: CardResponse[]; catalog: CardProduct[]; banks: RestoredBank[]; account_region?: string };
      if (!result || !Array.isArray(result.cards) || !Array.isArray(result.catalog) || !Array.isArray(result.banks)) throw new Error('Card details are unavailable.');
      if (sequence !== readSequence.current) return;
      hasLoaded.current = true;
      setCards(result.cards.map(card => ({ ...card, artwork_url: card.artwork_url || result.catalog.find(p=>p.id===card.product_id)?.artwork_url, balance: card.balance_crs, is_active: card.active })).sort((a,b) => Date.parse(b.created_at)-Date.parse(a.created_at) || b.id.localeCompare(a.id)));
      setActiveCardId(current => current && result.cards.some(card => card.id === current) ? current : null);
      setCardProducts(result.catalog.map(product => ({ ...product, region: normalizeRegion(product.region), name: product.name.replace(/\b(?:RSC|RLC)\b/g, 'RCC') })));
      setAccountRegion(normalizeRegion(result.account_region ?? ''));
      setBanks(result.banks);
    } catch (error) {
      if (sequence === readSequence.current) setLoadError(error instanceof Error ? error.message : 'Could not load your cards and banks.');
    } finally {
      if (sequence === readSequence.current) { setIsLoadingCards(false); setIsRefreshingCards(false); }
    } })();
    readInFlight.current = reading;
    await reading;
    if (readInFlight.current === reading) readInFlight.current = null;
    if (sequence === readSequence.current && refreshQueued.current) {
      refreshQueued.current = false;
      await refreshCards();
    }
  }, [userId]);

  useEffect(() => {
    hasLoaded.current = false; readInFlight.current = null; refreshQueued.current = false;
    setCards([]); setBanks([]); setCardProducts([]); setAccountRegion(''); setRevealedCards(new Set()); setActiveCardId(null);
    setPending(pendingOperation(userId));
    void load();
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; reason?: string }>).detail;
      if (detail?.userId && detail.userId !== userId) return;
      setPending(pendingOperation(userId));
      // A completed payment may have committed after an older read started.
      // Queue one fresh read in that case; never replace loaded cards with skeletons.
      void load(true);
    };
    window.addEventListener('phonix:data-refresh', refresh);
    return () => { readSequence.current++; window.removeEventListener('phonix:data-refresh', refresh); };
  }, [load, userId]);

  useEffect(() => {
    if (!stacked || !activeCardId) return;
    const frame = requestAnimationFrame(() => {
      const selected = document.getElementById(`wallet-card-${activeCardId}`);
      if (selected && selected.getBoundingClientRect().top < 100) {
        selected.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeCardId, stacked]);

  const displayedCards = stacked && activeCardId
    ? [...cards.filter(card => card.id === activeCardId), ...cards.filter(card => card.id !== activeCardId)]
    : cards;

  const loadLegacy = useCallback(async () => {
    setLegacyLoading(true); setLegacyError('');
    try {
      const { data, error } = await supabase.rpc('phonix_legacy_wallets' as never);
      if (error) throw error;
      const result = data as unknown as { cards: LegacyCard[] };
      if (!Array.isArray(result?.cards)) throw new Error('Verified cards are unavailable.');
      setLegacyCards(result.cards);
    } catch (error) { setLegacyError(error instanceof Error ? error.message : 'Could not load verified cards.'); }
    finally { setLegacyLoading(false); }
  }, [userId]);

  useEffect(() => { if (showImportModal) { setLegacyId(''); setImportPassword(''); void loadLegacy(); } }, [showImportModal, loadLegacy]);

  async function perform(fn: string, args: Record<string, string | null>, label: string, retry = false): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true; setBusy(true);
    try {
      await runOperation(userId, fn, args, label, retry);
      triggerHaptic('success'); toast.success(retry ? 'Pending operation confirmed.' : `${label} completed.`);
      // runOperation emits the shared completion event. The Portal refreshes
      // account, activity, card and bank data as one coordinated cycle.
      if (showImportModal) await loadLegacy();
      return true;
    } catch (error) {
      triggerHaptic('error'); toast.error(error instanceof Error ? error.message : 'Operation not confirmed. Retry the same request.');
      return false;
    } finally {
      setPending(pendingOperation(userId)); setBusy(false); lock.current = false;
    }
  }

  async function purchase(product: CardProduct, password: string) {
    const purchased = await perform('phonix_card_purchase', { p_product: product.id, p_nickname: '', p_password: password, p_expected_price: product.price_crs }, `Purchase ${product.name}`);
    if (!purchased && !pendingOperation(userId)) await load();
    return purchased;
  }
  async function handleCreateCard() {
    if (!createPassword || disabled) return;
    const password = createPassword; setCreatePassword('');
    if (await perform('phonix_card_issue', { p_type: `${selectedCardType}_${selectedCardNetwork}`, p_nickname: createNickname.trim(), p_color: selectedColor, p_password: password }, 'Create card')) { setShowCreateModal(false); setCreateNickname(''); }
  }
  async function updateNickname(cardId: string) {
    if (await perform('phonix_card_manage', { p_card: cardId, p_action: 'rename', p_value: nicknameInput.trim() }, 'Rename card')) { setShowNicknameModal(null); setNicknameInput(''); }
  }
  async function updateCardColor(cardId: string, color: string) {
    if (await perform('phonix_card_manage', { p_card: cardId, p_action: 'color', p_value: color }, 'Change card color')) setShowColorModal(null);
  }
  async function handleCardFundsSubmit() {
    if (!cardFundsModal || disabled) return;
    const value = positiveAmount(cardFundsAmount);
    if (!value) { toast.error('Enter an amount greater than 0 with at most two decimal places.'); return; }
    const limit = cardFundsModal.mode === 'deposit' ? balance : cardFundsModal.card.balance;
    if (amountExceeds(value, limit)) { toast.error('This amount exceeds the available balance.'); return; }
    if (await perform('phonix_card_funds', { p_card: cardFundsModal.card.id, p_mode: cardFundsModal.mode, p_amount: value }, `${cardFundsModal.mode === 'deposit' ? 'Add' : 'Withdraw'} ${fmt(value)}`)) { setCardFundsModal(null); setCardFundsAmount(''); }
  }
  async function handleMoveSubmit() {
    if (!moveModal || !moveTargetId || disabled) return;
    const value = positiveAmount(moveAmount);
    if (!value || amountExceeds(value, moveModal.balance)) { toast.error('Enter a valid amount within this card balance.'); return; }
    if (await perform('phonix_card_move', { p_from: moveModal.id, p_to: moveTargetId, p_amount: value }, `Move ${fmt(value)} between cards`)) { setMoveModal(null); setMoveAmount(''); setMoveTargetId(''); }
  }
  async function importCard() {
    if (!legacyId || !importPassword || disabled) return;
    const password = importPassword; setImportPassword('');
    if (await perform('phonix_legacy_card_claim', { p_legacy: legacyId, p_password: password }, 'Import original card')) setShowImportModal(false);
  }
  function toggleReveal(cardId: string) {
    triggerHaptic('light');
    setRevealedCards(current => { const next = new Set(current); next.has(cardId) ? next.delete(cardId) : next.add(cardId); return next; });
  }
  function openNicknameModal(card: Card) { setNicknameInput(card.nickname || ''); setShowNicknameModal(card.id); }
  async function copyToClipboard(value: string, _field: string) {
    try { await navigator.clipboard.writeText(value); toast.success('Copied.'); }
    catch { toast.error('Could not copy. Please select and copy the details.'); }
  }

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="relative"><h1 className="text-2xl font-bold text-foreground">Cards & Banks</h1>{isRefreshingCards && <p className="absolute left-0 top-full whitespace-nowrap text-xs text-muted-foreground" role="status">Refreshing balances…</p>}</div>
          <div className="flex items-center gap-1">
            {activeTab === 'cards' && (
              <>
                <HapticButton
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowImportModal(true)}
                  className="rounded-full"
                  title="Import an existing card"
                >
                  <Download className="w-5 h-5" />
                </HapticButton>
                <HapticButton
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowRegionalPicker(true)}
                  className="rounded-full"
                  aria-label="Choose a new card"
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
                  onClick={() => setOpenBankImport(value => value + 1)}
                  className="rounded-full"
                  title="Recover an existing bank"
                >
                  <Download className="w-5 h-5" />
                </HapticButton>
                <HapticButton
                  variant="ghost"
                  size="icon"
                  onClick={() => setOpenBankCreate(value => value + 1)}
                  className="rounded-full"
                  title="Create custom bank"
                >
                  <Plus className="w-5 h-5" />
                </HapticButton>
              </>
            )}
          </div>
        </div>

        {loadError && <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 space-y-2" role="alert"><p className="text-sm text-destructive">{loadError}</p><HapticButton variant="outline" size="sm" onClick={() => void load()} disabled={isLoadingCards}>Reload cards and banks</HapticButton></div>}
        {pending && <div className="glass-card rounded-xl p-4 space-y-2" role="status"><p className="text-sm">Pending: {pending.label}</p>{pendingNeedsPassword && <div className="space-y-2"><Label htmlFor="pendingCardPassword">Account password</Label><Input id="pendingCardPassword" type="password" autoComplete="current-password" value={pendingPassword} onChange={event => setPendingPassword(event.target.value)} /></div>}<HapticButton variant="outline" size="sm" disabled={busy || (pendingNeedsPassword && !pendingPassword)} onClick={() => { const password = pendingPassword; setPendingPassword(''); void perform(pending.fn, pendingNeedsPassword ? { p_password: password } : {}, pending.label, true); }}>Retry same request</HapticButton></div>}
        {activeTab === 'cards' && cards.length > 0 && <div className="flex justify-end"><HapticButton variant="outline" size="sm" className="rounded-xl" disabled={disabled} onClick={() => void perform('phonix_card_manage', { p_card: null, p_action: allFrozen ? 'unfreeze_all' : 'freeze_all', p_value: '' }, allFrozen ? 'Unfreeze all cards' : 'Freeze all cards')}><Snowflake className="w-4 h-4 mr-1" />{allFrozen ? 'Unfreeze all' : 'Freeze all'}</HapticButton></div>}

        {/* Tabs */}
        <Tabs
          value={activeTab}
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
            ) : loadError && cards.length === 0 ? (
              <p className="py-8 text-sm text-muted-foreground text-center">Your cards could not be loaded. Use Reload above to try again.</p>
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
                    onClick={() => setShowRegionalPicker(true)}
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
                    Import Existing Card
                  </HapticButton>
                </div>
              </div>
            ) : (
              <div className={stacked ? 'pb-2' : 'space-y-6'}>

                {displayedCards.map((card, index) => {
                  const isRevealed = revealedCards.has(card.id);
                  const isOpen = !stacked || activeCardId === card.id;
                  return (
                    <article
                      key={card.id}
                      id={`wallet-card-${card.id}`}
                      data-wallet-card={card.id}
                      data-expanded={isOpen}
                      className="wallet-card-item"
                      style={{
                        marginTop: stacked ? (index === 0 ? 0 : index === 1 && activeCardId ? 24 : -132) : undefined,
                        zIndex: stacked ? index + 1 : undefined,
                        position: stacked ? 'relative' : undefined,
                        transform: stacked && isOpen ? 'scale(1)' : stacked ? 'scale(0.97)' : undefined,
                      }}
                    >

                      <OriginalWalletCardFace card={card} disabled={disabled} revealed={isRevealed} expanded={isOpen} onSelect={stacked ? () => { triggerHaptic('light'); setActiveCardId(current => current === card.id ? null : card.id); } : undefined} onReveal={() => toggleReveal(card.id)} onEdit={() => openNicknameModal(card)} onDelete={() => setDeleteCardId(card.id)} onCopy={(value) => copyToClipboard(value, `num_${card.id}`)} />

                      {isOpen && (
                      <div id={`card-details-${card.id}`}>
                      {card.product_id && (() => { const product = cardProducts.find(p => p.id === card.product_id); return product ? <div className="mt-4 space-y-1"><h3 className="font-semibold">{card.nickname || product.name}</h3><p className="text-xs text-muted-foreground">{product.cashback_percent}% cashback · {product.discount_percent}% per payment off</p>{product.benefits && <p className="text-xs text-muted-foreground whitespace-pre-line">{product.benefits}</p>}</div> : null; })()}
                      {/* Card Details & Freeze Toggle */}
                      <div className="mt-3 px-2 flex items-center justify-between gap-2">

                        <div className="flex items-center gap-3">
                          <p className="text-xs text-muted-foreground">
                            {card.is_imported ? 'Imported' : 'Created'} {new Date(card.created_at).toLocaleDateString()}
                          </p>
                          {card.type !== 'amex' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary capitalize">
                              {card.card_category ? `${card.card_category} · ${card.type.includes('visa') ? 'Visa' : card.type.includes('mastercard') ? 'Mastercard' : 'CRS'}` : card.type}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">{card.is_active ? 'Active' : 'Frozen'}</span>
                          <Switch
                            aria-label={`${card.is_active ? 'Freeze' : 'Unfreeze'} ${card.nickname || 'card'}`}
                            checked={card.is_active}
                            disabled={disabled}
                            onCheckedChange={checked => void perform('phonix_card_manage', { p_card: card.id, p_action: checked ? 'unfreeze' : 'freeze', p_value: '' }, checked ? 'Unfreeze card' : 'Freeze card')}
                          />
                        </div>
                      </div>

                      {/* Card Balance */}
                      <div className="mt-3 rounded-2xl glass-card p-4 flex items-center justify-between gap-3 flex-wrap" onClick={(e) => e.stopPropagation()}>
                        <div>
                          <p className="text-[11px] uppercase tracking-wide text-muted-foreground font-medium">Card balance</p>
                          <p className="text-xl font-bold text-foreground tabular-nums">
                            <CompactAmount value={card.balance} label="Card balance" />
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Funded from your CRS balance
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <HapticButton
                            variant="outline"
                            className="rounded-xl h-10 text-xs"
                            disabled={disabled || !card.is_active}
                            onClick={() => { setCardFundsAmount(''); setCardFundsModal({ card, mode: 'deposit' }); }}
                          >
                            <ArrowDownToLine className="w-4 h-4 mr-1" /> Add funds
                          </HapticButton>
                          <HapticButton
                            variant="outline"
                            className="rounded-xl h-10 text-xs"
                            disabled={disabled || !card.is_active}
                            onClick={() => { setCardFundsAmount(''); setCardFundsModal({ card, mode: 'withdraw' }); }}
                          >
                            <ArrowUpFromLine className="w-4 h-4 mr-1" /> Withdraw
                          </HapticButton>
                        </div>
                      </div>
                      <div className="mt-3 flex gap-2 flex-wrap" onClick={event => event.stopPropagation()}>
                        <HapticButton variant="outline" size="sm" className="rounded-xl" disabled={disabled || !card.is_active || cards.filter(item => item.is_active).length < 2} onClick={() => { setMoveModal(card); setMoveTargetId(''); setMoveAmount(''); }}><ArrowRightLeft className="h-4 w-4 mr-1" />Move funds</HapticButton>
                        {!card.product_id && <HapticButton variant="outline" size="sm" className="rounded-xl" disabled={disabled} onClick={() => setShowColorModal(card.id)}><Palette className="h-4 w-4 mr-1" />Change color</HapticButton>}
                      </div>
                      <OriginalCardSpendingStats card={card} />
                      </div>
                      )}
                    </article>

                  );
                })}

                {/* Add Card Buttons */}
                <div className="flex gap-3 mt-6 relative">
                  <HapticButton
                    variant="outline"
                    className="flex-1 h-14 rounded-2xl glass-card border-dashed"
                    onClick={() => setShowRegionalPicker(true)}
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
                    Import Existing
                  </HapticButton>
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="banks" className="mt-4"><OriginalBanks banks={banks} loading={isLoadingCards} busy={busy} blocked={!!pending} balance={balance} openCreateToken={openBankCreate} openImportToken={openBankImport} perform={perform} /></TabsContent>
          {isBusiness && <TabsContent value="checkout" className="mt-4"><OriginalCheckoutManager userId={userId} onCommitted={onCommitted} /></TabsContent>}
        </Tabs>
      </div>
      <OriginalRegionalCardPicker open={showRegionalPicker} onClose={() => setShowRegionalPicker(false)} onDefault={() => { setShowRegionalPicker(false); setShowCreateModal(true); }} onPurchase={purchase} products={cardProducts} balance={balance} accountRegion={accountRegion} busy={busy} blocked={!!pending} />
      {/* Create Card Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 bg-black/50 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => { if (!busy) { setShowCreateModal(false); setCreatePassword(''); } }}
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
              <p className="text-sm text-muted-foreground mt-1">Choose your card type. All cards spend from their funded CRS balance.</p>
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

            <div className="space-y-2"><Label htmlFor="newCardPassword">Account password</Label><Input id="newCardPassword" type="password" autoComplete="current-password" value={createPassword} onChange={event => setCreatePassword(event.target.value)} disabled={disabled} className="h-12 rounded-xl" /></div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowCreateModal(false);
                  setCreateNickname('');
                  setCreatePassword('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={() => void handleCreateCard()}
                disabled={disabled || !createPassword}
              >
                Create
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
                disabled={disabled}
                onClick={() => showNicknameModal && void updateNickname(showNicknameModal)}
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
                    disabled={disabled}
                    onClick={() => void updateCardColor(showColorModal, colorOption.gradient)}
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

      {cardFundsModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in"
          onClick={() => { if (!busy) { setCardFundsModal(null); setCardFundsAmount(''); } }}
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
                Card balance: {fmt(cardFundsModal.card.balance)}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">
                Account balance: {fmt(balance)}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="cardFundsAmount" className="text-sm font-medium">Amount (CRS)</Label>
                <button
                  type="button"
                  className="text-xs font-semibold text-primary hover:underline"
                  disabled={disabled}
                  onClick={() => setCardFundsAmount(cardFundsModal.mode === 'deposit' ? balance : cardFundsModal.card.balance)}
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
                Funds move between your account and card after confirmation.
              </p>
            </div>

            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => { if (!busy) { setCardFundsModal(null); setCardFundsAmount(''); } }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary"
                onClick={() => void handleCardFundsSubmit()}
                disabled={disabled || !positiveAmount(cardFundsAmount)}
              >
                {busy ? 'Processing...' : cardFundsModal.mode === 'deposit' ? 'Add funds' : 'Withdraw'}
              </HapticButton>
            </div>
          </div>
        </div>
      )}

      {showImportModal && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => { if (!busy) { setShowImportModal(false); setImportPassword(''); } }}><div className="bg-background rounded-2xl p-6 w-full max-w-md space-y-5 animate-scale-in max-h-[90vh] overflow-y-auto" onClick={event => event.stopPropagation()}>
        <div className="text-center"><div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4"><Download className="w-8 h-8 text-primary" /></div><h2 className="text-xl font-bold text-foreground">Import Existing Card</h2><p className="text-sm text-muted-foreground mt-1">Recover a verified card from your original account</p></div>
        {legacyLoading ? <p className="text-sm text-muted-foreground">Loading your verified cards…</p> : legacyError ? <div className="space-y-2" role="alert"><p className="text-sm text-destructive">{legacyError}</p><HapticButton variant="outline" onClick={() => void loadLegacy()}>Try again</HapticButton></div> : legacyCards.filter(card => !card.claimed).length === 0 ? <p className="text-sm text-muted-foreground">No unclaimed cards are linked to this account. An administrator can verify and link your original account from the administrator panel.</p> : <>
          <div className="space-y-2"><Label>Original card</Label><Select value={legacyId} onValueChange={setLegacyId} disabled={disabled}><SelectTrigger className="h-12 rounded-xl"><SelectValue placeholder="Choose a card" /></SelectTrigger><SelectContent>{legacyCards.filter(card => !card.claimed).map(card => <SelectItem key={card.id} value={card.id}>{card.name} · {fmt(card.balance_crs)}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-2"><Label htmlFor="importCardPassword">Account password</Label><Input id="importCardPassword" type="password" autoComplete="current-password" value={importPassword} onChange={event => setImportPassword(event.target.value)} disabled={disabled} className="h-12 rounded-xl" /></div>
          <p className="text-xs text-muted-foreground">Each verified balance can be recovered once. Your card receives new payment details.</p>
          <HapticButton className="w-full h-12 rounded-xl gradient-primary" onClick={() => void importCard()} disabled={disabled || !legacyId || !importPassword}>{busy ? 'Importing…' : 'Import Card'}</HapticButton>
        </>}
        <HapticButton variant="outline" className="w-full h-12 rounded-xl" disabled={busy} onClick={() => { setShowImportModal(false); setImportPassword(''); }}>Cancel</HapticButton>
      </div></div>}

      {moveModal && <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={() => { if (!busy) setMoveModal(null); }}><div className="bg-background rounded-2xl p-6 w-full max-w-sm space-y-5 animate-scale-in" onClick={event => event.stopPropagation()}>
        <div className="text-center"><div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center mb-4"><ArrowRightLeft className="w-8 h-8 text-primary" /></div><h2 className="text-xl font-bold text-foreground">Move funds between cards</h2><p className="text-sm text-muted-foreground mt-1">Available: {fmt(moveModal.balance)}</p></div>
        <div className="space-y-2"><Label>To card</Label><Select value={moveTargetId} onValueChange={setMoveTargetId} disabled={disabled}><SelectTrigger className="h-12 rounded-xl"><SelectValue placeholder="Choose a card" /></SelectTrigger><SelectContent>{cards.filter(card => card.id !== moveModal.id && card.is_active).map(card => <SelectItem key={card.id} value={card.id}>{card.nickname || card.type} · {card.card_number ? card.card_number.slice(-4) : card.id.slice(0,8)}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor="moveCardAmount">Amount (CRS)</Label><button type="button" className="text-xs font-semibold text-primary hover:underline" disabled={disabled} onClick={() => setMoveAmount(moveModal.balance)}>Max</button></div><Input id="moveCardAmount" inputMode="decimal" placeholder="0.00" value={moveAmount} onChange={event => setMoveAmount(event.target.value)} className="h-14 rounded-xl text-xl font-semibold tabular-nums" disabled={disabled} /></div>
        <div className="flex gap-3"><HapticButton variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setMoveModal(null)} disabled={busy}>Cancel</HapticButton><HapticButton className="flex-1 h-12 rounded-xl gradient-primary" disabled={disabled || !moveTargetId || !positiveAmount(moveAmount)} onClick={() => void handleMoveSubmit()}>{busy ? 'Moving…' : 'Move funds'}</HapticButton></div>
      </div></div>}

      <AlertDialog open={!!deleteCardId} onOpenChange={open => { if (!open && !busy) setDeleteCardId(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete Virtual Card?</AlertDialogTitle><AlertDialogDescription>{deleteCard && amountCents(deleteCard.balance) !== 0n ? 'Withdraw the remaining balance before deleting this card.' : 'This action cannot be undone. The card will be closed and its payment details will stop working.'}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={disabled || !deleteCard || amountCents(deleteCard.balance) !== 0n} onClick={async event => { event.preventDefault(); if (deleteCardId && await perform('phonix_card_manage', { p_card: deleteCardId, p_action: 'delete', p_value: '' }, 'Delete card')) setDeleteCardId(null); }}>Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}
