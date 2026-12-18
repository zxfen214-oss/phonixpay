import { CompactAmount } from '@/components/CompactAmount';
import { usePendingOperation } from '@/lib/usePendingOperation';
import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Zap, Flame, Droplets, Wifi, Phone, Tv, Car, Home, Building2, Check, Download, Share2, CreditCard } from 'lucide-react';
import { HapticButton } from '@/components/HapticButton';
import { triggerHaptic } from '@/lib/haptics';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { pendingOperation, runOperation } from '@/lib/freshOperations';
import { formatCRS } from '@/lib/freshData';
type Card={id:string;type:string;nickname:string;color:string;card_number:string;balance_crs:string;active:boolean};
import PhonixLogo from '@/components/PhonixLogo';
import html2canvas from 'html2canvas';

const BILL_CATEGORIES = [
  { id: 'electricity', name: 'Electricity', icon: Zap, color: 'text-yellow-500', bg: 'bg-yellow-500/10' },
  { id: 'gas', name: 'Gas', icon: Flame, color: 'text-orange-500', bg: 'bg-orange-500/10' },
  { id: 'water', name: 'Water', icon: Droplets, color: 'text-blue-500', bg: 'bg-blue-500/10' },
  { id: 'internet', name: 'Internet', icon: Wifi, color: 'text-purple-500', bg: 'bg-purple-500/10' },
  { id: 'phone', name: 'Phone', icon: Phone, color: 'text-green-500', bg: 'bg-green-500/10' },
  { id: 'cable', name: 'Cable TV', icon: Tv, color: 'text-pink-500', bg: 'bg-pink-500/10' },
  { id: 'vehicle', name: 'Vehicle Tax', icon: Car, color: 'text-red-500', bg: 'bg-red-500/10' },
  { id: 'property', name: 'Property Tax', icon: Home, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  { id: 'municipal', name: 'Municipal', icon: Building2, color: 'text-cyan-500', bg: 'bg-cyan-500/10' },
];

type Phase = 'menu' | 'category' | 'payment' | 'processing' | 'success';

const Bills = ({userId,balance,onCommitted}:{userId:string;balance:string;onCommitted:()=>void}) => {
  const navigate = useNavigate();
  const receiptRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>('menu');
  const [selectedCategory, setSelectedCategory] = useState<typeof BILL_CATEGORIES[0] | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [amount, setAmount] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);
  const [notice,setNotice]=useState('');
  const [pending,setPending]=usePendingOperation(userId);
  const [receipt,setReceipt]=useState<any>(null);
  const [busy,setBusy]=useState(false);
  const [selectedSource,setSelectedSource]=useState('account');
  const rawAmount=amount.replaceAll(',','');
  const validAmount=/^\d{1,22}(\.\d{1,2})?$/.test(rawAmount)&&/[1-9]/.test(rawAmount);
  useEffect(()=>{let active=true;(supabase as any).rpc('phonix_my_cards').then(({data,error}:any)=>{if(!active)return;if(error){setNotice('Could not load payment cards. Your main balance is still available.');return;}setCards((data?.cards||[]).filter((card:Card)=>card.active));});return()=>{active=false;};},[userId]);
  const status=<>{notice&&<p role="alert" className="text-sm text-destructive">{notice}</p>}{pending&&<div className="glass-card rounded-xl p-3 space-y-2"><p className="text-sm">Pending: {pending.label}</p><HapticButton disabled={busy} onClick={()=>handlePayment(true)}>Retry same request</HapticButton></div>}</>;

  const handleCategorySelect = (category: typeof BILL_CATEGORIES[0]) => {
    triggerHaptic('light');
    setSelectedCategory(category);
    setPhase('payment');
  };

  const handleCardSelect = (card: Card) => {
    triggerHaptic('light');
    setSelectedCard(card); setSelectedSource(card.id);
  };

  const formatCardNumber = (number: string, type: string) => {
    if (type === 'amex') {
      return '•••• •••••• ' + number.slice(-5);
    }
    return '•••• •••• •••• ' + number.slice(-4);
  };

  const getCardTypeLabel = (type: string) => {
    if (type === 'amex') return 'AMEX';
    const isCredit = type.includes('credit');
    const isVisa = type.includes('visa') || type === 'credit';
    return `${isCredit ? 'Credit' : 'Debit'}${isVisa ? ' Visa' : ' MC'}`;
  };

  async function handlePayment(retry=false) {
    if(busy||(!retry&&(!validAmount||!accountNumber.trim()||!selectedCategory||pending)))return;
    setBusy(true);setNotice('');setPhase('processing');
    try{
      const result=await runOperation(userId,'phonix_bill_pay',{p_category:selectedCategory?.id||'',p_reference:accountNumber.trim(),p_amount:rawAmount,p_card:selectedSource==='account'?null:selectedSource},'Pay '+(selectedCategory?.name||'bill')+' '+rawAmount+' CRS',retry);
      if(result.kind==='bill_payment'||result.kind==='bill_pay'||result.category){setReceipt(result);setAmount(result.amount_crs||rawAmount);setAccountNumber(result.reference||accountNumber);setSelectedCategory(BILL_CATEGORIES.find(c=>c.id===result.category)||selectedCategory);setPhase('success');triggerHaptic('success');}
      else{setPhase('menu');setNotice('Pending operation completed.');}

    }catch(e:any){setNotice(e.message||'Bill payment failed.');setPhase(selectedCategory?'payment':'menu');}
    finally{setBusy(false);setPending(pendingOperation(userId));}
  }

  const downloadReceipt = async () => {
    if (!receiptRef.current) return;

    setIsDownloading(true);
    triggerHaptic('light');

    try {
      const canvas = await html2canvas(receiptRef.current, {
        backgroundColor: '#0a0a0a',
        scale: 2,
      });

      const link = document.createElement('a');
      link.download = `bill-payment-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (error) {
      console.error('Error downloading receipt:', error);
    }

    setIsDownloading(false);
  };

  const shareReceipt = async () => {
    if (!receiptRef.current) return;

    triggerHaptic('light');

    try {
      const canvas = await html2canvas(receiptRef.current, {
        backgroundColor: '#0a0a0a',
        scale: 2,
      });

      canvas.toBlob(async (blob) => {
        if (blob && navigator.share) {
          const file = new File([blob], 'bill-receipt.png', { type: 'image/png' });
          await navigator.share({
            files: [file],
            title: 'Bill Payment Receipt',
            text: 'My bill payment receipt from PhonixPay',
          });
        }
      });
    } catch (error) {
      console.error('Error sharing receipt:', error);
    }
  };

  const resetForm = () => {
    setPhase('menu');
    setSelectedCategory(null);
    setSelectedCard(null);
    setAmount('');
    setAccountNumber('');setReceipt(null);setSelectedSource('account');
  };

  // Menu Phase - Initial screen
  if (phase === 'menu') {
    return (
      <div className="p-4 md:p-8">
        <div className="max-w-lg mx-auto space-y-6">
          <h1 className="text-2xl font-bold text-foreground">Pay Bills</h1>{status}

          {/* Main Action */}
          <div>
            <HapticButton
              className="w-full h-32 gradient-primary rounded-2xl flex flex-col items-center justify-center gap-3 shadow-xl"
              onClick={() => {
                triggerHaptic('light');
                setPhase('category');
              }}
            >
              <Building2 className="w-10 h-10" />
              <span className="text-lg font-semibold">Send Payment to Government</span>
            </HapticButton>
          </div>

          {/* Info Card */}
          <div className="glass-card rounded-2xl p-6 space-y-3">
            <h3 className="font-semibold text-foreground">Supported Bill Types</h3>
            <div className="grid grid-cols-3 gap-3">
              {BILL_CATEGORIES.slice(0, 6).map((cat) => {
                const Icon = cat.icon;
                return (
                  <div key={cat.id} className="flex flex-col items-center gap-1 text-center">
                    <div className={`w-10 h-10 rounded-full ${cat.bg} flex items-center justify-center`}>
                      <Icon className={`w-5 h-5 ${cat.color}`} />
                    </div>
                    <span className="text-xs text-muted-foreground">{cat.name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Category Selection Phase
  if (phase === 'category') {
    return (
      <div className="min-h-screen bg-background p-4 md:p-6">
        <div className="max-w-md mx-auto space-y-6">
          {/* Header */}
          <div className="flex items-center gap-4">
            <HapticButton variant="ghost" size="icon" onClick={() => setPhase('menu')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </HapticButton>
            <h1 className="text-xl font-bold text-foreground">Select Category</h1>
          </div>

          {/* Categories Grid */}
          <div className="grid grid-cols-3 gap-4">
            {BILL_CATEGORIES.map((category, index) => {
              const Icon = category.icon;
              return (
                <HapticButton
                  key={category.id}
                  variant="outline"
                  className="h-28 flex-col gap-2 rounded-2xl glass-card hover:border-primary/50 transition-all"
                  onClick={() => handleCategorySelect(category)}
                >
                  <div className={`w-12 h-12 rounded-full ${category.bg} flex items-center justify-center`}>
                    <Icon className={`w-6 h-6 ${category.color}`} />
                  </div>
                  <span className="font-medium text-xs text-foreground">{category.name}</span>
                </HapticButton>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Payment Phase
  if (phase === 'payment') {
    return (
      <div className="min-h-screen bg-background p-4 md:p-6">
        <div className="max-w-md mx-auto space-y-6">
          {/* Header */}
          <div className="flex items-center gap-4">
            <HapticButton variant="ghost" size="icon" onClick={() => setPhase('category')} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </HapticButton>
            <div>
              <h1 className="text-xl font-bold text-foreground">Pay {selectedCategory?.name}</h1>
              <p className="text-sm text-muted-foreground">Enter payment details</p>
            </div>
          </div>

          {/* Selected Category Badge */}
          {selectedCategory && (
            <div className="flex items-center gap-3 glass-card rounded-xl p-4">
              <div className={`w-12 h-12 rounded-full ${selectedCategory.bg} flex items-center justify-center`}>
                {(() => {
                  const Icon = selectedCategory.icon;
                  return <Icon className={`w-6 h-6 ${selectedCategory.color}`} />;
                })()}
              </div>
              <div>
                <p className="font-semibold text-foreground">{selectedCategory.name} Bill</p>
                <p className="text-sm text-muted-foreground">Government Payment</p>
              </div>
            </div>
          )}

          {/* Payment Form */}
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="accountNumber" className="text-foreground">Account / Reference Number</Label>
              <Input
                id="accountNumber"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="Enter your account number"
                className="h-12 rounded-xl"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="amount" className="text-foreground">Amount (CRS)</Label>
              <Input
                id="amount"
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="h-12 rounded-xl text-2xl font-bold"
              />
            </div>
          </div>

          {status}
          {/* Card Selection */}
          <div className="space-y-3">
            <Label className="text-foreground">Payment Method</Label>
            <HapticButton variant="outline" className={'w-full h-16 justify-start gap-4 rounded-xl '+(selectedSource==='account'?'border-primary bg-primary/10':'glass-card')} onClick={()=>{setSelectedSource('account');setSelectedCard(null);}}><CreditCard className="w-5 h-5 text-primary"/><div className="text-left flex-1"><p className="font-medium text-sm">Main Balance</p><p className="text-xs text-muted-foreground"><CompactAmount value={balance} label="Available wallet balance"/></p></div>{selectedSource==='account'&&<Check className="w-5 h-5 text-primary"/>}</HapticButton>
            {cards.length === 0 ? (
              <div className="text-center py-8 glass-card rounded-xl">
                <CreditCard className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
                <p className="text-muted-foreground text-sm">No cards available</p>
                <HapticButton
                  variant="link"
                  className="text-primary mt-2"
                  onClick={() => navigate('/virtual-cards')}
                >
                  Add a card
                </HapticButton>
              </div>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {cards.map((card) => (
                  <HapticButton
                    key={card.id}
                    variant="outline"
                    className={`w-full h-16 justify-start gap-4 rounded-xl transition-all ${
                      selectedSource === card.id
                        ? 'border-primary bg-primary/10'
                        : 'glass-card hover:border-primary/50'
                    }`}
                    onClick={() => handleCardSelect(card)}
                  >
                    <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${card.color} flex items-center justify-center`}>
                      <CreditCard className="w-5 h-5 text-white" />
                    </div>
                    <div className="text-left flex-1">
                      <p className="font-medium text-foreground text-sm">
                        {card.nickname || getCardTypeLabel(card.type)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatCardNumber(card.card_number, card.type)}
                      </p>
                    </div>
                    {selectedSource === card.id && (
                      <Check className="w-5 h-5 text-primary" />
                    )}
                  </HapticButton>
                ))}
              </div>
            )}
          </div>

          {/* Pay Button */}
          <HapticButton
            className="w-full h-14 gradient-primary rounded-xl text-lg font-semibold"
            onClick={()=>handlePayment()}
            disabled={busy||!!pending||!validAmount||!accountNumber.trim()}
          >
            Pay {amount || '0.00'} CRS
          </HapticButton>
        </div>
      </div>
    );
  }

  // Processing Phase
  if (phase === 'processing') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center space-y-6 animate-fade-in">
          <div className="w-24 h-24 mx-auto rounded-full bg-primary/20 flex items-center justify-center">
            <div className="w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-foreground">Processing Payment</h2>
            <p className="text-muted-foreground mt-1">Please wait...</p>
          </div>
        </div>
      </div>
    );
  }

  // Success Phase
  if (phase === 'success') {
    const now = new Date(receipt.created_at);
    const transactionId = receipt.request_id;

    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div ref={receiptRef} className="bg-background p-6 rounded-2xl space-y-6 animate-fade-in">
            <div className="w-24 h-24 mx-auto rounded-full bg-success flex items-center justify-center shadow-lg animate-scale-in">
              <svg className="w-12 h-12 text-success-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>

            <div className="space-y-1 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
              <h1 className="text-2xl font-bold text-foreground">Payment Successful</h1>
              <p className="text-muted-foreground">Payment recorded in the government ledger</p>
            </div>

            <div className="glass-card rounded-2xl p-6 space-y-4 text-left animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Category</span>
                <span className="font-semibold text-foreground">{selectedCategory?.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-semibold text-foreground">{formatCRS(receipt.amount_crs)} CRS</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Account</span>
                <span className="font-semibold text-foreground">{accountNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Card</span>
                <span className="font-semibold text-foreground">
                  {selectedSource==='account'?'Main balance':selectedCard?.nickname||'Card'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Date</span>
                <span className="font-semibold text-foreground">{now.toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Time</span>
                <span className="font-semibold text-foreground">{now.toLocaleTimeString()}</span>
              </div>
              <div className="border-t border-border pt-4 flex justify-between">
                <span className="text-muted-foreground">Transaction ID</span>
                <span className="font-mono text-xs text-foreground break-all text-right">{transactionId}</span>
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <PhonixLogo size="md" />
              <span className="text-sm font-semibold text-muted-foreground">PhonixPay</span>
            </div>
          </div>

          <div className="flex gap-3 animate-fade-in-up" style={{ animationDelay: '0.3s' }}>
            <HapticButton
              variant="outline"
              className="flex-1 h-12 rounded-xl glass-card gap-2"
              onClick={downloadReceipt}
              disabled={isDownloading}
            >
              <Download className="w-5 h-5" />
              Save
            </HapticButton>
            <HapticButton
              variant="outline"
              className="flex-1 h-12 rounded-xl glass-card gap-2"
              onClick={shareReceipt}
            >
              <Share2 className="w-5 h-5" />
              Share
            </HapticButton>
          </div>

          <HapticButton
            className="w-full h-12 gradient-primary rounded-xl animate-fade-in-up"
            style={{ animationDelay: '0.4s' }}
            onClick={resetForm}
          >
            Pay Another Bill
          </HapticButton>

          <HapticButton
            variant="ghost"
            className="w-full animate-fade-in-up"
            style={{ animationDelay: '0.5s' }}
            onClick={() => navigate('/home')}
          >
            Back to Home
          </HapticButton>
        </div>
      </div>
    );
  }

  return null;
};

export default Bills;
