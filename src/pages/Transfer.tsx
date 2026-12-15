import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Download, Share2, ScanLine, Hash, Loader2, CheckCircle2, XCircle, FileText, Eye, EyeOff } from 'lucide-react';
import ContractDialog from '@/components/ContractDialog';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { formatBalance } from '@/lib/balanceUtils';
import {
  currencyForClub,
  currencyForProfile,
  formatCurrencyAmount,
  formatWithCurrency,
  formatWithSymbol,
  convertCurrency,
  computeTransferTaxes,
  exchangeRate,
  findCurrency,
  ALL_CURRENCIES,
  AUTO_CURRENCY,
  CRS_CURRENCY,
  TAX_ACCOUNT_USERNAME,
  type ClubCurrency,
} from '@/lib/currency';
import { formatNumberWithCommas, getNumericValue } from '@/lib/formatNumber';
import { notifyTransactionSuccess } from '@/lib/notifications';
import VerificationSelector from '@/components/VerificationSelector';
import QRScanner from '@/components/QRScanner';
import html2canvas from 'html2canvas';
import { supabase } from '@/integrations/supabase/client';
import { fetchTariffs, getTariffRate, tariffRate, type TariffMap } from '@/lib/tariffs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const round2 = (n: number) => Math.round(n * 100) / 100;

interface TaxInfo {
  tax: number;
  net: number;
  crs: number;
  credited: number;
  recipientCurrency: ClubCurrency;
}

