import { useEffect, useState, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Download, Share2, Copy, Check, Hash, Landmark, Plus, Trash2, Power } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PhonixLogo from '@/components/PhonixLogo';
import { HapticButton } from '@/components/HapticButton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatNumberWithCommas, getNumericValue } from '@/lib/formatNumber';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import html2canvas from 'html2canvas';

type CheckingAccount = {
  id: string;
  account_name: string;
  account_number: string;
  routing_number: string;
  iban: string;
  swift_code: string;
  currency: string;
  is_active: boolean;
};

const randDigits = (n: number) =>
  Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');
const randChars = (n: number) => {
  const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return Array.from({ length: n }, () => c[Math.floor(Math.random() * c.length)]).join('');
};
const generateAccountDetails = () => ({
  account_number: randDigits(12),
  routing_number: '021' + randDigits(6),
  iban: 'PX' + randDigits(2) + 'PHNX' + randDigits(16),
  swift_code: 'PHNXUS' + randChars(2),
});


const Receive = () => {
  const navigate = useNavigate();
  const qrRef = useRef<HTMLDivElement>(null);
  const [amount, setAmount] = useState('');
  const [copied, setCopied] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [accounts, setAccounts] = useState<CheckingAccount[]>([]);
  const [creating, setCreating] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const storedUser = localStorage.getItem('phoenixpay_user');
  const user = storedUser ? JSON.parse(storedUser) : null;

  if (!user) {
    navigate('/');
    return null;
  }

  const loadAccounts = async () => {
    const { data } = await (supabase as any)
      .from('checking_accounts')
      .select('*')
      .eq('profile_id', user.profileId)
      .order('created_at', { ascending: false });
    setAccounts((data as CheckingAccount[]) || []);
  };

  useEffect(() => {
    loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createAccount = async () => {
    setCreating(true);
    const details = generateAccountDetails();
    const { error } = await (supabase as any).from('checking_accounts').insert({
      profile_id: user.profileId,
      account_name: `${user.username}'s Checking`,
      ...details,
      swift_code: details.swift_code,
      currency: 'USD',
    });
    setCreating(false);
    if (error) {
      toast.error('Could not create account');
      return;
    }
    toast.success('Checking account created');
    loadAccounts();
  };

  const toggleActive = async (acc: CheckingAccount) => {
    await (supabase as any)
      .from('checking_accounts')
      .update({ is_active: !acc.is_active })
      .eq('id', acc.id);
    loadAccounts();
  };

  const deleteAccount = async (id: string) => {
    if (!confirm('Delete this checking account? External sites using it will stop working.')) return;
    await (supabase as any).from('checking_accounts').delete().eq('id', id);
    toast.success('Account deleted');
    loadAccounts();
  };

  const copyField = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 1500);
  };

  const numericAmount = getNumericValue(amount);

  
  // Generate transfer code - format: USERNAME or USERNAME-AMOUNT
  const transferCode = numericAmount > 0 
    ? `${user.username.toUpperCase()}-${numericAmount}`
    : user.username.toUpperCase();
  
  // Create payment data for QR code - structured for easy parsing
  const paymentData = {
    app: 'PhonixPay',
    recipient: user.username,
    amount: numericAmount > 0 ? numericAmount : undefined,
    timestamp: Date.now(),
  };
  
  const qrValue = JSON.stringify(paymentData);

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.replace(/,/g, '');
    if (/^\d*\.?\d*$/.test(rawValue)) {
      const formatted = formatNumberWithCommas(rawValue);
      setAmount(formatted);
    }
  };

  const copyUsername = async () => {
    try {
      await navigator.clipboard.writeText(user.username);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const copyTransferCode = async () => {
    try {
      await navigator.clipboard.writeText(transferCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const downloadQR = async () => {
    if (!qrRef.current) return;
    setIsDownloading(true);
    try {
      const canvas = await html2canvas(qrRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
      });
      const link = document.createElement('a');
      link.download = `PhonixPay-${user.username}-QR.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch (err) {
      console.error('Failed to download QR:', err);
    }
    setIsDownloading(false);
  };

  const shareQR = async () => {
    if (!qrRef.current) return;
    try {
      const canvas = await html2canvas(qrRef.current, {
        backgroundColor: '#ffffff',
        scale: 2,
      });
      canvas.toBlob(async (blob) => {
        if (!blob) return;
        const file = new File([blob], `PhonixPay-${user.username}-QR.png`, { type: 'image/png' });
        if (navigator.share && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'PhonixPay Payment QR',
            text: `Pay ${user.username} on PhonixPay${numericAmount > 0 ? ` - $${numericAmount.toLocaleString()}` : ''}`,
          });
        } else {
          downloadQR();
        }
      });
    } catch (err) {
      console.error('Failed to share QR:', err);
    }
  };

  return (
    <div className="p-4 md:p-8">
      <div className="max-w-lg mx-auto space-y-6">
        <h1 className="text-2xl font-bold text-foreground">Receive Payment</h1>

        {/* QR Code Card */}
        <div ref={qrRef} className="bg-card rounded-2xl p-6 space-y-6">
          <div className="text-center space-y-2">
            <PhonixLogo size="lg" className="mx-auto" />
            <p className="text-sm text-muted-foreground">Scan to pay</p>
          </div>

          {/* QR Code */}
          <div className="flex justify-center animate-scale-in" style={{ animationDelay: '0.2s' }}>
            <div className="bg-white p-4 rounded-2xl shadow-lg">
              <QRCodeSVG
                value={qrValue}
                size={220}
                level="H"
                includeMargin={false}
                fgColor="#0aaaf7"
                bgColor="#ffffff"
              />
            </div>
          </div>

          {/* Username */}
          <div className="text-center space-y-2">
            <p className="text-2xl font-bold text-foreground">@{user.username}</p>
            {numericAmount > 0 && (
              <p className="text-lg text-primary font-semibold">
                ${numericAmount.toLocaleString()}
              </p>
            )}
          </div>
        </div>

        {/* Amount Input */}
        <div className="space-y-2">
          <Label htmlFor="amount" className="text-sm font-medium">Request Amount (Optional)</Label>
          <div className="relative">
            <span className="pointer-events-none absolute z-10 left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-medium">$</span>
            <Input
              id="amount"
              type="text"
              inputMode="decimal"
              placeholder="0.00"
              className="pl-8 h-12 rounded-xl text-lg font-semibold"
              value={amount}
              onChange={handleAmountChange}
            />
          </div>
        </div>

        {/* Transfer Code */}
        <div className="space-y-2">
          <Label className="text-sm font-medium">Transfer Code</Label>
          <div className="flex gap-2">
            <div className="flex-1 h-12 rounded-xl bg-muted/50 border border-border flex items-center justify-center px-4">
              <span className="font-mono text-lg font-semibold tracking-wider text-foreground">
                {transferCode}
              </span>
            </div>
            <HapticButton
              variant="outline"
              size="icon"
              className="h-12 w-12 rounded-xl"
              onClick={copyTransferCode}
            >
              {codeCopied ? (
                <Check className="w-5 h-5 text-success" />
              ) : (
                <Hash className="w-5 h-5" />
              )}
            </HapticButton>
          </div>
          <p className="text-xs text-muted-foreground">
            Share this code for others to send you money
          </p>
        </div>

        {/* Copy Username */}
        <HapticButton
          variant="outline"
          className="w-full h-12 rounded-xl glass-card gap-2"
          onClick={copyUsername}
        >
          {copied ? (
            <>
              <Check className="w-5 h-5 text-success" />
              Copied!
            </>
          ) : (
            <>
              <Copy className="w-5 h-5" />
              Copy Username
            </>
          )}
        </HapticButton>

        {/* Share/Download buttons */}
        <div className="flex gap-3">
          <HapticButton 
            variant="outline"
            className="flex-1 h-12 rounded-xl glass-card gap-2"
            onClick={downloadQR}
            disabled={isDownloading}
          >
            <Download className="w-5 h-5" />
            Save QR
          </HapticButton>
          <HapticButton 
            variant="outline"
            className="flex-1 h-12 rounded-xl glass-card gap-2"
            onClick={shareQR}
          >
            <Share2 className="w-5 h-5" />
            Share
          </HapticButton>
        </div>

        {/* Checking Accounts — for receiving from external websites */}
        <div className="space-y-3 pt-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Landmark className="w-5 h-5 text-primary" />
              <h2 className="text-lg font-bold">Checking Accounts</h2>
            </div>
            <HapticButton
              size="sm"
              className="rounded-xl gradient-primary text-white gap-1"
              onClick={createAccount}
              disabled={creating}
            >
              <Plus className="w-4 h-4" /> New
            </HapticButton>
          </div>
          <p className="text-xs text-muted-foreground">
            Share these details on other websites to receive deposits into your PhonixPay balance.
          </p>

          {accounts.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border/60 p-6 text-center text-sm text-muted-foreground">
              No checking accounts yet. Create one to start receiving external transfers.
            </div>
          )}

          {accounts.map((acc) => (
            <div key={acc.id} className="glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold">{acc.account_name}</p>
                  <p className={`text-xs ${acc.is_active ? 'text-success' : 'text-muted-foreground'}`}>
                    {acc.is_active ? '● Active' : '○ Disabled'}
                  </p>
                </div>
                <div className="flex gap-1">
                  <HapticButton size="icon" variant="ghost" className="h-8 w-8" onClick={() => toggleActive(acc)}>
                    <Power className="w-4 h-4" />
                  </HapticButton>
                  <HapticButton size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => deleteAccount(acc.id)}>
                    <Trash2 className="w-4 h-4" />
                  </HapticButton>
                </div>
              </div>

              {[
                { label: 'Account #', value: acc.account_number },
                { label: 'Routing #', value: acc.routing_number },
                { label: 'IBAN', value: acc.iban },
                { label: 'SWIFT', value: acc.swift_code },
              ].map((f) => (
                <div key={f.label} className="flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{f.label}</p>
                    <p className="font-mono text-sm truncate">{f.value}</p>
                  </div>
                  <HapticButton
                    size="icon"
                    variant="outline"
                    className="h-8 w-8 rounded-lg shrink-0"
                    onClick={() => copyField(`${acc.id}-${f.label}`, f.value)}
                  >
                    {copiedField === `${acc.id}-${f.label}` ? (
                      <Check className="w-4 h-4 text-success" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </HapticButton>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default Receive;