const Transfer = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const [formData, setFormData] = useState({
    recipient: '',
    amount: '',
  });
  const [phase, setPhase] = useState<'form' | 'verifying' | 'success'>('form');
  const [user, setUser] = useState<any>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showCodeInput, setShowCodeInput] = useState(false);
  const [transferCode, setTransferCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [recipientStatus, setRecipientStatus] = useState<'idle' | 'checking' | 'found' | 'not_found'>('idle');
  const recipientCheckTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showContract, setShowContract] = useState(false);
  const successTxIdRef = useRef<string>('');
  const [hidePrivate, setHidePrivate] = useState(false);
  const taxInfoRef = useRef<TaxInfo | null>(null);
  const [recipientClub, setRecipientClub] = useState<string | null>(null);
  const [recipientPreferred, setRecipientPreferred] = useState<string | null>(null);
  const [sendCurrencyCode, setSendCurrencyCode] = useState<string>(CRS_CURRENCY.code);
  const [tariffs, setTariffs] = useState<TariffMap>({});

  const sendCurrency = findCurrency(sendCurrencyCode);

  useEffect(() => {
    fetchTariffs().then(({ map }) => setTariffs(map));
  }, []);

  useEffect(() => {
    const storedUser = localStorage.getItem('phoenixpay_user');
    if (!storedUser) {
      navigate('/');
      return;
    }
    const userData = JSON.parse(storedUser);
    
    // Load real balance from DB
    const loadBalance = async () => {
      if (userData.profileId) {
        const { data } = await supabase
          .from('profiles')
          .select('balance, preferred_currency')
          .eq('id', userData.profileId)
          .maybeSingle();
        if (data) {
          userData.balance = data.balance;
          userData.preferredCurrency = (data as any).preferred_currency ?? 'AUTO';
        }
      }
      setUser(userData);
      // Default to the sender's preferred currency (their club currency when AUTO).
      setSendCurrencyCode(currencyForProfile(userData.clubName, userData.preferredCurrency).code);
    };
    loadBalance();

    const recipient = searchParams.get('to');
    const amount = searchParams.get('amount');
    if (recipient) {
      setFormData(prev => ({
        ...prev,
        recipient,
        amount: amount ? formatNumberWithCommas(amount) : prev.amount,
      }));
      checkRecipientExists(recipient);
    }
  }, [navigate, searchParams]);

  const checkRecipientExists = async (username: string) => {
    if (!username.trim()) {
      setRecipientStatus('idle');
      setRecipientClub(null);
      return;
    }
    // Prevent self-transfer
    if (user && username.trim().toLowerCase() === user.username?.toLowerCase()) {
      setRecipientStatus('not_found');
      setRecipientClub(null);
      return;
    }
    setRecipientStatus('checking');
    const { data } = await supabase
      .from('profiles')
      .select('username, club_name, preferred_currency')
      .ilike('username', username.trim())
      .maybeSingle();
    setRecipientClub((data as any)?.club_name ?? null);
    setRecipientPreferred((data as any)?.preferred_currency ?? 'AUTO');
    setRecipientStatus(data ? 'found' : 'not_found');
  };

  const handleRecipientChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setFormData(prev => ({ ...prev, recipient: value }));
    setRecipientStatus('idle');
    if (recipientCheckTimeout.current) clearTimeout(recipientCheckTimeout.current);
    recipientCheckTimeout.current = setTimeout(() => checkRecipientExists(value), 500);
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.replace(/,/g, '');
    if (/^\d*\.?\d*$/.test(rawValue)) {
      const formatted = formatNumberWithCommas(rawValue);
      setFormData(prev => ({ ...prev, amount: formatted }));
    }
  };

  const numericAmount = getNumericValue(formData.amount);
  const availableInSendCurrency = user
    ? Number(user.balance ?? 0) * exchangeRate(currencyForProfile(user.clubName, user.preferredCurrency), sendCurrency)
    : 0;
  const insufficientFunds = numericAmount > 0 && user && numericAmount > availableInSendCurrency;
  const isFormValid = formData.recipient && numericAmount > 0 && recipientStatus === 'found' && !insufficientFunds;

  const handleSubmit = () => {
    if (isFormValid) {
      setPhase('verifying');
    }
  };

  const handleSoundTrigger = () => {
    audioRef.current = new Audio('https://www.myinstants.com/media/sounds/apple-pay.mp3');
    audioRef.current.play().catch(() => {});
  };

  const handleVerificationComplete = async () => {
    const amount = numericAmount;
    const transactionId = `PX${Date.now().toString().slice(-8)}`;

    // Look up both sender and recipient profiles
    const { data: senderProfile } = await supabase
      .from('profiles')
      .select('id, username, balance, club_name, preferred_currency')
      .ilike('username', user.username)
      .maybeSingle();

    const { data: recipientProfile } = await supabase
      .from('profiles')
      .select('id, username, balance, club_name, preferred_currency')
      .ilike('username', formData.recipient.trim())
      .maybeSingle();

    const { data: taxProfile } = await supabase
      .from('profiles')
      .select('id, username, balance, club_name')
      .ilike('username', TAX_ACCOUNT_USERNAME)
      .maybeSingle();

    let debited = 0;

    if (senderProfile && recipientProfile) {
      // The stored balance is always in the sender's club currency; the amount
      // typed is in whichever currency the sender picked.
      const senderClubCurrency = currencyForProfile(
        (senderProfile as any).club_name,
        (senderProfile as any).preferred_currency ?? 'AUTO'
      );
      // What the recipient actually receives: their preferred currency.
      const recipientCurrency = currencyForProfile(
        (recipientProfile as any).club_name,
        (recipientProfile as any).preferred_currency ?? 'AUTO'
      );

      // All fees (PhonixPay tax + conversion fee + service fee) come off the
      // amount, the rest routes through CRS to the recipient.
      const taxes = computeTransferTaxes(
        amount,
        (senderProfile as any).club_name,
        (recipientProfile as any).club_name,
        sendCurrency.code
      );
      const taxAmount = taxes.total;
      const netAmount = taxes.net;
      const crsAmount = taxes.crs;
      const credited = round2(convertCurrency(crsAmount, CRS_CURRENCY, recipientCurrency));

      // Club-to-club tariff: the recipient's club charges the sender's club, so the
      // sender pays this extra on top of the amount.
      const tariff = await getTariffRate(
        (recipientProfile as any).club_name,
        (senderProfile as any).club_name
      );
      const tariffAmount = round2(amount * tariff);
      const totalDebit = round2(amount + tariffAmount);
      // Convert the full debit (amount + tariff) into the balance currency.
      const debitedLocal = round2(convertCurrency(totalDebit, sendCurrency, senderClubCurrency));
      debited = debitedLocal;

      // Re-check balance at transfer time to prevent overdraft
      if (Number(senderProfile.balance) < debitedLocal) {
        const { toast } = await import('sonner');
        toast.error('Insufficient funds');
        setPhase('form');
        // Refresh balance
        setUser((prev: any) => ({ ...prev, balance: senderProfile.balance }));
        return;
      }

      // Deduct from sender balance (amount + tariff, in the balance currency)
      await supabase
        .from('profiles')
        .update({ balance: Number(senderProfile.balance) - debitedLocal })
        .eq('id', senderProfile.id);

      // Add to receiver balance (converted through CRS, after tax, in their preferred currency)
      await supabase
        .from('profiles')
        .update({ balance: Number(recipientProfile.balance) + credited })
        .eq('id', recipientProfile.id);

      // Record sent transaction for sender (in their balance currency)
      await supabase.from('transactions').insert({
        profile_id: senderProfile.id,
        type: 'sent',
        amount: debitedLocal,
        recipient_username: recipientProfile.username,
        sender_username: senderProfile.username,
        transaction_id: transactionId,
      });

      // Record received transaction for recipient
      await supabase.from('transactions').insert({
        profile_id: recipientProfile.id,
        type: 'received',
        amount: credited,
        recipient_username: recipientProfile.username,
        sender_username: senderProfile.username,
        transaction_id: transactionId,
      });

      // Route all fees and tariffs to the treasury account
      const treasuryAmount = round2(taxAmount + tariffAmount);
      if (taxProfile && treasuryAmount > 0 && taxProfile.id !== senderProfile.id) {
        const taxCurrency = currencyForClub((taxProfile as any).club_name);
        const taxCredit = round2(convertCurrency(treasuryAmount, sendCurrency, taxCurrency));
        await supabase
          .from('profiles')
          .update({ balance: Number(taxProfile.balance) + taxCredit })
          .eq('id', taxProfile.id);
        await supabase.from('transactions').insert({
          profile_id: taxProfile.id,
          type: 'received',
          amount: taxCredit,
          recipient_username: taxProfile.username,
          sender_username: `${senderProfile.username} (fees${tariffAmount > 0 ? ` + ${(tariff * 100).toFixed(2)}% tariff` : ''})`,
          transaction_id: `${transactionId}-TAX`,
        });
      }

      taxInfoRef.current = {
        tax: taxAmount,
        net: netAmount,
        crs: crsAmount,
        credited,
        recipientCurrency,
      };
    }

    const updatedUser = {
      ...user,
      balance: (senderProfile?.balance ?? user.balance) - debited,
      transactions: [
        {
          id: Date.now(),
          transactionId,
          type: 'sent',
          recipient: formData.recipient,
          amount: amount,
          date: new Date().toISOString(),
        },
        ...(user.transactions || [])
      ]
    };
    localStorage.setItem('phoenixpay_user', JSON.stringify(updatedUser));
    
    notifyTransactionSuccess(formData.recipient, amount);
    setUser(updatedUser);
    setPhase('success');
  };

  const handleScannerClose = () => {
    setShowScanner(false);
  };

  const handleCodeSubmit = () => {
    if (!transferCode.trim()) {
      setCodeError('Please enter a transfer code');
      return;
    }

    const code = transferCode.trim().toUpperCase();
    const parts = code.split('-');
    
    if (parts.length >= 1) {
      const recipient = parts[0];
      const amount = parts.length >= 2 ? parts[1] : '';
      
      setFormData({
        recipient: recipient,
        amount: amount ? formatNumberWithCommas(amount) : '',
      });
      setShowCodeInput(false);
      setTransferCode('');
      setCodeError('');
    } else {
      setCodeError('Invalid code format. Use: USERNAME or USERNAME-AMOUNT');
    }
  };

  const downloadReceipt = async () => {
    if (!receiptRef.current) return;
    setIsDownloading(true);
    try {
      const canvas = await html2canvas(receiptRef.current, {
        backgroundColor: null,
        scale: 2,
      });
      const link = document.createElement('a');
      link.download = `PhonixPay-Receipt-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('Failed to download receipt:', err);
    }
    setIsDownloading(false);
  };

  const shareReceipt = async () => {
    if (!receiptRef.current) return;
    try {
      const canvas = await html2canvas(receiptRef.current, {
        backgroundColor: null,
        scale: 2,
      });
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], 'PhonixPay-Receipt.png', { type: 'image/png' });
        if (navigator.share && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'PhonixPay Receipt',
            text: 'Payment confirmation from PhonixPay',
          });
        } else {
          downloadReceipt();
        }
      });
    } catch (err) {
      console.error('Failed to share receipt:', err);
    }
  };

  if (!user) return null;

  if (showScanner) {
    return <QRScanner onClose={handleScannerClose} />;
  }

  if (phase === 'verifying') {
    return (
      <VerificationSelector
        onComplete={handleVerificationComplete}
        onCancel={() => setPhase('form')}
        onSoundTrigger={handleSoundTrigger}
        userPasscode={user.passcode}
        verificationMethod={user.verificationMethod || 'faceid'}
      />
    );
  }

  if (phase === 'success') {
    const amount = numericAmount;
    const now = new Date();
    if (!successTxIdRef.current) successTxIdRef.current = `PX${Date.now().toString().slice(-8)}`;
    const transactionId = successTxIdRef.current;
    
    
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div ref={receiptRef} className="bg-background p-6 rounded-2xl space-y-6 animate-fade-in relative">
            <HapticButton
              variant="ghost"
              size="icon"
              onClick={() => setHidePrivate(v => !v)}
              className="absolute right-2 top-2 rounded-full h-8 w-8"
              title={hidePrivate ? 'Show details' : 'Hide details'}
            >
              {hidePrivate ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </HapticButton>
            <div className="w-24 h-24 mx-auto rounded-full bg-success flex items-center justify-center shadow-lg animate-scale-in">
              <svg className="w-12 h-12 text-success-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6L9 17l-5-5" />
              </svg>
            </div>
            
            <div className="space-y-1 animate-fade-in-up" style={{ animationDelay: '0.1s' }}>
              <h1 className="text-2xl font-bold text-foreground">Transfer Successful</h1>
              <p className="text-muted-foreground">Your money has been sent</p>
            </div>

            <div className="glass-card rounded-2xl p-6 space-y-4 text-left animate-fade-in-up" style={{ animationDelay: '0.2s' }}>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Amount</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{currencyForClub(user.clubName).symbol}{amount.toLocaleString()} {currencyForClub(user.clubName).code}</span>
              </div>
              {taxInfoRef.current && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Tax (1.5%)</span>
                    <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      -{formatWithCurrency(taxInfoRef.current.tax, currencyForClub(user.clubName))}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Sent as CRS</span>
                    <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      {formatWithCurrency(taxInfoRef.current.crs, CRS_CURRENCY)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Recipient receives</span>
                    <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>
                      {formatWithCurrency(taxInfoRef.current.credited, taxInfoRef.current.recipientCurrency)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">To</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{formData.recipient}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Date</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{now.toLocaleDateString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Time</span>
                <span className={`font-semibold text-foreground transition-all duration-300 ${hidePrivate ? 'blur-md select-none' : ''}`}>{now.toLocaleTimeString()}</span>
              </div>
              <div className="border-t border-border pt-4 flex justify-between">
                <span className="text-muted-foreground">Transaction ID</span>
                <span className="font-mono text-sm text-foreground">{transactionId}</span>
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
            variant="outline"
            className="w-full h-12 rounded-xl glass-card gap-2 animate-fade-in-up"
            style={{ animationDelay: '0.35s' }}
            onClick={() => setShowContract(true)}
          >
            <FileText className="w-5 h-5" />
            Convert to Contract
          </HapticButton>

          <HapticButton 
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold animate-fade-in-up" 
            style={{ animationDelay: '0.4s' }}
            onClick={() => navigate('/home')}
          >
            Done
          </HapticButton>
        </div>

        <ContractDialog
          open={showContract}
          onOpenChange={setShowContract}
          transaction={{
            amount,
            from: user.username,
            to: formData.recipient,
            transactionId,
            date: now.toLocaleDateString(),
          }}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-foreground">Transfer</h1>
          <div className="flex items-center gap-2">
            <HapticButton 
              variant="ghost" 
              size="icon" 
              onClick={() => setShowCodeInput(true)} 
              className="rounded-full"
              title="Enter Code"
            >
              <Hash className="w-5 h-5" />
            </HapticButton>
            <HapticButton 
              variant="ghost" 
              size="icon" 
              onClick={() => setShowScanner(true)} 
              className="rounded-full"
              title="Scan QR Code"
            >
              <ScanLine className="w-5 h-5" />
            </HapticButton>
          </div>
        </div>

        <div className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="recipient" className="text-sm font-medium">Recipient Username</Label>
            <div className="relative">
              <Input
                id="recipient"
                name="recipient"
                placeholder="Enter username"
                value={formData.recipient}
                onChange={handleRecipientChange}
                className={`h-12 rounded-xl pr-10 ${recipientStatus === 'not_found' ? 'border-destructive' : recipientStatus === 'found' ? 'border-green-500' : ''}`}
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                {recipientStatus === 'checking' && <Loader2 className="w-5 h-5 text-muted-foreground animate-spin" />}
                {recipientStatus === 'found' && <CheckCircle2 className="w-5 h-5 text-green-500" />}
                {recipientStatus === 'not_found' && <XCircle className="w-5 h-5 text-destructive" />}
              </div>
            </div>
            {recipientStatus === 'not_found' && (
              <p className="text-sm text-destructive">
                {user && formData.recipient.trim().toLowerCase() === user.username?.toLowerCase()
                  ? "You can't send money to yourself."
                  : 'Username not found. Please check and try again.'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="amount" className="text-sm font-medium">Amount</Label>
            <div className="relative">
              <span className="pointer-events-none absolute z-10 left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">$</span>
              <Input
                id="amount"
                name="amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                className="pl-8 h-12 rounded-xl text-lg font-semibold"
                value={formData.amount}
                onChange={handleAmountChange}
              />
            </div>
            <p className={`text-sm ${insufficientFunds ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
              {`${insufficientFunds ? 'Insufficient funds — ' : ''}Available: ${currencyForClub(user.clubName).symbol}${formatCurrencyAmount(user.balance)} ${currencyForClub(user.clubName).code}`}
            </p>
            {numericAmount > 0 && recipientStatus === 'found' && (() => {
              const taxes = computeTransferTaxes(numericAmount, user.clubName, recipientClub);
              // A tariff set on "recipient club -> sender club" means the sender's
              // club pays that much extra when sending into the recipient's club.
              const tariff = tariffRate(tariffs, recipientClub, user.clubName);
              const totalRate = taxes.rate + tariff;
              const totalPay = numericAmount * (1 + tariff);
              return (
                <div className="glass-card rounded-2xl p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Tax</span>
                    <span className="font-medium text-foreground">
                      {(totalRate * 100).toFixed(2)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Recipient receives</span>
                    <span className="font-semibold text-foreground">
                      {formatWithCurrency(taxes.credited, currencyForClub(recipientClub))}
                    </span>
                  </div>
                  {tariff > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">You pay</span>
                      <span className="font-semibold text-foreground">
                        {formatWithCurrency(totalPay, currencyForClub(user.clubName))}
                      </span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          <HapticButton
            className="w-full h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
            disabled={!isFormValid}
            onClick={handleSubmit}
          >
            Continue
          </HapticButton>
        </div>
      </div>

      {/* Transfer Code Input Dialog */}
      <Dialog open={showCodeInput} onOpenChange={setShowCodeInput}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enter Transfer Code</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="transferCode">Transfer Code</Label>
              <Input
                id="transferCode"
                placeholder="e.g., USERNAME or USERNAME-100"
                value={transferCode}
                onChange={(e) => {
                  setTransferCode(e.target.value.toUpperCase());
                  setCodeError('');
                }}
                className="h-12 rounded-xl font-mono text-center text-lg tracking-wider"
              />
              {codeError && (
                <p className="text-sm text-destructive">{codeError}</p>
              )}
              <p className="text-xs text-muted-foreground">
                Format: USERNAME or USERNAME-AMOUNT
              </p>
            </div>
            <div className="flex gap-3">
              <HapticButton
                variant="outline"
                className="flex-1 h-12 rounded-xl"
                onClick={() => {
                  setShowCodeInput(false);
                  setTransferCode('');
                  setCodeError('');
                }}
              >
                Cancel
              </HapticButton>
              <HapticButton
                className="flex-1 h-12 rounded-xl gradient-primary hover:opacity-90 font-semibold"
                onClick={handleCodeSubmit}
              >
                Apply
              </HapticButton>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Transfer;
